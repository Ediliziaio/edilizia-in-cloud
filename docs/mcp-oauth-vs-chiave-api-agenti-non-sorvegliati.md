# MCP: rinnovo del token OAuth o chiave API, per un agente che lavora senza nessuno davanti

11/12/2026 — sezione 9 del masterprompt MP-MCP ("Paletti per l'agente"), ultimo
punto: perché i connettori AI (Claude, ChatGPT…) passano da OAuth e non da una
chiave API, e cosa questo comporta per un agente che scrive da solo, a livello
"operativo" o "proponi", senza che nessuno guardi lo schermo in quel momento.

## Le due strade che esistono già nel codice

`supabase/functions/platform-mcp/index.ts` accetta due modi di autenticarsi,
entrambi già implementati, non alternative teoriche:

- **Chiave API** (`x-api-key: eic_live_…`) — un segreto statico, generato una
  volta nella pagina Integrazioni, con `expires_at` opzionale (quasi sempre
  nullo: non scade mai da sola) e `is_active` come unico interruttore. Chi la
  possiede resta autenticato finché un amministratore non la disattiva a mano.
- **OAuth** (`Authorization: Bearer eyJ…`, un JWT emesso da Supabase quando
  l'utente autorizza Claude/ChatGPT dalla pagina di consenso) — un token che
  scade da solo in circa un'ora; il client (Claude, ChatGPT) lo rinnova da
  solo con un `refresh_token` ottenuto una volta al consenso, senza che questo
  server se ne occupi. Qui il controllo non è "il token è valido" (lo è quasi
  sempre, per il rinnovo automatico): è `mcp_oauth_grants.revoked_at` —
  **indipendente dalla validità del token** — più, da questo mese, l'
  interruttore generale di pausa e, da questa sessione, i tetti per strumento/
  destinatario.

## Perché OAuth per i connettori AI, non la chiave API

Il masterprompt lo sceglie per un motivo preciso, non per moda: un agente che
lavora senza sorveglianza (livello "operativo" o "proponi", magari di notte,
magari per ore) deve poter essere **fermato subito e per sempre**, non solo
"fino alla prossima volta che gira il token".

- **Una chiave API compromessa resta valida finché qualcuno non la revoca a
  mano.** Non ha un orologio che la obbliga a farsi vedere di nuovo: se nessuno
  se ne accorge, lavora indefinitamente con gli stessi permessi.
- **Un grant OAuth, anche MAI revocato esplicitamente, smette di lavorare da
  solo se il consenso a monte (su Claude/ChatGPT, o lato Supabase) viene
  tolto**, perché il rinnovo del token si interrompe lì — un secondo punto di
  arresto che la chiave API non ha.
- **La revoca di un grant OAuth (`revoked_at`) è verificata ad OGNI chiamata**,
  dentro `mcp_authorize_principal` — esattamente lo stesso punto, introdotto
  in questa sessione, dove ora si controlla anche l'interruttore generale di
  pausa. Un agente "operativo"/"proponi" che gira per ore passa da lì ad ogni
  singola azione: non c'è una finestra in cui un token già emesso continua a
  lavorare dopo la revoca, perché qui non si controlla il token in sé (la sua
  firma/scadenza), si controlla il grant che gli sta dietro.
- **Le chiavi API restano per l'uso programmato classico** (uno script
  dell'azienda, un'integrazione server-to-server con un responsabile umano
  identificato): lì chi la crea sa cos'è e il rischio di "nessuno se ne
  accorge" è minore, perché non c'è un modello linguistico che decide da solo
  cosa chiamare. Per questo i due tetti nuovi di questa sessione (tetto per
  strumento, tetto per destinatario) sono **solo su `mcp_oauth_grants`**: sono
  pensati per un agente autonomo, non per uno script che fa sempre la stessa
  chiamata prevista.

## Cosa NON fa, oggi, l'interruttore di pausa e i tetti

Pausa generale e tetti (sezione 9, completati in questa sessione — vedi
`STATUS.md`) si applicano a **entrambi** i tipi di collegamento per la pausa
(un conto-azienda in pausa blocca anche le chiavi API), ma i tetti per
strumento/destinatario restano solo OAuth, per il motivo sopra. Chi vuole lo
stesso tetto su una chiave API deve oggi abbassare i tre tetti globali
esistenti (per-minuto, per-giorno, azioni sensibili/giorno) sulla riga della
chiave: non c'è, e non è previsto in questo giro, un `tetto_per_strumento`
anche per `api_keys`.
