# Evoluzione OCR: verbale locale del 30 novembre 2026

## 1. Perimetro e architettura iniziale

Base esaminata: `b07f72abd0c17b5691b715ca7005e825aa458512`, worktree isolato
`/Users/andriciuc/worktrees/ocr-audit-20261130`. Il master prompt è stato trattato
come richiesta di audit e miglioramenti progressivi, con il vincolo di non
modificare la produzione. Nessun commit, push, deploy, nuova migrazione,
modifica a dati aziendali o nuova chiamata AI a pagamento durante questa attività.

Tre sottoagenti hanno lavorato su architettura/costi, qualità/UX e sicurezza;
il coordinamento ha integrato i contratti DDT e rivisto i casi di regressione.
Non sono stati introdotti agenti AI aggiuntivi per ogni documento.

L'architettura esistente non è stata sostituita. Comprende ingressi specializzati
per DDT, fatture, computi, estratti conto e altri documenti; classificatore e
analizzatore generali; preparazione dei file; parser nativi; provider multimodali;
validazione, collegamenti, code, storage e memoria aziendale. Il percorso effettivo
e i riferimenti a funzioni, tabelle, bucket, permessi e interfacce sono nel
[rapporto di architettura](ocr-audit-architettura-20261130.md).

## 2. Punti di forza conservati

- Parser nativi per i formati strutturati supportati e adattatori specifici per modulo.
- Originali conservati separatamente dalle copie convertite; fonti e revisione affiancata.
- Numeri italiani, controlli matematici/fiscali, copertura dei computi e salvataggio atomico già presenti.
- Rilettura limitata a un tentativo aggiuntivo, con scadenza e proposte esplicite.
- Infrastruttura esistente per cache, costi, code, memoria e osservabilità.

Questi elementi hanno motivato correzioni circoscritte, senza nuovi provider,
dipendenze, tabelle parallele o cambi generali del modello di produzione.

## 3. Problemi individuati

I difetti riprodotti riguardano contratti non uniformi, segnali di incompletezza
non rispettati nel batch, controlli del classificatore diretto, collegamenti
tra aziende, punteggi AI non validati e chiavi documentali incomplete.
Il JSON formalmente valido non certifica la correttezza di quantità o articoli.

Restano limiti più ampi: segmentazione universale dei PDF misti, claim atomico
delle elaborazioni concorrenti, supporto documentale non uniforme, confidence
non calibrata su verità indipendente e metriche OCR non complete per campo.
Sono distinti dalle correzioni effettivamente implementate sotto.

## 4. Bug corretti

| Difetto iniziale | Comportamento locale risultante |
|---|---|
| La revisione smart controllava soltanto i primi dodici campi | Verifica tutti i campi; limita soltanto l'anteprima |
| Il cedente della fattura risultava fornitore mancante | Riconosce anche l'alias reale `cedente` |
| Batch e conferma diretta potevano ignorare una revisione incompleta | Esclusione dalle idonee e controllo ripetuto nella funzione di conferma |
| Aprire/modificare una bolla poteva confondersi con verificarla | Attestazione esplicita «Usa questi dati», revocata alla rilettura |
| Impronta bancaria calcolata sui primi 4.000 caratteri | Hash dell'intero contenuto base64, con scope esistente conservato |
| Classificatore: identità del file non legata ai byte completi | SHA-256 dell'originale nella chiave idempotente |
| Controllo righe solo per difetto | Segnala anche righe estratte in eccesso rispetto a quelle dichiarate |
| Metadati cautelativi potevano sparire nella seconda lettura | Conserva/escalation delle anomalie senza sostituire le quantità iniziali |
| Indici delle alternative compattati | Conserva gli slot nulli e la corrispondenza con le evidenze |
| Pagine stampate duplicate perse dal confronto per insieme | Rileva anche duplicazioni e lacune nell'elenco originale |
| Numeri diversi con punteggiatura significativa potevano coincidere | Distingue, per esempio, `1/23` da `12/3` |

## 5. Vulnerabilità e controlli di sicurezza

Nel linker è stato riprodotto con handler reale e servizi simulati un accesso
cross-tenant: un `analysis_id` di un'altra azienda poteva essere riutilizzato
quando il corpo conteneva già altri campi. Il controllo server ora verifica
sempre l'analisi e respinge l'azienda incoerente prima di matching e chiamate AI.
Questo dimostra il difetto del codice iniziale e il rifiuto nei test, non un
incidente osservato su dati di produzione.

Il classificatore controlla dimensione effettiva prima dell'AI, file vuoti,
firma/MIME, limite dopo conversione e hash completo. Un HTML rinominato PDF
non viene accettato perché il client dichiara `application/pdf`.

Il ranking tratta documento e candidati come dati non attendibili, riusa le
regole contro prompt injection e il parser JSON condiviso; accetta solo ID
dei candidati autorizzati e punteggi numerici finiti fra zero e uno. Un valore
invalido non riceve più il bonus implicito che poteva promuovere un collegamento.

Dettagli, prove negative e limiti nel
[rapporto sicurezza](ocr-audit-sicurezza-20261130.md). La validazione della firma
non è una sandbox antivirus e non prova la sicurezza di ogni PDF corrotto,
protetto o malevolo. L'audit locale non certifica l'intera RLS o conformità GDPR.

## 6. Miglioramenti dell'estrazione DDT

Il contratto condiviso include esplicitamente classificazione, documenti
rilevati, metadati di lettura, pagine stampate, versioni conflittuali, codice
incompleto e quantità alternative. Le informazioni originarie scalari di
quantità/unità restano separate dalla normalizzazione. Le tre entrate DDT
riusano le istruzioni di integrità e una versione della cache aggiornata.

Il validatore aggiunge segnali per noleggi/non-DDT, documenti multipli,
pagine originali mancanti, metadati malformati, quantità non positive,
note logistiche presentate come articoli, codici incompleti e incoerenze
dimensionali circoscritte. Non elimina righe né inventa conversioni o codici.

Le ambiguità che richiedono l'originale o una decisione operativa vanno alla
revisione umana senza una rilettura AI inutile. L'assenza di errori non è
un'autorizzazione a registrare movimenti, pagamenti o dati contabili.

## 7. Funzionalità UI introdotte

Le alternative stampate (per esempio pallet e pezzi) sono consultabili in sola
lettura, con fonte soltanto quando presente per quella specifica alternativa.
Non vengono sommate o applicate alla quantità principale. Riordinare o eliminare
righe non sposta le alternative su un altro articolo.

Il batch separa lettura e registrazione. Una bolla da verificare richiede un
controllo esplicito; la sola apertura non basta. I retry di una registrazione
già parzialmente creata riusano lo stesso ID. L'attestazione è locale alla UI,
non una nuova prova persistente lato database della correttezza del documento.
Legacy e inserimenti manuali privi di metadati restano compatibili.

Sono state completate le nuove etichette negli otto dizionari base interessati,
con test sulla corrispondenza dei placeholder.

## 8. File modificati

Contratti e controlli:

- `shared/documenti/integritaDdt.ts` (nuovo).
- `supabase/functions/_shared/{estrazioneDdt,controlliDocumento,letturaDocumentoVerificata}.ts`.
- `supabase/functions/ai-ddt-analyzer/{index,adattatore}.ts`.
- `supabase/functions/ddt-ai-extract/index.ts`.
- `supabase/functions/ddt-documenti-processa/worker.ts`.

Sicurezza e identità:

- `supabase/functions/document-ai-router/index.ts`.
- `supabase/functions/document-ai-linker/index.ts`.
- `supabase/functions/ai-bank-statement-parser/index.ts`.

Client:

- `src/lib/{documenti/smartDocumentImport,ddt/importBolle}.ts`.
- `src/components/ddt/{RevisioneLetturaBolla,BolleInBloccoDialog}.tsx`.
- `src/lib/campo/lingua/dizionari/{arEG,arMA,de,en,es,fr,ro,sq}.ts`.

Test nuovi: `bankStatementIdempotency`, `ddtIntegritaDocumento`,
`ddtIntegritaMagazzino`, `documentAiLinkerTenant`, `documentAiRouterFile`,
`ddtQuantitaAlternative`. Estesi `importBolle`, `smartDocumentImport`,
`ufficioLingua`, `bolleInBloccoFinestra`. Rapporti specialistici e questo verbale.

## 9. Database e reversibilità

Nessuna migrazione o modifica a database, bucket, RLS, ruoli, chiavi o dati
aziendali. Nessuna rielaborazione retroattiva degli originali. Le modifiche sono
locali; una futura pubblicazione richiede valutazione del contratto AI aggiornato
e controlli di rilascio. Nessuna configurazione dei provider è stata cambiata.

## 10. Test e riproducibilità

- Baseline iniziale: 141 test passati su otto file.
- Nuove regressioni dimostrate sul comportamento precedente: tredici casi DDT
  iniziali falliti, due smart review, cinque batch, collisione bancaria,
  violazioni dei controlli router/linker; dettagli nei rapporti specialistici.
- Verifica finale: **698 test passati su 45 file**, zero falliti.
- `deno check` dei sei handler Edge modificati completato con cache locale.
- ESLint dei sorgenti/test controllati: zero errori; quattro avvisi preesistenti
  (due `any` nel worker, due costanti inutilizzate nel router).
- `git diff --check` passato.
- `bun audit --json`: risultato `{}`, nessun advisory segnalato al momento
  del controllo. Controllo statico warehouse/picomatch superato sulle quattro copie.

Il manifesto delle suite e i risultati macchina sono in
`.tmp/ocr-evoluzione/{test-manifest,test-risultati-finale}.json`; i comandi dei
test mirati sono riportati nei tre audit. `.tmp` non è materiale da pubblicare:
contiene anche ricevute e originali autorizzati del precedente benchmark.

Stato build e controllo TypeScript globale: vedere l'aggiornamento di verifica
in fondo a questo verbale. Nessun risultato in coda è considerato superato.

## 11. Benchmark e rettifica necessaria

Riutilizzato il benchmark già autorizzato: 265 DDT registrati, 294 file di
storage, 270 originali distinti per SHA, 286 pagine. Due modelli per file:
270 risposte Haiku complete, 267 Gemini complete e tre timeout Gemini.

**Rettifica dell'analisi precedente:** in cinque DDT Haiku aveva letto correttamente
`m³`. Era lo script di confronto a eliminare l'apice prima della normalizzazione
Unicode, creando false differenze con `MC`. Il confronto ora usa NFKC prima
della pulizia e mantiene distinti metri, metri quadrati e metri cubi.

Le coppie complete sono quindi **243 concordi e 24 discordanti su 267**.
Il 91,01% è concordanza sui campi confrontati, **non accuratezza OCR**.
Anche una discordanza può rappresentare due unità entrambe stampate correttamente.
Il controllo visivo post hoc non sostituisce un corpus annotato indipendente.

## 12. Confronto prima/dopo e performance

Replay locale delle 537 risposte complete già disponibili, senza nuove chiamate:
payload originali immutati; aggiunti nove segnali di tipo documento, sei di
pagine fisiche mancanti, uno di righe eccedenti e uno di nota logistica.
I documenti che richiedono revisione passano da 324 a 327; undici richiedono
decisione umana. Più avvisi non significa automaticamente maggiore accuratezza:
sono controlli cautelativi, con falsi positivi ancora da misurare sul nuovo schema.

Il solo validatore nel replay ha P50 0,110 ms e P95 0,546 ms. Non sono latenze
OCR o SLA. Le latenze dei provider del benchmark precedente e le loro esclusioni
sono nel rapporto architetturale; nessuna prestazione end-to-end nuova misurata.

I casi con due versioni conflittuali o quantità alternative non sono risolti
retroattivamente dal replay se le vecchie risposte non contenevano quei metadati.
Il nuovo prompt è verificato nei contratti e nei test, **non ancora con un nuovo
benchmark AI pagato**. Non si dichiarano raggiunti gli obiettivi 98%/99%.

## 13. Costi

Nuove chiamate AI in questa attività: **zero; costo AI aggiuntivo zero**.
Non è stata misurata una nuova riduzione percentuale del costo del servizio.
Hash, controlli deterministici e rifiuto dei file non validi riducono rischi di
chiamate inutili; la rilettura evitata nei casi umani è verificata nei test.

Il benchmark precedente aveva costo noto campione Haiku 0,61533020 USD per
270 risposte e Gemini 2,89376850 USD per 267 risposte, più costo ignoto dei tre
timeout. Le venti ricevute riusate non sono nuove spese. La precedente operazione
completa, incluse prove formati, aveva nuova spesa nota 3,53462000 USD.

Le proiezioni da 100 a un milione di documenti/mese sono nel rapporto
architetturale: estrapolazioni sullo stesso mix e singolo passaggio, escluse
infrastruttura, riletture, retry e costi ignoti. Non equivalgono a un preventivo
garantito per tutti i documenti del gestionale.

## 14. Verifiche ancora necessarie

Nuovo corpus indipendente annotato per tipo/campo; prova reale del nuovo prompt
su pagine miste e noleggi; E2E browser mobile/Safari con originali autorizzati;
concorrenza server con lease/claim; file protetti, corrotti e carichi elevati;
permessi funzionali specifici per personale/banca e conservazione dei dati.
I test automatici locali non sostituiscono queste prove.

## 15. Rischi residui

Un modello può omettere un'anomalia e produrre dati plausibili ma sbagliati.
Le soglie di confidence non sono probabilità calibrate. La guardia del batch
richiede un'attestazione umana ma non prova l'esattezza. Le chiavi idempotenti
non sono da sole lock delle chiamate provider concorrenti. Validare il magic
byte non rende sicuro qualsiasi file. Nessuna di queste limitazioni è nascosta
da un risultato di test verde.

## 16. Opportunità non implementate

Segmentazione generale dei PDF misti; nuovi schemi dedicati a noleggio,
pesatura/FIR e altri sottotipi; crop/prospettiva opzionali misurati; qualità
pre-invio uniforme; memoria con versioni e revoca; riconciliazione estesa
fra ordini/DDT/fatture; KPI per singolo campo e fonte con ricevute deduplicate.
Una nuova dashboard parallela non serve: estendere i pannelli già presenti.

## 17. Roadmap proposta

1. Verificare il nuovo contratto con corpus annotato e revisione dei falsi positivi.
2. Risolvere il claim concorrente preservando il contratto asincrono UI/202.
3. Segmentare PDF misti e versioni con conferma e originale comune.
4. Estendere le famiglie documentali con schemi e permessi specifici.
5. Calibrare routing/costi e confidence prima di modificare i modelli per azienda.
6. Integrare memoria reversibile e KPI nei sistemi esistenti.

## 18. Scalabilità

Code, storage scoped, cache e parser sono una buona base; il solo costo lineare
non prova capacità lineare. Non è stato eseguito un carico reale di migliaia o
milioni di documenti. Prima di promettere tali volumi vanno misurati equità tra
aziende, limiti dei provider, backpressure, memoria, lease e ripresa dopo timeout.

## Aggiornamento verifiche di chiusura

- Build Vite locale: uscita 0, bundle generati in 6 minuti e 24 secondi.
  L'uso di `--outDir .tmp/ocr-evoluzione/dist` ha inizialmente fatto cercare al
  plugin Beasties la cartella standard `dist`, assente. Eseguito poi il vero
  hook del plugin sulla stessa uscita tramite collegamento locale temporaneo:
  un HTML elaborato, zero errori/skip, 19,9 KB risparmiati dalla minificazione.
  Collegamento rimosso; nessuna modifica a `vite.config.ts`. Restano gli avvisi
  di bundle grandi/import statici e dinamici. Non è stata eseguita l'intera
  catena `npm run build` con prerender di tutte le pagine pubbliche.
- TypeScript mirato dei percorsi client modificati: nessuna diagnostica nelle
  verifiche degli agenti (`ocr-quality-{review,alternative,batch}-types.json`).
  I sei handler server e il contratto condiviso sono passati anche in Deno.
- TypeScript globale: **non completato**. Il ratchet ha atteso il mutex comune
  occupato da un'altra compilazione, con altre sessioni già in coda. Interrotta
  soltanto la nostra attesa, uscita 130, senza rimuovere lock o interrompere
  altri processi. Nessuna soglia/baseline modificata per ottenere un verde.
- Manifesto finale: 45 file, 698 test, 698 passati, zero falliti.
- `git diff --check` finale passato. Nessun commit, push o deploy effettuato.

Questo verbale documenta miglioramenti locali verificati, non un rilascio
certificato né l'implementazione di tutte le opportunità della roadmap.

Aggiornamento successivo: la [seconda fase](ocr-evoluzione-fase2-20261130.md)
implementa protezione concorrente con token di generazione, PDF misti e copie
separate, controllo foto pre-invio e banco ripetibile. I limiti indicati qui
descrivono la chiusura del primo blocco; gli esiti aggiornati sono nel nuovo verbale.
