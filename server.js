const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const BASE_HOST = 'www.ctimperia.it';

function resolveDataDir() {
  const candidates = [
    process.env.RAILWAY_VOLUME_MOUNT_PATH,
    process.env.DATA_DIR,
    fs.existsSync('/data') ? '/data' : null,
    __dirname,
  ].filter(Boolean);
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch (_) {}
  }
  return __dirname;
}

const DATA_DIR = resolveDataDir();
const IS_PERSISTENT_VOLUME = DATA_DIR !== __dirname;
const CACHE_DIR = path.join(DATA_DIR, '.cache');
const SCORES_DIR = path.join(DATA_DIR, 'scores');
if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
if (!fs.existsSync(SCORES_DIR)) fs.mkdirSync(SCORES_DIR, { recursive: true });

function getUserScoresFile(username) {
  const norm = String(username || '').toLowerCase().trim();
  const hash = crypto.createHash('sha256').update(norm).digest('hex').slice(0, 24);
  return path.join(SCORES_DIR, `scores_${hash}.json`);
}

function readUserScores(username) {
  const file = getUserScoresFile(username);
  if (!fs.existsSync(file)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (_) {
    return {};
  }
}

function writeUserScores(username, scoresObj) {
  const file = getUserScoresFile(username);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(scoresObj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

const MATCH_KEY_RE = /^\d{4}-\d{2}-\d{2}\|\d{1,2}\|\d{1,2}$/;
const VALID_OUTCOMES = new Set(['win', 'loss', 'draw', 'training', '']);

// ---------- FITP RANKINGS & IMPERIA/SAVONA TOURNAMENTS ----------
const FITP_API_HOST = 'dp-myfit-test-function-v2.azurewebsites.net';
const FITP_DISCIPLINE_TENNIS = 4332;
const FITP_REGION_LIGURIA = 7;
const FITP_PROV_IMPERIA = 8;
const FITP_PROV_SAVONA = 9;
const FITP_CACHE_TTL_MS = 30 * 60 * 1000;

let fitpTournamentsCache = { ts: 0, data: null };
const fitpPlayerCache = new Map();

function getUserFitpFile(username) {
  const norm = String(username || '').toLowerCase().trim();
  const hash = crypto.createHash('sha256').update(norm).digest('hex').slice(0, 24);
  return path.join(SCORES_DIR, `fitp_${hash}.json`);
}

function readUserFitpBinding(username) {
  const file = getUserFitpFile(username);
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return raw && typeof raw === 'object' && raw.id ? raw : null;
  } catch (_) {
    return null;
  }
}

function writeUserFitpBinding(username, binding) {
  const file = getUserFitpFile(username);
  if (!binding) {
    try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (_) {}
    return;
  }
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(binding, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function fitpPost(reqPath, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = https.request(
      {
        hostname: FITP_API_HOST,
        port: 443,
        path: reqPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'User-Agent': 'CTImperiaMobile/2.2',
        },
        agent: ipv4Agent,
        family: 4,
        timeout: 12000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`FITP HTTP ${res.statusCode}`));
          }
          try {
            resolve(JSON.parse(text));
          } catch (e) {
            reject(new Error('Risposta FITP non valida'));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('FITP timeout')));
    req.write(body);
    req.end();
  });
}

function normalizeFitpPlayer(g) {
  const firstName = String(g.n || '').trim();
  const lastName = String(g.c || '').trim();
  return {
    id: String(g.Id || ''),
    firstName,
    lastName,
    fullName: `${firstName} ${lastName}`.trim(),
    region: String(g.reg || '').trim(),
    province: String(g.pro || '').trim(),
    city: String(g.cit || '').trim(),
    ageCategory: String(g.ce || '').trim(),
    rank: String(g.gr || '').trim(),
    category: String(g.cr || '').trim(),
    bestRank: String(g.mr || '').trim(),
    bestRankYear: g.mrs || null,
    matchesWon: Number(g.pv || 0),
    matchesLost: Number(g.pp || 0),
    setsWon: Number(g.sv || 0),
    setsLost: Number(g.sp || 0),
    gamesWon: Number(g.gv || 0),
    gamesLost: Number(g.gp || 0),
    profileUrl: g.Id
      ? `https://www.fitp.it/Pagina-Giocatore?cardNumber=${encodeURIComponent(g.Id)}`
      : 'https://www.fitp.it/Campionati-tornei-e-classifiche/Classifiche/Ricerca-Giocatore',
  };
}

function normalizeNameTokens(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

async function queryFitpPlayers(freetext, { regionId = FITP_REGION_LIGURIA, provinceId = null, limit = 20 } = {}) {
  const resp = await fitpPost('/api/v1/tesserati/list', {
    id_disciplina: FITP_DISCIPLINE_TENNIS,
    id_provincia: provinceId,
    id_regione: regionId,
    id_gruppo_rank: null,
    id_categoria_rank: null,
    id_categoria_eta: null,
    sesso: null,
    freetext: String(freetext || '').trim(),
    rowstoskip: 0,
    fetchrows: limit,
    sortcolumn: 'cognome',
    sortorder: 'asc',
  });
  return Array.isArray(resp.giocatori) ? resp.giocatori.map(normalizeFitpPlayer) : [];
}

function scoreFitpCandidate(p, targetTokens) {
  const candTokens = normalizeNameTokens(`${p.firstName} ${p.lastName}`);
  let score = 0;
  const matched = targetTokens.filter((t) => candTokens.includes(t)).length;
  score += matched * 40;
  if (matched === targetTokens.length && candTokens.length === targetTokens.length) score += 60;
  if (p.province.toLowerCase() === 'imperia') score += 30;
  else if (p.region.toLowerCase() === 'liguria') score += 15;
  if (p.rank && p.rank !== '4.NC') score += 5;
  return score;
}

async function resolveFitpPlayerForSession(session, { forceRefresh = false } = {}) {
  const binding = readUserFitpBinding(session.username);
  const cacheKey = `${session.username}|${binding ? binding.id : session.profile.name}`;
  const cached = fitpPlayerCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < FITP_CACHE_TTL_MS) {
    return cached.data;
  }

  let candidates = [];
  let player = null;

  if (binding && binding.query) {
    const list = await queryFitpPlayers(binding.query, { regionId: null, limit: 25 }).catch(() => []);
    player = list.find((p) => p.id === binding.id) || list[0] || null;
    candidates = list.slice(0, 8);
  }

  if (!player) {
    const queryName = String(session.profile.name || '').trim();
    const targetTokens = normalizeNameTokens(queryName);
    if (queryName) {
      // 1. Search in Liguria first
      let list = await queryFitpPlayers(queryName, { regionId: FITP_REGION_LIGURIA, limit: 15 }).catch(() => []);
      // 2. Fallback across Italy if not found in Liguria
      if (!list.length) {
        list = await queryFitpPlayers(queryName, { regionId: null, limit: 15 }).catch(() => []);
      }
      // 3. Fallback by surname in Imperia/Liguria if full name differs slightly
      if (!list.length && targetTokens.length >= 2) {
        const lastTok = targetTokens[targetTokens.length - 1];
        const firstTok = targetTokens[0];
        const byLast = await queryFitpPlayers(lastTok, { regionId: FITP_REGION_LIGURIA, limit: 25 }).catch(() => []);
        list = byLast.filter((p) => {
          const ct = normalizeNameTokens(`${p.firstName} ${p.lastName}`);
          return ct.includes(lastTok) && ct.some((x) => x.startsWith(firstTok.slice(0, 3)));
        });
        if (!list.length) {
          const byFirst = await queryFitpPlayers(firstTok, { regionId: FITP_REGION_LIGURIA, limit: 25 }).catch(() => []);
          list = byFirst.filter((p) => {
            const ct = normalizeNameTokens(`${p.firstName} ${p.lastName}`);
            return ct.includes(firstTok) && ct.some((x) => x.startsWith(lastTok.slice(0, 3)));
          });
        }
      }
      list.sort((a, b) => scoreFitpCandidate(b, targetTokens) - scoreFitpCandidate(a, targetTokens));
      candidates = list.slice(0, 8);
      player = candidates[0] || null;
    }
  }

  const out = {
    player,
    candidates,
    isCustomLinked: Boolean(binding && player && player.id === binding.id),
  };
  fitpPlayerCache.set(cacheKey, { ts: Date.now(), data: out });
  return out;
}

function parseDmyToIso(dmy) {
  const m = String(dmy || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '9999-12-31';
}

function formatFitpRankRange(catClass) {
  if (!catClass) return '';
  const items = String(catClass).split(';').map((s) => s.trim()).filter(Boolean);
  if (!items.length) return '';
  const first = items[0];
  const last = items[items.length - 1];
  if (first === '1' && last === '4.NC') return 'Open (tutte le cat.)';
  if (first === '4.1' && last === '4.NC') return '4ª Cat. (4.1 – 4.NC)';
  if (first === '3.1' && last === '4.NC') return 'Lim. 3.1 (3.1 – 4.NC)';
  if (first === last) return first;
  return `${first} – ${last}`;
}

function buildPucTournamentUrl(t) {
  const src = String(t.id_fonte || '').toUpperCase();
  if (src === 'TORNEI FITP' || src === 'TORNEI FIT') {
    return `https://www.fitp.it/Tornei/Dettaglio-Competizione.html?competitionId=${encodeURIComponent(t.guid || '')}`;
  }
  if (src === 'TORNEI TPRA') {
    return `https://tpra2.fitp.it/tornei/dettaglio-torneo/${encodeURIComponent(t.id_torneo_digital || '')}?disciplina=tennis&settore=${encodeURIComponent(t.id_settore ?? 1)}`;
  }
  if (src === 'CAMPIONATI A SQUADRE') {
    return `https://www.fitp.it/Tornei/Campionato-a-squadre-dettagli?competitionId=${encodeURIComponent(t.guid || '')}`;
  }
  return 'https://www.fitp.it/Tornei/Ricerca-tornei?province=IM,SV&region=Liguria';
}

function normalizeFitpTournament(t) {
  const rankCodes = t.cat_class
    ? String(t.cat_class).split(';').map((s) => s.trim().toUpperCase()).filter(Boolean)
    : [];
  const ageCodes = t.cat_eta
    ? String(t.cat_eta).split(';').map((s) => s.trim().toUpperCase()).filter(Boolean)
    : [];
  const name = String(t.nome_torneo || '').trim();
  const isYouthByAge = ageCodes.length > 0 && ageCodes.every((c) => /^U\d+/i.test(c));
  const isYouthByName = !ageCodes.length && /\b(under\s*\d+|u\.?\s*(?:10|12|14|16|18)|giovanil)/i.test(name);
  const statusMap = {
    3: { code: 'open', label: 'Iscrizioni Aperte' },
    2: { code: 'live', label: 'In corso' },
    4: { code: 'scheduled', label: 'In programma' },
    1: { code: 'ended', label: 'Concluso' },
  };
  const st = statusMap[t.id_statoPUC] || { code: 'scheduled', label: 'In programma' };
  const source = String(t.id_fonte || 'TORNEI FITP').toUpperCase();
  return {
    uid: t.guid && t.guid !== '11111111-1111-1111-1111-111111111111' ? t.guid : `tpra-${t.id_torneo_digital}`,
    name,
    source,
    circuit: source.includes('TPRA') ? 'TPRA' : source.includes('SQUADRE') ? 'SQUADRE' : 'FITP',
    statusCode: st.code,
    statusLabel: st.label,
    startDate: String(t.data_inizio || ''),
    endDate: String(t.data_fine || ''),
    startIso: parseDmyToIso(t.data_inizio),
    endIso: parseDmyToIso(t.data_fine),
    city: String(t.citta || '').trim(),
    province: String(t.provincia || '').trim(),
    provinceCode: String(t.sigla_provincia || '').trim().toUpperCase(),
    club: String(t.tennisclub || '').trim(),
    onlineRegistration: Boolean(t.iscrizione_online),
    gender: String(t.tipo_torneo || '').replace(/;/g, ' / ').trim(),
    rankCodes,
    rankRange: formatFitpRankRange(t.cat_class),
    ageCodes,
    isYouthOnly: isYouthByAge || isYouthByName,
    url: buildPucTournamentUrl(t),
  };
}

async function fetchFitpTournamentsImSv({ forceRefresh = false } = {}) {
  if (!forceRefresh && fitpTournamentsCache.data && Date.now() - fitpTournamentsCache.ts < FITP_CACHE_TTL_MS) {
    return fitpTournamentsCache.data;
  }
  const makePayload = (provId) => ({
    guid: '',
    profilazione: '',
    freetext: null,
    id_regione: FITP_REGION_LIGURIA,
    id_provincia: provId,
    id_stato: null,
    id_disciplina: FITP_DISCIPLINE_TENNIS,
    sesso: null,
    data_inizio: null,
    data_fine: null,
    tipo_competizione: null,
    categoria_eta: null,
    id_classifica: null,
    classifica: null,
    massimale_montepremi: null,
    iscrizioneStranieriNonTesseratiFitAbilitata: null,
    id_area_regionale: null,
    ambito: null,
    rowstoskip: 0,
    fetchrows: 40,
    sortcolumn: 'data_inizio',
    sortorder: 'asc',
  });

  const [imRes, svRes] = await Promise.all([
    fitpPost('/api/v3/tornei/puc/list', makePayload(FITP_PROV_IMPERIA)).catch(() => ({ competizioni: [] })),
    fitpPost('/api/v3/tornei/puc/list', makePayload(FITP_PROV_SAVONA)).catch(() => ({ competizioni: [] })),
  ]);

  const raw = [
    ...(Array.isArray(imRes.competizioni) ? imRes.competizioni : []),
    ...(Array.isArray(svRes.competizioni) ? svRes.competizioni : []),
  ];

  const seen = new Set();
  const list = raw
    .filter((t) => t.id_statoPUC !== 1) // exclude already concluded tournaments
    .map(normalizeFitpTournament)
    .filter((t) => {
      if (seen.has(t.uid)) return false;
      seen.add(t.uid);
      return true;
    })
    .sort((a, b) => a.startIso.localeCompare(b.startIso) || a.provinceCode.localeCompare(b.provinceCode));

  fitpTournamentsCache = { ts: Date.now(), data: list };
  return list;
}

// Force IPv4 DNS resolution (prevents IPv6 timeouts on dual-stack hosts)
const ipv4Agent = new https.Agent({
  keepAlive: true,
  maxSockets: 10,
  family: 4,
  autoSelectFamily: false,
});

// In-memory session store: token -> { username, password, phpSession, profile, members }
const sessions = new Map();

function httpsRequest(method, reqPath, { headers = {}, body = null, cookie = '' } = {}) {
  return new Promise((resolve, reject) => {
    const reqHeaders = {
      'User-Agent': 'Mozilla/5.0 (Mobile; CTImperiaMobile/2.0)',
      ...headers,
    };
    if (cookie) reqHeaders.Cookie = cookie;
    if (body) reqHeaders['Content-Length'] = Buffer.byteLength(body);

    const req = https.request(
      {
        hostname: BASE_HOST,
        port: 443,
        path: reqPath,
        method,
        headers: reqHeaders,
        agent: ipv4Agent,
        family: 4,
        timeout: 18000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const setCookies = res.headers['set-cookie'] || [];
          const phpCookie = setCookies
            .map((c) => c.split(';')[0])
            .find((c) => c.startsWith('PHPSESSID='));
          resolve({
            status: res.statusCode,
            headers: res.headers,
            cookie: phpCookie || cookie,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Upstream request timeout')));
    if (body) req.write(body);
    req.end();
  });
}

async function loginToPortal(username, password) {
  const form = new URLSearchParams({
    login: username,
    password: password,
    accesso_soci_submit: 'Accedi',
  }).toString();

  const res = await httpsRequest('POST', '/prenota/serverside/login.php', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });

  const cookie = res.cookie;
  const location = res.headers.location || '';
  if (!cookie || !location.includes('prenota.php')) {
    return { ok: false, error: 'Credenziali non valide o sessione rifiutata dal portale.' };
  }

  const panel = await httpsRequest('GET', '/gestione/prenota.php', { cookie });
  const profile = parseProfile(panel.body, username);
  if (!profile.authenticated) {
    return { ok: false, error: 'Autenticazione non completata su ctimperia.it.' };
  }

  return { ok: true, cookie, profile, initialHtml: panel.body };
}

function parseProfile(html, username) {
  const mUser = html.match(/Utente:\s*([^<\-]+)/i);
  const mCred = html.match(/Crediti disponibili:\s*&euro;\s*([0-9.,]+)/i);
  const mAtt = html.match(/Prenotazioni attive:\s*(\d+)/i);
  const mDate = html.match(/Utente:[^<]+-\s*[A-Za-z]+,\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  const authenticated = Boolean(mUser && html.includes('colonnacampo'));
  return {
    authenticated,
    username,
    name: mUser ? mUser[1].trim() : username,
    credits: mCred ? parseFloat(mCred[1].replace(',', '.')) : 0,
    activeBookings: mAtt ? parseInt(mAtt[1], 10) : 0,
    serverDate: mDate ? `${mDate[3]}-${mDate[2]}-${mDate[1]}` : new Date().toISOString().slice(0, 10),
  };
}

function stripTags(str) {
  return str.replace(/<[^>]+>/g, '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function estimateLightStart(month) {
  if ([1, 2, 10, 11, 12].includes(month)) return 17;
  if ([3, 4, 9].includes(month)) return 19;
  return 20;
}

function parseDayHtml(html, isoDate) {
  const cols = html.split('<div class="colonnacampo">').slice(1);
  const courts = [];
  const clubStats = { booked: 0, free: 0, scuola: 0, total: 0 };

  cols.forEach((col, idx) => {
    const mName = col.match(/<div class="nomecampo">(.*?)<\/div>/);
    if (!mName) return;
    const courtName = stripTags(mName[1]);
    const slots = [];
    const slotRegex =
      /<div onClick="([^"]+)" class="([^"]+)"[^>]*>\s*<p><strong>(.*?)<\/strong><\/p>\s*<p class="nomepersona">([\s\S]*?)<\/p>/g;
    let m;
    while ((m = slotRegex.exec(col)) !== null) {
      const [, onclick, , hourStr, personRaw] = m;
      const hm = hourStr.match(/H\.\s*(\d+)\.(\d+)/);
      const hour = hm ? parseInt(hm[1], 10) : 0;
      const minute = hm ? hm[2] : '00';
      const person = stripTags(personRaw);
      const onclickL = onclick.toLowerCase();
      const isFree = person.toLowerCase() === 'libero';
      const isScuola = person.toLowerCase().includes('scuola tennis') || onclickL.includes('nonprenotabile');

      let status = 'occupied';
      if (onclickL.includes('prenota(')) {
        status = 'free';
        clubStats.free++;
      } else if (onclickL.includes('avvdata(') && isFree) {
        status = 'past_free';
      } else if (isScuola) {
        status = 'school';
        clubStats.scuola++;
      } else {
        status = 'occupied';
        clubStats.booked++;
      }
      clubStats.total++;

      const cidMatch = onclick.match(/(?:Prenota|Annulla)\((\d+),/);
      const campoId = cidMatch ? parseInt(cidMatch[1], 10) : idx + 1;
      const players = isFree || isScuola ? [] : person.split(',').map((p) => p.trim()).filter(Boolean);

      slots.push({
        hour,
        time: `${String(hour).padStart(2, '0')}:${minute}`,
        status,
        players,
        rawText: person,
        cancellable: onclickL.includes('annulla('),
        campoId,
      });
    }

    courts.push({
      id: idx + 1,
      name: courtName,
      surface: courtName.toLowerCase().includes('strescino') ? 'Erba sintetica' : 'Terra battuta',
      slots,
    });
  });

  return { date: isoDate, courts, clubStats };
}

// Decorate a parsed day for a specific viewer (marking their own bookings)
function decorateCourtsForUser(courts, userFullName) {
  const userLower = (userFullName || '').toLowerCase().trim();
  return courts.map((c) => ({
    ...c,
    slots: c.slots.map((s) => {
      const isMine = s.cancellable || (userLower && s.players.some((p) => p.toLowerCase() === userLower));
      return {
        ...s,
        status: isMine ? 'mine' : s.status,
      };
    }),
  }));
}

// Extract bookings for a target player (or '__ALL__' for all club bookings) from a cached day object
function extractBookingsFromDay(dayObj, targetPlayer) {
  const isoDate = dayObj.date;
  const ds = isoDate.replace(/-/g, '');
  const month = parseInt(ds.slice(4, 6), 10);
  const lightStart = estimateLightStart(month);
  const targetLower = targetPlayer && targetPlayer !== '__ALL__' ? targetPlayer.toLowerCase().trim() : '';
  const results = [];

  for (const c of dayObj.courts || []) {
    for (const s of c.slots || []) {
      if (!s.players || !s.players.length) continue;
      if (s.status === 'free' || s.status === 'school' || s.status === 'past_free') continue;
      const matches = !targetLower || s.players.some((p) => p.toLowerCase() === targetLower);
      if (!matches) continue;

      const gameType = s.players.length >= 3 ? 'doppio' : 'singolo';
      const partners = targetLower
        ? s.players.filter((p) => p.toLowerCase() !== targetLower)
        : s.players.slice(1);
      const hasLights = s.hour >= lightStart;
      const baseCost = gameType === 'doppio' ? 5.0 : 7.0;
      const lightsShare = hasLights ? (gameType === 'doppio' ? 1.0 : 2.0) : 0.0;

      results.push({
        date: isoDate,
        ds,
        hour: s.hour,
        time: s.time,
        court: c.name,
        campoId: s.campoId || c.id,
        players: s.players,
        partners,
        gameType,
        lights: hasLights,
        baseCost,
        lightsShare,
        estimatedCost: Math.round((baseCost + lightsShare) * 100) / 100,
        cancellable: Boolean(s.cancellable),
        isBooker: Boolean(targetLower && s.players[0] && s.players[0].toLowerCase() === targetLower),
      });
    }
  }
  return results;
}

function getSharedCacheFile(isoDate) {
  return path.join(CACHE_DIR, `day_${isoDate}.json`);
}

function enumerateMonthRange(fromYm, toYm) {
  const [fy, fm] = fromYm.split('-').map(Number);
  const [ty, tm] = toYm.split('-').map(Number);
  const start = new Date(Date.UTC(fy, fm - 1, 1));
  const end = new Date(Date.UTC(ty, tm, 0));
  const dates = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

async function fetchDayWithCache(session, isoDate, { forceRefresh = false, workerCookie = null } = {}) {
  const today = session.todayDate || new Date().toISOString().slice(0, 10);
  const isPast = isoDate < today;
  const cacheFile = getSharedCacheFile(isoDate);

  if (!forceRefresh && isPast && fs.existsSync(cacheFile)) {
    try {
      return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch (_) {}
  }

  const ds = isoDate.replace(/-/g, '');
  const res = await httpsRequest('GET', `/gestione/prenota.php?start=${ds}`, {
    cookie: workerCookie || session.phpSession,
  });
  const parsed = parseDayHtml(res.body, isoDate);
  const profile = parseProfile(res.body, session.username);
  if (profile.authenticated) {
    // IMPORTANT: prenota.php?start=YYYYMMDD echoes the requested date, NOT today.
    // Never overwrite session.todayDate / serverDate!
    session.profile = {
      ...profile,
      serverDate: session.todayDate,
    };
  }

  if (isPast) {
    try {
      fs.writeFileSync(cacheFile, JSON.stringify(parsed));
    } catch (_) {}
  }
  return parsed;
}

async function handleApi(req, res, parsedUrl) {
  const sendJson = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };

  const readBody = () =>
    new Promise((resolve) => {
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {});
        } catch {
          resolve({});
        }
      });
    });

  if (req.method === 'POST' && parsedUrl.pathname === '/api/login') {
    const { username, password } = await readBody();
    if (!username || !password) return sendJson(400, { ok: false, error: 'Inserisci username e password.' });
    try {
      const login = await loginToPortal(username, password);
      if (!login.ok) return sendJson(401, login);
      const token = crypto.randomBytes(24).toString('hex');
      const session = {
        token,
        username,
        password,
        phpSession: login.cookie,
        todayDate: login.profile.serverDate,
        profile: login.profile,
        members: null,
      };
      sessions.set(token, session);
      const todayDay = parseDayHtml(login.initialHtml, login.profile.serverDate);
      return sendJson(200, {
        ok: true,
        token,
        updatedAt: new Date().toISOString(),
        profile: login.profile,
        todaySchedule: decorateCourtsForUser(todayDay.courts, login.profile.name),
        scores: readUserScores(username),
        persistentStorage: IS_PERSISTENT_VOLUME,
      });
    } catch (err) {
      return sendJson(502, { ok: false, error: `Errore connessione a ctimperia.it: ${err.message}` });
    }
  }

  const token = req.headers['x-session-token'];
  const session = token && sessions.get(token);
  if (!session) {
    return sendJson(401, { ok: false, error: 'Sessione scaduta. Effettua nuovamente il login.' });
  }

  if (req.method === 'POST' && parsedUrl.pathname === '/api/logout') {
    try {
      await httpsRequest('GET', '/gestione/serverside/logout.php', { cookie: session.phpSession });
    } catch (_) {}
    sessions.delete(token);
    return sendJson(200, { ok: true });
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/api/schedule') {
    const isoDate = parsedUrl.searchParams.get('date') || session.profile.serverDate;
    try {
      const day = await fetchDayWithCache(session, isoDate, { forceRefresh: true });
      return sendJson(200, {
        ok: true,
        date: isoDate,
        updatedAt: new Date().toISOString(),
        profile: session.profile,
        courts: decorateCourtsForUser(day.courts, session.profile.name),
        userBookings: extractBookingsFromDay(day, session.profile.name),
      });
    } catch (err) {
      return sendJson(502, { ok: false, error: err.message });
    }
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/api/members') {
    if (session.members) return sendJson(200, { ok: true, members: session.members });
    try {
      const ds = session.profile.serverDate.replace(/-/g, '');
      const r = await httpsRequest('GET', `/gestione/prenota_scegli.php?data=${ds}21&campo=1`, {
        cookie: session.phpSession,
      });
      const mSel = r.body.match(/<select name="giocatore2"[^>]*>([\s\S]*?)<\/select>/);
      const members = [];
      if (mSel) {
        const optRe = /<option[^>]*value=["']([^"']*)["'][^>]*>([\s\S]*?)<\/option>/g;
        let m;
        while ((m = optRe.exec(mSel[1])) !== null) {
          if (m[1].trim()) members.push({ id: m[1].trim(), label: stripTags(m[2]) });
        }
      }
      session.members = members;
      return sendJson(200, { ok: true, members });
    } catch (err) {
      return sendJson(502, { ok: false, error: err.message });
    }
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/api/slot-info') {
    const date = (parsedUrl.searchParams.get('date') || '').replace(/-/g, '');
    const hour = String(parsedUrl.searchParams.get('hour') || '').padStart(2, '0');
    const campo = parsedUrl.searchParams.get('campo') || '1';
    try {
      const r = await httpsRequest(
        'GET',
        `/gestione/prenota_scegli.php?data=${date}${hour}&campo=${campo}`,
        { cookie: session.phpSession }
      );
      const mLight = r.body.match(/Supplemento[^:]*:\s*<span[^>]*>&euro;\s*([0-9.,]+)<\/span>/i);
      const mCampoVal = r.body.match(/<input[^>]*value="(\d+)"[^>]*name="campo"/i);
      return sendJson(200, {
        ok: true,
        lightsFee: mLight ? parseFloat(mLight[1].replace(',', '.')) : 0,
        campoSubmitValue: mCampoVal ? mCampoVal[1] : String(Math.max(0, parseInt(campo, 10) - 1)),
      });
    } catch (err) {
      return sendJson(502, { ok: false, error: err.message });
    }
  }

  if (req.method === 'POST' && parsedUrl.pathname === '/api/book') {
    const { date, hour, campoId, gameType, players = [], twoHours = false } = await readBody();
    if (!date || !hour || !campoId || !players.length) {
      return sendJson(400, { ok: false, error: 'Parametri prenotazione incompleti.' });
    }
    try {
      const ds = `${date.replace(/-/g, '')}${String(hour).padStart(2, '0')}`;
      const prep = await httpsRequest(
        'GET',
        `/gestione/prenota_scegli.php?data=${ds}&campo=${campoId}&tipogioco=${encodeURIComponent(gameType || 'singolo')}`,
        { cookie: session.phpSession }
      );
      const mCampoVal = prep.body.match(/<input[^>]*value="(\d+)"[^>]*name="campo"/i);
      const campoSubmit = mCampoVal ? mCampoVal[1] : String(Math.max(0, Number(campoId) - 1));

      const params = new URLSearchParams({
        campo: campoSubmit,
        data: ds,
        tipogioco: gameType || 'singolo',
        giocatore2: String(players[0] || ''),
      });
      if (gameType === 'doppio') {
        params.set('giocatore3', String(players[1] || ''));
        params.set('giocatore4', String(players[2] || ''));
        params.set('prenota_ora_dopo', twoHours ? '1' : '0');
      }

      const bookRes = await httpsRequest('POST', '/gestione/serverside/prenota.php', {
        cookie: session.phpSession,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });

      const refreshed = await fetchDayWithCache(session, date, { forceRefresh: true });
      return sendJson(200, {
        ok: bookRes.status === 302 || bookRes.status === 200,
        status: bookRes.status,
        updatedAt: new Date().toISOString(),
        profile: session.profile,
        courts: decorateCourtsForUser(refreshed.courts, session.profile.name),
      });
    } catch (err) {
      return sendJson(502, { ok: false, error: err.message });
    }
  }

  if (req.method === 'POST' && parsedUrl.pathname === '/api/cancel') {
    const { date, hour, campoId } = await readBody();
    if (!date || !hour || !campoId) {
      return sendJson(400, { ok: false, error: 'Parametri annullamento mancanti.' });
    }
    try {
      const ds = `${date.replace(/-/g, '')}${String(hour).padStart(2, '0')}`;
      await httpsRequest(
        'GET',
        `/gestione/serverside/prenota_annulla.php?data=${ds}&campo=${campoId}`,
        { cookie: session.phpSession }
      );
      const refreshed = await fetchDayWithCache(session, date, { forceRefresh: true });
      return sendJson(200, {
        ok: true,
        updatedAt: new Date().toISOString(),
        profile: session.profile,
        courts: decorateCourtsForUser(refreshed.courts, session.profile.name),
      });
    } catch (err) {
      return sendJson(502, { ok: false, error: err.message });
    }
  }

  // Multi-month & multi-member report endpoint (supports 2025-01 -> 2027-01 and any socio!)
  if (req.method === 'GET' && parsedUrl.pathname === '/api/reports') {
    const today = session.todayDate || new Date().toISOString().slice(0, 10);
    const serverYm = today.slice(0, 7);
    const fromYm = parsedUrl.searchParams.get('from') || '2025-01';
    const toYm = parsedUrl.searchParams.get('to') || '2027-01';
    const selectedPlayer = parsedUrl.searchParams.get('player') || session.profile.name;
    const dates = enumerateMonthRange(fromYm, toYm);
    if (dates.length > 1100) {
      return sendJson(400, { ok: false, error: 'Intervallo massimo consentito: 36 mesi.' });
    }

    try {
      const uncached = dates.filter((d) => !(d < today && fs.existsSync(getSharedCacheFile(d))));
      const workerCookies = [session.phpSession];
      if (uncached.length > 12) {
        const extras = await Promise.all(
          [1, 2, 3, 4, 5].map(() => loginToPortal(session.username, session.password).catch(() => null))
        );
        extras.forEach((ex) => {
          if (ex && ex.ok && ex.cookie) workerCookies.push(ex.cookie);
        });
      }

      const bookings = [];
      const monthlyClub = {};
      const playerCounts = new Map();
      const chunks = workerCookies.map(() => []);
      dates.forEach((d, i) => chunks[i % workerCookies.length].push(d));

      await Promise.all(
        chunks.map(async (chunk, wIdx) => {
          const wCookie = workerCookies[wIdx];
          for (const isoDate of chunk) {
            const day = await fetchDayWithCache(session, isoDate, { workerCookie: wCookie });
            bookings.push(...extractBookingsFromDay(day, selectedPlayer));

            const ym = isoDate.slice(0, 7);
            if (!monthlyClub[ym]) monthlyClub[ym] = { booked: 0, free: 0, scuola: 0, total: 0, days: 0 };
            monthlyClub[ym].booked += day.clubStats.booked;
            monthlyClub[ym].free += day.clubStats.free;
            monthlyClub[ym].scuola += day.clubStats.scuola;
            monthlyClub[ym].total += day.clubStats.total;
            monthlyClub[ym].days += 1;

            const NON_PLAYER_RE = /inagib|manutenz|torneo|scuola|campionat|riservat|chius|pioggi|calcett|gara|corso|open|sociale|serie|next\s*gen|nex\s*gen|fit|stage|radun|festa|circol|trofeo|coppa|master|under|over|squadr|amichev|allenament|lezion|prova|test|pulizi|lavori|irrig|neve|vento|ghiacc|allert|meteo|evento|manifest|camp\s|estiv|invern|primav|autunn|\(|\)|\//i;
            for (const c of day.courts || []) {
              for (const s of c.slots || []) {
                if (!s.players || !s.players.length || s.status === 'school') continue;
                for (const p of s.players) {
                  const pn = (p || '').trim();
                  if (!pn || pn.length < 4 || NON_PLAYER_RE.test(pn) || /\d/.test(pn)) continue;
                  playerCounts.set(pn, (playerCounts.get(pn) || 0) + 1);
                }
              }
            }
          }
        })
      );

      bookings.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      const playersDirectory = Array.from(playerCounts.entries())
        .map(([name, hours]) => ({ name, hours }))
        .sort((a, b) => b.hours - a.hours);

      return sendJson(200, {
        ok: true,
        updatedAt: new Date().toISOString(),
        range: { from: fromYm, to: toYm, currentMonth: serverYm },
        selectedPlayer,
        profile: session.profile,
        bookings,
        monthlyClub,
        playersDirectory,
      });
    } catch (err) {
      return sendJson(502, { ok: false, error: err.message });
    }
  }

  // Personal match scores & notes (scoped to authenticated session.username)
  if (req.method === 'GET' && parsedUrl.pathname === '/api/scores') {
    return sendJson(200, {
      ok: true,
      scores: readUserScores(session.username),
      persistentStorage: IS_PERSISTENT_VOLUME,
    });
  }

  if ((req.method === 'PUT' || req.method === 'POST') && parsedUrl.pathname === '/api/scores') {
    const body = await readBody();
    const key = String(body.key || '').trim();
    if (!MATCH_KEY_RE.test(key)) {
      return sendJson(400, { ok: false, error: 'Chiave partita non valida.' });
    }
    const score = String(body.score || '').trim().slice(0, 60);
    const notes = String(body.notes || '').trim().slice(0, 500);
    const outcome = String(body.outcome || '').trim();
    if (!VALID_OUTCOMES.has(outcome)) {
      return sendJson(400, { ok: false, error: 'Esito partita non valido.' });
    }
    try {
      const scores = readUserScores(session.username);
      if (!score && !notes && !outcome) {
        delete scores[key];
      } else {
        scores[key] = {
          score,
          outcome,
          notes,
          updatedAt: new Date().toISOString(),
        };
      }
      writeUserScores(session.username, scores);
      return sendJson(200, {
        ok: true,
        key,
        entry: scores[key] || null,
        scores,
        persistentStorage: IS_PERSISTENT_VOLUME,
      });
    } catch (err) {
      return sendJson(500, { ok: false, error: `Errore salvataggio punteggio: ${err.message}` });
    }
  }

  if (req.method === 'DELETE' && parsedUrl.pathname === '/api/scores') {
    const key = String(parsedUrl.searchParams.get('key') || '').trim();
    if (!MATCH_KEY_RE.test(key)) {
      return sendJson(400, { ok: false, error: 'Chiave partita non valida.' });
    }
    try {
      const scores = readUserScores(session.username);
      delete scores[key];
      writeUserScores(session.username, scores);
      return sendJson(200, {
        ok: true,
        key,
        scores,
        persistentStorage: IS_PERSISTENT_VOLUME,
      });
    } catch (err) {
      return sendJson(500, { ok: false, error: `Errore rimozione punteggio: ${err.message}` });
    }
  }

  if (req.method === 'POST' && parsedUrl.pathname === '/api/scores/sync') {
    const body = await readBody();
    const incoming = body && typeof body.scores === 'object' && !Array.isArray(body.scores) ? body.scores : {};
    try {
      const scores = readUserScores(session.username);
      let restoredCount = 0;
      for (const [key, item] of Object.entries(incoming)) {
        if (!MATCH_KEY_RE.test(key) || !item || typeof item !== 'object') continue;
        const score = String(item.score || '').trim().slice(0, 60);
        const notes = String(item.notes || '').trim().slice(0, 500);
        const outcome = String(item.outcome || '').trim();
        if (!VALID_OUTCOMES.has(outcome)) continue;
        if (!score && !notes && !outcome) continue;
        const incTs = String(item.updatedAt || '');
        const cur = scores[key];
        if (!cur || (incTs && (!cur.updatedAt || incTs > cur.updatedAt))) {
          scores[key] = {
            score,
            outcome,
            notes,
            updatedAt: incTs || new Date().toISOString(),
          };
          restoredCount += 1;
        }
      }
      if (restoredCount > 0) {
        writeUserScores(session.username, scores);
      }
      return sendJson(200, {
        ok: true,
        scores,
        restoredCount,
        persistentStorage: IS_PERSISTENT_VOLUME,
      });
    } catch (err) {
      return sendJson(500, { ok: false, error: `Errore sincronizzazione punteggi: ${err.message}` });
    }
  }

  // FITP Ranking & Imperia/Savona Tournaments
  if (req.method === 'GET' && parsedUrl.pathname === '/api/fitp/profile') {
    const forceRefresh = parsedUrl.searchParams.get('refresh') === '1';
    try {
      const [playerInfo, tournaments] = await Promise.all([
        resolveFitpPlayerForSession(session, { forceRefresh }).catch(() => ({
          player: null,
          candidates: [],
          isCustomLinked: false,
        })),
        fetchFitpTournamentsImSv({ forceRefresh }).catch(() => []),
      ]);
      return sendJson(200, {
        ok: true,
        player: playerInfo.player,
        candidates: playerInfo.candidates,
        isCustomLinked: playerInfo.isCustomLinked,
        tournaments,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      return sendJson(502, { ok: false, error: `Errore FITP: ${err.message}` });
    }
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/api/fitp/search') {
    const q = String(parsedUrl.searchParams.get('q') || '').trim();
    const onlyLiguria = parsedUrl.searchParams.get('liguria') !== '0';
    if (q.length < 2) {
      return sendJson(400, { ok: false, error: 'Inserisci almeno 2 caratteri per cercare su FITP.' });
    }
    try {
      let players = await queryFitpPlayers(q, {
        regionId: onlyLiguria ? FITP_REGION_LIGURIA : null,
        limit: 20,
      });
      if (!players.length && onlyLiguria) {
        players = await queryFitpPlayers(q, { regionId: null, limit: 20 });
      }
      return sendJson(200, { ok: true, players });
    } catch (err) {
      return sendJson(502, { ok: false, error: `Errore ricerca FITP: ${err.message}` });
    }
  }

  if (req.method === 'PUT' && parsedUrl.pathname === '/api/fitp/player') {
    const body = await readBody();
    const id = String(body.id || '').trim();
    const query = String(body.query || body.fullName || '').trim().slice(0, 80);
    if (!id || !query) {
      return sendJson(400, { ok: false, error: 'Dati giocatore FITP incompleti.' });
    }
    try {
      writeUserFitpBinding(session.username, { id, query, savedAt: new Date().toISOString() });
      for (const k of fitpPlayerCache.keys()) {
        if (k.startsWith(`${session.username}|`)) fitpPlayerCache.delete(k);
      }
      const playerInfo = await resolveFitpPlayerForSession(session, { forceRefresh: true });
      return sendJson(200, {
        ok: true,
        player: playerInfo.player,
        candidates: playerInfo.candidates,
        isCustomLinked: playerInfo.isCustomLinked,
      });
    } catch (err) {
      return sendJson(500, { ok: false, error: `Errore salvataggio scheda FITP: ${err.message}` });
    }
  }

  if (req.method === 'DELETE' && parsedUrl.pathname === '/api/fitp/player') {
    try {
      writeUserFitpBinding(session.username, null);
      for (const k of fitpPlayerCache.keys()) {
        if (k.startsWith(`${session.username}|`)) fitpPlayerCache.delete(k);
      }
      const playerInfo = await resolveFitpPlayerForSession(session, { forceRefresh: true });
      return sendJson(200, {
        ok: true,
        player: playerInfo.player,
        candidates: playerInfo.candidates,
        isCustomLinked: playerInfo.isCustomLinked,
      });
    } catch (err) {
      return sendJson(500, { ok: false, error: `Errore reset scheda FITP: ${err.message}` });
    }
  }

  return sendJson(404, { ok: false, error: 'Endpoint non trovato.' });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

let weatherCache = { ts: 0, data: null };

function fetchImperiaWeather() {
  const now = Date.now();
  if (weatherCache.data && now - weatherCache.ts < 20 * 60 * 1000) {
    return Promise.resolve(weatherCache.data);
  }
  const q =
    '/v1/forecast?latitude=43.8778&longitude=8.0195' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max' +
    '&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m' +
    '&timezone=Europe%2FRome&forecast_days=14';
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: 'api.open-meteo.com',
        port: 443,
        path: q,
        method: 'GET',
        headers: { 'User-Agent': 'CTImperiaMobile/2.1' },
        agent: ipv4Agent,
        family: 4,
        timeout: 10000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const raw = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const daily = {};
            const dTimes = (raw.daily && raw.daily.time) || [];
            dTimes.forEach((iso, i) => {
              daily[iso] = {
                code: raw.daily.weather_code[i],
                tMax: Math.round(raw.daily.temperature_2m_max[i]),
                tMin: Math.round(raw.daily.temperature_2m_min[i]),
                rainProb: raw.daily.precipitation_probability_max[i] ?? 0,
                windMax: Math.round(raw.daily.wind_speed_10m_max[i] ?? 0),
              };
            });
            const hourly = {};
            const hTimes = (raw.hourly && raw.hourly.time) || [];
            hTimes.forEach((ts, i) => {
              const iso = ts.slice(0, 10);
              const hr = parseInt(ts.slice(11, 13), 10);
              if (hr < 7 || hr > 23) return;
              if (!hourly[iso]) hourly[iso] = {};
              hourly[iso][hr] = {
                temp: Math.round(raw.hourly.temperature_2m[i]),
                rainProb: raw.hourly.precipitation_probability[i] ?? 0,
                code: raw.hourly.weather_code[i],
                wind: Math.round(raw.hourly.wind_speed_10m[i] ?? 0),
              };
            });
            const out = {
              ok: true,
              location: 'Imperia · Porto Turistico',
              fetchedAt: new Date().toISOString(),
              daily,
              hourly,
            };
            weatherCache = { ts: Date.now(), data: out };
            resolve(out);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Weather timeout')));
    req.end();
  });
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  if (parsedUrl.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      ok: true,
      service: 'ct-imperia-mobile',
      persistentStorage: IS_PERSISTENT_VOLUME,
      volumeEnv: Boolean(process.env.RAILWAY_VOLUME_MOUNT_PATH),
    }));
    return;
  }
  if (req.method === 'GET' && parsedUrl.pathname === '/api/weather') {
    try {
      const data = await fetchImperiaWeather();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }
  if (parsedUrl.pathname.startsWith('/api/')) {
    return handleApi(req, res, parsedUrl);
  }

  const publicDir = path.join(__dirname, 'public');
  let filePath = path.join(publicDir, parsedUrl.pathname === '/' ? 'index.html' : parsedUrl.pathname);
  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(publicDir, 'index.html');
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`CT Imperia Mobile server in ascolto su http://localhost:${PORT} (data: ${DATA_DIR})`);
});
