# Audit indipendente requisiti e prontezza al rilascio

Data: 1 dicembre 2026. Revisore: sotto-agente `review_requirements`, non autore dell'implementazione. Sorgente iniziale: HEAD `72dbf6352`, base `3f60b4347`. Nessun sorgente applicativo, database remoto, configurazione di produzione o dipendenza condivisa è stato modificato dal revisore.

## Verdetto

**COLLAUDO BLOCCATO per il rilascio in produzione.** Il sistema è una prima implementazione locale del pilot manuale CRM, non la copertura completa del programma multi-tenant richiesto. Il blocco finale dipende dalle prove reali non ancora disponibili e dalla build globale non conclusa nell’ambiente. Le lacune iniziali nei test di autorizzazione e nel collegamento al CI sono state corrette localmente durante questa revisione, come dettagliato sotto. Non è corretto tradurre «197 test verdi» in «197 scenari reali coperti».

La richiesta umana attuale autorizza sotto-agenti, correzioni e controlli locali pre-rilascio. Il master prompt allegato definisce i requisiti da confrontare; non concede da solo permesso a invii reali, pubblicazione o interventi sul VPS/produzione.

## Controlli eseguiti indipendentemente

1. Letto il brief originale completo, il report iniziale e i moduli nuovi; confrontati API, schema, UI e automazioni esistenti.
2. Rieseguita la suite SQL/API iniziale: **39/39 test superati**, 16,91 s. Log `database-tests.log`.
3. Esaminato l'adapter PGlite e la fixture: query/vincoli/RPC realmente eseguiti in PostgreSQL incorporato; storage sostituito da Map, autenticazione e controlli d'accesso originariamente sostituiti da funzioni simulate.
4. Esaminati i nuovi helper reali di autorizzazione estratti durante la revisione dal coordinatore. Rieseguiti i nuovi test: **14/14 superati**, 6,44 s. Log `auth-tests.log`. Coprono membership, permesso assente, errore RPC, accesso secondario attivo/scaduto/sospeso, blocco utente, allowlist e blocco Super Admin, richiesta senza Bearer. Il risultato della RPC permessi e la risposta auth admin sono controllati; non è un'autenticazione JWT live.
5. Verificato il CI principale: nella versione iniziale non c'è alcun job `test:company-openwa`; `test:critical` e i comandi `bunx vitest` non includono il file `.integration.node.ts`. Il coordinatore ha successivamente aggiunto uno step esplicito nel gruppo core; non è stata eseguita una pipeline GitHub remota in questa sessione.
6. Eseguito un preflight delle dipendenze senza installarle: mancanti `@capacitor/file-viewer`, `@maplibre/maplibre-gl-leaflet`, `maplibre-gl`, `proj4`, `three-gpu-pathtracer`, `three-mesh-bvh`. Evidenza `dependency-preflight.json`.
7. Tentata build Vite completa con output soltanto in scratch: **fallita** su import `@capacitor/file-viewer` da `src/lib/mobile/documenti.ts`. Log `build.log`. Questo dimostra che l'ambiente attuale non costruisce il prodotto completo; non dimostra una regressione imputabile a WhatsApp.

Ulteriori controlli finali: rieseguiti indipendentemente i17 test frontend corretti, poi i19 test dopo le correzioni aggiuntive sulla preferenza provider e sullo scope della bozza CRM; tutti superati (log frontend-review-tests.log e frontend-review-final-tests.log). Dopo overlay isolato delle sei dipendenze mancanti, è stata tentata la build Vite dell’intero prodotto senza copia degli asset pubblici: il bundler supera il problema dipendenze ma termina con heap OOM a6144MB (build-isolated.log).

Non rieseguiti dal presente revisore: tutti i158 test di regressione del rapporto precedente, verifica grafica completa con account aziendali reali, riavvio VPS, VPN, stress test, pairing o messaggi reali. Nessun test remoto CI è stato avviato.

## Problemi e lacune riscontrati

### R1 — P1: il test originario aggirava l'intero livello auth; correzione locale riesaminata

Riferimento iniziale: `src/test/logic/companyOpenWa.integration.node.ts:76–89`, fixture `src/test/helpers/companyOpenWaDb.ts:139–202`.

`authenticate` restituiva sempre USER, `superAdmin` era un no-op e `authorize` controllava soltanto `company === A`. Mancavano profili, ruoli e accessi multi-azienda nella fixture iniziale. I39 test non potevano rilevare un bypass nel wrapper dell'endpoint.

Il coordinatore ha estratto `companyOpenWaAuth.ts` e aggiunto14 test sui veri helper. Riesecuzione indipendente positiva. **Lacuna dei test locali corretta in sostanza**, da includere stabilmente nel CI e nel report finale; resta il collaudo con JWT, ruoli e RPC permessi dell'ambiente di test reale.

### R2 — P1: i test più importanti non venivano eseguiti dal workflow reale

Riferimenti: `.github/workflows/ci.yml:447`, `vitest.config.ts:25`, `vitest.company-openwa.config.ts`.

Il suffisso `.node.ts` non corrisponde al glob standard `*.{test,spec}.{ts,tsx}`. Il CI non usa il nuovo script npm test, ma test:critical e liste di file con bunx vitest. Quindi un CI verde poteva omettere tutti39 test SQL/API, ed ometterebbe anche i14 nuovi test se non inserita la configurazione dedicata.

Correzione locale verificata: step `test:company-openwa` e runtime Deno dedicato aggiunti nel gruppo core del workflow. Segnalata al coordinatore anche la necessità di includere tutti e tre i file frontend nuovi; controllare la lista finale dei19 test. Il run CI remoto resta non eseguito.

### R3 — P1 pre-rilascio: la build completa non è verde nell'ambiente disponibile

Prima prova: import non risolto sopra descritto. Seconda prova: checkout sparse isolato, public symlink in sola lettura, overlay di33 pacchetti/50MB con versioni dirette e transitive fissate dal bun.lock. La build supera gli import mancanti ma termina con heap OOM a6144MB sul Mac16GiB. Non è stato aumentato il limite per evitare consumo di swap e riserva disco. Checkout e overlay eliminati dopo la verifica: riserva tornata a1,9GiB; preservati log, config e manifest. Rimane necessaria la build completa in un ambiente con risorse adeguate. Non considerare il typecheck mirato equivalente a build completa.

### R4 — P2: l'inbox non consente la consultazione completa dello storico

Riferimenti: `companyOpenWaHandler.ts:300–307`, `CompanyWhatsappLocaleInbox.tsx:27–33` (revisione iniziale).

L'API prende gli ultimi100 messaggi dell'intera azienda e l'interfaccia deduce da questi l'elenco chat. Dopo100 messaggi recenti su un'altra conversazione, una chat precedente non compare più e non esiste cursore o ricerca per recuperarla. Anche `messages` per contatto limita200 risultati senza paginazione.

Correzione locale controverificata: RPC company_openwa_threads e company_openwa_history, cursori timestamp+UUID, query separate per thread e cronologia, caricamento incrementale UI. I test frontend includono una chat mantenuta raggiungibile oltre100 messaggi di un’altra chat e caricamento di ulteriori pagine. Riesecuzione indipendente positiva. **Lacuna inbox chiusa sul codice locale**, da collaudare poi con database/API reali. La timeline sintetica del contatto resta distinta dalla cronologia completa dell’inbox.

### R5 — P2: monitoraggio e strumenti amministrativi sono un sottoinsieme del brief

`CompanyWhatsappLocaleMonitor` mostra aziende abilitate, totale riservate/connesse e righe stato, con filtro testuale su UUID/stato. Non ci sono stato VPN, disponibilità attiva gateway, RAM/CPU/disco, contatori elaborati/falliti, coda invii, filtro periodo, identificazione leggibile azienda o avvisi operativi. I campi DB di massimo sessioni per singola azienda non hanno controllo UI dedicato; la capacità globale invece è modificabile.

Il numero di connessioni è predisposto nello schema; non implica che l'interfaccia colleghi più numeri: `connect` riusa sempre la prima sessione non revocata. Il brief permette rimandare l'interfaccia multi-numero, quindi questo punto non blocca un pilot dichiaratamente a un numero.


### R6 — preferenza provider e bozza CRM: ulteriori difetti individuati dalla controverifica, ora corretti

Nel codice iniziale il render reset della scheda contatto impostava sempre il canale Meta per un numero telefonico, sovrascrivendo la preferenza Locale. Il riproduttore provider-default-proof.json registra il prima/dopo della revisione iniziale. È stata corretta la scelta esplicita a null, lasciando valida la derivazione del provider preferito; i contatti con sola email rimangono su email.

È stato inoltre segnalato che il confronto della sola stringa della bozza non proteggeva una navigazione ad altro contatto con testo identico durante un invio. La correzione usa uno scope azienda/contatto aggiornato con useLayoutEffect prima di svuotare il testo. I due nuovi test eseguono i frammenti reali della scheda contatto; riesecuzione indipendente finale19/19 positiva. Il guard ref di invio, il request ID riutilizzato solo dopo timeout, il QR rimosso quando non più pronto, i permessi di sola lettura e la versione della bozza nell’inbox sono stati letti e controverificati. Nessun altro difetto bloccante frontend emerso nel perimetro esaminato.

## Matrice requisito → stato effettivo

Legenda: **Completo locale** = implementato e ragionevolmente coperto sul codice locale; non significa collaudato sul server. **Parziale** = esiste solo parte del comportamento. **Mancante** = non implementato. **Da collaudare** = esiste ma manca la prova reale richiesta.

| Area richiesta | Stato | Pilot due aziende | Rollout ampio |
|---|---|---|---|
| Abilitazione selettiva e default spento | Completo locale | Verificare ruoli reali | Mantenere audit e controlli CI |
| Gate backend e isolamento per azienda | Completo locale con auth ora testata | JWT/RPC/RLS/Storage reali da provare | Test concorrenti multi-worker |
| Sessioni/nome indipendenti | Completo locale | Pairing con due telefoni | Carico e recovery |
| Super Admin originale e Meta | Da collaudare | Smoke test reale senza alterare canali esistenti | Regressioni continue |
| QR, polling, scansione, rigenerazione | Parziale/da collaudare | QR reale, scadenza, due utenti | Gestione guasti e UX operativa |
| Stato e numero/ultimo collegamento | Completo locale di base | Verificare payload versione installata | Stati granulari e allarmi |
| Disconnessione, stop, revoca | Da collaudare | Telefonino/VPN/riavvio/reattivazione | Recovery massivo |
| Testo e media manuali | Parziale/da collaudare | Test foto/PDF/audio reali e limiti | Gestione formati, grandi allegati e retry |
| Chat e CRM contatti marketing | Completo locale per inbox manuale; parziale per ecosistema | Paginazione thread/cronologia ora implementata e controverificata | Censire i flussi indiretti e gestire identità non riconosciute |
| Anagrafica clienti, opportunità, calendario/appuntamenti | Mancante come integrazione dedicata al provider | Non dichiarare compatibili | Analisi per flusso e implementazione |
| Preventivi, commesse/cantieri, fornitori, operai/squadre | Mancante come integrazione dedicata al provider | Non dichiarare compatibili | Routing e permessi per flusso |
| Provider predefinito Meta/Locale | Completo locale per nuovi invii manuali CRM | Verificare entrambe le configurazioni | Estendere solo alle funzioni compatibili |
| Scelta provider per automazione | Mancante | Non esporre per tenant | Catalogo builder + runtime con tenant/sessione |
| Coda automatica, finestre, retry e sospensione job | Mancante sul nuovo canale aziendale | Nessuna automazione abilitata | Necessaria prima di automazioni/sequenze |
| Notifiche e sequenze aziendali | Mancante | Non dichiarare compatibili | Adattatori e collaudo dedicati |
| Opt-out normalizzato | Completo locale | Prova ruolo/reale contatto | Consenso e politiche per automazioni |
| Idempotenza e timeout incerto | Completo locale di base | Verificare timeout reale senza doppioni | Gestione operativa esiti incerti e crash |
| Delivery/read receipt | Mancante | Dichiarare solo accettazione invio | Integrare eventi provider e stati monotoni |
| Dashboard salute, filtri periodo, risorse, VPN | Parziale | Controllo manuale infrastruttura | Completare metriche e avvisi |
| Capacità 1/10/50/100/500 | Da collaudare, non misurata | Partire con limite2 | Benchmark, back-pressure e sizing |
| Persistenza backup/cifratura credential server | Da collaudare | Verificare VPS/volumi/chiavi | Backup/ripristino e rotazione |
| Conservazione, cancellazione e revoca accessi | Parziale | Stabilire politica di conservazione pilot | Automatizzare politica concordata |
| Stesso numero su Meta e Locale | Da collaudare | Usare numeri distinti | Compatibilità e conflitti espliciti |
| Multi-numero per azienda | Predisposizione schema, UI mancante | Non richiesto per pilot1numero | Estensione esplicitamente futura |

Le automazioni esistenti `invia_whatsapp_locale` rimangono nel catalogo categoria piattaforma (`flow-node-catalog.ts:1711–1723`) e chiamano `sendOpenWaMessage` del pool piattaforma (`process-automation/index.ts:4844`). È corretto non abilitarle ai tenant per scorciatoia: la preferenza manuale Meta/Locale non le rende aziendali.

## Condizioni minime prima del pilot

1. Chiudere i bug bloccanti delle revisioni backend/frontend e riesaminare le correzioni indipendentemente.
2. Collegare nuovi test auth/SQL e runtime al CI reale; build completa con dipendenze coerenti al lock.
3. Applicare soltanto la migrazione nuova nell'ambiente di test, distribuire funzioni/cron e verificare grant, RLS e Storage reali.
4. Eseguire i25 scenari del brief con due tenant/telefoni autorizzati, soprattutto sospensione/revoca durante operazioni, stesso numero e recovery dopo riavvio/VPN.
5. Mantenere capacità due, nessuna automazione o funzionalità non collaudata pubblicizzata, e procedura manuale di controllo server/rollback.

Per la consegna integrale del brief, oltre al pilot servono gli elementi dichiarati mancanti/parziali della matrice. La necessità di accessi esterni è distinta dal lavoro software ancora da implementare: non è corretto presentare tutte le lacune come semplici test mancanti.

## Backlog finale separato per natura del lavoro

**Software ancora da implementare, prima di dichiarare soddisfatto tutto il brief:**
- Monitoraggio gateway/VPN/risorse, metriche invii falliti e in coda, filtri per periodo, etichette azienda leggibili, avvisi operativi.
- Delivery/read receipts e gestione operativa dei messaggi con esito incerto.
- Catalogo di compatibilità e adattatori espliciti per clienti, opportunità, calendario/appuntamenti, preventivi, commesse/cantieri, fornitori, operai e squadre. Gli eventuali percorsi indiretti via scheda contatto devono essere censiti e testati, non dichiarati assenti o completi per deduzione.
- Automazioni/sequenze/notifiche aziendali con sessione e provider espliciti, coda persistente, finestre, retry e cancellazione/sospensione dei job. Il motore attuale rimane platform-only.
- Esecuzione della politica concordata di retention/cancellazione; gestione dei LID privi di telefono attendibile; UX degli stati dettagliati.
- UI per il massimo sessioni della singola azienda; multi-numero è estensione futura consentita, non condizione del pilot a un numero.

**Prove infrastrutturali o accessi ancora necessari, non sostituibili aggiungendo UI:**
- Build dell’app e pipeline di rilascio complete con memoria/disco adeguati e lock coerente.
- Migrazione solo nuova, funzioni, cron, grants/RLS/Storage e JWT reali in un ambiente di collaudo.
- Due aziende e due telefoni autorizzati: QR/scadenza, invii/ricezioni, media, revoca e recovery, coesistenza controllata con Meta e Super Admin.
- Accesso al VPS/VPN per backup, cifratura delle credenziali, riavvio, interruzione rete, sizing e test progressivi di carico.
- Esecuzione della pipeline CI remota dopo la pubblicazione autorizzata del branch.

Il pilot manuale può essere valutato dopo la chiusura dei bug tecnici e dei controlli sopra; il rollout integrale richiede anche il backlog software. Il presente verdetto resta **COLLAUDO BLOCCATO** per la pubblicazione, senza equivalere a una bocciatura dell’intera implementazione locale.

## Evidenze integrate dal coordinatore

Alla versione correttiva cc95d64b7 sono passati66 test SQL/API/auth e171 test di interfaccia/regressione (237 totali). Inoltre14 controverifiche backend indipendenti e19 controverifiche frontend (queste19 sono già comprese nei171 e non sono sommate due volte). Il main7ed2cf3a8 è stato incorporato successivamente senza conflitti; aggiunge soltanto migrazioni storiche email/RiBa e documentazione.

Punti R2/R4 chiusi localmente: il CI ora include la suite dedicata, tutti e tre i file UI nuovi e il check Deno frozen; l'inbox usa lista thread e cronologia per sessione/chat paginata. La timeline generale del contatto resta un riepilogo limitato: lo storico completo si consulta dall'inbox.

Conflitti con i registri OpenWA piattaforma/Meta ora presidiati con quarantena; non rimangono un'assenza di implementazione. Resta la prova reale e la concorrenza distribuita. Le prove del vecchio difetto conservate negli scratch sono evidenze storiche, non la suite di accettazione finale.
