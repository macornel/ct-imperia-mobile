/* CT Imperia Mobile — Frontend Application (v2: 2025-2027, Multi-Socio Reports & Profile Switch) */
(() => {
  const MONTHS_IT = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
  const MONTHS_SHORT = ['Gen','Feb','Mar','Apr','Mag','Giu','Lug','Ago','Set','Ott','Nov','Dic'];
  const DAYS_SHORT = ['Dom','Lun','Mar','Mer','Gio','Ven','Sab'];
  const DAYS_MON = [
    { idx: 1, label: 'Lun' }, { idx: 2, label: 'Mar' }, { idx: 3, label: 'Mer' },
    { idx: 4, label: 'Gio' }, { idx: 5, label: 'Ven' }, { idx: 6, label: 'Sab' }, { idx: 0, label: 'Dom' }
  ];

  const state = {
    token: sessionStorage.getItem('ct_token') || '',
    profile: null,
    tab: 'book',
    selectedDate: '',
    schedule: [],
    loadingSchedule: false,
    viewMode: 'cards',
    filterOnlyFree: false,
    filterSurface: 'all',
    filterBand: 'all',
    members: [],
    reportsLoaded: false,
    loadingReports: false,
    reportRange: { from: '2025-01', to: '2027-01' },
    reportPlayer: '', // defaults to logged-in profile.name
    reportPeriod: '2026', // 'all' | '2025' | '2026' | 'past' | 'future' | 'YYYY-MM'
    reportChartYear: 'all', // 'all' | '2025' | '2026'
    reportPlayerSearch: '',
    playersDirectory: [],
    bookings: [], // for reportPlayer
    myBookings: [], // for logged-in user
    monthlyClub: {},
    mineFilter: 'upcoming',
    mineSearch: '',
    mineYearFilter: 'all',
    weather: null,
    weatherLoading: false,
    scores: {},
    persistentStorage: false,
    fitpLoaded: false,
    fitpLoading: false,
    fitpError: '',
    fitpPlayer: null,
    fitpCandidates: [],
    fitpCustomLinked: false,
    fitpTournaments: [],
    fitpProvFilter: 'all', // 'all' | 'IM' | 'SV'
    fitpCircuitFilter: 'all', // 'all' | 'FITP' | 'TPRA'
    fitpOnlyRelevant: true,
  };

  const $ = (id) => document.getElementById(id);

  function weatherMeta(code) {
    const c = Number(code);
    if (c === 0) return { icon: '☀️', label: 'Sereno', rainy: false };
    if (c === 1) return { icon: '🌤️', label: 'Preval. sereno', rainy: false };
    if (c === 2) return { icon: '⛅', label: 'Poco nuvoloso', rainy: false };
    if (c === 3) return { icon: '☁️', label: 'Nuvoloso', rainy: false };
    if (c === 45 || c === 48) return { icon: '🌫️', label: 'Foschia', rainy: false };
    if ([51, 53, 55, 56, 57].includes(c)) return { icon: '🌦️', label: 'Pioviggine', rainy: true };
    if ([61, 63, 65, 66, 67].includes(c)) return { icon: '🌧️', label: 'Pioggia', rainy: true };
    if ([71, 73, 75, 77, 85, 86].includes(c)) return { icon: '🌨️', label: 'Neve', rainy: true };
    if ([80, 81, 82].includes(c)) return { icon: '🌦️', label: 'Rovesci', rainy: true };
    if ([95, 96, 99].includes(c)) return { icon: '⛈️', label: 'Temporale', rainy: true };
    return { icon: '🌤️', label: 'Variabile', rainy: false };
  }

  async function loadWeather() {
    if (state.weatherLoading) return;
    state.weatherLoading = true;
    try {
      const res = await fetch('/api/weather');
      const data = await res.json();
      if (data && data.ok) {
        state.weather = data;
        if (state.tab === 'book' && state.profile) render();
      }
    } catch (_) {
      // Silent graceful degradation if weather API unavailable
    } finally {
      state.weatherLoading = false;
    }
  }

  function buildWhatsAppUrl(b) {
    const dt = parseIsoDate(b.date);
    const dateFmt = `${DAYS_SHORT[dt.getDay()]} ${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
    const playersStr = (b.players || []).join(', ');
    const lines = [
      `🎾 *Prenotazione CT Imperia*`,
      `📅 ${dateFmt} · ore ${b.time}`,
      `🏟️ Campo: ${b.court} (${b.gameType === 'doppio' ? 'Doppio' : 'Singolo'})`,
      playersStr ? `👥 Giocatori: ${playersStr}` : '',
      b.lights ? `💡 Con supplemento luci` : '',
      `📍 Circolo Tennis Imperia · Via San Lazzaro 70`,
    ].filter(Boolean);
    return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  const WA_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>`;

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function fmtEuro(n) {
    return '€ ' + Number(n || 0).toFixed(2).replace('.', ',');
  }

  function parseIsoDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(iso, delta) {
    const dt = parseIsoDate(iso);
    dt.setDate(dt.getDate() + delta);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function ymLabel(ym, short = false) {
    const [y, m] = ym.split('-').map(Number);
    return `${(short ? MONTHS_SHORT : MONTHS_IT)[m - 1]} ${short ? "'" + String(y).slice(2) : y}`;
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function getSavedAccounts() {
    try { return JSON.parse(localStorage.getItem('ct_recent_users') || '[]'); } catch { return []; }
  }
  function saveRecentAccount(username, name) {
    const list = getSavedAccounts().filter((u) => u.username !== username);
    list.unshift({ username, name });
    localStorage.setItem('ct_recent_users', JSON.stringify(list.slice(0, 6)));
  }

  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.token) headers['X-Session-Token'] = state.token;
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({ ok: false, error: 'Risposta non valida' }));
    if (res.status === 401 && path !== '/api/login') {
      logoutLocal();
      throw new Error('Sessione scaduta');
    }
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Errore HTTP ${res.status}`);
    }
    return data;
  }

  function logoutLocal() {
    state.token = '';
    state.profile = null;
    state.reportsLoaded = false;
    state.reportPlayer = '';
    state.bookings = [];
    state.myBookings = [];
    state.scores = {};
    state.persistentStorage = false;
    state.fitpLoaded = false;
    state.fitpLoading = false;
    state.fitpError = '';
    state.fitpPlayer = null;
    state.fitpCandidates = [];
    state.fitpCustomLinked = false;
    state.fitpTournaments = [];
    sessionStorage.removeItem('ct_token');
    $('appView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
    renderRecentAccountsOnLogin();
  }

  function renderRecentAccountsOnLogin() {
    const box = $('recentAccountsBox');
    if (!box) return;
    const list = getSavedAccounts();
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = `
      <div style="margin-top:16px; padding-top:14px; border-top:1px solid var(--border);">
        <div style="font-size:12px; font-weight:700; color:var(--ink-muted); margin-bottom:8px;">Accessi recenti</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${list.map((u) => `<button type="button" class="pill" data-fill-user="${escapeHtml(u.username)}" style="font-size:12px; padding:5px 10px;">${escapeHtml(u.name)} (${escapeHtml(u.username)})</button>`).join('')}
        </div>
      </div>`;
    box.querySelectorAll('[data-fill-user]').forEach((b) => {
      b.onclick = () => {
        $('usernameInput').value = b.dataset.fillUser;
        $('passwordInput').value = '';
        $('passwordInput').focus();
      };
    });
  }

  function formatUpdatedTime(isoOrDate) {
    const d = isoOrDate ? new Date(isoOrDate) : new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${dd}/${mm} · ${hh}:${mi}:${ss}`;
  }

  function markUpdated(ts) {
    state.lastUpdatedAt = ts || new Date().toISOString();
    const lbl = $('lastUpdatedLabel');
    if (lbl) lbl.textContent = `Ultimo aggiornamento: ${formatUpdatedTime(state.lastUpdatedAt)}`;
  }

  function setRefreshingUI(busy) {
    const btn = $('refreshNowBtn');
    const ico = $('refreshIcon');
    if (btn) btn.disabled = busy;
    if (ico) ico.classList.toggle('spin', busy);
  }

  function updateHeader() {
    if (!state.profile) return;
    $('creditAmount').textContent = fmtEuro(state.profile.credits);
    $('headerUserSub').textContent = `${state.profile.name} · ${state.profile.activeBookings} attive`;
    const titles = {
      book: 'Prenota Campo',
      mine: 'Le Mie Prenotazioni',
      reports: 'Report & Statistiche',
      profile: 'Profilo Socio',
    };
    $('pageTitle').textContent = titles[state.tab] || 'CT Imperia';
    if (state.lastUpdatedAt) {
      const lbl = $('lastUpdatedLabel');
      if (lbl) lbl.textContent = `Ultimo aggiornamento: ${formatUpdatedTime(state.lastUpdatedAt)}`;
    }
  }

  async function loadSchedule(isoDate) {
    state.selectedDate = isoDate;
    state.loadingSchedule = true;
    setRefreshingUI(true);
    render();
    try {
      const data = await api(`/api/schedule?date=${encodeURIComponent(isoDate)}`);
      state.schedule = data.courts || [];
      if (data.profile) state.profile = data.profile;
      markUpdated(data.updatedAt);
      updateHeader();
    } catch (e) {
      showToast(e.message);
    } finally {
      state.loadingSchedule = false;
      setRefreshingUI(false);
      render();
    }
  }

  async function ensureMembers() {
    if (state.members.length) return state.members;
    try {
      const data = await api('/api/members');
      state.members = data.members || [];
    } catch (_) {}
    return state.members;
  }

  function localScoresKey(username) {
    return `ct_scores_v1_${String(username || '').toLowerCase().trim()}`;
  }

  function readLocalScores(username) {
    if (!username) return {};
    try {
      const raw = JSON.parse(localStorage.getItem(localScoresKey(username)) || '{}');
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch (_) {
      return {};
    }
  }

  function writeLocalScores(username, scoresObj) {
    if (!username) return;
    try {
      localStorage.setItem(localScoresKey(username), JSON.stringify(scoresObj || {}));
    } catch (_) {}
  }

  async function syncScoresWithServer(serverScores) {
    const username = state.profile?.username;
    const srv = serverScores && typeof serverScores === 'object' ? serverScores : {};
    if (!username) {
      state.scores = srv;
      return;
    }
    const local = readLocalScores(username);
    const localEntries = Object.entries(local);
    let needsUpload = false;
    for (const [k, v] of localEntries) {
      const sv = srv[k];
      if (!sv || (v && v.updatedAt && (!sv.updatedAt || v.updatedAt > sv.updatedAt))) {
        needsUpload = true;
        break;
      }
    }
    if (needsUpload && state.token) {
      try {
        const res = await api('/api/scores/sync', {
          method: 'POST',
          body: JSON.stringify({ scores: local }),
        });
        state.scores = res.scores || srv;
        state.persistentStorage = Boolean(res.persistentStorage);
        writeLocalScores(username, state.scores);
        return;
      } catch (_) {
        // Fallback: keep merged copy locally so nothing is lost on screen
        state.scores = { ...local, ...srv };
        return;
      }
    }
    state.scores = srv;
    writeLocalScores(username, state.scores);
  }

  async function loadScores() {
    if (!state.token) return;
    try {
      const data = await api('/api/scores');
      state.persistentStorage = Boolean(data.persistentStorage);
      await syncScoresWithServer(data.scores || {});
    } catch (_) {}
  }

  async function loadReports(player = state.reportPlayer || state.profile?.name) {
    state.reportPlayer = player;
    state.loadingReports = true;
    setRefreshingUI(true);
    render();
    try {
      const url = `/api/reports?from=${encodeURIComponent(state.reportRange.from)}&to=${encodeURIComponent(state.reportRange.to)}&player=${encodeURIComponent(player)}`;
      const [data] = await Promise.all([api(url), loadScores()]);
      state.bookings = data.bookings || [];
      if (player === state.profile?.name) {
        state.myBookings = data.bookings || [];
      }
      state.monthlyClub = data.monthlyClub || {};
      if (data.playersDirectory) state.playersDirectory = data.playersDirectory;
      if (data.profile) state.profile = data.profile;
      state.reportsLoaded = true;
      markUpdated(data.updatedAt);
      updateHeader();
    } catch (e) {
      showToast('Errore caricamento report: ' + e.message);
    } finally {
      state.loadingReports = false;
      setRefreshingUI(false);
      render();
    }
  }

  // ---------- BOOKING TAB ----------
  function renderWeatherCard(isoDate, matchBand) {
    if (!state.weather) {
      if (!state.weatherLoading) loadWeather();
      return '';
    }
    const dayW = state.weather.daily && state.weather.daily[isoDate];
    const hoursW = state.weather.hourly && state.weather.hourly[isoDate];
    if (!dayW) return '';

    const meta = weatherMeta(dayW.code);
    const isRainRisk = meta.rainy || dayW.rainProb >= 40;
    const isWindy = dayW.windMax >= 30;
    const hourlyList = hoursW
      ? Object.keys(hoursW)
          .map(Number)
          .sort((a, b) => a - b)
          .filter(matchBand)
      : [];

    return `
      <div class="weather-card">
        <div class="weather-top">
          <div class="weather-main">
            <span class="weather-ico" aria-hidden="true">${meta.icon}</span>
            <div style="min-width:0;">
              <div style="font-size:13.5px; font-weight:800; color:var(--ink);">Imperia · ${meta.label}</div>
              <div style="font-size:11.5px; color:var(--ink-muted);">Porto Turistico · <span class="tabular">${dayW.tMin}° / ${dayW.tMax}°C</span></div>
            </div>
          </div>
          <div class="weather-metrics tabular">
            <span title="Probabilità pioggia">💧 ${dayW.rainProb}%</span>
            <span title="Vento massimo">💨 ${dayW.windMax} km/h</span>
          </div>
        </div>
        ${isRainRisk || isWindy ? `
          <div class="weather-alert">
            <span>${isRainRisk ? '☔ Rischio pioggia: consigliati i campi coperti' : `💨 Vento sostenuto sul Porto (${dayW.windMax} km/h)`}</span>
            ${isRainRisk && state.filterSurface !== 'covered' ? `<button type="button" class="pill" data-surface="covered" style="padding:4px 9px; font-size:11px; background:#fff; color:var(--amber); border-color:transparent;">Filtra Coperti</button>` : ''}
          </div>` : ''}
        ${hourlyList.length ? `
          <div class="weather-hourly">
            ${hourlyList.map((h) => {
              const hw = hoursW[h];
              const hm = weatherMeta(hw.code);
              const rainyH = hm.rainy || hw.rainProb >= 40;
              return `
                <div class="w-hour-chip tabular ${rainyH ? 'rainy' : ''}" title="${String(h).padStart(2, '0')}:00 · ${hm.label}, ${hw.temp}°C, pioggia ${hw.rainProb}%, vento ${hw.wind} km/h">
                  <div style="font-weight:700; color:var(--ink-muted);">${String(h).padStart(2, '0')}h</div>
                  <div style="font-size:14px; margin:1px 0;">${hm.icon}</div>
                  <div class="wh-t">${hw.temp}°</div>
                  <div class="wh-r">💧${hw.rainProb}%</div>
                </div>`;
            }).join('')}
          </div>` : ''}
      </div>`;
  }

  function renderBookTab() {
    const today = state.profile?.serverDate || new Date().toISOString().slice(0, 10);
    const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
    const dateChips = days.map((iso) => {
      const dt = parseIsoDate(iso);
      const isActive = iso === state.selectedDate;
      const isToday = iso === today;
      const dw = state.weather && state.weather.daily && state.weather.daily[iso];
      const wxHtml = dw ? `<span class="wx tabular">${weatherMeta(dw.code).icon} ${dw.tMax}°</span>` : '';
      return `
        <button class="date-chip ${isActive ? 'active' : ''}" data-date="${iso}">
          <span class="dow">${isToday ? 'Oggi' : DAYS_SHORT[dt.getDay()]}</span>
          <span class="dom tabular">${dt.getDate()}</span>
          <span class="mon">${MONTHS_SHORT[dt.getMonth()]}</span>
          ${wxHtml}
        </button>`;
    }).join('');

    let courts = state.schedule;
    if (state.filterSurface === 'clay') courts = courts.filter((c) => !c.name.toLowerCase().includes('strescino'));
    if (state.filterSurface === 'covered') courts = courts.filter((c) => c.name === 'Imperia 3' || c.name === 'Imperia 4');
    if (state.filterSurface === 'synth') courts = courts.filter((c) => c.name.toLowerCase().includes('strescino'));

    const matchBand = (h) => {
      if (state.filterBand === 'morning') return h < 13;
      if (state.filterBand === 'afternoon') return h >= 13 && h < 18;
      if (state.filterBand === 'evening') return h >= 18;
      return true;
    };

    const totalFree = courts.reduce(
      (acc, c) => acc + c.slots.filter((s) => s.status === 'free' && matchBand(s.hour)).length,
      0
    );

    let bodyHtml = '';
    if (state.loadingSchedule) {
      bodyHtml = `<div class="card" style="text-align:center; padding:36px 16px; color:var(--ink-muted);">Aggiornamento disponibilità live da ctimperia.it...</div>`;
    } else if (!courts.length) {
      bodyHtml = `<div class="card" style="text-align:center; padding:32px 16px; color:var(--ink-muted);">Nessun campo trovato per i filtri selezionati.</div>`;
    } else if (state.viewMode === 'cards') {
      bodyHtml = `<div class="courts-grid">${courts.map((c) => {
        const visibleSlots = c.slots.filter((s) => {
          if (!matchBand(s.hour)) return false;
          if (state.filterOnlyFree) return s.status === 'free' || s.status === 'mine';
          return s.status !== 'past_free';
        });
        const freeCount = c.slots.filter((s) => s.status === 'free' && matchBand(s.hour)).length;
        const isSynth = c.name.toLowerCase().includes('strescino');
        const isCovered = c.name === 'Imperia 3' || c.name === 'Imperia 4';
        return `
          <div class="card">
            <div class="court-head">
              <div>
                <h3 class="court-name"><span class="surface-dot ${isSynth ? 'synth' : ''}"></span>${escapeHtml(c.name)}</h3>
                <div style="font-size:12px; color:var(--ink-muted); margin-top:2px;">${isSynth ? 'Erba sintetica · Tennis/Calcetto' : isCovered ? 'Terra battuta · Coperto' : 'Terra battuta · Illuminato'}</div>
              </div>
              <span class="badge ${freeCount > 0 ? 'badge-free' : 'badge-muted'} tabular">${freeCount} liberi</span>
            </div>
            <div class="slots-chips">
              ${visibleSlots.length ? visibleSlots.map((s) => {
                if (s.status === 'free') {
                  return `<button class="slot-btn tabular" data-book-court="${c.id}" data-book-name="${escapeHtml(c.name)}" data-book-hour="${s.hour}" data-book-time="${s.time}">${s.time}</button>`;
                }
                if (s.status === 'mine') {
                  return `<button class="slot-btn mine tabular" data-mine-court="${c.id}" data-mine-name="${escapeHtml(c.name)}" data-mine-hour="${s.hour}" data-mine-time="${s.time}" data-mine-players="${escapeHtml(s.players.join(', '))}" data-mine-cancel="${s.cancellable ? '1' : '0'}">${s.time} · Tu</button>`;
                }
                if (s.status === 'school') {
                  return `<span class="slot-btn school tabular" title="Scuola Tennis">${s.time} Scuola</span>`;
                }
                return `<span class="slot-btn occupied tabular" title="${escapeHtml(s.rawText)}">${s.time}</span>`;
              }).join('') : `<span style="font-size:13px; color:var(--ink-subtle);">Nessuna fascia disponibile</span>`}
            </div>
          </div>`;
      }).join('')}</div>`;
    } else {
      const SURNAME_PARTICLES = new Set(['de','di','del','della','dello','degli','dei','da','dal','dalla','la','lo','le','san','sant','van','von']);
      const extractSurname = (fullName) => {
        const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return '';
        const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
        if (parts.length >= 2 && SURNAME_PARTICLES.has(parts[parts.length - 2].toLowerCase())) {
          return `${cap(parts[parts.length - 2])} ${cap(parts[parts.length - 1])}`;
        }
        return cap(parts[parts.length - 1]);
      };
      const formatGridSurnames = (players, rawText) => {
        const list = (players || []).map(extractSurname).filter(Boolean);
        if (!list.length) return escapeHtml(rawText || 'Occ.');
        if (list.length <= 2) {
          return list.map((s) => `<span class="m-surname">${escapeHtml(s)}</span>`).join('');
        }
        // Doubles (3-4 players): group 2 per line compactly
        const line1 = `${escapeHtml(list[0])} / ${escapeHtml(list[1])}`;
        const line2 = list.slice(2).map(escapeHtml).join(' / ');
        return `<span class="m-surname">${line1}</span><span class="m-surname">${line2}</span>`;
      };

      const hours = Array.from({ length: 17 }, (_, i) => i + 7).filter(matchBand);
      bodyHtml = `
        <div class="matrix-wrap">
          <table class="matrix-table">
            <thead>
              <tr>
                <th class="matrix-hour">Ora</th>
                ${courts.map((c) => `<th>${escapeHtml(c.name.replace('Imperia ', 'Imp. '))}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${hours.map((h) => `
                <tr>
                  <td class="matrix-hour tabular">${String(h).padStart(2, '0')}:00</td>
                  ${courts.map((c) => {
                    const s = c.slots.find((sl) => sl.hour === h);
                    if (!s) return `<td><span class="m-cell past">—</span></td>`;
                    if (s.status === 'free') return `<td><div class="m-cell free" data-book-court="${c.id}" data-book-name="${escapeHtml(c.name)}" data-book-hour="${s.hour}" data-book-time="${s.time}">Libero</div></td>`;
                    if (s.status === 'mine') return `<td><div class="m-cell mine" data-mine-court="${c.id}" data-mine-name="${escapeHtml(c.name)}" data-mine-hour="${s.hour}" data-mine-time="${s.time}" data-mine-players="${escapeHtml(s.players.join(', '))}" data-mine-cancel="${s.cancellable ? '1' : '0'}" title="${escapeHtml(s.players.join(', '))}">${formatGridSurnames(s.players, 'Tuo')}</div></td>`;
                    if (s.status === 'school') return `<td><div class="m-cell school">Scuola</div></td>`;
                    if (s.status === 'past_free') return `<td><div class="m-cell past">—</div></td>`;
                    return `<td><div class="m-cell occupied" data-occ-info="${escapeHtml(c.name)} ${escapeHtml(s.time)}: ${escapeHtml(s.rawText)}" title="${escapeHtml(s.rawText)}">${formatGridSurnames(s.players, s.rawText)}</div></td>`;
                  }).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    }

    return `
      ${renderWeatherCard(state.selectedDate, matchBand)}

      <div class="date-strip-wrap">
        <div class="date-strip">${dateChips}</div>
        <label class="date-picker-btn" title="Scegli un'altra data">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <input id="customDateInput" type="date" value="${state.selectedDate}" />
        </label>
      </div>

      <div class="filter-row">
        <button class="pill ${state.filterOnlyFree ? 'active' : ''}" data-filter-free="1">Solo liberi (${totalFree})</button>
        <button class="pill ${state.filterSurface === 'all' ? 'active' : ''}" data-surface="all">Tutti i campi</button>
        <button class="pill ${state.filterSurface === 'covered' ? 'active' : ''}" data-surface="covered">Coperti (3–4)</button>
        <button class="pill ${state.filterSurface === 'clay' ? 'active' : ''}" data-surface="clay">Terra battuta</button>
        <button class="pill ${state.filterSurface === 'synth' ? 'active' : ''}" data-surface="synth">Strescino</button>
        <button class="pill ${state.filterBand === 'morning' ? 'active' : ''}" data-band="morning">Mattina</button>
        <button class="pill ${state.filterBand === 'afternoon' ? 'active' : ''}" data-band="afternoon">Pomeriggio</button>
        <button class="pill ${state.filterBand === 'evening' ? 'active' : ''}" data-band="evening">Sera</button>
      </div>

      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:12px;">
        <div style="font-size:13px; color:var(--ink-muted); font-weight:600;">
          ${DAYS_SHORT[parseIsoDate(state.selectedDate).getDay()]} ${parseIsoDate(state.selectedDate).getDate()} ${MONTHS_IT[parseIsoDate(state.selectedDate).getMonth()]} ${parseIsoDate(state.selectedDate).getFullYear()}
        </div>
        <div class="segmented">
          <button class="${state.viewMode === 'cards' ? 'active' : ''}" data-view="cards">Per Campo</button>
          <button class="${state.viewMode === 'matrix' ? 'active' : ''}" data-view="matrix">Griglia</button>
        </div>
      </div>

      ${bodyHtml}
    `;
  }

  // ---------- BOOKING BOTTOM SHEET ----------
  async function openBookSheet(campoId, courtName, hour, time) {
    openSheet(`<div class="sheet-handle"></div><div style="text-align:center; padding:24px 0; color:var(--ink-muted);">Caricamento dettagli prenotazione...</div>`);
    const [members, slotInfo] = await Promise.all([
      ensureMembers(),
      api(`/api/slot-info?date=${encodeURIComponent(state.selectedDate)}&hour=${hour}&campo=${campoId}`).catch(() => ({ lightsFee: hour >= 17 ? 4 : 0 })),
    ]);

    const lightsFee = slotInfo.lightsFee || 0;
    const freqMap = {};
    state.myBookings.forEach((b) => b.partners.forEach((p) => (freqMap[p] = (freqMap[p] || 0) + 1)));
    const frequentNames = Object.entries(freqMap).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n]) => n);

    let gameType = 'singolo';
    let twoHours = false;
    let selectedPlayers = [];

    function findMemberByFullName(fullName) {
      const parts = fullName.toLowerCase().split(' ');
      return members.find((m) => parts.every((p) => m.label.toLowerCase().includes(p)));
    }

    function renderSheet() {
      const needed = gameType === 'doppio' ? 3 : 1;
      const base = gameType === 'doppio' ? 5 : 7;
      const mult = gameType === 'doppio' && twoHours ? 2 : 1;
      const lightShare = lightsFee ? lightsFee / (gameType === 'doppio' ? 4 : 2) : 0;
      const estTotal = (base + lightShare) * mult;
      const newBal = (state.profile?.credits || 0) - estTotal;

      $('sheetContent').innerHTML = `
        <div class="sheet-handle"></div>
        <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:12px; margin-bottom:14px;">
          <div>
            <span class="badge badge-clay">${escapeHtml(courtName)}</span>
            <h3 style="margin:6px 0 2px; font-size:20px; font-family:'Fraunces',serif;">${time} · ${state.selectedDate.split('-').reverse().join('/')}</h3>
            <div style="font-size:12.5px; color:var(--ink-muted);">${lightsFee > 0 ? `Include supplemento luci (${fmtEuro(lightsFee)} campo)` : 'Fascia diurna senza supplemento luci'}</div>
          </div>
          <button id="closeSheetBtn" class="btn btn-ghost" style="padding:8px 11px; border-radius:10px; font-size:13px;">Chiudi</button>
        </div>
        <div class="field-group">
          <span class="field-label">Tipo di gioco</span>
          <div class="segmented" style="width:100%; display:grid; grid-template-columns:1fr 1fr;">
            <button type="button" class="${gameType === 'singolo' ? 'active' : ''}" id="gtSingolo">Singolo (€ 7/g)</button>
            <button type="button" class="${gameType === 'doppio' ? 'active' : ''}" id="gtDoppio">Doppio (€ 5/g)</button>
          </div>
        </div>
        ${gameType === 'doppio' ? `
          <label style="display:flex; align-items:center; gap:8px; font-size:13.5px; font-weight:600; margin-bottom:14px; cursor:pointer;">
            <input type="checkbox" id="chkTwoHours" ${twoHours ? 'checked' : ''} />
            Prenota anche l'ora successiva (2 ore doppio)
          </label>` : ''}
        ${frequentNames.length ? `
          <div class="field-group">
            <span class="field-label">Compagni frequenti</span>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              ${frequentNames.map((fn) => `<button type="button" class="pill" data-quick-partner="${escapeHtml(fn)}" style="font-size:12px; padding:5px 10px;">+ ${escapeHtml(fn)}</button>`).join('')}
            </div>
          </div>` : ''}
        <div class="field-group">
          <label class="field-label">Seleziona ${needed === 1 ? 'il 2° giocatore' : `i ${needed} compagni`} (${selectedPlayers.length}/${needed})</label>
          ${selectedPlayers.length ? `
            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
              ${selectedPlayers.map((p, i) => `<span class="badge badge-free" style="padding:5px 10px; font-size:12.5px;">${escapeHtml(p.label)}<button type="button" data-rm-p="${i}" style="border:none;background:none;color:inherit;font-weight:800;cursor:pointer;margin-left:4px;">×</button></span>`).join('')}
            </div>` : ''}
          <input id="memberSearchInput" class="field-input" type="text" placeholder="Cerca socio per cognome o nome..." />
          <div id="memberResults" style="max-height:150px; overflow-y:auto; margin-top:6px; border:1px solid var(--border); border-radius:12px; display:none;"></div>
        </div>
        <div style="background:var(--bg); border-radius:14px; padding:12px 14px; margin:14px 0; font-size:13px;">
          <div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span style="color:var(--ink-muted);">Quota campo stimata</span><strong class="tabular">${fmtEuro(estTotal)}</strong></div>
          <div style="display:flex; justify-content:space-between;"><span style="color:var(--ink-muted);">Saldo residuo stimato</span><strong class="tabular" style="color:${newBal < 0 ? 'var(--danger)' : 'var(--forest)'};">${fmtEuro(newBal)}</strong></div>
        </div>
        <button id="confirmBookBtn" class="btn btn-primary" ${selectedPlayers.length < needed ? 'disabled' : ''}>Conferma prenotazione reale</button>
      `;

      $('closeSheetBtn').onclick = closeSheet;
      $('gtSingolo').onclick = () => { gameType = 'singolo'; twoHours = false; selectedPlayers = selectedPlayers.slice(0, 1); renderSheet(); };
      $('gtDoppio').onclick = () => { gameType = 'doppio'; renderSheet(); };
      if ($('chkTwoHours')) $('chkTwoHours').onchange = (e) => { twoHours = e.target.checked; renderSheet(); };
      $('sheetContent').querySelectorAll('[data-rm-p]').forEach((b) => { b.onclick = () => { selectedPlayers.splice(Number(b.dataset.rmP), 1); renderSheet(); }; });
      $('sheetContent').querySelectorAll('[data-quick-partner]').forEach((b) => {
        b.onclick = () => {
          const m = findMemberByFullName(b.dataset.quickPartner);
          if (m && !selectedPlayers.some((x) => x.id === m.id) && selectedPlayers.length < needed) { selectedPlayers.push(m); renderSheet(); }
        };
      });
      const searchEl = $('memberSearchInput');
      const resEl = $('memberResults');
      searchEl.oninput = () => {
        const q = searchEl.value.trim().toLowerCase();
        if (q.length < 2) { resEl.style.display = 'none'; return; }
        const hits = members.filter((m) => m.label.toLowerCase().includes(q) && !selectedPlayers.some((x) => x.id === m.id)).slice(0, 12);
        resEl.innerHTML = hits.length
          ? hits.map((m) => `<div data-pick-id="${m.id}" data-pick-label="${escapeHtml(m.label)}" style="padding:10px 12px; border-bottom:1px solid var(--border); cursor:pointer; font-size:13.5px;">${escapeHtml(m.label)}</div>`).join('')
          : `<div style="padding:10px 12px; color:var(--ink-subtle); font-size:13px;">Nessun socio trovato</div>`;
        resEl.style.display = 'block';
        resEl.querySelectorAll('[data-pick-id]').forEach((row) => {
          row.onclick = () => {
            if (selectedPlayers.length < needed) { selectedPlayers.push({ id: row.dataset.pickId, label: row.dataset.pickLabel }); renderSheet(); }
          };
        });
      };
      $('confirmBookBtn').onclick = async () => {
        const btn = $('confirmBookBtn');
        btn.disabled = true;
        btn.textContent = 'Invio prenotazione a ctimperia.it...';
        try {
          const resp = await api('/api/book', {
            method: 'POST',
            body: JSON.stringify({ date: state.selectedDate, hour, campoId, gameType, twoHours, players: selectedPlayers.map((p) => p.id) }),
          });
          state.schedule = resp.courts || state.schedule;
          if (resp.profile) state.profile = resp.profile;
          state.reportsLoaded = false;
          closeSheet();
          updateHeader();
          render();
          showToast(`Prenotato ${courtName} alle ${time}!`);
        } catch (err) {
          showToast('Errore: ' + err.message);
          btn.disabled = false;
          btn.textContent = 'Conferma prenotazione reale';
        }
      };
    }
    renderSheet();
  }

  function openMineSlotSheet(campoId, courtName, hour, time, players, cancellable) {
    const playersArr = String(players || '').split(',').map((p) => p.trim()).filter(Boolean);
    const slotBooking = {
      date: state.selectedDate,
      time,
      hour,
      court: courtName,
      gameType: playersArr.length >= 3 ? 'doppio' : 'singolo',
      players: playersArr,
      lights: false,
    };
    const waUrl = buildWhatsAppUrl(slotBooking);
    openSheet(`
      <div class="sheet-handle"></div>
      <span class="badge badge-clay">La tua prenotazione</span>
      <h3 style="margin:8px 0 4px; font-family:'Fraunces',serif; font-size:21px;">${escapeHtml(courtName)} · ${time}</h3>
      <div style="font-size:13.5px; color:var(--ink-muted); margin-bottom:14px;">${state.selectedDate.split('-').reverse().join('/')} · ${escapeHtml(players)}</div>
      <button id="openCalFromSlotBtn" class="btn btn-primary" style="margin-bottom:8px;">+ Aggiungi a Calendario (Google / iCal / Outlook)</button>
      <a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-wa" style="width:100%; margin-bottom:10px;">${WA_ICON_SVG}<span>Condividi su WhatsApp</span></a>
      <div style="display:flex; gap:10px;">
        ${cancellable ? `<button id="doCancelBtn" class="btn btn-clay" style="background:var(--danger);">Annulla prenotazione</button>` : ''}
        <button id="closeMineBtn" class="btn btn-ghost" style="width:100%;">Chiudi</button>
      </div>
    `);
    $('closeMineBtn').onclick = closeSheet;
    $('openCalFromSlotBtn').onclick = () => openCalendarSheet(slotBooking);
    if ($('doCancelBtn')) {
      $('doCancelBtn').onclick = async () => {
        $('doCancelBtn').disabled = true;
        $('doCancelBtn').textContent = 'Annullamento...';
        try {
          const resp = await api('/api/cancel', { method: 'POST', body: JSON.stringify({ date: state.selectedDate, hour, campoId }) });
          state.schedule = resp.courts || state.schedule;
          if (resp.profile) state.profile = resp.profile;
          state.reportsLoaded = false;
          closeSheet();
          updateHeader();
          render();
          showToast('Prenotazione annullata. Crediti restituiti.');
        } catch (err) {
          showToast('Errore: ' + err.message);
        }
      };
    }
  }

  // ---------- PERSONAL MATCH SCORES & NOTES ----------
  function getMatchKey(b) {
    return `${b.date}|${Number(b.hour)}|${Number(b.campoId)}`;
  }

  function getScoreEntry(b) {
    return (state.scores && state.scores[getMatchKey(b)]) || null;
  }

  function parseScoreString(scoreStr) {
    const raw = String(scoreStr || '').trim();
    const parsedSets = [];
    const re = /(\d{1,2})\s*[-/:]\s*(\d{1,2})(?:\(\d+\))?/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
      parsedSets.push({ me: parseInt(m[1], 10), opp: parseInt(m[2], 10) });
    }
    let setsWon = 0;
    let setsLost = 0;
    let gamesWon = 0;
    let gamesLost = 0;
    parsedSets.forEach((s) => {
      if (s.me > s.opp) setsWon += 1;
      else if (s.opp > s.me) setsLost += 1;
      // Super tie-break (es. 10-8) counts as 1 set; count games for standard sets <= 7
      if (s.me <= 7 && s.opp <= 7) {
        gamesWon += s.me;
        gamesLost += s.opp;
      }
    });
    let suggestedOutcome = '';
    if (setsWon > setsLost) suggestedOutcome = 'win';
    else if (setsLost > setsWon) suggestedOutcome = 'loss';
    else if (setsWon > 0 && setsWon === setsLost) suggestedOutcome = 'draw';
    return { parsedSets, setsWon, setsLost, gamesWon, gamesLost, suggestedOutcome };
  }

  function outcomeMeta(outcome) {
    if (outcome === 'win') return { label: 'Vinta', short: 'V', icon: '🏆', cls: 'win' };
    if (outcome === 'loss') return { label: 'Persa', short: 'S', icon: '✕', cls: 'loss' };
    if (outcome === 'draw') return { label: 'Sosp. / Pari', short: 'P', icon: '⏸', cls: 'draw' };
    if (outcome === 'training') return { label: 'Allenamento', short: 'All.', icon: '🎾', cls: 'training' };
    return { label: 'Punteggio', short: '', icon: '🎾', cls: 'neutral' };
  }

  function renderScoreSummaryHtml(entry) {
    if (!entry || (!entry.score && !entry.outcome && !entry.notes)) return '';
    const om = outcomeMeta(entry.outcome);
    const badgeText = entry.score
      ? `${entry.outcome ? `${om.short} · ` : ''}${entry.score}`
      : om.label;
    return `
      ${(entry.score || entry.outcome) ? `
        <div style="margin-top:6px;">
          <span class="score-badge ${om.cls} tabular">${om.icon} ${escapeHtml(badgeText)}</span>
        </div>` : ''}
      ${entry.notes ? `<div class="score-note-preview">📝 ${escapeHtml(entry.notes)}</div>` : ''}
    `;
  }

  function bookingScorePayload(b) {
    return escapeHtml(JSON.stringify({
      date: b.date,
      time: b.time,
      hour: b.hour,
      campoId: b.campoId,
      court: b.court,
      gameType: b.gameType,
      players: b.players || [],
      partners: b.partners || [],
    }));
  }

  function openScoreSheet(b) {
    const key = getMatchKey(b);
    const existing = state.scores[key] || { score: '', outcome: '', notes: '' };
    const parsed = parseScoreString(existing.score);
    const s1 = parsed.parsedSets[0] || { me: '', opp: '' };
    const s2 = parsed.parsedSets[1] || { me: '', opp: '' };
    const s3 = parsed.parsedSets[2] || { me: '', opp: '' };
    const dt = parseIsoDate(b.date);
    const dateNice = `${DAYS_SHORT[dt.getDay()]} ${dt.getDate()} ${MONTHS_IT[dt.getMonth()]} ${dt.getFullYear()}`;
    const hasExisting = Boolean(existing.score || existing.outcome || existing.notes);

    let selectedOutcome = existing.outcome || '';
    let manualOutcome = Boolean(existing.outcome);

    openSheet(`
      <div class="sheet-handle"></div>
      <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px; margin-bottom:12px;">
        <div>
          <span class="badge badge-free">Punteggio personale</span>
          <h3 style="margin:6px 0 2px; font-family:'Fraunces',serif; font-size:20px;">${escapeHtml(b.court)} · ${escapeHtml(b.time)}</h3>
          <div style="font-size:13px; color:var(--ink-muted);">${dateNice} · ${escapeHtml((b.partners && b.partners.length ? b.partners : b.players || []).join(', '))}</div>
        </div>
        <button id="closeScoreSheetBtn" class="btn btn-ghost" style="padding:7px 11px; border-radius:10px; font-size:13px;">Chiudi</button>
      </div>

      <div style="font-size:12px; font-weight:700; color:var(--ink-muted); margin-bottom:6px;">Set rapidi (Tu – Avversario)</div>
      <div class="score-sets-grid">
        <div class="score-set-box">
          <div class="score-set-label">Set 1</div>
          <div class="score-set-pair">
            <input id="s1Me" class="score-set-input tabular" type="text" inputmode="numeric" maxlength="2" placeholder="6" value="${s1.me !== '' ? s1.me : ''}" />
            <span style="font-weight:800; color:var(--ink-subtle);">-</span>
            <input id="s1Opp" class="score-set-input tabular" type="text" inputmode="numeric" maxlength="2" placeholder="4" value="${s1.opp !== '' ? s1.opp : ''}" />
          </div>
        </div>
        <div class="score-set-box">
          <div class="score-set-label">Set 2</div>
          <div class="score-set-pair">
            <input id="s2Me" class="score-set-input tabular" type="text" inputmode="numeric" maxlength="2" placeholder="6" value="${s2.me !== '' ? s2.me : ''}" />
            <span style="font-weight:800; color:var(--ink-subtle);">-</span>
            <input id="s2Opp" class="score-set-input tabular" type="text" inputmode="numeric" maxlength="2" placeholder="3" value="${s2.opp !== '' ? s2.opp : ''}" />
          </div>
        </div>
        <div class="score-set-box">
          <div class="score-set-label">Set 3 / TB</div>
          <div class="score-set-pair">
            <input id="s3Me" class="score-set-input tabular" type="text" inputmode="numeric" maxlength="2" placeholder="" value="${s3.me !== '' ? s3.me : ''}" />
            <span style="font-weight:800; color:var(--ink-subtle);">-</span>
            <input id="s3Opp" class="score-set-input tabular" type="text" inputmode="numeric" maxlength="2" placeholder="" value="${s3.opp !== '' ? s3.opp : ''}" />
          </div>
        </div>
      </div>

      <div style="margin-bottom:12px;">
        <label for="scoreTextInput" style="display:block; font-size:12px; font-weight:700; color:var(--ink-muted); margin-bottom:5px;">Punteggio completo</label>
        <input id="scoreTextInput" class="field-input tabular" type="text" maxlength="60" placeholder="es. 6-4 6-3 oppure 6-4 4-6 10-8" value="${escapeHtml(existing.score)}" />
      </div>

      <div style="font-size:12px; font-weight:700; color:var(--ink-muted); margin-bottom:6px;">Esito / Tipo sessione</div>
      <div class="outcome-grid">
        <button type="button" class="outcome-btn" data-outcome-val="win">🏆 Vinta</button>
        <button type="button" class="outcome-btn" data-outcome-val="loss">✕ Persa</button>
        <button type="button" class="outcome-btn" data-outcome-val="draw">⏸ Pari / Sosp.</button>
        <button type="button" class="outcome-btn" data-outcome-val="training">🎾 Allenamento</button>
      </div>

      <div style="margin-bottom:14px;">
        <label for="scoreNotesInput" style="display:block; font-size:12px; font-weight:700; color:var(--ink-muted); margin-bottom:5px;">Note personali (facoltative)</label>
        <textarea id="scoreNotesInput" class="field-textarea" maxlength="500" placeholder="Es. campo pesante, ottimo servizio, tie-break combattuto...">${escapeHtml(existing.notes)}</textarea>
      </div>

      <div style="display:flex; gap:10px;">
        <button id="saveScoreBtn" type="button" class="btn btn-primary" style="flex:1;">Salva risultato</button>
        ${hasExisting ? `<button id="deleteScoreBtn" type="button" class="btn btn-danger-soft" style="padding:11px 14px;">Elimina</button>` : ''}
      </div>
    `);

    const updateOutcomeButtons = () => {
      document.querySelectorAll('[data-outcome-val]').forEach((btn) => {
        const v = btn.dataset.outcomeVal;
        btn.classList.remove('active-win', 'active-loss', 'active-draw', 'active-training');
        if (v === selectedOutcome) btn.classList.add(`active-${v}`);
      });
    };
    updateOutcomeButtons();

    document.querySelectorAll('[data-outcome-val]').forEach((btn) => {
      btn.onclick = () => {
        const v = btn.dataset.outcomeVal;
        selectedOutcome = selectedOutcome === v ? '' : v;
        manualOutcome = true;
        updateOutcomeButtons();
      };
    });

    const syncFromSetInputs = () => {
      const pairs = [
        [$('s1Me').value.replace(/\D/g, ''), $('s1Opp').value.replace(/\D/g, '')],
        [$('s2Me').value.replace(/\D/g, ''), $('s2Opp').value.replace(/\D/g, '')],
        [$('s3Me').value.replace(/\D/g, ''), $('s3Opp').value.replace(/\D/g, '')],
      ].filter(([a, c]) => a !== '' && c !== '');
      const text = pairs.map(([a, c]) => `${a}-${c}`).join(' ');
      $('scoreTextInput').value = text;
      if (!manualOutcome) {
        selectedOutcome = parseScoreString(text).suggestedOutcome;
        updateOutcomeButtons();
      }
    };

    ['s1Me', 's1Opp', 's2Me', 's2Opp', 's3Me', 's3Opp'].forEach((id) => {
      const el = $(id);
      if (el) el.oninput = syncFromSetInputs;
    });

    $('scoreTextInput').oninput = () => {
      if (!manualOutcome) {
        selectedOutcome = parseScoreString($('scoreTextInput').value).suggestedOutcome;
        updateOutcomeButtons();
      }
    };

    $('closeScoreSheetBtn').onclick = closeSheet;

    $('saveScoreBtn').onclick = async () => {
      const score = $('scoreTextInput').value.trim();
      const notes = $('scoreNotesInput').value.trim();
      const outcome = selectedOutcome || (score ? parseScoreString(score).suggestedOutcome : '');
      $('saveScoreBtn').disabled = true;
      $('saveScoreBtn').textContent = 'Salvataggio...';
      try {
        const resp = await api('/api/scores', {
          method: 'PUT',
          body: JSON.stringify({ key, score, outcome, notes }),
        });
        state.scores = resp.scores || state.scores;
        state.persistentStorage = Boolean(resp.persistentStorage);
        writeLocalScores(state.profile?.username, state.scores);
        closeSheet();
        render();
        showToast(score || notes || outcome ? 'Punteggio salvato!' : 'Punteggio rimosso.');
      } catch (err) {
        $('saveScoreBtn').disabled = false;
        $('saveScoreBtn').textContent = 'Salva risultato';
        showToast('Errore: ' + err.message);
      }
    };

    if ($('deleteScoreBtn')) {
      $('deleteScoreBtn').onclick = async () => {
        if (!confirm('Eliminare il punteggio e le note di questa partita?')) return;
        $('deleteScoreBtn').disabled = true;
        try {
          const resp = await api(`/api/scores?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
          state.scores = resp.scores || {};
          state.persistentStorage = Boolean(resp.persistentStorage);
          writeLocalScores(state.profile?.username, state.scores);
          closeSheet();
          render();
          showToast('Punteggio eliminato.');
        } catch (err) {
          $('deleteScoreBtn').disabled = false;
          showToast('Errore: ' + err.message);
        }
      };
    }
  }

  // ---------- MY BOOKINGS TAB ----------
  function renderMineTab() {
    if (!state.reportsLoaded && !state.loadingReports) {
      loadReports(state.profile?.name);
      return `<div class="card" style="text-align:center; padding:36px 16px; color:var(--ink-muted);">Sincronizzazione prenotazioni 2025–2027 da ctimperia.it...</div>`;
    }
    if (state.loadingReports) {
      return `<div class="card" style="text-align:center; padding:36px 16px; color:var(--ink-muted);">Caricamento storico 2025–2027 in corso...</div>`;
    }

    const today = state.profile?.serverDate || '2026-12-01';
    const src = state.myBookings.length || state.reportPlayer === state.profile?.name ? state.myBookings : state.bookings;
    const upcoming = src.filter((b) => b.date >= today);
    const past = src.filter((b) => b.date < today).slice().reverse();
    const list = (state.mineFilter === 'upcoming' ? upcoming : past).filter((b) => {
      if (state.mineFilter === 'past' && state.mineYearFilter !== 'all' && !b.date.startsWith(state.mineYearFilter)) return false;
      if (!state.mineSearch.trim()) return true;
      const q = state.mineSearch.toLowerCase();
      const sc = getScoreEntry(b);
      return (
        b.court.toLowerCase().includes(q) ||
        b.players.join(' ').toLowerCase().includes(q) ||
        b.date.includes(q) ||
        (sc && ((sc.score || '').toLowerCase().includes(q) || (sc.notes || '').toLowerCase().includes(q)))
      );
    });

    return `
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-bottom:12px;">
        <div class="segmented">
          <button class="${state.mineFilter === 'upcoming' ? 'active' : ''}" data-mine-tab="upcoming">Prossime (${upcoming.length})</button>
          <button class="${state.mineFilter === 'past' ? 'active' : ''}" data-mine-tab="past">Storico (${past.length})</button>
        </div>
        ${state.mineFilter === 'past' ? `
          <div class="segmented">
            <button class="${state.mineYearFilter === 'all' ? 'active' : ''}" data-mine-yr="all">Tutti</button>
            <button class="${state.mineYearFilter === '2026' ? 'active' : ''}" data-mine-yr="2026">2026</button>
            <button class="${state.mineYearFilter === '2025' ? 'active' : ''}" data-mine-yr="2025">2025</button>
          </div>` : `<button id="refreshMineBtn" class="btn btn-ghost" style="padding:7px 12px; font-size:12.5px;">Aggiorna</button>`}
      </div>

      <input id="mineSearchInput" class="field-input" type="search" value="${escapeHtml(state.mineSearch)}" placeholder="Filtra per compagno, campo, data o note..." style="margin-bottom:12px;" />

      <div class="card">
        ${list.length ? list.map((b) => {
          const dt = parseIsoDate(b.date);
          const isPast = b.date < today;
          const canScore = b.date <= today;
          const sc = getScoreEntry(b);
          const hasScore = Boolean(sc && (sc.score || sc.outcome || sc.notes));
          return `
            <div class="booking-item">
              <div style="display:flex; gap:12px; min-width:0;">
                <div class="booking-date-box ${isPast ? 'past' : ''}">
                  <div class="d tabular">${dt.getDate()}</div>
                  <div class="m">${MONTHS_SHORT[dt.getMonth()]} '${String(dt.getFullYear()).slice(2)}</div>
                </div>
                <div style="min-width:0;">
                  <div style="font-weight:800; font-size:15px;">${escapeHtml(b.court)} · <span class="tabular">${b.time}</span></div>
                  <div style="font-size:13px; color:var(--ink-muted); margin-top:2px;">${escapeHtml(b.partners.join(', ') || b.players.join(', '))}</div>
                  <div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:6px;">
                    <span class="badge badge-muted">${b.gameType === 'doppio' ? 'Doppio' : 'Singolo'}</span>
                    ${b.lights ? `<span class="badge badge-amber">Luci</span>` : ''}
                    <span class="badge badge-free tabular">${fmtEuro(b.estimatedCost)}</span>
                  </div>
                  ${renderScoreSummaryHtml(sc)}
                </div>
              </div>
              <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-end; flex-shrink:0;">
                ${!isPast ? `<a href="${buildWhatsAppUrl(b)}" target="_blank" rel="noopener" class="btn-wa-soft" title="Condividi su WhatsApp">${WA_ICON_SVG}<span>WhatsApp</span></a>` : ''}
                ${!isPast ? `<button class="btn btn-ghost" style="padding:7px 10px; font-size:12px; border-radius:10px; color:var(--forest);" data-cal-booking="${escapeHtml(JSON.stringify({ date: b.date, time: b.time, hour: b.hour, court: b.court, gameType: b.gameType, players: b.players, lights: b.lights }))}">+ Calendario</button>` : ''}
                ${canScore ? `<button type="button" class="btn-score-soft ${hasScore ? 'has-score' : ''}" data-score-booking="${bookingScorePayload(b)}">${hasScore ? '✏️ Punteggio' : '+ Punteggio'}</button>` : ''}
                ${b.cancellable ? `<button class="btn btn-danger-soft" data-cancel-booking="${b.date}|${b.hour}|${b.campoId}">Annulla</button>` : ''}
              </div>
            </div>`;
        }).join('') : `<div style="text-align:center; padding:26px 10px; color:var(--ink-muted);">Nessuna prenotazione trovata.</div>`}
      </div>
    `;
  }

  // ---------- REPORTS TAB (2025-2027 + MULTI-SOCIO SELECTOR) ----------
  function renderReportsTab() {
    if (!state.reportsLoaded && !state.loadingReports) {
      loadReports(state.profile?.name);
      return `<div class="card" style="text-align:center; padding:36px 16px; color:var(--ink-muted);">Generazione report 2025–2027 da ctimperia.it...</div>`;
    }
    if (state.loadingReports) {
      return `<div class="card" style="text-align:center; padding:36px 16px; color:var(--ink-muted);">Caricamento report per <strong>${escapeHtml(state.reportPlayer)}</strong> (2025–2027)...</div>`;
    }

    const today = state.profile?.serverDate || new Date().toISOString().slice(0, 10);
    const currentYm = today.slice(0, 7);
    const allMonths = Object.keys(state.monthlyClub).sort();
    const chartMonths = state.reportChartYear === 'all'
      ? allMonths
      : allMonths.filter((m) => m.startsWith(state.reportChartYear));

    const byMonth = {};
    allMonths.forEach((m) => (byMonth[m] = { count: 0, spend: 0, lights: 0 }));
    state.bookings.forEach((b) => {
      const ym = b.date.slice(0, 7);
      if (!byMonth[ym]) byMonth[ym] = { count: 0, spend: 0, lights: 0 };
      byMonth[ym].count += 1;
      byMonth[ym].spend += b.estimatedCost;
      if (b.lights) byMonth[ym].lights += 1;
    });

    const filtered = state.bookings.filter((b) => {
      const ym = b.date.slice(0, 7);
      if (state.reportPeriod === 'all') return true;
      if (state.reportPeriod === 'upcoming') return b.date >= today;
      if (state.reportPeriod === '2025') return ym.startsWith('2025');
      if (state.reportPeriod === '2026') return ym.startsWith('2026');
      if (state.reportPeriod === 'past') return b.date < today;
      if (state.reportPeriod === 'future') return ym >= currentYm;
      return ym === state.reportPeriod;
    });

    const upcomingCount = state.bookings.filter((b) => b.date >= today).length;
    const totalHours = filtered.length;
    const totalSpend = filtered.reduce((s, b) => s + b.estimatedCost, 0);
    const courtCounts = {};
    const partnerCounts = {};
    const heat = {};
    DAYS_MON.forEach((d) => (heat[d.idx] = [0, 0, 0]));
    filtered.forEach((b) => {
      courtCounts[b.court] = (courtCounts[b.court] || 0) + 1;
      b.partners.forEach((p) => (partnerCounts[p] = (partnerCounts[p] || 0) + 1));
      const dow = parseIsoDate(b.date).getDay();
      heat[dow][b.hour < 13 ? 0 : b.hour < 18 ? 1 : 2] += 1;
    });
    const topCourt = Object.entries(courtCounts).sort((a, b) => b[1] - a[1])[0];
    const topPartner = Object.entries(partnerCounts).sort((a, b) => b[1] - a[1])[0];
    const maxMonthCount = Math.max(1, ...chartMonths.map((m) => byMonth[m].count));
    const maxHeat = Math.max(1, ...Object.values(heat).flat());

    const isMyReport = state.reportPlayer === state.profile?.name;

    // Personal score & result statistics (only shown for logged-in user's own report)
    let scoreStatsHtml = '';
    if (isMyReport) {
      let scoredCount = 0;
      let matchCount = 0;
      let trainings = 0;
      let wins = 0;
      let losses = 0;
      let draws = 0;
      let setsWon = 0;
      let setsLost = 0;
      let gamesWon = 0;
      let gamesLost = 0;
      let curStreakType = '';
      let curStreak = 0;
      let bestWinStreak = 0;
      let runningWin = 0;
      const byType = { singolo: { w: 0, l: 0, d: 0 }, doppio: { w: 0, l: 0, d: 0 } };
      const bySurface = { clay: { w: 0, l: 0, d: 0 }, synth: { w: 0, l: 0, d: 0 } };
      const h2h = {};

      filtered.forEach((b) => {
        const sc = getScoreEntry(b);
        if (!sc || (!sc.score && !sc.outcome && !sc.notes)) return;
        scoredCount += 1;

        if (sc.outcome === 'training') {
          trainings += 1;
          return;
        }

        matchCount += 1;
        const parsed = parseScoreString(sc.score);
        setsWon += parsed.setsWon;
        setsLost += parsed.setsLost;
        gamesWon += parsed.gamesWon;
        gamesLost += parsed.gamesLost;

        const out = sc.outcome || parsed.suggestedOutcome;
        const surf = b.court.toLowerCase().includes('strescino') ? 'synth' : 'clay';
        const gt = b.gameType === 'doppio' ? 'doppio' : 'singolo';

        if (out === 'win') {
          wins += 1;
          byType[gt].w += 1;
          bySurface[surf].w += 1;
          runningWin += 1;
          if (runningWin > bestWinStreak) bestWinStreak = runningWin;
          curStreak = curStreakType === 'win' ? curStreak + 1 : 1;
          curStreakType = 'win';
        } else if (out === 'loss') {
          losses += 1;
          byType[gt].l += 1;
          bySurface[surf].l += 1;
          runningWin = 0;
          curStreak = curStreakType === 'loss' ? curStreak + 1 : 1;
          curStreakType = 'loss';
        } else if (out === 'draw') {
          draws += 1;
          byType[gt].d += 1;
          bySurface[surf].d += 1;
        }

        if (out === 'win' || out === 'loss' || out === 'draw') {
          (b.partners || []).forEach((p) => {
            if (!h2h[p]) h2h[p] = { w: 0, l: 0, d: 0, total: 0 };
            h2h[p].total += 1;
            if (out === 'win') h2h[p].w += 1;
            else if (out === 'loss') h2h[p].l += 1;
            else h2h[p].d += 1;
          });
        }
      });

      const decided = wins + losses;
      const totalWithOutcome = wins + losses + draws;
      const winPct = decided ? Math.round((wins / decided) * 100) : null;
      const wBarPct = totalWithOutcome ? (wins / totalWithOutcome) * 100 : 0;
      const dBarPct = totalWithOutcome ? (draws / totalWithOutcome) * 100 : 0;
      const lBarPct = totalWithOutcome ? (losses / totalWithOutcome) * 100 : 0;
      const h2hList = Object.entries(h2h)
        .sort((a, b) => b[1].total - a[1].total || b[1].w - a[1].w)
        .slice(0, 6);

      if (scoredCount > 0) {
        const countParts = [];
        if (matchCount) countParts.push(`${matchCount} ${matchCount === 1 ? 'partita' : 'partite'}`);
        if (trainings) countParts.push(`${trainings} ${trainings === 1 ? 'allenamento' : 'allenamenti'}`);
        scoreStatsHtml = `
          <div class="card" style="margin-bottom:12px;">
            <div class="section-title" style="flex-wrap:wrap; gap:6px;">
              <span>Statistiche Risultati (Personali)</span>
              <span class="badge badge-free tabular">${countParts.join(' · ')}</span>
            </div>
            ${totalWithOutcome > 0 ? `
              <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:800;">
                <span style="color:var(--forest);">🏆 ${wins} ${wins === 1 ? 'Vinta' : 'Vinte'}</span>
                ${draws ? `<span style="color:var(--amber);">⏸ ${draws} Pari/Sosp.</span>` : ''}
                <span style="color:var(--danger);">✕ ${losses} ${losses === 1 ? 'Persa' : 'Perse'}</span>
              </div>
              <div class="wl-bar">
                <div class="wl-seg-win" style="width:${wBarPct.toFixed(1)}%;"></div>
                <div class="wl-seg-draw" style="width:${dBarPct.toFixed(1)}%;"></div>
                <div class="wl-seg-loss" style="width:${lBarPct.toFixed(1)}%;"></div>
              </div>
            ` : ''}
            ${matchCount > 0 ? `
              <div class="score-mini-grid">
                <div class="score-mini-box">
                  <div class="lbl">% Vittorie</div>
                  <div class="val tabular">${winPct !== null ? `${winPct}%` : '—'}</div>
                  <div class="sub tabular">${wins}V – ${losses}S${draws ? ` – ${draws}P` : ''}</div>
                </div>
                <div class="score-mini-box">
                  <div class="lbl">Set V / P</div>
                  <div class="val tabular">${setsWon + setsLost ? `${setsWon} – ${setsLost}` : '—'}</div>
                  <div class="sub tabular">${setsWon + setsLost ? `${Math.round((setsWon / (setsWon + setsLost)) * 100)}% set vinti` : 'Nessun set'}</div>
                </div>
                <div class="score-mini-box">
                  <div class="lbl">Game V / P</div>
                  <div class="val tabular">${gamesWon + gamesLost ? `${gamesWon} – ${gamesLost}` : '—'}</div>
                  <div class="sub tabular">${gamesWon + gamesLost ? `Diff ${gamesWon - gamesLost >= 0 ? '+' : ''}${gamesWon - gamesLost}` : 'Nessun game'}</div>
                </div>
                <div class="score-mini-box">
                  <div class="lbl">Striscia</div>
                  <div class="val tabular">${curStreak ? `${curStreak}${curStreakType === 'win' ? 'V' : 'S'}` : '—'}</div>
                  <div class="sub tabular">Record: ${bestWinStreak}V di fila</div>
                </div>
              </div>
            ` : ''}
            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:${h2hList.length ? '12px' : '0'};">
              ${trainings ? `<span class="score-badge training tabular">🎾 ${trainings} ${trainings === 1 ? 'Allenamento' : 'Allenamenti'}</span>` : ''}
              ${(byType.singolo.w + byType.singolo.l + byType.singolo.d) ? `<span class="badge badge-muted tabular">Singolo: ${byType.singolo.w}V–${byType.singolo.l}S</span>` : ''}
              ${(byType.doppio.w + byType.doppio.l + byType.doppio.d) ? `<span class="badge badge-muted tabular">Doppio: ${byType.doppio.w}V–${byType.doppio.l}S</span>` : ''}
              ${(bySurface.clay.w + bySurface.clay.l + bySurface.clay.d) ? `<span class="badge badge-clay tabular">Terra: ${bySurface.clay.w}V–${bySurface.clay.l}S</span>` : ''}
              ${(bySurface.synth.w + bySurface.synth.l + bySurface.synth.d) ? `<span class="badge badge-free tabular">Sintetico: ${bySurface.synth.w}V–${bySurface.synth.l}S</span>` : ''}
            </div>
            ${h2hList.length ? `
              <div style="border-top:1px solid var(--border); padding-top:10px;">
                <div style="font-size:12px; font-weight:800; color:var(--ink-muted); margin-bottom:4px;">Bilancio per giocatore (nel periodo)</div>
                ${h2hList.map(([name, rec]) => {
                  const dec = rec.w + rec.l;
                  const pct = dec ? Math.round((rec.w / dec) * 100) : null;
                  const cls = rec.w > rec.l ? 'win' : rec.l > rec.w ? 'loss' : 'neutral';
                  return `
                    <div class="h2h-row">
                      <span style="font-weight:700; color:var(--ink);">${escapeHtml(name)}</span>
                      <span class="score-badge ${cls} tabular">${rec.w}V – ${rec.l}S${rec.d ? ` – ${rec.d}P` : ''}${pct !== null ? ` (${pct}%)` : ''}</span>
                    </div>`;
                }).join('')}
              </div>` : ''}
          </div>
        `;
      } else {
        scoreStatsHtml = `
          <div class="card" style="margin-bottom:12px; padding:13px 15px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
              <div>
                <div style="font-weight:800; font-size:14px;">Statistiche Risultati (Personali)</div>
                <div style="font-size:12.5px; color:var(--ink-muted); margin-top:2px;">Inserisci i punteggi delle tue partite passate per vedere % vittorie, set, game e bilanci per avversario.</div>
              </div>
              <span class="badge badge-muted">0 inseriti</span>
            </div>
          </div>
        `;
      }
    }

    // Build socio selector options
    const pSearch = state.reportPlayerSearch.trim().toLowerCase();
    const topSoci = state.playersDirectory.filter((p) => !pSearch || p.name.toLowerCase().includes(pSearch)).slice(0, 80);

    return `
      <!-- SOCIO SELECTOR CARD -->
      <div class="card" style="margin-bottom:12px;">
        <div class="section-title" style="margin-bottom:8px;">
          <span>Socio analizzato</span>
          ${state.reportPlayer !== state.profile?.name ? `<button id="resetMyReportBtn" class="pill" style="padding:4px 10px; font-size:11.5px;">Torna a ${escapeHtml(state.profile?.name)}</button>` : `<span class="badge badge-free">Il tuo profilo</span>`}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <select id="socioReportSelect" class="field-select" style="flex:1; min-width:200px; padding:10px 12px; font-size:14px; font-weight:700;">
            <option value="${escapeHtml(state.profile?.name)}" ${state.reportPlayer === state.profile?.name ? 'selected' : ''}>${escapeHtml(state.profile?.name)} (Tu)</option>
            <option value="__ALL__" ${state.reportPlayer === '__ALL__' ? 'selected' : ''}>Tutti i soci (Circolo intero)</option>
            ${topSoci.filter((p) => p.name !== state.profile?.name).map((p) => `<option value="${escapeHtml(p.name)}" ${state.reportPlayer === p.name ? 'selected' : ''}>${escapeHtml(p.name)} (${p.hours} ore)</option>`).join('')}
          </select>
        </div>
      </div>

      <!-- PERIOD FILTERS -->
      <div class="filter-row">
        <button class="pill ${state.reportPeriod === 'upcoming' ? 'active' : ''}" data-rep-p="upcoming">Prossime (${upcomingCount})</button>
        <button class="pill ${state.reportPeriod === 'future' ? 'active' : ''}" data-rep-p="future">Mese corr. & succ.</button>
        <button class="pill ${state.reportPeriod === 'all' ? 'active' : ''}" data-rep-p="all">Tutte (2025–2027)</button>
        <button class="pill ${state.reportPeriod === '2026' ? 'active' : ''}" data-rep-p="2026">Tutto il 2026</button>
        <button class="pill ${state.reportPeriod === '2025' ? 'active' : ''}" data-rep-p="2025">Tutto il 2025</button>
        <button id="exportCsvBtn" class="pill" style="background:var(--forest-light); color:var(--forest); border-color:transparent;">Esporta CSV</button>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Ore prenotate</div>
          <div class="kpi-value tabular">${totalHours}</div>
          <div class="kpi-sub">${filtered.filter((b) => b.lights).length} con luci · ${filtered.filter((b) => b.gameType === 'doppio').length} doppi</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Spesa stimata</div>
          <div class="kpi-value tabular">${fmtEuro(totalSpend)}</div>
          <div class="kpi-sub">Media ${fmtEuro(totalHours ? totalSpend / totalHours : 0)}/ora</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Campo preferito</div>
          <div class="kpi-value" style="font-size:20px;">${topCourt ? escapeHtml(topCourt[0]) : '—'}</div>
          <div class="kpi-sub">${topCourt ? `${topCourt[1]} ore (${Math.round((topCourt[1] / totalHours) * 100)}%)` : 'Nessun dato'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Partner top</div>
          <div class="kpi-value" style="font-size:18px;">${topPartner ? escapeHtml(topPartner[0]) : '—'}</div>
          <div class="kpi-sub">${topPartner ? `${topPartner[1]} partite insieme` : 'Nessun dato'}</div>
        </div>
      </div>

      ${scoreStatsHtml}

      <div class="card" style="margin-bottom:12px;">
        <div class="section-title">
          <span>Andamento mensile</span>
          <div class="segmented">
            <button class="${state.reportChartYear === 'all' ? 'active' : ''}" data-cy="all">Tutti</button>
            <button class="${state.reportChartYear === '2025' ? 'active' : ''}" data-cy="2025">2025</button>
            <button class="${state.reportChartYear === '2026' ? 'active' : ''}" data-cy="2026">2026</button>
          </div>
        </div>
        <div style="display:flex; gap:4px; overflow-x:auto; padding-bottom:6px;">
          ${chartMonths.map((ym) => {
            const m = byMonth[ym] || { count: 0 };
            const hPct = Math.round((m.count / maxMonthCount) * 100);
            const isSel = state.reportPeriod === ym;
            const color = isSel ? 'var(--clay)' : ym.startsWith('2025') ? '#5A8F7B' : ym >= currentYm ? 'var(--amber)' : 'var(--forest)';
            return `
              <button data-rep-p="${ym}" style="flex:0 0 auto; width:42px; border:none; background:${isSel ? 'var(--clay-light)' : 'transparent'}; border-radius:10px; padding:6px 2px; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:4px;">
                <span class="tabular" style="font-size:11.5px; font-weight:800; color:var(--ink);">${m.count}</span>
                <div style="height:92px; width:20px; display:flex; align-items:flex-end; background:var(--surface-alt); border-radius:6px; overflow:hidden;">
                  <div style="width:100%; height:${Math.max(m.count ? 8 : 0, hPct)}%; background:${color}; border-radius:6px 6px 0 0;"></div>
                </div>
                <span style="font-size:10.5px; font-weight:700; color:${isSel ? 'var(--clay)' : 'var(--ink-muted)'};">${MONTHS_SHORT[Number(ym.slice(5)) - 1]} '${ym.slice(2, 4)}</span>
              </button>`;
          }).join('')}
        </div>
      </div>

      <div class="report-grid">
        <div class="card">
          <div class="section-title"><span>Utilizzo per Campo</span></div>
          ${Object.entries(courtCounts).sort((a, b) => b[1] - a[1]).map(([c, n]) => `
            <div style="margin-bottom:10px;">
              <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:700; margin-bottom:4px;">
                <span>${escapeHtml(c)}</span>
                <span class="tabular">${n} ore (${Math.round((n / totalHours) * 100)}%)</span>
              </div>
              <div style="height:8px; background:var(--surface-alt); border-radius:99px; overflow:hidden;">
                <div style="height:100%; width:${Math.round((n / totalHours) * 100)}%; background:var(--clay); border-radius:99px;"></div>
              </div>
            </div>`).join('') || `<div style="color:var(--ink-subtle); font-size:13px;">Nessun dato nel periodo.</div>`}
        </div>

        <div class="card">
          <div class="section-title"><span>Compagni di Gioco</span></div>
          ${Object.entries(partnerCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([p, n]) => `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:7px 0; border-bottom:1px solid var(--border); font-size:13.5px;">
              <button data-jump-socio="${escapeHtml(p)}" style="background:none; border:none; padding:0; font:inherit; font-weight:600; color:var(--ink); cursor:pointer; text-align:left;">${escapeHtml(p)} →</button>
              <span class="badge badge-free tabular">${n} ${n === 1 ? 'partita' : 'partite'}</span>
            </div>`).join('') || `<div style="color:var(--ink-subtle); font-size:13px;">Nessun dato nel periodo.</div>`}
        </div>
      </div>

      <div class="card" style="margin-top:12px;">
        <div class="section-title"><span>Abitudini (Giorno × Fascia Oraria)</span></div>
        <div style="display:grid; grid-template-columns:52px repeat(7,1fr); gap:6px; text-align:center; font-size:12px;">
          <div></div>
          ${DAYS_MON.map((d) => `<div style="font-weight:700; color:var(--ink-muted);">${d.label}</div>`).join('')}
          ${['Matt.', 'Pom.', 'Sera'].map((lbl, bi) => `
            <div style="text-align:left; font-weight:600; color:var(--ink-muted); display:flex; align-items:center;">${lbl}</div>
            ${DAYS_MON.map((d) => {
              const v = heat[d.idx][bi];
              const alpha = v ? Math.max(0.2, v / maxHeat) : 0;
              return `<div class="tabular" style="height:30px; border-radius:8px; display:grid; place-items:center; font-weight:700; background:${v ? `rgba(24,71,56,${alpha.toFixed(2)})` : 'var(--surface-alt)'}; color:${alpha > 0.5 ? '#fff' : 'var(--ink)'};">${v || '·'}</div>`;
            }).join('')}
          `).join('')}
        </div>
      </div>

      <div class="card" style="margin-top:12px;">
        <div class="section-title" style="flex-wrap:wrap; gap:8px;">
          <span>Prenotazioni nel periodo (${filtered.length})</span>
          ${filtered.some((b) => b.date >= today) ? `<button id="exportAllFutureIcsBtn" class="pill" style="background:var(--forest-light); color:var(--forest); border-color:transparent; font-size:12px; padding:5px 10px;">Esporta future (.ics)</button>` : ''}
        </div>
        ${filtered.length ? (state.reportPeriod === 'upcoming' || state.reportPeriod === 'future' ? filtered : filtered.slice().reverse()).slice(0, 30).map((b) => {
          const dt = parseIsoDate(b.date);
          const isPast = b.date < today;
          const canScore = isMyReport && b.date <= today;
          const sc = isMyReport ? getScoreEntry(b) : null;
          const hasScore = Boolean(sc && (sc.score || sc.outcome || sc.notes));
          return `
            <div class="booking-item">
              <div style="display:flex; gap:12px; min-width:0;">
                <div class="booking-date-box ${isPast ? 'past' : ''}">
                  <div class="d tabular">${dt.getDate()}</div>
                  <div class="m">${MONTHS_SHORT[dt.getMonth()]} '${String(dt.getFullYear()).slice(2)}</div>
                </div>
                <div style="min-width:0;">
                  <div style="font-weight:800; font-size:14.5px;">${escapeHtml(b.court)} · <span class="tabular">${b.time}</span></div>
                  <div style="font-size:12.5px; color:var(--ink-muted); margin-top:2px;">${escapeHtml(b.players.join(', '))}</div>
                  ${isMyReport ? renderScoreSummaryHtml(sc) : ''}
                </div>
              </div>
              <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-end; flex-shrink:0;">
                <span class="badge ${isPast ? 'badge-muted' : 'badge-free'} tabular">${fmtEuro(b.estimatedCost)}</span>
                ${!isPast ? `<a href="${buildWhatsAppUrl(b)}" target="_blank" rel="noopener" class="btn-wa-soft" title="Condividi su WhatsApp">${WA_ICON_SVG}<span>WhatsApp</span></a>` : ''}
                ${!isPast ? `<button class="btn btn-ghost" style="padding:6px 10px; font-size:12px; border-radius:10px; color:var(--forest);" data-cal-booking="${escapeHtml(JSON.stringify({ date: b.date, time: b.time, hour: b.hour, court: b.court, gameType: b.gameType, players: b.players, lights: b.lights }))}">+ Calendario</button>` : ''}
                ${canScore ? `<button type="button" class="btn-score-soft ${hasScore ? 'has-score' : ''}" data-score-booking="${bookingScorePayload(b)}">${hasScore ? '✏️ Punteggio' : '+ Punteggio'}</button>` : ''}
              </div>
            </div>`;
        }).join('') : `<div style="color:var(--ink-subtle); font-size:13px;">Nessuna prenotazione nel periodo selezionato.</div>`}
      </div>
    `;
  }

  // ---------- FITP RANKING & TOURNAMENTS (PROFILE TAB) ----------
  async function loadFitpProfile({ forceRefresh = false } = {}) {
    if (!state.token || state.fitpLoading) return;
    state.fitpLoading = true;
    state.fitpError = '';
    if (forceRefresh && state.tab === 'profile') render();
    try {
      const data = await api(`/api/fitp/profile${forceRefresh ? '?refresh=1' : ''}`);
      state.fitpPlayer = data.player || null;
      state.fitpCandidates = data.candidates || [];
      state.fitpCustomLinked = Boolean(data.isCustomLinked);
      state.fitpTournaments = data.tournaments || [];
      state.fitpLoaded = true;
    } catch (err) {
      state.fitpError = err.message || 'Impossibile contattare il portale FITP';
      state.fitpLoaded = true;
    } finally {
      state.fitpLoading = false;
      if (state.tab === 'profile') render();
    }
  }

  function mapFitpAgeCode(ageCategory) {
    const s = String(ageCategory || '').trim().toLowerCase();
    const u = s.match(/^under\s*(\d+)$/);
    if (u) return `U${u[1].padStart(2, '0')}`;
    const o = s.match(/^over\s*(\d+)$/);
    if (o) return `O${o[1]}`;
    if (s === 'nor') return 'NOR';
    if (s === 'nof') return 'NOF';
    return '';
  }

  function isTournamentRelevant(t, player) {
    // Exclude youth-only tournaments for adult players (or if no youth player is linked)
    const ageCode = player ? mapFitpAgeCode(player.ageCategory) : '';
    const isYouthPlayer = /^U\d+$/.test(ageCode);
    if (t.isYouthOnly && !isYouthPlayer) return false;
    if (!player) return !t.isYouthOnly;

    if (ageCode && t.ageCodes && t.ageCodes.length) {
      const hasAge = t.ageCodes.includes(ageCode) ||
        (ageCode.startsWith('O') && (t.ageCodes.includes('NOR') || t.ageCodes.includes('NOF')));
      if (!hasAge) return false;
    }

    const rank = String(player.rank || '').trim().toUpperCase();
    if (!rank) return !t.isYouthOnly;
    if (t.circuit === 'TPRA') {
      // TPRA is targeted at 4th category / 4.NC (and 3.5 entry/expert)
      return !t.isYouthOnly && (rank.startsWith('4.') || rank === '3.5' || rank === 'NC');
    }
    if (t.rankCodes && t.rankCodes.length) {
      return t.rankCodes.includes(rank);
    }
    return !t.isYouthOnly;
  }

  function openFitpSearchSheet() {
    const initialQ = state.fitpPlayer ? state.fitpPlayer.fullName : (state.profile?.name || '');
    openSheet(`
      <div class="sheet-handle"></div>
      <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px; margin-bottom:12px;">
        <div>
          <span class="badge badge-free">Classifica FITP</span>
          <h3 style="margin:6px 0 2px; font-family:'Fraunces',serif; font-size:20px;">Collega scheda FITP</h3>
          <div style="font-size:13px; color:var(--ink-muted);">Cerca per cognome o nome sull'elenco agonisti FITP.</div>
        </div>
        <button id="closeFitpSearchBtn" class="btn btn-ghost" style="padding:7px 11px; border-radius:10px; font-size:13px;">Chiudi</button>
      </div>

      <div style="display:flex; gap:8px; margin-bottom:10px;">
        <input id="fitpSearchInput" class="field-input" type="search" value="${escapeHtml(initialQ)}" placeholder="Es. Rossi Mario..." style="flex:1;" />
        <button id="runFitpSearchBtn" type="button" class="btn btn-primary" style="padding:10px 14px;">Cerca</button>
      </div>
      <label style="display:flex; align-items:center; gap:7px; font-size:12.5px; color:var(--ink-muted); margin-bottom:12px; cursor:pointer;">
        <input id="fitpOnlyLiguriaChk" type="checkbox" checked />
        <span>Priorità Liguria (se non trovato cerca in tutta Italia)</span>
      </label>

      <div id="fitpSearchResults" style="display:grid; gap:8px; max-height:46vh; overflow-y:auto;"></div>

      ${state.fitpCustomLinked ? `
        <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border); text-align:center;">
          <button id="resetFitpBindingBtn" type="button" class="btn btn-ghost" style="font-size:12.5px; color:var(--danger);">Ripristina ricerca automatica (${escapeHtml(state.profile?.name)})</button>
        </div>` : ''}
    `);

    $('closeFitpSearchBtn').onclick = closeSheet;

    const renderCandidatesList = (players) => {
      const box = $('fitpSearchResults');
      if (!box) return;
      if (!players.length) {
        box.innerHTML = `<div style="text-align:center; padding:18px 8px; font-size:13px; color:var(--ink-muted);">Nessun tesserato FITP trovato. Prova solo con il cognome.</div>`;
        return;
      }
      box.innerHTML = players.map((pl, idx) => `
        <button type="button" class="fitp-cand-row" data-pick-fitp="${idx}">
          <div style="min-width:0;">
            <div style="font-weight:800; font-size:14px; color:var(--ink);">${escapeHtml(pl.fullName)}</div>
            <div style="font-size:12px; color:var(--ink-muted); margin-top:2px;">
              ${escapeHtml(pl.city || pl.province || pl.region)}${pl.province ? ` (${escapeHtml(pl.province)})` : ''}${pl.ageCategory ? ` · ${escapeHtml(pl.ageCategory)}` : ''}
            </div>
          </div>
          <span class="score-badge win tabular" style="font-size:13px;">${escapeHtml(pl.rank || '—')}</span>
        </button>
      `).join('');

      box.querySelectorAll('[data-pick-fitp]').forEach((btn) => {
        btn.onclick = async () => {
          const picked = players[Number(btn.dataset.pickFitp)];
          if (!picked) return;
          btn.disabled = true;
          try {
            const resp = await api('/api/fitp/player', {
              method: 'PUT',
              body: JSON.stringify({ id: picked.id, query: picked.fullName }),
            });
            state.fitpPlayer = resp.player || picked;
            state.fitpCandidates = resp.candidates || [];
            state.fitpCustomLinked = true;
            closeSheet();
            render();
            showToast(`Scheda FITP collegata: ${state.fitpPlayer.fullName} (${state.fitpPlayer.rank})`);
          } catch (err) {
            btn.disabled = false;
            showToast('Errore: ' + err.message);
          }
        };
      });
    };

    if (state.fitpCandidates && state.fitpCandidates.length) {
      renderCandidatesList(state.fitpCandidates);
    }

    const doSearch = async () => {
      const q = $('fitpSearchInput').value.trim();
      if (q.length < 2) return showToast('Inserisci almeno 2 caratteri');
      const box = $('fitpSearchResults');
      box.innerHTML = `<div style="text-align:center; padding:18px; font-size:13px; color:var(--ink-muted);">Ricerca su fitp.it in corso...</div>`;
      try {
        const onlyLig = $('fitpOnlyLiguriaChk').checked ? '1' : '0';
        const resp = await api(`/api/fitp/search?q=${encodeURIComponent(q)}&liguria=${onlyLig}`);
        renderCandidatesList(resp.players || []);
      } catch (err) {
        box.innerHTML = `<div style="text-align:center; padding:18px; font-size:13px; color:var(--danger);">${escapeHtml(err.message)}</div>`;
      }
    };

    $('runFitpSearchBtn').onclick = doSearch;
    $('fitpSearchInput').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } };

    if ($('resetFitpBindingBtn')) {
      $('resetFitpBindingBtn').onclick = async () => {
        try {
          const resp = await api('/api/fitp/player', { method: 'DELETE' });
          state.fitpPlayer = resp.player || null;
          state.fitpCandidates = resp.candidates || [];
          state.fitpCustomLinked = false;
          closeSheet();
          render();
          showToast('Ricerca automatica FITP ripristinata.');
        } catch (err) {
          showToast('Errore: ' + err.message);
        }
      };
    }
  }

  // ---------- PROFILE TAB ----------
  function renderProfileTab() {
    const p = state.profile;
    if (!state.fitpLoaded && !state.fitpLoading) {
      loadFitpProfile();
    }

    const fp = state.fitpPlayer;
    const yearNow = (p.serverDate || String(new Date().getFullYear())).slice(0, 4);

    // FITP Ranking Card HTML
    let fitpRankCardHtml = '';
    if (state.fitpLoading && !state.fitpLoaded) {
      fitpRankCardHtml = `
        <div class="card" style="margin-bottom:12px;">
          <div class="section-title"><span>Classifica FITP · Tennis</span></div>
          <div style="text-align:center; padding:18px 8px; font-size:13px; color:var(--ink-muted);">Ricerca classifica su fitp.it per <strong>${escapeHtml(p.name)}</strong>...</div>
        </div>`;
    } else if (fp) {
      const mTot = fp.matchesWon + fp.matchesLost;
      const mPct = mTot ? Math.round((fp.matchesWon / mTot) * 100) : null;
      fitpRankCardHtml = `
        <div class="card" style="margin-bottom:12px;">
          <div class="section-title" style="flex-wrap:wrap; gap:6px;">
            <span>Classifica FITP · Tennis</span>
            <div style="display:flex; gap:6px;">
              <button id="openFitpSearchBtn" type="button" class="pill" style="padding:4px 10px; font-size:11.5px;">Cambia</button>
              <button id="refreshFitpBtn" type="button" class="pill" style="padding:4px 10px; font-size:11.5px;" ${state.fitpLoading ? 'disabled' : ''}>${state.fitpLoading ? '...' : 'Aggiorna'}</button>
            </div>
          </div>

          <div class="fitp-rank-hero">
            <div class="fitp-rank-pill">
              <div class="rk-val tabular">${escapeHtml(fp.rank || '—')}</div>
              <div class="rk-cat">${escapeHtml(fp.category ? `${fp.category} Cat.` : 'FITP')}</div>
            </div>
            <div style="min-width:0; flex:1;">
              <div style="font-weight:800; font-size:15.5px; color:var(--ink);">${escapeHtml(fp.fullName)}</div>
              <div style="font-size:12.5px; color:var(--ink-muted); margin-top:2px;">
                ${escapeHtml(fp.city || fp.province || fp.region)}${fp.province ? ` (${escapeHtml(fp.province)})` : ''}${fp.ageCategory ? ` · ${escapeHtml(fp.ageCategory)}` : ''}
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:6px;">
                ${fp.bestRank ? `<span class="badge badge-amber tabular">Best: ${escapeHtml(fp.bestRank)}${fp.bestRankYear ? ` (${fp.bestRankYear})` : ''}</span>` : ''}
                ${mPct !== null ? `<span class="badge badge-free tabular">${mPct}% vittorie ${yearNow}</span>` : ''}
              </div>
            </div>
          </div>

          <div class="fitp-stats-strip">
            <div class="fitp-stat-box">
              <div class="lbl">Partite ${yearNow}</div>
              <div class="val tabular">${fp.matchesWon}V – ${fp.matchesLost}S</div>
            </div>
            <div class="fitp-stat-box">
              <div class="lbl">Set ${yearNow}</div>
              <div class="val tabular">${fp.setsWon} – ${fp.setsLost}</div>
            </div>
            <div class="fitp-stat-box">
              <div class="lbl">Game ${yearNow}</div>
              <div class="val tabular">${fp.gamesWon} – ${fp.gamesLost}</div>
            </div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <span style="font-size:11.5px; color:var(--ink-subtle);">
              ${state.fitpCandidates.length > 1 && !state.fitpCustomLinked ? `Trovati ${state.fitpCandidates.length} omonimi: verifica con "Cambia"` : 'Fonte: elenco agonisti fitp.it'}
            </span>
            <a href="${fp.profileUrl}" target="_blank" rel="noopener" style="font-size:12.5px; font-weight:800; color:var(--forest); text-decoration:none;">Scheda FITP ↗</a>
          </div>
        </div>`;
    } else {
      fitpRankCardHtml = `
        <div class="card" style="margin-bottom:12px;">
          <div class="section-title">
            <span>Classifica FITP · Tennis</span>
            <button id="refreshFitpBtn" type="button" class="pill" style="padding:4px 10px; font-size:11.5px;" ${state.fitpLoading ? 'disabled' : ''}>${state.fitpLoading ? '...' : 'Aggiorna'}</button>
          </div>
          <p style="font-size:13px; color:var(--ink-muted); margin:0 0 10px;">
            ${state.fitpError ? escapeHtml(state.fitpError) : `Nessuna tessera agonistica FITP trovata automaticamente per <strong>${escapeHtml(p.name)}</strong>.`}
          </p>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button id="openFitpSearchBtn" type="button" class="btn btn-primary" style="padding:9px 14px; font-size:13px;">Cerca manualmente su FITP</button>
            <a href="https://www.fitp.it/Campionati-tornei-e-classifiche/Classifiche/Ricerca-Giocatore?region=Liguria" target="_blank" rel="noopener" class="btn btn-ghost" style="padding:9px 14px; font-size:13px; text-decoration:none;">Apri fitp.it ↗</a>
          </div>
        </div>`;
    }

    // Relevant Tournaments (Imperia & Savona) Card HTML
    const allTours = state.fitpTournaments || [];
    const relevantTours = allTours.filter((t) => isTournamentRelevant(t, fp));
    const filteredTours = allTours.filter((t) => {
      if (state.fitpOnlyRelevant && !isTournamentRelevant(t, fp)) return false;
      if (state.fitpProvFilter !== 'all' && t.provinceCode !== state.fitpProvFilter) return false;
      if (state.fitpCircuitFilter !== 'all' && t.circuit !== state.fitpCircuitFilter) return false;
      return true;
    });

    const statusBadgeClass = (code) => {
      if (code === 'open') return 'score-badge win';
      if (code === 'live') return 'score-badge draw';
      return 'score-badge training';
    };

    const imCount = allTours.filter((t) => t.provinceCode === 'IM').length;
    const svCount = allTours.filter((t) => t.provinceCode === 'SV').length;

    const fitpToursCardHtml = `
      <div class="card" style="margin-bottom:12px;">
        <div class="section-title" style="flex-wrap:wrap; gap:6px;">
          <span>Tornei FITP · Imperia & Savona</span>
          <span class="badge badge-free tabular">${filteredTours.length} ${filteredTours.length === 1 ? 'torneo' : 'tornei'}</span>
        </div>

        <div class="filter-row" style="margin-bottom:8px;">
          <button type="button" class="pill ${state.fitpOnlyRelevant ? 'active' : ''}" data-fitp-rel="toggle">
            ${fp ? `Per la mia cat. (${fp.rank}) · ${relevantTours.length}` : `Adulti / Rilevanti (${relevantTours.length})`}
          </button>
          <button type="button" class="pill ${state.fitpProvFilter === 'all' ? 'active' : ''}" data-fitp-prov="all">IM + SV (${allTours.length})</button>
          <button type="button" class="pill ${state.fitpProvFilter === 'IM' ? 'active' : ''}" data-fitp-prov="IM">Imperia (${imCount})</button>
          <button type="button" class="pill ${state.fitpProvFilter === 'SV' ? 'active' : ''}" data-fitp-prov="SV">Savona (${svCount})</button>
          <button type="button" class="pill ${state.fitpCircuitFilter === 'FITP' ? 'active' : ''}" data-fitp-circ="FITP">Solo FITP</button>
          <button type="button" class="pill ${state.fitpCircuitFilter === 'TPRA' ? 'active' : ''}" data-fitp-circ="TPRA">Solo TPRA</button>
        </div>

        ${state.fitpLoading && !state.fitpLoaded ? `
          <div style="text-align:center; padding:18px 8px; font-size:13px; color:var(--ink-muted);">Caricamento tornei attivi e in programma (IM & SV)...</div>
        ` : filteredTours.length ? `
          <div>
            ${filteredTours.slice(0, 18).map((t) => {
              const rel = isTournamentRelevant(t, fp);
              const dateRange = t.startDate === t.endDate || !t.endDate ? t.startDate : `${t.startDate} – ${t.endDate}`;
              return `
                <div class="fitp-tour-item">
                  <div style="display:flex; flex-wrap:wrap; align-items:center; gap:5px;">
                    <span class="${statusBadgeClass(t.statusCode)}" style="font-size:11px; padding:2px 8px;">${escapeHtml(t.statusLabel)}</span>
                    <span class="badge ${t.provinceCode === 'IM' ? 'badge-clay' : 'badge-muted'}">${escapeHtml(t.provinceCode)}</span>
                    <span class="badge badge-muted">${escapeHtml(t.circuit)}</span>
                    ${fp && rel ? `<span class="badge badge-free">✓ Compatibile</span>` : ''}
                  </div>
                  <a href="${t.url}" target="_blank" rel="noopener" class="fitp-tour-title">${escapeHtml(t.name)}</a>
                  <div class="fitp-tour-meta">
                    <div>📍 ${escapeHtml(t.club)}${t.city ? ` · <strong>${escapeHtml(t.city)}</strong>` : ''}</div>
                    <div class="tabular" style="margin-top:2px;">
                      📅 ${escapeHtml(dateRange)}${t.rankRange ? ` · 🏅 ${escapeHtml(t.rankRange)}` : ''}${t.gender ? ` · ${escapeHtml(t.gender)}` : ''}
                    </div>
                  </div>
                </div>`;
            }).join('')}
          </div>
        ` : `
          <div style="text-align:center; padding:18px 8px; font-size:13px; color:var(--ink-muted);">
            Nessun torneo attivo o in programma con i filtri selezionati.${state.fitpOnlyRelevant && allTours.length ? ' Prova a disattivare il filtro classifica.' : ''}
          </div>
        `}

        <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:11.5px; color:var(--ink-subtle);">Portale Unico Competizioni FITP</span>
          <a href="https://www.fitp.it/Tornei/Ricerca-tornei?province=IM,SV&region=Liguria" target="_blank" rel="noopener" style="font-size:12.5px; font-weight:800; color:var(--forest); text-decoration:none;">Tutti i tornei IM & SV ↗</a>
        </div>
      </div>
    `;

    return `
      <div class="card" style="margin-bottom:12px; background:linear-gradient(135deg, #184738 0%, #245E4B 100%); color:#fff; border:none;">
        <div style="font-size:12px; opacity:0.8; text-transform:uppercase; letter-spacing:0.06em;">Tessera Socio CT Imperia</div>
        <div style="font-family:'Fraunces',serif; font-size:24px; font-weight:700; margin:4px 0 2px;">${escapeHtml(p.name)}</div>
        <div style="font-size:12.5px; opacity:0.8; margin-bottom:14px;">Utente: ${escapeHtml(p.username)}</div>
        <div style="display:flex; justify-content:space-between; align-items:flex-end;">
          <div>
            <div style="font-size:12px; opacity:0.78;">Crediti disponibili</div>
            <div class="tabular" style="font-size:30px; font-weight:800;">${fmtEuro(p.credits)}</div>
          </div>
          <a href="https://www.ctimperia.it/gestione/ricarica.php" target="_blank" rel="noopener" class="btn" style="background:#D8E84B; color:#16221D; padding:10px 15px; text-decoration:none; font-size:13.5px;">Ricarica Nexi</a>
        </div>
      </div>

      ${fitpRankCardHtml}

      ${fitpToursCardHtml}

      <div class="card" style="margin-bottom:12px;">
        <div class="section-title" style="flex-wrap:wrap; gap:6px;">
          <span>Cambio Profilo & Sessione</span>
          <span class="badge ${state.persistentStorage ? 'badge-free' : 'badge-amber'}">
            ${state.persistentStorage ? 'Volume persistente attivo' : 'Backup locale su dispositivo'}
          </span>
        </div>
        <p style="font-size:13px; color:var(--ink-muted); margin:0 0 12px;">
          ${state.persistentStorage
            ? 'I tuoi punteggi sono salvati sul volume persistente del server e copiati sul dispositivo.'
            : 'Volume Railway non ancora montato sul servizio: i tuoi punteggi restano al sicuro nel backup automatico su questo dispositivo e si risincronizzano automaticamente ad ogni accesso.'}
        </p>
        <div style="display:flex; gap:8px;">
          <button id="switchProfileBtn" class="btn btn-primary" style="flex:1;">Cambia profilo (Login)</button>
          <button id="logoutBtn" class="btn btn-ghost" style="color:var(--danger);">Esci</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:12px;">
        <div class="section-title"><span>Tariffe Campi · Soci 2026</span></div>
        <div style="display:grid; gap:8px; font-size:14px;">
          <div style="display:flex; justify-content:space-between;"><span>Singolo Adulti</span><strong class="tabular">€ 7,00 / giocatore</strong></div>
          <div style="display:flex; justify-content:space-between;"><span>Doppio Adulti</span><strong class="tabular">€ 5,00 / giocatore</strong></div>
          <div style="display:flex; justify-content:space-between;"><span>Singolo / Doppio Junior</span><strong class="tabular">€ 4,00 / € 3,00</strong></div>
          <div style="display:flex; justify-content:space-between;"><span>Supplemento Luci</span><strong class="tabular">€ 4,00 / ora campo</strong></div>
        </div>
      </div>

      <div class="card">
        <div class="section-title"><span>Circolo Tennis Imperia</span></div>
        <div style="font-size:13.5px; color:var(--ink-muted); line-height:1.6;">
          Via San Lazzaro 70, 18100 Imperia (Porto Turistico)<br />
          Tel. <a href="tel:0183650244" style="color:var(--forest); font-weight:700;">0183 650244</a> · info@ctimperia.it
        </div>
      </div>
    `;
  }

  // ---------- CALENDAR EXPORT HELPERS (Google, iCal/Apple, Outlook) ----------
  function buildCalendarData(b) {
    const [hhStr, mmStr = '00'] = String(b.time || `${String(b.hour).padStart(2, '0')}:00`).split(':');
    const startH = Number(hhStr);
    const startM = mmStr.padStart(2, '0');
    const endDt = parseIsoDate(b.date);
    let endH = startH + 1;
    if (endH >= 24) {
      endH = 0;
      endDt.setDate(endDt.getDate() + 1);
    }
    const endDateIso = `${endDt.getFullYear()}-${String(endDt.getMonth() + 1).padStart(2, '0')}-${String(endDt.getDate()).padStart(2, '0')}`;
    const startCompact = `${b.date.replace(/-/g, '')}T${String(startH).padStart(2, '0')}${startM}00`;
    const endCompact = `${endDateIso.replace(/-/g, '')}T${String(endH).padStart(2, '0')}${startM}00`;
    const startIso = `${b.date}T${String(startH).padStart(2, '0')}:${startM}:00`;
    const endIso = `${endDateIso}T${String(endH).padStart(2, '0')}:${startM}:00`;
    const title = `Tennis CT Imperia · ${b.court}`;
    const location = 'Circolo Tennis Imperia, Via San Lazzaro 70, 18100 Imperia';
    const playersStr = (b.players || []).join(', ');
    const details = `Partita ${b.gameType === 'doppio' ? 'Doppio' : 'Singolo'}\nGiocatori: ${playersStr}\nCampo: ${b.court}${b.lights ? '\nSupplemento luci attivo' : ''}`;

    const googleUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${startCompact}/${endCompact}&ctz=Europe/Rome&details=${encodeURIComponent(details)}&location=${encodeURIComponent(location)}`;
    const outlookLiveUrl = `https://outlook.live.com/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent&subject=${encodeURIComponent(title)}&startdt=${encodeURIComponent(startIso)}&enddt=${encodeURIComponent(endIso)}&body=${encodeURIComponent(details)}&location=${encodeURIComponent(location)}`;
    const outlookOfficeUrl = `https://outlook.office.com/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent&subject=${encodeURIComponent(title)}&startdt=${encodeURIComponent(startIso)}&enddt=${encodeURIComponent(endIso)}&body=${encodeURIComponent(details)}&location=${encodeURIComponent(location)}`;

    return { title, location, details, startCompact, endCompact, startIso, endIso, googleUrl, outlookLiveUrl, outlookOfficeUrl };
  }

  function icsEscape(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  function downloadIcsFile(bookingsList, filename) {
    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const events = bookingsList.map((b, idx) => {
      const c = buildCalendarData(b);
      return [
        'BEGIN:VEVENT',
        `UID:ctimperia-${b.date.replace(/-/g, '')}-${b.hour}-${idx}@ctimperia.it`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART;TZID=Europe/Rome:${c.startCompact}`,
        `DTEND;TZID=Europe/Rome:${c.endCompact}`,
        `SUMMARY:${icsEscape(c.title)}`,
        `DESCRIPTION:${icsEscape(c.details)}`,
        `LOCATION:${icsEscape(c.location)}`,
        'BEGIN:VALARM',
        'TRIGGER:-PT30M',
        'ACTION:DISPLAY',
        `DESCRIPTION:Promemoria ${icsEscape(c.title)}`,
        'END:VALARM',
        'END:VEVENT',
      ].join('\r\n');
    });

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//CT Imperia Mobile//Prenotazioni//IT',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:CT Imperia Prenotazioni',
      'X-WR-TIMEZONE:Europe/Rome',
      ...events,
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || 'ct-imperia-prenotazione.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('File calendario (.ics) pronto per iCal / Apple / Outlook');
  }

  function openCalendarSheet(b) {
    const c = buildCalendarData(b);
    const dt = parseIsoDate(b.date);
    const dateNice = `${DAYS_SHORT[dt.getDay()]} ${dt.getDate()} ${MONTHS_IT[dt.getMonth()]} ${dt.getFullYear()}`;
    openSheet(`
      <div class="sheet-handle"></div>
      <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px; margin-bottom:14px;">
        <div>
          <span class="badge badge-free">Aggiungi a calendario</span>
          <h3 style="margin:6px 0 2px; font-family:'Fraunces',serif; font-size:20px;">${escapeHtml(b.court)} · ${escapeHtml(b.time)}</h3>
          <div style="font-size:13px; color:var(--ink-muted);">${dateNice} · ${escapeHtml((b.players || []).join(', '))}</div>
        </div>
        <button id="closeCalSheetBtn" class="btn btn-ghost" style="padding:7px 11px; border-radius:10px; font-size:13px;">Chiudi</button>
      </div>

      <div style="display:grid; gap:10px;">
        <a href="${c.googleUrl}" target="_blank" rel="noopener" class="btn btn-primary" style="text-decoration:none; justify-content:flex-start; padding:13px 16px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <span>Google Calendar</span>
        </a>

        <button id="dlSingleIcsBtn" type="button" class="btn btn-clay" style="justify-content:flex-start; padding:13px 16px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>Apple Calendar / iCal (.ics)</span>
        </button>

        <a href="${c.outlookLiveUrl}" target="_blank" rel="noopener" class="btn btn-ghost" style="text-decoration:none; justify-content:flex-start; padding:13px 16px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="5" width="18" height="14" rx="2"/><polyline points="3 7 12 13 21 7"/></svg>
          <span>Outlook.com / Hotmail</span>
        </a>

        <a href="${c.outlookOfficeUrl}" target="_blank" rel="noopener" class="btn btn-ghost" style="text-decoration:none; justify-content:flex-start; padding:13px 16px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="5" width="18" height="14" rx="2"/><polyline points="3 7 12 13 21 7"/></svg>
          <span>Outlook 365 (Microsoft lavoro)</span>
        </a>
      </div>
      <p style="font-size:12px; color:var(--ink-subtle); margin:12px 0 0; text-align:center;">
        Su iPhone il file <strong>.ics</strong> apre direttamente Apple Calendar con promemoria 30 min prima.
      </p>
    `);
    $('closeCalSheetBtn').onclick = closeSheet;
    $('dlSingleIcsBtn').onclick = () => {
      downloadIcsFile([b], `ct-imperia-${b.date}-${String(b.hour).padStart(2, '0')}h.ics`);
      closeSheet();
    };
  }

  function exportCsv() {
    const isMy = state.reportPlayer === state.profile?.name;
    const csvCell = (v) => `"${String(v || '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const header = isMy
      ? ['Data', 'Ora', 'Campo', 'Tipo', 'Giocatori', 'Luci', 'CostoStimatoEUR', 'Esito', 'Punteggio', 'Note']
      : ['Data', 'Ora', 'Campo', 'Tipo', 'Giocatori', 'Luci', 'CostoStimatoEUR'];
    const rows = state.bookings.map((b) => {
      const base = [b.date, b.time, b.court, b.gameType, csvCell(b.players.join(', ')), b.lights ? 'Si' : 'No', b.estimatedCost.toFixed(2)];
      if (!isMy) return base;
      const sc = getScoreEntry(b);
      const out = sc ? (sc.outcome || parseScoreString(sc.score).suggestedOutcome) : '';
      const outLabel = out ? outcomeMeta(out).label : '';
      return [...base, csvCell(outLabel), csvCell(sc ? sc.score : ''), csvCell(sc ? sc.notes : '')];
    });
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    a.download = `ct-imperia-${(state.reportPlayer || 'report').replace(/\s+/g, '_')}-${state.reportPeriod}.csv`;
    a.click();
    showToast('Report CSV scaricato');
  }

  function openSheet(html) { $('sheetContent').innerHTML = html; $('sheetBackdrop').classList.add('open'); }
  function closeSheet() { $('sheetBackdrop').classList.remove('open'); }

  function render() {
    updateHeader();
    const mc = $('mainContent');
    if (state.tab === 'book') mc.innerHTML = renderBookTab();
    else if (state.tab === 'mine') mc.innerHTML = renderMineTab();
    else if (state.tab === 'reports') mc.innerHTML = renderReportsTab();
    else if (state.tab === 'profile') mc.innerHTML = renderProfileTab();
    bindViewEvents();
  }

  function bindViewEvents() {
    const mc = $('mainContent');
    mc.querySelectorAll('[data-date]').forEach((el) => { el.onclick = () => loadSchedule(el.dataset.date); });
    if ($('customDateInput')) $('customDateInput').onchange = () => $('customDateInput').value && loadSchedule($('customDateInput').value);
    mc.querySelectorAll('[data-filter-free]').forEach((el) => { el.onclick = () => { state.filterOnlyFree = !state.filterOnlyFree; render(); }; });
    mc.querySelectorAll('[data-surface]').forEach((el) => { el.onclick = () => { state.filterSurface = el.dataset.surface; render(); }; });
    mc.querySelectorAll('[data-band]').forEach((el) => { el.onclick = () => { state.filterBand = state.filterBand === el.dataset.band ? 'all' : el.dataset.band; render(); }; });
    mc.querySelectorAll('[data-view]').forEach((el) => { el.onclick = () => { state.viewMode = el.dataset.view; render(); }; });
    mc.querySelectorAll('[data-book-court]').forEach((el) => { el.onclick = () => openBookSheet(Number(el.dataset.bookCourt), el.dataset.bookName, Number(el.dataset.bookHour), el.dataset.bookTime); });
    mc.querySelectorAll('[data-mine-court]').forEach((el) => { el.onclick = () => openMineSlotSheet(Number(el.dataset.mineCourt), el.dataset.mineName, Number(el.dataset.mineHour), el.dataset.mineTime, el.dataset.minePlayers, el.dataset.mineCancel === '1'); });
    mc.querySelectorAll('[data-occ-info]').forEach((el) => { el.onclick = () => showToast(el.dataset.occInfo); });
    mc.querySelectorAll('[data-mine-tab]').forEach((el) => { el.onclick = () => { state.mineFilter = el.dataset.mineTab; render(); }; });
    mc.querySelectorAll('[data-mine-yr]').forEach((el) => { el.onclick = () => { state.mineYearFilter = el.dataset.mineYr; render(); }; });
    if ($('mineSearchInput')) $('mineSearchInput').oninput = (e) => { state.mineSearch = e.target.value; render(); };
    if ($('refreshMineBtn')) $('refreshMineBtn').onclick = () => loadReports(state.profile?.name);
    mc.querySelectorAll('[data-cal-booking]').forEach((el) => {
      el.onclick = () => {
        try { openCalendarSheet(JSON.parse(el.dataset.calBooking)); } catch (_) {}
      };
    });
    mc.querySelectorAll('[data-score-booking]').forEach((el) => {
      el.onclick = () => {
        try { openScoreSheet(JSON.parse(el.dataset.scoreBooking)); } catch (_) {}
      };
    });
    if ($('exportAllFutureIcsBtn')) {
      $('exportAllFutureIcsBtn').onclick = () => {
        const today = state.profile?.serverDate || new Date().toISOString().slice(0, 10);
        const fut = state.bookings.filter((b) => b.date >= today);
        if (!fut.length) return showToast('Nessuna prenotazione futura da esportare');
        downloadIcsFile(fut, `ct-imperia-prossime-${today}.ics`);
      };
    }
    mc.querySelectorAll('[data-cancel-booking]').forEach((el) => {
      el.onclick = async () => {
        const [date, hour, campoId] = el.dataset.cancelBooking.split('|');
        if (!confirm(`Annullare la prenotazione del ${date} alle ${hour}:00?`)) return;
        try {
          await api('/api/cancel', { method: 'POST', body: JSON.stringify({ date, hour: Number(hour), campoId: Number(campoId) }) });
          showToast('Prenotazione annullata.');
          loadReports(state.profile?.name);
        } catch (err) { showToast('Errore: ' + err.message); }
      };
    });
    if ($('socioReportSelect')) $('socioReportSelect').onchange = (e) => loadReports(e.target.value);
    if ($('resetMyReportBtn')) $('resetMyReportBtn').onclick = () => loadReports(state.profile?.name);
    mc.querySelectorAll('[data-jump-socio]').forEach((el) => { el.onclick = () => loadReports(el.dataset.jumpSocio); });
    mc.querySelectorAll('[data-rep-p]').forEach((el) => {
      el.onclick = () => { state.reportPeriod = state.reportPeriod === el.dataset.repP ? 'all' : el.dataset.repP; render(); };
    });
    mc.querySelectorAll('[data-cy]').forEach((el) => { el.onclick = () => { state.reportChartYear = el.dataset.cy; render(); }; });
    if ($('exportCsvBtn')) $('exportCsvBtn').onclick = exportCsv;

    if ($('openFitpSearchBtn')) $('openFitpSearchBtn').onclick = openFitpSearchSheet;
    if ($('refreshFitpBtn')) $('refreshFitpBtn').onclick = () => loadFitpProfile({ forceRefresh: true });
    mc.querySelectorAll('[data-fitp-rel]').forEach((el) => {
      el.onclick = () => { state.fitpOnlyRelevant = !state.fitpOnlyRelevant; render(); };
    });
    mc.querySelectorAll('[data-fitp-prov]').forEach((el) => {
      el.onclick = () => { state.fitpProvFilter = el.dataset.fitpProv; render(); };
    });
    mc.querySelectorAll('[data-fitp-circ]').forEach((el) => {
      el.onclick = () => {
        state.fitpCircuitFilter = state.fitpCircuitFilter === el.dataset.fitpCirc ? 'all' : el.dataset.fitpCirc;
        render();
      };
    });

    const doLogout = async () => {
      await api('/api/logout', { method: 'POST' }).catch(() => {});
      logoutLocal();
      showToast('Disconnesso. Accedi con un altro profilo.');
    };
    if ($('logoutBtn')) $('logoutBtn').onclick = doLogout;
    if ($('switchProfileBtn')) $('switchProfileBtn').onclick = doLogout;
  }

  $('sheetBackdrop').addEventListener('click', (e) => { if (e.target === $('sheetBackdrop')) closeSheet(); });
  $('creditPill').addEventListener('click', () => switchTab('profile'));
  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.nav-tab, .nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    render();
  }
  document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  async function refreshCurrentView() {
    if (!state.token) return;
    if (state.tab === 'book') {
      await Promise.all([
        loadSchedule(state.selectedDate || state.profile?.serverDate),
        loadWeather(),
      ]);
    } else if (state.tab === 'profile') {
      await Promise.all([
        loadSchedule(state.selectedDate || state.profile?.serverDate),
        loadFitpProfile({ forceRefresh: true }),
      ]);
    } else if (state.tab === 'mine') {
      await loadReports(state.profile?.name);
    } else if (state.tab === 'reports') {
      await loadReports(state.reportPlayer || state.profile?.name);
    }
    showToast('Dati aggiornati in tempo reale');
  }

  if ($('refreshNowBtn')) {
    $('refreshNowBtn').addEventListener('click', refreshCurrentView);
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('loginError');
    const btn = $('loginBtn');
    errEl.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = 'Accesso in corso...';
    try {
      const username = $('usernameInput').value.trim();
      const data = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username, password: $('passwordInput').value }),
      });
      state.token = data.token;
      state.profile = data.profile;
      state.reportPlayer = data.profile.name;
      state.selectedDate = data.profile.serverDate;
      state.schedule = data.todaySchedule || [];
      state.persistentStorage = Boolean(data.persistentStorage);
      await syncScoresWithServer(data.scores || {});
      markUpdated(data.updatedAt);
      sessionStorage.setItem('ct_token', data.token);
      saveRecentAccount(username, data.profile.name);
      $('loginView').classList.add('hidden');
      $('appView').classList.remove('hidden');
      render();
      loadWeather();
      showToast(`Benvenuto, ${data.profile.name}!`);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Accedi al pannello';
    }
  });

  renderRecentAccountsOnLogin();
})();
