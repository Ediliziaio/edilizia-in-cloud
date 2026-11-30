# Audit OCR — sicurezza e integrità dei confini

Verifica locale del 30 novembre 2026 sul repository inizialmente a `b07f72abd`.
Nessuna interrogazione del database remoto, nessuna migrazione, modifica dei
documenti aziendali, chiamata AI reale, pubblicazione o modifica in produzione.
Le conclusioni riguardano il codice e i test locali, non certificano lo stato
effettivo di ogni policy distribuita.

## Difetti riprodotti e corretti

### 1. Il classificatore si fidava della dimensione e del MIME del chiamante

**Prima:** `document-ai-router` controllava esclusivamente `file_size` del JSON,
allocava il file scaricato in base64 e costruiva il contenuto visivo usando
`mime_type` dichiarato. Una richiesta diretta all'endpoint saltava i controlli più
accurati dell'orchestratore `ai-document-analyzer`: un file di oltre 18 MiB con
`file_size: 1`, un file vuoto o HTML rinominato PDF raggiungevano la chiamata AI.
Un JPEG dichiarato PDF veniva inoltrato con il MIME sbagliato. HEIF/BMP diretti
non venivano convertiti dal classificatore.

**Correzione locale:** in
`supabase/functions/document-ai-router/index.ts`, subito dopo il download:

- Verifica della dimensione effettiva del Blob prima dell'allocazione e dei byte
  dopo la lettura, usando il limite condiviso di 18 MiB.
- Tipo ricavato dalle firme dei byte tramite il rilevatore esistente
  `tipoFileDdt`, rifiuto di contenuto vuoto/non riconosciuto prima del provider.
- Copie HEIC/HEIF→JPEG e BMP→PNG tramite i decoder già esistenti; nessuna nuova
  dipendenza o invio a servizi esterni di conversione. Anche la copia di lettura
  deve rispettare il limite.
- MIME usato per scegliere testo PDF/immagine coerente con i byte. Metadati di
  risposta e chiave di addebito ricavati da MIME/dimensione reali dell'originale.
- SHA-256 dell'intero buffer originale incluso nell'identità della richiesta,
  mantenendo lo scope azienda/utente. Due upload della stessa dimensione sullo
  stesso percorso devono avere chiavi diverse se cambiano i byte; un retry
  identico mantiene la stessa chiave. L'hash non viene scritto nei log.
- Autorizzazione azienda e allowlist bucket/percorso restano precedenti a ogni
  download. Originale conservato.

Questa identità forte non è, da sola, una promessa di deduplicazione delle
chiamate upstream: il rischio di concorrenza è descritto separatamente sotto.

I computi nativi Excel/XPWE/DCF continuano a passare dal ramo dedicato di
`ai-document-analyzer`, senza forzatura in immagini o chiamata al classificatore.
Lo confermano i test già presenti in `smartDocumentAnalyzer.test.ts`.

**Prova prima/dopo:** i primi 13 test del vero gestore, con storage e provider
simulati, fallivano in 10 casi prima della modifica; dopo passano tutti. Il test
del file grande ha riprodotto HTTP 200 invece di 413. Non si tratta soltanto di
un controllo del testo sorgente. Due test aggiunti sull'identità portano la
suite a 15 casi: quello con byte diversi ma uguale dimensione/percorso falliva
prima dell'aggiunta SHA-256; dopo passano entrambi.

### 2. Il linker poteva riutilizzare dati di un'altra azienda

**Prima:** `document-ai-linker` recuperava `document_analysis_results` per il solo
`analysis_id` con il client di servizio. Se il chiamante forniva il proprio
`company_id` e ometteva i campi estratti, l'handler conservava l'azienda del body
ma usava i dati della riga estera. La successiva autorizzazione verificava quindi
l'azienda sbagliata. Il ramo senza fornitori candidati includeva il nome del
mittente del documento nel messaggio restituito: era possibile una divulgazione
cross-tenant conoscendo l'UUID di un'analisi. Con campi già compilati,
`analysis_id` non veniva verificato affatto.

**Correzione locale:** in
`supabase/functions/document-ai-linker/index.ts`:

- Ogni `analysis_id` fornito viene verificato, anche con tutti i campi nel body.
- Un `company_id` in conflitto con la riga restituisce 403 prima di utilizzare i
  campi, chiamare matching/provider o salvare suggerimenti.
- L'accesso all'azienda della riga viene verificato con `requireCompanyAccess`;
  l'azienda autorevole resta quella dell'analisi.
- Nessuna duplicazione della verifica di accesso sul percorso autorizzato;
  preservato il contratto legacy di dati estratti direttamente nel body.
- Nessuna modifica di RLS o ampliamento di privilegi.

**Prova prima/dopo:** i nuovi 8 test del gestore fallivano in 2 casi prima della
correzione, con HTTP 200 invece di 403. Dopo passano tutti, inclusi rifiuto della
riga estera senza `company_id`, accesso legittimo, risultato inesistente e
contratto legacy. I test controllano che al rifiuto non partano RPC di matching,
chiamate AI o scritture di suggerimenti.

### 3. Punteggi AI e istruzioni nel ranking

**Prima:** il linker trattava i punteggi AI come già validi. Una stringa `"1"`,
un valore superiore a 1 o un booleano potevano promuovere un candidato nella
somma pesata; un numero JSON `1e999` produceva un valore non finito. Alcune
strutture malformate generavano un errore, mentre un ranking assente riceveva un
contributo positivo predefinito. Il prompt di ranking non usava ancora le regole
condivise per i documenti non fidati.

**Correzione locale:** il risultato usa il parser JSON già condiviso nel
gestionale. Sono accettati soltanto ID della lista candidati prefiltrata e
punteggi di tipo numerico, finiti, nell'intervallo 0–1. Valori fuori intervallo
vengono ignorati, non premiati con un clamp a 1. Il contributo AI mancante o
invalido è zero e non abilita il suggerimento `auto_executable`; restano visibili
i suggerimenti euristici per una conferma manuale. Pesi, soglia configurata e
politica `always_confirm` rimangono invariati per i ranking validi. Non viene
aggiunta alcuna operazione automatica o registrazione.

Le regole di `conRegoleDocumento` sono applicate al messaggio di sistema. DDT e
testi dei candidati sono incorniciati separatamente come dati non fidati, con
neutralizzazione delle stringhe che tentano di chiudere il delimitatore.
Questa è una difesa del prompt aggiuntiva ai vincoli deterministici sugli ID e
sui punteggi, non una garanzia assoluta contro ogni prompt injection.

**Prova prima/dopo:** aggiunti 13 casi al vero handler del linker, di cui 11
fallivano prima del nuovo controllo. Ora passano tutti: score validi (0,9 produce
ancora 0,91 combinato), stringa numerica, negativo, oltre 1, null, booleano,
infinito/JSON NaN, strutture malformate, ID fuori dai candidati e costruzione del
prompt con un tentativo di chiudere il delimitatore. Queste prove simulano il
provider: non attestano l'efficacia su ogni attacco contro un modello reale.

## Seconda fase locale — concorrenza analyzer e PDF distinti

**Difetto confermato prima:** `ai-document-analyzer` riciclava qualunque riga
`processing` con UPDATE sul solo ID. Due richieste potevano invocare entrambe il
classificatore. La scrittura finale ignorava gli errori DB e non verificava la
versione: un worker tardivo sovrascriveva una correzione e un salvataggio fallito
veniva dichiarato HTTP 200. Il banco iniziale di sei prove sul vero handler ha
riprodotto cinque fallimenti (compresi due timeout della prova perché entrambi i
worker entravano nel provider bloccato).

**Correzione:** nessuna migrazione, tabella o privilegio nuovo. L'handler usa
il vincolo `(company_id, sha256_hash)` e il trigger `updated_at` già presenti in
`20270201000600_mp07_document_analyzer_audit.sql`:

- INSERT concorrenti: chi perde il vincolo univoco rilegge lo stato, senza
  trasformare il retry in errore 500 e senza avviare un secondo provider.
- Retry `pending`/`failed`: UPDATE condizionale su ID, azienda, stato precedente
  e `updated_at`. Un solo richiedente acquisisce la versione della riga.
- `processing` recente: HTTP 202, `analysis_id`, `status: processing`,
  `retry_after_seconds: 3` e header `Retry-After: 3`.
- `processing` oltre cinque minuti o esito upstream incerto: HTTP 409,
  `analysis_reconciliation_required`. Nessun riavvio automatico a pagamento.
  Il marker persistito è `error_message: analysis_outcome_uncertain`; il client
  deve controllarlo nel polling oltre allo stato.
- Ogni acquisizione genera anche un UUID `_analysis_claim` nel JSON. Ogni
  salvataggio, anche prima del parser e dopo il linker, verifica azienda,
  stato, versione e token di generazione. Sostituire i campi estratti conserva
  il token; le risposte pubbliche e la cache lo omettono. Non è un'autorizzazione
  alternativa alla verifica di azienda/ruolo. Questa protezione conta anche se
  due generazioni hanno identico `updated_at` (clock o `now()` della transazione).
  Il timestamp da solo non è una generazione monotona garantita. Un errore DB dà 503, la perdita di proprietà dà 409; non
  si dichiara un risultato riuscito quando non è stato salvato.
- Le risposte 402 note restano riconoscibili e un retry esplicito dopo il
  ripristino dei requisiti di pagamento è consentito.

Per evitare un riavvio fra polling e richiesta conclusiva, il server espone
`cached_only_analysis_id`: autentica il chiamante, verifica l'azienda e legge
la riga tramite il client con JWT utente, quindi con la RLS effettiva (compresa
la restrizione ai ruoli d'ufficio). Non scarica file, non controlla pagamenti,
non acquisisce claim e non chiama provider. ID inesistente/non visibile dà 404,
`failed`/`pending` dà 409; `processing` e risultati pronti seguono 202/200. Un
ID invalido non cade nel flusso a pagamento. Otto prove aggiuntive coprono
questa modalità, incluse corse ready→failed/ready→deleted e diniego RLS simulato.

Il client originale non interpretava 202: questa parte richiede l'integrazione
coordinata del polling in `attendiAnalisiDocumento` e nel modale di importazione,
sviluppata dal coordinatore e dall'agente qualità. Non va distribuita soltanto
la metà server della modifica.

Per `_document_segments.requires_human_decision`, l'analyzer usa il helper
condiviso di segmentazione, conserva il contratto nelle strutture persistite e
nella cache, impone `review_required`, aggiunge
`document_segments_review_required`, salta parser e linker anche se il router
propone erroneamente un autoflow. Un solo documento multipagina validato segue
il flusso normale. Nessuna separazione o registrazione automatica viene attivata.

**Prove locali:** 29 test nuovi del vero handler, con storage/DB/provider
simulati, coprono richieste simultanee su nuovo file e su `failed`, cache,
processing scaduto, errori DB, worker tardivo, isolamento tra aziende, timeout
classificatore/parser, retry dopo 402 e segmentazione/cache. Quattro test aggiuntivi
PGlite eseguono tabella e trigger SQL originali, verificano CAS vincente unico,
versione obsoleta e vincolo univoco. PGlite è soltanto locale; non prova il
comportamento di un provider remoto né certifica le policy distribuite.

## Difese esistenti da conservare

| Confine | Evidenza locale | Limite della verifica |
|---|---|---|
| Autenticazione JWT e appartenenza azienda | `_shared/auth.ts`: `requireAuth`, `requireCompanyAccess` | Non equivale a controllo completo dei permessi funzionali di ogni endpoint; il client di servizio scavalca la RLS |
| Bucket e percorsi scelti dal client | `_shared/storageAmmesso.ts`: allowlist, UUID di azienda/utente, divieto `%`, `?`, `#`, traversal e controlli di testo | Non è una scansione antivirus del contenuto |
| RLS dei risultati | Migrazioni `20270201000600_mp07_document_analyzer_audit.sql`, `20280925010002_accessi_multi_azienda_attivi_2.sql`; restrizioni ufficio in `20281118110000_permessi_fase3_ruoli.sql` | Policy e privilegi devono essere riletti nello schema effettivamente distribuito prima del rilascio |
| Vista KPI | `20270617130100_security_invoker_sensitive_views.sql` include `v_document_analyzer_kpis` | Non considerare la prima definizione storica senza le migrazioni successive |
| Memoria delle correzioni | `20290713100000_ocr_memoria_correzioni_fornitore.sql`: RLS azienda+fornitore, campi consentiti, permessi, invoker | Niente apprendimento automatico di quantità, prezzi, date o dati fiscali |
| Coda persistente DDT | `ddt_documento_prendi`: `FOR UPDATE SKIP LOCKED`, massimo cinque tentativi e lease; worker salva con ID+lease+status | Non generalizzare queste garanzie al centro documentale sincrono |
| Registrazione DDT | RPC con lock riga, ritorno id già registrato, controlli azienda di ordine/fornitore/OdA, verifica duplicati | I documenti simili o le revisioni richiedono confronto, non eliminazione per nome |
| Dati non fidati | `_shared/documentoNonFidato.ts`, test `letturaDocumentiNonFidata.test.ts` | Istruzioni nel prompt sono una difesa aggiuntiva, non una prova matematica contro l'injection |
| Creazione fattura da OCR | `ai-fattura-ricevuta-ocr`: `puoCaricareFatturaRicevuta` prima dell'INSERT e sospensione se revisione incompleta | Non è stato simulato l'intero ciclo contabile in questo sotto-audit |

## Problemi residui osservati, non dichiarati risolti

1. **Recupero dopo esito incerto del centro documentale.**
   La concorrenza ordinaria è ora protetta dal confronto atomico descritto sotto.
   Non viene invece inventato un recupero automatico di un processo morto dopo
   una chiamata esterna: il provider potrebbe avere già addebitato. Dopo cinque
   minuti, o dopo un errore di trasporto/5xx/esito incerto, il riavvio richiede
   riconciliazione; nessun lease viene rubato. Il worker originale, se ancora
   vivo e proprietario della versione, può completare. Il completamento del
   provider, i checkpoint durevoli e l'eventuale riavvio vanno riconciliati prima
   di consentire una nuova spesa. Un errore noto di pagamento mantiene invece il
   normale retry esplicito. Nessun carico è stato eseguito contro la produzione.

2. **Idempotenza della chiamata al provider.**
   `_shared/aiRouter.ts` usa `runGuardedAiRequest` soltanto con
   `guardProviderRequest: true`. Una chiave di fatturazione stabile da sola non
   dimostra che non partano due chiamate upstream. L'attivazione deve verificare
   lease, recupero dopo timeout, bilancio e compatibilità dei payload; non basta
   cambiare indiscriminatamente l'opzione per tutti i lettori.

3. **Verifica avversaria del ranking con un modello reale.**
   ID, punteggi e prompt sono ora protetti come descritto sopra, ma i test locali
   non misurano ogni attacco di prompt injection su un modello remoto. Il linker
   propone candidati del gestionale e non registra pagamenti. Resta da calibrare
   l'accuratezza delle associazioni con esempi etichettati e autorizzati, inclusi
   casi ambigui e descrizioni ostili.

4. **Controllo dei file oltre la firma.**
   `tipoFileDdt` riconosce firme comuni; non certifica che ogni PDF sia integro,
   privo di password o innocuo. Servono casi dedicati per PDF corrotti con firma
   plausibile, file compressi estremi e documenti misti. Il controllo dimensione
   non sostituisce limiti di pagine, pixel, tempo e memoria dei parser.

5. **Ambito dei permessi e dei log.**
   L'appartenenza all'azienda non autorizza automaticamente tutte le azioni su
   documenti HR, fatture o banche. I flussi di lettura devono restare separati da
   quelli di registrazione e controllati per ruolo. Non è stata fatta in questa
   sessione una prova esaustiva di tutti i ruoli né un'ispezione dei contenuti dei
   log reali o della conservazione GDPR; non si dichiara conformità completa.

## Test eseguiti e riproducibilità

Nuovi test: `src/test/security/documentAiRouterFile.test.ts` e
`src/test/security/documentAiLinkerTenant.test.ts`.

Comando usato per le regressioni locali:

~~~sh
npx vitest run --config .tmp/vitest.ocr.config.mts \
  src/test/security/documentAiLinkerTenant.test.ts \
  src/test/security/documentAiRouterFile.test.ts \
  src/test/security/funzioniAiBucketAmmessi.test.ts \
  src/test/security/letturaDocumentiNonFidata.test.ts \
  src/test/logic/smartDocumentAnalyzer.test.ts \
  src/test/logic/ddtDocumentiPersistentiSql.test.ts \
  src/test/logic/ddtAcquistiRls.test.ts \
  src/test/logic/memoriaCorrezioniApi.test.ts
~~~

**170 test passati su 8 suite**, compresi 36 nuovi casi dei veri handler e test
SQL con PGlite. Storage, identità e provider sono simulati: nessun documento
aziendale o costo AI. Il banco temporaneo aggiunge solo il percorso locale delle
dipendenze condivise del worktree, senza cambiare la configurazione applicativa.

Lint dei nuovi test senza errori. Gli Edge handler sono ignorati dalla
configurazione ESLint ordinaria: rieseguiti con `--no-ignore`, zero errori e due
warning già esistenti per costanti inutilizzate del router. Nessuna dichiarazione
di lint completo del repository in base a questo controllo mirato.

Controllo Deno dei due handler **passato** usando le dipendenze già nella cache:

~~~sh
DENO_NO_PACKAGE_JSON=1 deno check --no-config --node-modules-dir=none \
  --cached-only --no-lock \
  supabase/functions/document-ai-router/index.ts \
  supabase/functions/document-ai-linker/index.ts
~~~

La prima esecuzione con la configurazione automatica del worktree non trovava
la dipendenza npm PDF.js nel suo `node_modules`; il comando isolato evita di
considerare il package del frontend come configurazione dell'Edge runtime.
Sono state corrette due inferenze TypeScript troppo strette per i byte restituiti
dai decoder, senza cambiare il contratto dei decoder.

## Rilascio

Le modifiche restano locali. Nessun commit, push, deploy, nuovo provider, nuova
dipendenza, migrazione o riparazione dello storico database. Prima di un futuro
rilascio: revisione incrociata delle correzioni, integrazione con le altre modifiche,
check globali e verifica autorizzata dello schema distribuito. Il difetto
cross-tenant dimostrato merita priorità di rilascio, ma questo rapporto non ne
autorizza la pubblicazione.

Verifica aggiuntiva della seconda fase:

~~~sh
npx vitest run --config .tmp/vitest.ocr.config.mts \
  src/test/security/documentAiAnalyzerConcurrency.test.ts \
  src/test/security/documentAiAnalyzerCasSql.test.ts \
  src/test/logic/smartDocumentAnalyzer.test.ts
~~~

Seconda fase verificata anche insieme alle regressioni precedenti: prima del
contratto cached-only, **190 test su 10 suite passati**. Dopo le otto prove
cached-only e l'integrazione del polling, **207 test su 11 suite passati**.
Deno check dell'analyzer, lint dei nuovi test e `git diff --check` sono passati.
Il controllo sorgente sul percorso upload del modale è stato aggiornato in
accordo con l'agente qualità: ammette il riuso soltanto del checkpoint dello
stesso File, azienda e bucket richiesto; il ramo nuovo mantiene il prefisso
azienda già autorizzato.

Ultimo affinamento verificato: **42 test su 3 suite passati** (29 del vero
handler, quattro SQL PGlite, nove del banco originale). In una transazione SQL
con `now()` identico, il token vecchio non salva, il nuovo sì. Una simulazione
di 100 richieste concorrenti sullo stesso documento/azienda produce un solo
worker, un classificatore, un parser, 99 risposte 202 e un solo risultato; la
lettura cached-only successiva non esegue altre chiamate. Una seconda prova
con 50+50 richieste in due aziende produce due worker contemporanei, due
classificatori/parser e 98 risposte 202. Tempi del banco locale dopo il token:
126 ms e 76 ms rispettivamente. Sono confini storage/DB/provider simulati,
non misure di throughput, latenze o addebiti di produzione. Lint, Deno check e
diff check passati; nessuna operazione remota.
