# Motore planimetrie online (render Cycles + DWG)

Il servizio esegue il render fotorealistico Blender Cycles e la lettura DWG delle
planimetrie su **Cloudflare Containers**, nello stesso account del frontend.
La presenza del codice nel repository non certifica un deploy attivo: vanno
completati i passi di attivazione e provato un calcolo reale.

Il gestionale offre anche il path tracing GPU **nel browser**, senza questo
servizio e senza crediti render, quando sono disponibili WebGL2 e colori in
virgola mobile. Usa la scena e i modelli nativi, i campioni delle finiture e
consente download e inclusione nel PDF. I relativi test non costituiscono una
prova di Blender sul server. Il plugin Blender su localhost è un terzo percorso,
riservato allo sviluppo e disabilitato nelle build di produzione.

## Come funziona

```
browser ──(1) biglietto──▶ funzione Supabase planimetria-motore
           permesso «Render AI», 1 credito render (solo per il render)
browser ──(2) GLB o DWG + biglietto──▶ Worker eic-planimetria-motore ─▶ container
container ──(3) solo se il render fallisce: esito firmato──▶ planimetria-motore ─▶ rimborso
```

- Il container non ha chiavi del database: vale solo il biglietto firmato
  (`shared/planimetrie/bigliettoMotore.ts`, HMAC-SHA256), una volta sola, per
  10 minuti, per una sola operazione.
- Il Worker verifica firma, operazione, metodo e origine prima di scegliere
  un'istanza. L'oggetto Durable `biglietti`, nello stesso binding, registra il
  consumo atomicamente in SQLite senza avviare Blender: una replica o un riavvio
  non rendono riutilizzabile il biglietto. Non servono nuove migrazioni o binding.
- Un lavoro alla volta per istanza, fino a 3 istanze. Occupato → 429; l'app
  chiede un biglietto nuovo e riprova (il credito del primo torna indietro).
- Il DWG è gratuito, come `cad-leggi-commessa`.
- Anche i rifiuti del render per header o GLB non valido regolano l'addebito.
  La callback firmata ha al massimo tre tentativi; lo stato `confermato` richiede
  la risposta del registro crediti, altrimenti la risposta segnala `in_attesa`.
  Un biglietto già rimborsato non può avviare un altro lavoro.
- `GET /health` e i preflight CORS si chiudono nel Worker senza accendere un
  container. La risposta health descrive l'ingresso configurato, non una prova
  del calcolo Blender. I PNG riusciti espongono `X-Render-Immagine` con SHA-256.

## Costi (misurati il 23/11/2026)

Lo script limita il campionamento (90 s «rapida», 135 s «alta») e poi applica il
denoiser, quindi il tempo non cresce con una CPU lenta: provato con 2 thread,
1920×1280 «alta» d'interni in 146 s, stesso risultato di 18 core.

| | Durata | Costo Cloudflare (4 vCPU, 12 GB) |
|---|---|---|
| Render «rapida» | ~1,5 min | ~$0,01 |
| Render «alta» | ~2,5 min | ~$0,017 |
| DWG → tavola | 5–20 s | < $0,002 |
| Fermo | — | $0 (si spegne dopo 4 minuti) |

Ogni render scala **1 credito render** dall'azienda, come il Render AI: il
costo vero è una frazione del prezzo del credito.

## Attivazione (una volta)

1. Cloudflare, piano **Workers Paid** (5 $/mese). Token API con permessi
   *Workers Scripts: Edit* e *Containers: Edit*.
2. Generare un segreto comune di 64 caratteri casuali, conservarlo nel gestore
   dei segreti e impostare GitHub → Settings → Secrets:
   `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
   `PLANIMETRIE_MOTORE_SEGRETO`, `SUPABASE_ACCESS_TOKEN`. Il token Supabase deve
   poter aggiornare i segreti delle Edge Functions nel progetto configurato. Non inserire i valori in codice, log o argomenti
   della riga di comando.
3. Impostare la stessa configurazione nei due runtime:
   - Il workflow `Planimetria motore` verifica i quattro segreti richiesti, esegue
     i test del bootstrap e pubblica con Wrangler **4.159.0**
     `deploy --secrets-file`. Il file JSON temporaneo ha permessi 0600 ed è
     eliminato all'uscita. Una configurazione mancante fa fallire il job.
   - Callback `PLANIMETRIE_MOTORE_ESITO_URL` e origini
     `PLANIMETRIE_APP_ORIGINS` sono valori pubblici in
     `cloudflare/wrangler.jsonc`. Per un altro progetto, aggiornare callback e
     origini HTTPS esatte (separate da virgola, senza percorsi o wildcard).
     Il Worker inoltra esplicitamente questi due valori e il segreto al
     container tramite `envVars` di Containers **0.3.7**: i binding del Worker
     da soli non diventano variabili del processo Node.
   - Dopo il deploy, `deploy-sync.mjs health` legge il sottodominio pubblico da
     `GET /accounts/{account}/workers/subdomain` e deriva l’URL del Worker
     `eic-planimetria-motore`. Verifica `/health` senza biglietti e senza avviare
     un container: richiede `ok=true`, `configurato=true`, `componente=ingresso`.
     Non è un collaudo Blender e non attiva il flag del frontend.
   - Solo dopo questo controllo, `deploy-sync.mjs sync` usa Supabase CLI
     **2.109.1**, come la CI del repository, per aggiornare esattamente due
     segreti delle funzioni nel progetto `rsbrguhkodgnqfomrevo`:
     `PLANIMETRIE_MOTORE_SEGRETO` (lo stesso caricato da Wrangler) e
     `PLANIMETRIE_MOTORE_URL` (l’URL appena derivato). La CLI legge un file env
     temporaneo 0600 tramite `--env-file`; i valori non passano negli argv e
     l’output della CLI non viene stampato. Token solo nell’ambiente del
     processo, cleanup in `finally` e trap del job anche in caso di errore.
     Nessun altro segreto, record aziendale o schema viene modificato.
4. Dopo un collaudo reale riuscito, Cloudflare Pages:
   `VITE_PLANIMETRIE_MOTORE_ONLINE=1`, poi un deploy. Il render passa al server
   con un credito per vista e si abilita il percorso DWG remoto. Il token usato
   per modificare questa configurazione Pages richiede anche *Cloudflare Pages:
   Edit*.

Prima dell'ultimo passo resta disponibile il calcolo nel browser sui dispositivi
compatibili; prima del terzo la funzione remota risponde 503 («non ancora attivo»).
Anche il Worker risponde 503, senza allocare un container, se segreto, callback
o origini sono assenti/non validi. Non basta poter leggere l'elenco dei Worker:
il token deve consentire il deploy di Worker e Containers sullo stesso account.

L’ordine è **deploy Worker e container → controllo dell’ingresso HTTP →
sincronizzazione dei due segreti Supabase**. Se metadata, health o sincronizzazione
falliscono, il workflow fallisce e il flag del frontend resta invariato. Una
sincronizzazione fallita può lasciare temporaneamente i runtime con chiavi diverse:
non abilitare il motore e rieseguire il workflow dopo aver corretto la configurazione.
Una rotazione aggiorna il segreto GitHub e riesegue questa stessa sequenza.
L’attivazione al passo 4 resta manuale e richiede un render remoto reale riuscito.

## Test della sincronizzazione senza credenziali

```bash
node --test services/planimetria-motore/deploy-sync.test.mjs
```

Le prove usano risposte HTTP e CLI simulate: controllano metadata e URL pubblici,
health limitato all’ingresso, file 0600 con soli due valori, assenza dei segreti
negli argv, cleanup su successo/errore e ordine dei passi del workflow. Non
chiamano le API Cloudflare/Supabase né leggono credenziali reali. Le specifiche
sono le [API Workers subdomain](https://developers.cloudflare.com/api/resources/workers/subresources/subdomains/methods/get/)
e [Supabase secrets set](https://supabase.com/docs/reference/cli/supabase-secrets-set).

## Test del bootstrap cloud

Da `services/planimetria-motore/cloudflare`, con Node 24:

```bash
npm ci --no-audit --no-fund
npm test
```

I test caricano il Worker reale e simulano solo l'SDK Containers: verificano
l'inoltro dei tre binding, il mancato avvio con configurazione incompleta e
l'inoltro del biglietto senza alterazioni, il consumo persistente/concorrenza,
i preflight e la firma delle callback. Non avviano Docker e non usano
credenziali reali. Le prove del trasporto HTTP del container usano un processo
Blender di fixture e un endpoint rimborso su loopback; le prove geometriche
Blender reali restano nel workflow isolato.

```bash
node --test services/planimetria-motore/rimborso.test.mjs services/planimetria-motore/server.test.mjs
```

Se il registro durevole non conferma il consumo, non parte un lavoro e non si
dichiara un rimborso già eseguito. Anche l'assenza di conferma della callback
resta esplicita: non va interpretata come una restituzione già presente nel saldo.

## Prova in locale

```bash
PLANIMETRIE_MOTORE_SEGRETO=$(openssl rand -hex 32) BLENDER_BIN=/percorso/Blender \
PLANIMETRIE_DWG_BIN=/percorso/dwg2dxf PLANIMETRIE_DWG_PYTHON=/venv/bin/python3 \
PORT=8097 node services/planimetria-motore/server.mts
```

`PLANIMETRIE_CYCLES_THREADS` limita i thread di Blender (per simulare il cloud).
