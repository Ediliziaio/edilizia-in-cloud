# OCR e intelligenza documentale: architettura, copertura e priorità

Analisi locale del 30 novembre 2026. Baseline del repository: `b07f72abd`.
Perimetro: codice applicativo, funzioni Edge, migrazioni presenti nel repository,
test e ricevute del benchmark Vulcano già autorizzato e concluso. In questa fase
non sono state interrogate né modificate risorse di produzione, non sono state
fatte nuove chiamate AI, migrazioni, commit, push o pubblicazioni.

Questo documento integra [l'audit precedente](audit-ocr-documenti-20261130.md).
Le indicazioni su funzioni distribuite e configurazione online in quel documento
sono evidenze storiche della verifica precedente, non una nuova verifica online.
Le correzioni concorrenti del coordinatore e dell'agente sicurezza vanno lette
nel rapporto finale di questa sessione: qui i difetti architetturali sono
attribuiti esplicitamente alla baseline quando non verificati dopo la modifica.

## 1. Decisione architetturale

Il gestionale possiede già un'infrastruttura documentale condivisa sostanziale:
router AI, parser PDF nativo, copertura delle pagine, estrattori specializzati,
seconda lettura limitata, validazioni deterministiche, evidenze, cache, conti
dei consumi e code persistenti. La scelta utile è consolidare i contratti tra
questi componenti, non riscriverli o aggiungere un altro motore parallelo.

La distinzione da mantenere è tra acquisizione, lettura, revisione e registrazione.
Un JSON ricevuto dal modello non autorizza né certifica una registrazione.
Gli agenti aggiuntivi servono nei casi in cui risolvono un dubbio verificabile;
non è giustificata una catena di otto chiamate per ogni documento.

```mermaid
flowchart LR
  A[Desktop, app, email, WhatsApp] --> B[Originale e copia di lettura]
  B --> C{Tipo già noto?}
  C -->|Sì| D[Estrattore del modulo]
  C -->|No| E[Classificazione e destinazione]
  E --> D
  D --> F{Dati nativi sufficienti?}
  F -->|Sì| G[Parser o testo strutturato]
  F -->|No| H[Lettura multimodale]
  G --> I[Normalizzazione, fonti e controlli]
  H --> I
  I --> J{Dubbio rilevante?}
  J -->|Sì| K[Rilettura mirata o revisione]
  K --> L[Conferma delle proposte]
  J -->|No| L
  L --> M[Registrazione autorizzata nel modulo]
  M --> N[Collegamenti ERP e archivio]
```

Il diagramma descrive i componenti presenti e il loro percorso comune. Non
implica che ogni modulo implementi già ogni fase con lo stesso livello di
completezza.

## 2. Ingressi effettivi e moduli

| Ingresso | Client e funzione server | Comportamento attuale verificato nel codice |
|---|---|---|
| Importazione universale | `src/components/documenti/SmartDocumentImportModal.tsx`, `src/lib/documenti/smartDocumentImport.ts`, `ai-document-analyzer/index.ts` | Conserva originale/copia, hash aziendale, classifica, invoca parser consentiti, salva `document_analysis_results`, propone revisione/destinazione. Fattura e contatto richiamati con creazione automatica disabilitata. |
| Classificatore | `document-ai-router/index.ts` | Un tipo principale, confidenza, campi chiave e destinazione per file. Il tipo sconosciuto passa a manuale; identità personale non elaborata automaticamente. Non segmenta il PDF universale in un elenco di documenti distinti. |
| DDT desktop e massivo | `NewDDTDialog.tsx`, `BolleInBloccoDialog.tsx`, `RileggiOriginaleBolla.tsx`, `src/lib/ddt/{letturaAI,importBolle,preparaDocumento,preparaPagineBolla,documentiPersistenti}.ts` | Lettura strutturata, originali multipagina, revisione, riconoscimento fornitore, proposte OdA/destinazione. Percorsi sincroni e coda persistente coesistono per esigenze diverse. |
| DDT server | `ddt-ai-extract/index.ts`, `_shared/estrazioneDdt.ts`, `ddt-documenti-processa/worker.ts` | Schema DDT ricco e compatibilità flat precedente; numeri condivisi, pagine/fonti, una rilettura accurata limitata, esiti e originali persistenti. |
| Carico rapido magazzino | `ai-ddt-analyzer/index.ts`, `ai-ddt-analyzer/adattatore.ts` | Schema flat, associazione articoli per barcode/codice/descrizione, stessa logica di lettura verificata attraverso adattatore. Non va fuso meccanicamente con il DDT ricco: i consumer hanno contratti diversi. |
| Foto acquisti dall'app | `src/lib/campo/leggiDocumentoAcquisto.ts`, `src/lib/campo/acquisti.ts` | Foto compressa per lettura e originale caricato; percorso foto diverso dai documenti DDT persistenti. Limite locale 15 MiB in questo ingresso, non 18 MiB universali. |
| Fattura cartacea/PDF, scontrino, ricevuta | `ai-fattura-ricevuta-ocr/index.ts`, `src/components/fatturazione/ImportaFattureDialog.tsx`, `src/lib/costi/letturaRicevuta.ts`, `CaricaFatturaCommessa.tsx` | Estrazione, validazione e cache su impronta; `auto_create` opzionale ma sospeso su revisione incompleta/discordante. L'importazione generale usa `auto_create:false`. |
| XML fatture e bollette | `importa-fattura-attiva-xml/index.ts`, `shared/acquisti/riferimentiFattura.ts`, `shared/bollette/lettura.ts`, `bollette-riconosci/{index,handler}.ts` | Parsing strutturato senza OCR per riferimenti e bollette XML; POD/PDR e utenze acqua/telefono, deduplica e registrazione nel flusso dedicato. Non inviare questi dati a visione solo perché sono documenti. |
| Ordine fornitore | `oda-leggi-documento/index.ts`, `_shared/estrazioneOrdineFornitore.ts`, `src/lib/orders/letturaOdaDocumento.ts` | Legge foto/PDF, propone testata, quantità, prezzi e IVA. Non crea l'OdA: conferma nel modulo, seconda lettura entro scadenza. |
| Contratti, varianti e business plan | `generic-doc-ai-extract/index.ts`, `src/components/orders/{LeggiContrattoCommessa,ContractImportDialog,VarianteDaDocumento}.tsx`, `src/lib/orders/documentImportAi.ts` | Schemi specifici, distinzioni tra posizioni commerciali e componenti, rate e lavorazioni; selezione Haiku/Sonnet per contratto con controllo di completezza. |
| Computi e preventivi | `computo-ai-extract/index.ts`, `_shared/pdfExtraction.ts`, `src/lib/computo/{estrazioneServer,leggiFileComputo}.ts`, `src/hooks/useComputoExtract.ts` | Testo PDF per pagina, OCR selettivo dove necessario, blocchi che terminano a riga, voci editabili, aggiornamento stato e copertura. Importatori nativi Excel/XPWE/DCF nel percorso dedicato. |
| Listini e matrici prezzi | `ai-listino-extract/index.ts`, `parse-matrix-image/index.ts`, `src/components/listino-import/ListinoAIImport.tsx`, `GridBulkImportDialog.tsx` | Listino usa task dedicato; matrice immagine ha chiamate provider proprie, token/costo stimato e `chargeAndLogDirect`. È una separazione reale da documentare, non un passaggio del router standard. |
| Tabelle finanziamento | `ai-tabella-finanziamento-extract/index.ts`, `SettingsFinanziamentiNuova.tsx` | Estrae piano di ammortamento e normalizza tabella; task `tabella_finanziamento_extract`, archivio `finanziamenti-tabelle`. |
| Estratti conto | `ai-bank-statement-parser/index.ts`, `BankStatementImportDialog.tsx` | Azienda derivata dal conto, autorizzazione, proposta movimenti con segno; conferma successiva nel conto manuale. Non esegue pagamenti. È meno completo di DDT/fatture quanto a fonti e copertura. |
| Contatti | `ai-biz-card-ocr/index.ts`, importazione smart/CRM | Estrae dati del biglietto, possibile creazione contatto solo quando richiesta. Il flusso smart disabilita la creazione automatica. |
| Documenti aziendali e mezzi | `src/lib/documentiAzienda/letturaAI.ts`, `src/hooks/useMezzi.ts`, schemi `carta_aziendale`, `polizza_veicolo`, `libretto_circolazione` del lettore generico | Scadenze e dati proposti, campi già scritti dall'utente protetti. `siPuoLeggere` del catalogo aziendale ammette solo PDF/JPEG/PNG: il supporto formati non è ancora uniforme con DDT. |
| Rapportini e presenze da documenti | `ai-rapportini-da-documento/index.ts` | Rapportini giornalieri di una commessa con contesto di dipendenti, mezzi, fasi e voci autorizzati; distinto da `parse-rapportino-ai`, che parte da trascrizione vocale e non è OCR. |
| Commessa generale e Silvio | `generale-documenti-leggi/index.ts`, `silvio-extract-pdf/index.ts`, `silvio-commessa/index.ts`, `silvio-chat/index.ts` | Lettura PDF nativa/OCR con copertura e fonti; il lettore generale persistente conserva checkpoint per pagina. La comprensione conversazionale non equivale a registrazione documentale specializzata. |
| PSC/POS | `genera-pos/index.ts`, `_shared/posOcrPsc.ts` | OCR selettivo del PSC a supporto delle citazioni del POS. Il prompt separa fonti OCR da istruzioni operative: non va presentato come validazione automatica di sicurezza. |
| Planimetrie | `src/lib/planimetrie/{ocrTavolaBrowser,ocrTavola.worker,ocrSuperficiRipetute}.ts`, `planimetria-genera/index.ts` | OCR locale Tesseract/WASM in worker di stessa origine; prepara raster di lettura, coordinate e confidenze per testo/superfici. Le interpretazioni geometriche/AI sono un ulteriore percorso specialistico, non lo schema DDT. |
| WhatsApp ed email | `whatsapp-ai-processor/index.ts`, `shared/ddtPaginePdf.ts`, `src/lib/ddt/dividiPdf.ts`, componenti email e code di estrazione | Ingressi autorizzati con associazione aziendale e percorsi propri. Esiste divisione PDF DDT specifica; ciò non rende il classificatore universale un separatore di tutte le famiglie documentali. |

I percorsi server della tabella sono relativi a `supabase/functions/` salvo
quando è indicato `src/` o `shared/`. L'elenco include ingressi dedicati che non
passano dall'importazione universale: un audit del solo classificatore sarebbe
incompleto.

## 3. Mattoni comuni da conservare

- `_shared/documentoTestoPrima.ts`: usa il testo del PDF solo se tutte le pagine
  ispezionate hanno testo sufficiente e nessuna è stata tralasciata; altrimenti
  conserva il percorso visivo. Default 20 pagine, 120.000 caratteri, minimo 300
  caratteri per pagina e 800 totali. Non è il limite di tutti gli estrattori.
- `_shared/pdfExtraction.ts` e `pdfLettura.ts`: lettura strutturale PDF, colonne
  mantenute per tabelle, OCR di pagine singole, pagine selezionate e copertura,
  suddivisione a fine riga. Moduli PDF inclusi nel bundle e dipendenze bloccate.
- `_shared/letturaDocumentoVerificata.ts`: decide quando riprovare, con limite
  temporale, confronto dei risultati, proposte e rimborsi delle risposte
  illeggibili; non rende vere le dichiarazioni di confidenza del modello.
- `_shared/partiRiletturaDocumento.ts`: invia soltanto pagine interessate quando
  le fonti permettono una rilettura parziale.
- `_shared/controlliDocumento.ts`, `_shared/estrazioneDdt.ts`,
  `shared/documenti/numeri.ts`: regole fiscali/matematiche e parsing numerico.
- `_shared/documentoNonFidato.ts`: contenuto del documento trattato come dato,
  non istruzione. I controlli di autorizzazione restano fuori dall'AI.
- `_shared/storageAmmesso.ts`, `_shared/tipoFileDdt.ts`,
  `_shared/conversioneHeic.ts`, `_shared/conversioneBmp.ts`: storage consentiti,
  tipo dai byte e conversione di copie quando invocati dai rispettivi flussi.
- `src/lib/files/qualitaDocumento.ts`: avvisi conservativi su immagine, originale
  separato dalla copia. Non applica correzioni aggressive a quantità e numeri.
- `src/lib/ddt/citazionePdf.ts`: evidenze e ricerca di citazione nel PDF;
  coordinate AI indicative non equivalgono a geometria verificata.

## 4. Modelli, provider e costi: configurazioni diverse, non un unico OCR

`_shared/aiRouter.ts` legge `get_ai_router_config` per il task, gestisce fallback,
precheck credito/budget, cache, log e addebito. Per sapere il modello effettivo
in un evento occorre la ricevuta `modelUsed`/generation ID, non il nome nel
commento di un file o una vecchia migrazione.

| Percorso | Scelta del modello dal codice |
|---|---|
| DDT ricco, classificatore, lettore generico ordinario, OCR pagine computo | Task `pdf_vision_extract`, configurazione DB e fallback del router |
| DDT carico rapido | Task `ddt_ocr` |
| Fattura ricevuta | Task `fattura_ricevuta_ocr` |
| Computo testuale | Task `computo_extract`; la modalità visiva passa a `pdf_vision_extract` |
| Contratto commessa | `_shared/sceltaModelloLettura.ts`: Haiku 5.5 per testo/PDF breve, Sonnet 5.5 per foto, scansioni, documenti lunghi o incompleti; pagina/byte per pagina e fallback esplicito |
| Seconda lettura accurata DDT, OdA e fatture | `MODELLO_LETTURA_ACCURATA`, Sonnet 5.5, entro budget di tempo del lettore |
| Generale persistente | `generale_documenti_ocr` per pagina e task di estrazione distinto |
| Banca, listino, biglietto, finanziamento, rapportini | Task specifici, rispettivamente `bank_statement_ocr`, `listino_extract`, `biz_card_ocr`, `tabella_finanziamento_extract`, `rapportini_da_documento` |
| Matrice immagine | Selezione diretta OpenAI/Anthropic/Gemini via variabili di ambiente, priorità esplicita; default diversi dal router e costo stimato dichiarato |

Il benchmark recente Haiku/Gemini non ha cambiato questa configurazione.
Non è stata effettuata una verifica esterna del listino o del ciclo di vita di
ogni modello: riferimenti datati nel codice sono un rischio di deriva della
configurazione, non prova che un modello sia dismesso.

### Regole da distinguere

- Idempotenza dell'addebito: `buildStableAiIdempotencyKey` e `charge_ai_call`.
- Cache della risposta: `ai_response_cache`, scoped per azienda; TTL e
  `cacheSoloSeFinita` devono essere richiesti dal chiamante.
- Guardia della richiesta provider: `guardProviderRequest` è un'opzione
  distinta del router, non implicita nell'idempotenza dell'addebito.
- Lock della coda: lease del lavoro DDT o della pagina generale; non vale
  automaticamente per gli endpoint sincroni.

Nella baseline nessuno dei dieci ingressi OCR principali cercati abilita
`guardProviderRequest`. La coda DDT è protetta dalla propria lease; questo non
dimostra che caricamenti sincroni concorrenti non facciano due chiamate provider.
Non bisogna dichiarare doppio addebito senza un test specifico del ledger.

## 5. Persistenza, code e registrazione ERP

| Componente | Tabelle/storage/contratti rilevanti |
|---|---|
| Analisi universale | `document_analysis_results`, unico per azienda e SHA, stato, estratto, avvisi, costo e tempi; storage `documenti-smart`/bucket consentiti |
| Coda DDT | `ddt_document_jobs`, bucket privato `ddt-documenti`; RPC `ddt_documento_accoda`, `ddt_documento_prendi`, `ddt_documento_ritenta`, `ddt_documento_registra`, scarto e divisioni successivi |
| DDT registrato | `ddt_ricezione`, `ddt_righe`, collegamenti/arrivi OdA e movimenti; originali anche in `ddt_attachments` nei percorsi storici |
| Computi | `computo_uploads`, `computo_voci_estratte`, `computi`, archivio `computi` |
| Memoria di correzione | `ocr_correzioni_fornitore`, chiave azienda+fornitore+campo+testo normalizzato |
| Generale persistente | `generale_letture`, `generale_lettura_pagine`, RPC di presa in carico e controllo motore/lease |
| Fatture e banca | `fatture_ricevute`, `bank_accounts`, `bank_transactions`; le rispettive RPC/flussi decidono registrazioni e collegamenti, non il solo estratto AI |
| Osservabilità e consumi | `ai_router_usage_log`, `ai_response_cache`, `ai_call_ledger`, `platform_ai_usage_log`; esistono anche log specifici/legacy `ai_usage_logs` |

Migrazioni di riferimento nel repository: `20290214100000_ddt_documenti_persistenti.sql`,
`20270201000600_mp07_document_analyzer_audit.sql`,
`20290416200000_generale_letture_documenti.sql`,
`20290416200400_generale_letture_presa_in_carico.sql`,
`20290713100000_ocr_memoria_correzioni_fornitore.sql`. Le estensioni successive
vanno considerate insieme alla creazione iniziale delle tabelle; il solo file
iniziale non descrive tutti i permessi attuali.

La coda DDT ha fino a cinque tentativi, `retry_at`, presa concorrente e lease di
quattro minuti. Il worker verifica la lease prima di scrivere l'esito, per non
accettare una risposta del tentativo scaduto. Il lettore generale usa lavori per
pagina, fino a tre tentativi e lease di tre minuti. Queste sono basi già adatte
a una ripresa da interruzione; vanno misurate sotto carico, non sostituite con
una coda nuova soltanto per centralizzare.

`document-ai-linker/index.ts` combina candidati deterministici/fuzzy e ranking
AI, ma dichiara ed implementa principalmente DDT→OdA. L'intera catena
preventivo→ordine→DDT→fattura→pagamento→costo→commessa esiste per parti nei
moduli ERP, non come un unico matcher universale già completato. L'estensione
deve riusare i collegamenti già autorevoli e mantenere le alternative ambigue.

## 6. Copertura delle famiglie richieste

Legenda: **specifico** = percorso o schema dedicato individuato; **parziale** =
archivio/lettura generica o percorso utile ma senza estrazione strutturata
completa della famiglia; **da progettare** = non è stato individuato un
estrattore dedicato nei percorsi documentali censiti. Non significa assenza
assoluta del relativo modulo gestionale.

| Documenti del prompt | Copertura verificata e limite |
|---|---|
| Fatture PDF/cartacee e ricevute/scontrini | Specifico; estrazione e revisione. I flussi di fatturazione emessa e i documenti fiscali definitivi restano distinti. |
| XML fatture ricevute/emesse | Specifico e nativo; non richiede OCR. |
| Note di credito e resi | Parziale nei documenti fiscali/causali e moduli ERP; non esiste tipo `nota_credito`/`reso` nel classificatore universale. Serve provare segni, storni e collegamenti, non trattarli come fatture/consegne positive. |
| Bonifici, estratti conto | Specifico per lista movimenti dell'estratto; bonifico/quietanza autonomi parziali via generico. Nessuna esecuzione pagamento dall'OCR. |
| F24, quietanze, bollettini | Moduli F24 esistenti, ma nessun estrattore fiscale dedicato trovato nel router/lettore generico censito. Da progettare con campi/rischi propri. |
| Assicurazioni, polizze | Specifico nel generico, compresi mezzi e scadenze. Scadenza proposta, non certificata. |
| Finanziamenti, leasing | Specifico per tabella ammortamento; contratto leasing parziale, non ha una classificazione dedicata. |
| Bollette luce/gas/acqua/telefono | Specifico tramite parsing XML e percorso fotovoltaico; fotografico generico non sostituisce i parser strutturati. |
| Noleggi | Parziale come contratto/generico. Il benchmark ha mostrato il rischio di leggere millimetri di usura come quantità DDT e un contratto come numero bolla. |
| DDT, bolle accompagnamento, CMR, consegna materiali | Specifico. Multipagina e immagini supportati; revisioni e unità alternative richiedono miglioramento. |
| Bolle pesatura, FIR/rifiuti | Parziale nello schema trasporto/generico. Non trovata classificazione dedicata per codice rifiuto, pesi lordo/tara/netto, produttore/trasportatore/destinatario e adempimenti propri del formulario. |
| Rapportini giornalieri, presenze, rapportini intervento/trasporto | Specifico per rapportini di una commessa; sottotipi con schemi distinti non tutti presenti nel classificatore universale. |
| Rendiconti lavori/trasporti, giornali lavori | Parziale tra rapportini, commessa generale e generico; il modulo giornale non implica importazione OCR strutturata di qualunque giornale. |
| SAL, libretti misure | Gestione ERP e computi presenti; estrazione OCR strutturata universale di SAL/libretti e riconciliazione cumulata da progettare/provare. |
| Verbali collaudo | Specifico nel generico: opera, esito, riserve e firme/ruoli dichiarati. Nessuna validazione tecnica automatica dell'esito. |
| Verbali sopralluogo/consegna, subappalto | Parziale via contratto/generico e moduli commessa; distinzioni funzionali da esplicitare in classificazione/revisione. |
| Preventivi, offerte fornitori, ordini/conferme | Specifico per computo/preventivo e lettore ordine fornitore; conferma d'ordine non è tipo universale autonomo. |
| Richieste offerta, contratti commerciali | Contratto specifico o destinazione modulo; richieste offerta parziali via generico. |
| Listini, cataloghi | Listino specifico e matrice prezzi; catalogo prodotto generico/tecnico, non parser esaustivo di ogni catalogo. |
| Schede tecniche, prodotto, certificazioni | Schemi generici dedicati; selezione delle caratteristiche dipende dal documento e va validata. |
| Moduli rilievo, dimensioni, simboli, manoscritti | Matrice e planimetrie specifiche, altri moduli parziali. Non misurata accuratezza universale su manoscritti/simboli. |
| Computi metrici estimativi, elenchi prezzi | Specifico, parser nativi e lettura pagine con voci editabili; gerarchia e formule non vanno dedotte se assenti. |
| Capitolati, relazioni tecniche | Parziale con lettura generale/contratto/generico; non equivalente a parser strutturato di tutte le prescrizioni tecniche. |
| Planimetrie, elaborati tecnici | Specifico come sottosistema geometrico/OCR locale/AI; non il normale OCR amministrativo. |
| POS e PSC | Specifico per citazioni/lettura selettiva e generazione assistita; non approvazione della sicurezza. |
| DURC, attestati/certificazioni aziendali | Specifico `carta_aziendale` per identificazione/scadenza proposta; altri dati dell'attestato possono restare generici. |
| Identità e patenti | Classificatore riconosce e ferma l'autoflow; eventuali schemi mezzi non devono trasformarsi in estrazione non autorizzata di dati personali. |
| Cedolini | Modulo paghe/generazione presente; nessun parser OCR dedicato trovato nei percorsi documentali censiti. Da progettare con autorizzazioni paghe e minimizzazione. |
| Documenti mezzi/attrezzature e scadenze | Polizza e libretto specifici; manutenzioni/certificati generici, scadenze suggerite e confermate. |

## 7. Formati e qualità dell'immagine

`shared/documenti/formati.ts` definisce PDF, JPG/JPEG, PNG, WebP, HEIC/HEIF e BMP,
18 MiB per OCR; XLS/XLSX, XPWE e DCF fino a 50 MiB per computi nativi. Questi
sono contratti comuni, non prova che ogni vecchio ingresso abbia già conversioni
e limiti coerenti. TIFF, DOC/DOCX e ogni altro formato non vanno dichiarati
supportati per deduzione dall'estensione.

Nel benchmark precedente sono passate 18 letture AI positive su varianti di una
bolla/PDF sintetico e 12 preparazioni reali nel browser. Il falso PDF è stato
respinto prima dell'AI. Tutti i file reali dell'archivio esaminato erano PDF;
le varianti immagine sono prove controllate, non nuovi originali aziendali.

Esistono già rotazione EXIF, conversione HEIC/BMP, unione WebP multipagina e
avvisi su risoluzione/contrasto/nitidezza. Non risultano una certificazione del
documento completo né un sistema universale misurato di raddrizzamento,
prospettiva, ombre, pieghe e riflessi. Introdurre ogni trasformazione separando
originale e copia e confrontando le quantità prima/dopo: un filtro che migliora
l'aspetto ma elimina un apice in m³ peggiora l'estrazione.

## 8. Difetti e rischi prioritari osservati

| Priorità | Riscontro | Stato/evidenza |
|---|---|---|
| P1 | Nel classificatore diretto la baseline controllava `file_size` dichiarato e MIME del client, non dimensione e firma del file scaricato | Segnalato al coordinatore e affidato all'agente sicurezza. `ai-document-analyzer` già validava dimensione effettiva/magic bytes; il chiamante protetto non protegge da solo la chiamata diretta al classificatore. Verificare la correzione nel rapporto finale. Non è stata dimostrata una violazione cross-tenant. |
| P1 | Impronta bancaria basata sui soli primi 4.000 caratteri base64 | Corretto localmente: hash dell'intero contenuto. Il test sul vecchio comportamento fallisce perché due estratti diversi condividono la chiave; dopo correzione 3/3 test passano. Non prova riuso di dati o doppio addebito realmente avvenuti. |
| P1 | Normalizzazione delle unità errata nello script di confronto del benchmark | Rettifica dell'analisi: nei cinque DDT Holcim 31/104/110/132/165 Haiku aveva restituito correttamente `m³`. Il precedente script eliminava l'apice `³` prima di normalizzare Unicode, trasformando `m³` in `m` e creando cinque false discordanti con `MC`. Non erano errori dell'OCR. Il confronto corretto applica NFKC prima dei sinonimi. I nuovi controlli dimensionali del gestionale sono prevenzione verificata su casi sintetici, non la correzione di questi cinque originali, già letti correttamente. |
| P1 | Medesimo documento con varianti o pagine incomplete | Rogora 2224 contiene due versioni; Galimberti ha solo pagine stampate1/3 e3/3. Numero pagine fisico e numero dichiarato devono restare distinti, con revisione prima della registrazione. |
| P1 | Confezioni e quantità alternative | Wienerberger riporta38 PAL e2280 PZ: entrambe corrette. Schema da evolvere per conservare coppie e fattore esplicito 60, senza sommare o sostituire in silenzio. |
| P1 | Documento non DDT forzato nello schema DDT | Consegna macchina/noleggio: misura15,61 mm trasformata in quantità, oppure contratto 60 usato come numero bolla. Serve identificazione della natura del documento anche negli ingressi specializzati quando incoerente. |
| P1 | Concorrenza del flusso universale | In baseline `ai-document-analyzer` ricicla una riga `processing` senza claim/lease esplicita nel percorso letto. Unico SHA e addebito idempotente non sono lock della richiesta AI. Da provare con richieste concorrenti reali al gestore isolato prima di modificare schema/flag. |
| P2 | Schema di copertura poco compatibile tra modelli | Gemini produce234 avvisi di mancato elenco pagine nel benchmark, pur avendo267 JSON completi. Non interpretare l'avviso come errore di tutti i dati; adattare schema e validazione senza eliminare il controllo di completezza. |
| P2 | Classificazione universale di PDF misti | Restituisce un solo tipo per file. Separazione DDT WhatsApp non copre8DDT+3fatture+preventivo nel medesimo PDF. Da progettare elenco di segmenti/versioni con originale comune e conferma. |
| P2 | Codici fornitore troncati dal layout | Diversi originali hanno il codice tagliato dal bordo. Nessun modello può ricostruire con certezza il carattere mancante; preservare frammento/fonte e chiedere conferma. |
| P2 | Percorso estratto conto meno protetto semanticamente | PDF inviato come `image_url`, token budget4.000, prompt che scarta righe non leggibili; niente copertura/saldo iniziale+movimenti=finale. La correzione hash non risolve questi limiti. |
| P2 | Supporto formati non uniforme fra moduli | Catalogo documenti aziendali ammette solo PDF/JPEG/PNG; modulo foto campo ha15MiB e conversione propria. Estendere solo con preparazione/server coerenti, non modificando solo `accept`. |
| P2 | Log e costo misurato/stimato disomogenei | Router e rami diretti hanno log differenti; matrice dichiara costo stimato. Aggregare per generation ID/task evitando doppio conteggio e distinguere timeout senza ricevuta da costo zero. |
| P2 | Memoria sostituisce la regola corrente | La tabella conserva mapping attivo e permette modifica/rimozione; non è da sola uno storico di versioni/revocazione ripristinabile. Non memorizzare automaticamente correzioni occasionali o dati finanziari. |

## 9. Modifica locale specifica di questo sottoaudit

File: `supabase/functions/ai-bank-statement-parser/index.ts` e
`src/test/logic/bankStatementIdempotency.test.ts`.

La chiave interna `bank_stmt_file` ora considera tutta la stringa base64,
invece del prefisso 4.000. La successiva chiave di lettura continua a includere
azienda, conto, utente e MIME. Non cambia provider, prompt, parsing movimenti,
autorizzazione, scritture di banca o convenzioni di addebito.

La correzione evita una collisione deterministica fra documenti differenti,
non dimostra che in passato siano stati serviti dati della cache di un altro
estratto: questo endpoint non richiede una cache di risposta nel codice letto.
Per URL remoti continua a valere l'identità URL già usata; hash dei byte e
preparazione coerente degli URL richiedono un lavoro separato autorizzato.

Test eseguiti in locale, con gestore Edge e helper SHA reali e servizi simulati:

1. Due file identici nei primi 4.000 caratteri ma con contenuto successivo
   diverso devono avere chiavi differenti.
2. Un retry dello stesso contenuto mantiene identica chiave.
3. Stesso contenuto con conto, azienda o utente diversi resta separato.

Prima della correzione: 1 fallimento e 2 successi, log locale
`.tmp/bankStatementIdempotency-before.log`. Dopo: 3/3 successi, ripetuti dopo
il ripristino della sorgente corretta. `deno check --cached-only --lock=deno.lock`
del gestore passa; ESLint del nuovo test passa. La configurazione ESLint ignora
i sorgenti Edge: non si dichiara un controllo lint del gestore che non è stato
eseguito. Nessuna chiamata bancaria/AI reale né modifica del database.

## 10. Baseline quantitativa riusabile e scenari economici

Fonti locali: `.tmp/benchmark-vulcano-all-20261130/{dataset,summary,costs-reconciled}.json`,
`all-calls.csv`, `manual-review.json` e rapporto completo della prova precedente.
Le ricevute del benchmark sono dati di test già conclusi, non nuove chiamate di
questa fase di audit.

- Tutti i 265 DDT aziendali trovati sono coperti; 294 originali PDF in storage,
 24 duplicati esatti eliminati, 270 file distinti e 286 pagine. Sono inclusi
  allegati accessori, non soltanto270 bolle merci differenti.
- 540 esiti: 270 Haiku completi;267 Gemini completi e 3 timeout. Venti ricevute
  del precedente campione riutilizzate sullo stesso SHA, senza addebitarle ancora.
- 267 coppie complete: 243 concordi sui campi confrontati, 24 discordanti
  controllate post hoc sugli originali. Concordanza 91,01%, non accuratezza 91,01%.
  Le coppie concordi non sono una trascrizione di riferimento indipendente.
- Rettifica della prima analisi: i precedenti conteggi 238/29 comprendevano
  cinque false discordanti Holcim causate dallo script che cancellava l'apice
  `³`. Le ricevute originali Haiku contenevano già `m³` corretto. La baseline
  ora normalizza Unicode con NFKC prima di confrontare unità equivalenti;
  costi, 540 esiti, risposte complete e tre timeout restano invariati.
- Costo noto campione: Haiku 0,61533020USD/270 risposte; Gemini 2,89376850USD/267
  risposte con ricevuta, più eventuale costo ignoto dei 3 timeout.
- Nuova spesa della precedente operazione, comprese 18 prove formati:
  3,53462000USD documentati. Nessun credito Vulcano consumato dal banco.

Latenze sui soli tentativi nuovi riusciti, esclusi 20 ricevute riutilizzate e3
timeout; quantili a rango più vicino superiore. Misurano la fase del banco,
non tutta l'esperienza upload→registrazione e non sono SLA di produzione.

| Modello | Nuovi tentativi riusciti | Media | P50 | P95 | P99 |
|---|---:|---:|---:|---:|---:|
| Haiku 5.5 | 260 | 15,132s | 14,709s | 20,078s | 26,455s |
| Gemini 3.8 Flash | 257 | 20,273s | 14,468s | 58,821s | 120,521s |

Proiezione lineare sullo stesso mix di documenti con ricevuta, una lettura per
documento. Non include classificazione aggiuntiva, seconde letture, retry,
tokenizzazione di nuovi tipi, pagine più lunghe, infrastruttura, imposte o
commissioni. Non è un preventivo di spesa garantita per il SaaS intero.

| Documenti/mese | Haiku, USD | Gemini, USD, esclusi timeout senza ricevuta |
|---:|---:|---:|
| 100 | 0,2279 | 1,0838 |
| 1.000 | 2,2790 | 10,8381 |
| 10.000 | 22,7900 | 108,3808 |
| 100.000 | 227,9001 | 1.083,8084 |
| 1.000.000 | 2.279,0007 | 10.838,0843 |

L'adozione di Haiku come base economica va separata da una decisione automatica
di routing. Il benchmark dimostra costo inferiore e specifici errori ricorrenti:
la riduzione dei costi non può essere ottenuta eliminando il controllo sulle
unità o ritenendo attendibile ogni risposta JSON.

## 11. Osservabilità e KPI ancora da completare

Esistono già `AdminAIHub`, `AdminAITestLab`, `ProveModelliRouter`,
`AICostHealthPanel`, `AIHealthDashboard`, `AIUsageMonitor`,
`AdminAiSpesaRealeCard` e `useAIUsageMonitor`. Mostrano costi, ricavi/margini,
modelli, fallimenti, disponibilità e latenze. Un nuovo dashboard non deve
duplicare questi numeri o sommare due volte il medesimo evento provider.

Manca una prova nel codice censito di una metrica completa e calibrata OCR per
campo/tipologia su correzioni validate. Separare almeno:

- Esito tecnico: risposta HTTP, JSON completo, timeout, numero tentativi.
- Copertura: pagine fisiche, pagine lette, segmenti individuati e righe.
- Validazione: discrepanze numeriche, fiscali e dimensionali.
- Intervento umano: campi modificati, associazioni respinte, motivi confermati.
- Accuratezza misurata: confronto con ground truth indipendente, versione del
  prompt/parser/modello, numeratore/denominatore e tipo documento.
- Economia: costo reale con ricevuta, stima dichiarata, costo ignoto e credito
  addebitato/rimborsato distinti; costo del retry e della seconda lettura.

Le percentuali 98% classificazione e 99% campi critici del master prompt restano
obiettivi, non risultati ottenuti da questo audit.

## 12. Evoluzione consigliata e criterio di rilascio

1. **Consolidamento basso rischio**: controllo byte/MIME su ciascun ingresso
   diretto, impronte integrali, nessuna registrazione su schema/natura incoerente,
   avvisi dimensionali e di copertura senza inventare correzioni. Test sui casi
   reali problematici trasformati in fixture sintetiche; regressioni dei flussi
   già buoni prima di estendere il routing.
2. **Revisione focalizzata**: campo/riga e fonte affiancati, valori discordanti
   espliciti, conversioni confezioni solo se il fattore è nel documento o
   confermato. Distinguere documento incompleto, variante e duplicato.
3. **Riuso dell'infrastruttura**: piccolo contratto di envelope comune con
   originale, MIME effettivo, hash, copertura, versione, estratto, controlli,
   proposte e costi; adattatori dei moduli restano specifici. Nessuna seconda
   tabella di documenti che replichi automaticamente tutte le esistenti.
4. **Concorrenza provata**: handler isolati con chiamate simultanee, timeout,
   lease scadute e risposta tardiva; distinguere una sola chiamata provider,
   un solo addebito e una sola registrazione. Eventuali nuove migrazioni vanno
   progettate e validate separatamente, non applicate da questa fase locale.
5. **Segmentazione PDF mista**: proposta di confini per pagina, tipologie e
   originali comuni; associare revisioni senza sommarle. Provare separazione
   prima di abilitare registrazioni in blocco.
6. **Nuovi estrattori per rischio**: prima noleggio/pesatura/FIR e note di
   credito/reso, poi SAL/libretti misure e quietanze/F24, documenti personale
   soltanto con autorizzazioni e conservazione specifiche. Ogni famiglia
   richiede schema, originali di test autorizzati e percorso di conferma.
7. **Routing misurato**: parser nativi prima; modello economico nei documenti
   validati; rilettura mirata solo sui dubbi e budget massimo esplicito. Usare
   feature flag per azienda/tipologia con confronto prima/dopo e ritorno alla
   configurazione precedente, non cambiare tutte le aziende dal solo campione.
8. **Memoria e monitoraggio**: estendere solo le correzioni confermate con
   versione/storico/revoca, poi integrare i KPI OCR nei pannelli già esistenti.

La scalabilità potenziale è buona per la presenza di code, cache, parser e
storage scoped. Non è però stata misurata qui la capacità a 10.000 o 100.000
documenti simultanei, né la distribuzione di carico tra aziende, i limiti
provider e la memoria dei worker. Il costo lineare della tabella non dimostra
capacità operativa lineare. Un test di carico locale con servizi simulati può
verificare lock e backpressure; una prova reale controllata richiede budget e
ambiente autorizzato separati.

La fase attuale resta locale. Prima di una pubblicazione successiva: revisione
dei diff, test dei consumer DDT/fatture/ordini/banca, verifica permessi e rollback,
benchmark comparativo con campione indipendente e autorizzazione al rilascio.
