# Installazione da zero

Questa procedura è stata **eseguita davvero il 07/12/2026**, in una copia pulita
del repository, su macOS 27 con 24 GB di RAM. I numeri qui sotto sono misurati,
non stimati: è la prova che il software si costruisce partendo dal solo
repository, senza nessuno strumento o servizio di terze parti usato in passato
per svilupparlo.

## Requisiti

| | Versione provata |
|---|---|
| Node.js | 26.13.0 |
| Bun | 1.4.4 (gestore dei pacchetti, **non** `npm install`: il lockfile è `bun.lock`) |
| RAM | **almeno 16 GB** per la build completa, vedi il punto 3 |
| Spazio libero su disco | ≥ 2 GB (la build ne pretende 1,5 liberi e si ferma se non li trova) |

Per le app mobili servono anche Xcode (iOS) e Android Studio con il JDK
(Android). Non servono per la build web.

## 1. Clone

```bash
git clone https://github.com/Ediliziaio/edilizia-in-cloud.git
cd edilizia-in-cloud
```

## 2. Dipendenze

```bash
bun install --frozen-lockfile
```

Misurato: **1.239 pacchetti in 4,4 secondi** (con la cache di Bun già calda; a
freddo dipende dalla rete). Il lockfile è bloccato: nessuna dipendenza cambia
versione da sola, ed è lo stesso comando che usano i nove job del CI.

## 3. Build

```bash
BUILD_MAX_RSS_MB=14336 BUILD_HEAP_MB=12288 npm run build:fast
```

Misurato: **12.235 moduli trasformati, 1 minuto e 6 secondi**, risultato in
`dist/` (6.596 file, 534 MB comprese le immagini e i font).

**Il limite di memoria va alzato a mano, e il perché va saputo.** Il progetto ha
un suo guardiano (`scripts/build-memory/bundle.mjs`) che ferma la build in modo
controllato se l'albero dei processi supera un tetto, per default 8.192 MiB —
lo stesso limite del builder di Cloudflare Pages, così un problema di memoria si
vede in locale invece di far fallire il rilascio. Alla prova del 07/12/2026 la
build locale ha superato quel tetto (8.372 MiB) e si è fermata da sé, con un
messaggio chiaro; rialzato a 14.336 MiB è andata a termine senza fatica.

Non è un difetto: è la ragione per cui i dizionari delle dieci lingue (578.560
righe di TypeScript) in fase di build vengono pubblicati come JSON e scaricati
quando la lingua serve, invece di essere analizzati come codice da Rollup. Senza
quell'accorgimento la build su Cloudflare andava in «heap out of memory».

Variante completa, che aggiunge il prerender delle pagine pubbliche e la
generazione delle rotte:

```bash
BUILD_MAX_RSS_MB=14336 npm run build
```

## 4. Avvio in sviluppo

```bash
cp .env.example .env
# compilare almeno VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, VITE_SUPABASE_PROJECT_ID
npm run dev          # http://localhost:5173
```

`.env.example` elenca una quarantina di variabili con valori finti e un commento
che spiega a cosa serve ognuna. **Le tre variabili `VITE_SUPABASE_*` sono le sole
necessarie per avviare l'interfaccia**; tutte le altre accendono singole
funzioni e, lasciate vuote, le spengono in modo ordinato. Quali siano, e cosa si
perde senza, è in `docs/integrazioni-esterne.md`.

Senza un progetto Supabase a cui puntare l'interfaccia si avvia ma non si entra:
il database è l'unica dipendenza davvero indispensabile.

## 5. Controlli

```bash
npm run test:critical      # i gruppi di test che non devono mai essere rossi
npm run typecheck:ci       # controllo dei tipi col cricchetto, come in CI
npm run lint:ci
npm run test:e2e           # Playwright (richiede: npm run test:e2e:install)
```

## 6. Database

Lo schema completo è nel repository: 6.562 migrazioni in
`supabase/migrations/`, applicabili in ordine su un PostgreSQL vuoto — il
workflow CI `migration-history` ricostruisce il database da zero a ogni push, ed
è la prova che l'elenco è completo e coerente. Le 523 edge function stanno in
`supabase/functions/`, scritte in TypeScript per Deno.

## Cosa dimostra questa prova

Partendo dal solo contenuto del repository, con strumenti pubblici e gratuiti
(Git, Node, Bun) e nessun account presso terzi, si ottiene l'applicazione
compilata e pronta da servire. Nessun passaggio richiede Lovable, né alcun altro
ambiente in cui il software sia stato sviluppato in passato.
