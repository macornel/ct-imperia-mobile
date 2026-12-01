# CT Imperia Mobile — Portale Prenotazioni & Report (2025–2027)

Interfaccia web mobile-first (PWA) e proxy Node.js (**zero dipendenze**, **nessuna credenziale hard-coded**) per il portale di prenotazione campi del **Circolo Tennis Imperia** (`https://www.ctimperia.it/`).

## Deploy gratuito in 1 click (HTTPS pronto per iPhone)

- **Render.com (Free Tier · Europa Francoforte)**: [Deploy to Render](https://render.com/deploy?repo=https://github.com/macornel/ct-imperia-mobile)
- **Railway.app (Hobby / Free Trial)**: [Deploy on Railway](https://railway.com/new/github?repo=https://github.com/macornel/ct-imperia-mobile)

Una volta pubblicato, apri l'URL HTTPS su Safari/Chrome da iPhone e seleziona **Condividi → Aggiungi alla schermata Home** per usarlo come app nativa.

## Funzionalità
- **Login, Logout e Cambio Profilo reali**: autenticazione diretta su `ctimperia.it` tramite `/prenota/serverside/login.php` con sessione temporanea in memoria (nessuna password salvata sul server).
- **Prenotazione e annullamento in tempo reale**: disponibilità live dei 7 campi, filtro superficie/fascia oraria, vista *Per Campo* o *Griglia*, Singolo/Doppio (2 ore consecutive), ricerca su tutti i soci, verifica supplemento luci e annullamento con rimborso crediti.
- **Aggiornamento live**: barra sempre visibile con pulsante **Aggiorna** e orario esatto dell'ultimo aggiornamento dal portale.
- **Report multi-mese e multi-socio (2025–2027)**: selettore per vedere i report di qualsiasi socio del circolo (o dell'intero circolo), andamento mensile, campi preferiti, compagni di gioco, heatmap settimanale ed export CSV.

## Avvio locale
```bash
npm start
```
Server in ascolto su `http://localhost:3000` (healthcheck su `/health`).
