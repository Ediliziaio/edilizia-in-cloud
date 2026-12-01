# OCR: qualità dell’estrazione e revisione — 30 novembre 2026

## Perimetro ed evidenze

Audit locale della base `b07f72abd`, con correzioni progressive coordinate nel medesimo worktree. Nessun accesso alla produzione, nessuna chiamata AI nuova, nessuna migrazione, nessun commit o deploy per questa attività. Sono stati letti il codice effettivo, i test e le ricevute già disponibili del confronto autorizzato sull’archivio DDT.

L’audit riguarda DDT/CMR, classificazione generale, fatture, computi, qualità immagini e revisione desktop/mobile. La mappa completa degli ingressi e la verifica dei permessi sono nei rapporti separati di architettura e sicurezza. Le modifiche ai contratti condivisi DDT e al validatore sono coordinate dal responsabile dell’intervento; questo rapporto identifica separatamente le due correzioni UI qui eseguite.

Non vengono copiati nei file versionati originali aziendali, ricevute integrali dei provider, URL firmati o dati identificativi dei documenti reali. Il banco privato rimane sotto `.tmp/benchmark-vulcano-all-20261130`.

## Cosa esiste già e conviene conservare

| Area | Comportamento verificato nel codice | Riferimenti |
|---|---|---|
| DDT specializzati | Estrazione di tutte le righe, dati trasporto, causali e fonti; numeri italiani senza trasformare assenze in zero | `_shared/estrazioneDdt.ts`, `shared/documenti/numeri.ts`, `src/lib/ddt/letturaAI.ts` |
| Seconda lettura | Al massimo un controllo aggiuntivo, scadenza complessiva, rilettura dei soli campi/pagine quando possibile, conservazione dei valori già presenti e proposte esplicite | `_shared/letturaDocumentoVerificata.ts`, `_shared/partiRiletturaDocumento.ts` |
| Originali e immagini | Copie HEIC/HEIF e BMP separate, JPEG con orientamento EXIF, gruppi con PDF multipagina e WebP; originale recuperabile | `src/lib/ddt/preparaDocumento.ts`, `preparaPagineBolla.ts`, `src/lib/files/qualitaDocumento.ts` |
| Qualità foto locale | Indizi su dimensioni, contrasto e dettaglio; conversioni riusate tramite WeakMap; decodifica sequenziale; bitmap/canvas rilasciati | `qualitaDocumento.ts`, `src/components/documenti/QualitaDocumento.tsx` |
| Revisione DDT | Originale affiancato, zoom/rotazione, pagine, fonte per campo, citazione PDF ricercata esattamente quando il PDF contiene testo, proposte che non sovrascrivono correzioni manuali | `FinestraBollaFotoRighe.tsx`, `RevisioneLetturaBolla.tsx`, `src/lib/ddt/revisioneLettura.ts`, `citazionePdf.ts` |
| Fatture | Normalizzazione dedicata, controlli di totali/IVA e P.IVA, sospensione di `auto_create` quando la lettura resta incompleta o discordante | `ai-fattura-ricevuta-ocr/index.ts`, `_shared/controlliDocumento.ts` |
| Computi | Lettura nativa PriMus quando riconosciuta, Excel/XPWE/DCF e OCR dei PDF, gerarchie e misure, verifica copertura del PDF, totali originali separati dai ricalcoli, salvataggio atomico | `computo-ai-extract/index.ts`, `_shared/computoExtractionQuality.ts`, `src/lib/computo/estrazioneServer.ts` |

Le immagini non vengono filtrate indiscriminatamente: è una scelta corretta per conservare cifre minute, virgole, esponenti e segni. Non è emerso un motivo per introdurre un nuovo provider o sostituire tutta la pipeline.

## Due difetti UI riprodotti e corretti

### 1. Campi presenti dichiarati mancanti dopo il dodicesimo campo

`buildSmartDocumentReviewModel` troncava subito l’elenco dei campi a dodici. La verifica dei campi critici, il conteggio delle fonti e quello dei campi con bassa confidenza lavoravano quindi soltanto sull’anteprima.

Un’estrazione con quattordici dettagli prima di fornitore, numero, data e totale segnalava falsamente quattro dati mancanti; la fonte e la bassa confidenza del totale non venivano contate. Questo rendeva la revisione dipendente dall’ordine delle chiavi JSON, anziché dal contenuto del documento.

Correzione: controlli e metriche leggono l’estrazione completa; soltanto la presentazione resta limitata a dodici campi. Nessuna scrittura dei dati estratti, nessuna modifica alla formula del punteggio o alla scelta del modello.

### 2. Il cedente della fattura non veniva riconosciuto come fornitore

L’estrattore reale restituisce `cedente.ragione_sociale` e `cedente.piva`. `normalizeParserResult` dell’analizzatore conserva questo schema. La revisione smart cercava però solo `fornitore`, `mittente` e `supplier`, producendo un falso avviso “Fornitore” anche con il cedente presente.

Correzione: aggiunto l’alias `cedente`, mantenendo gli alias precedenti.

File modificati da questa attività:

- `src/lib/documenti/smartDocumentImport.ts`.
- `src/test/logic/smartDocumentImport.test.ts`.
- Questo rapporto.

## Limiti di qualità dimostrati dal confronto esistente

Il confronto comprende 270 originali distinti, 286 pagine, due modelli per file. Sono disponibili 270 risposte complete Haiku e 267 Gemini; tre richieste Gemini sono andate in timeout. Venti ricevute erano riutilizzate da un test precedente sul medesimo contenuto. Una risposta completa è una condizione tecnica, non una misura della correttezza.

Le 24 discordanti effettive sono state controllate visivamente dopo il confronto. Cinque ulteriori differenze inizialmente segnalate erano falsi positivi dello script di confronto: nei JSON Haiku il calcestruzzo era correttamente espresso in `m³`, ma la precedente normalizzazione eliminava `³` e trasformava l'unità in metri lineari. Il confronto locale ora applica NFKC prima della pulizia. Questo è un controllo post hoc eseguito da Codex, non un insieme di annotazioni umane indipendenti. La concordanza sui campi confrontati non va convertita in “accuratezza”.

Riscontri con conseguenza tecnica:

1. **Preservare la dimensione delle unità:** il falso confronto su cinque documenti di calcestruzzo dimostra che anche gli strumenti di audit devono distinguere correttamente `m`, `m²` e `m³`. Non è un errore OCR di quegli originali. I nuovi controlli dimensionali sono prevenzione verificata su casi sintetici, senza sostituire l'unità in silenzio.
2. **Nota promossa a materiale:** nel caso interno 93 Gemini aggiunge una sesta riga a una tabella di cinque articoli, con quantità errata sull’ultimo articolo. Il validatore iniziale restituisce zero problemi. Il controllo solo numerico non rileva l’errore quando una quantità è sintatticamente valida.
3. **Versioni conflittuali:** il caso interno 150 contiene due versioni della medesima bolla con un articolo diverso; Gemini le fonde senza avvisi iniziali. Non è un normale caso di duplicato byte per byte né una semplice continuazione multipagina.
4. **Doppie unità reali:** nel caso 229 sono stampate entrambe le coppie 38 pallet / 2.280 pezzi, con 60 pezzi per pallet. Non si tratta di un errore quantitativo. Lo schema attuale offre una sola coppia principale: occorre conservarle entrambe come dati della fonte, distinguendo quale quantità viene scelta per la registrazione.
5. **Documento di noleggio forzato nello schema merci:** nel caso 250 una misura in millimetri diventa una quantità; il numero di contratto può diventare numero DDT. Anche il foglio accessorio 239 è un contratto di noleggio, non una tabella merci. La classificazione del contenuto deve poter sospendere l’importazione specializzata.
6. **Pagine stampate diverse da pagine del file:** un originale contiene fisicamente 1/3 e 3/3. Conoscere soltanto il numero di pagine del PDF e un elenco AI non distingue una continuazione mancante da un semplice totale errato. Occorre esplicitare la mappatura pagina caricata/pagina stampata.
7. **Codici tagliati nel documento:** alcuni ultimi caratteri sono coperti dal bordo di una colonna. Il completamento plausibile dell’AI non certifica il codice. La descrizione può aiutare una proposta, ma non autorizza a inventare il carattere mancante.
8. **Contratto del prompt incompleto nella forma finale:** `lettura` ed `evidenze` sono richieste nelle regole DDT ma non incluse nello schema JSON d’esempio finale della base esaminata. Gemini omette l’elenco delle pagine in 234 risposte; il validatore tratta la copertura non dichiarata come problema e il wrapper può avviare una seconda lettura completa. È un limite misurato di compatibilità/costo, non 234 errori sui materiali. Aggiungere lo schema esplicito è preferibile a disattivare la verifica.

Le ricevute indicano un costo medio API inferiore per Haiku, ma non dimostrano che si possa sostituire il modello di produzione senza ulteriori verifiche. I costi della seconda lettura del wrapper non sono inclusi in questa prova a singolo passaggio per modello.

## Classificazione e tipologie: lacune mirate

Il classificatore universale `document-ai-router` riconosce diciotto famiglie. Offre un percorso generico per diversi documenti tecnici e amministrativi, ma non ha sottotipi espliciti per noleggio, formulario rifiuti, pesatura, reso, F24, estratto conto o cedolino. Alcuni di questi documenti hanno già ingressi dedicati nel gestionale: ciò non equivale a una classificazione universale con estrazione affidabile e autorizzazioni appropriate.

Gli ingressi DDT dedicati non chiamano necessariamente il classificatore universale. Aggiungere solamente una categoria al router non protegge quindi il caricamento DDT di una pagina di noleggio. La guardia deve esistere anche nel risultato dell’estrattore specializzato e nel percorso di conferma.

Il router ritorna un singolo `doc_type` per file. Non esiste in quel contratto un elenco di segmenti con intervalli di pagine per un PDF contenente più documenti diversi. La separazione per pagine della UI non va presentata come classificazione automatica dei confini documentali. Per introdurla servono segmenti revisionabili che mantengano il collegamento con l’originale; nessuna fusione automatica di versioni o eliminazione dell’originale.

## Altre opportunità concrete non implementate da questa attività

| Priorità | Intervento | Criterio misurabile prima dell’attivazione |
|---|---|---|
| Alta | Campi di natura del documento, sottotipo, unità alternative e pagina stampata nel contratto DDT | Casi sintetici e replay delle ricevute: segnalare noleggi, doppie unità e buchi di paginazione senza cambiare quantità originali |
| Alta | Regole dimensionali edilizie conservative, separazione note/righe e conflitti di versione | Casi confermati del benchmark individuati; nessuna segnalazione su tubi legittimamente in metri o prestazioni espresse in ore |
| Alta | Allineare il contratto del prompt con i metadati attesi dal validatore | Nuove prove AI autorizzate: percentuale di metadati di copertura completi, costo reale delle riletture, nessuna copertura inventata lato server |
| Media | Adattatore di evidenze per la revisione universale | `smartDocumentImport.ts` legge mappe `_source_refs` e simili; il contratto DDT usa invece l’array `evidenze`. Integrare la visualizzazione senza equiparare una citazione AI a una fonte verificata |
| Media | Distinguere chiaramente punteggio euristico e affidabilità misurata | La badge `/100` della revisione smart resta una formula di penalità, non una percentuale di accuratezza. Eventuale etichetta e aiuto devono dirlo esplicitamente |
| Media | Revisione centrata sui campi dubbi | Limite visivo compatto con accesso ai campi e alle fonti non presenti nell’anteprima; verifica mobile con modifiche manuali concorrenti e ritorno al medesimo punto |
| Media | Qualità foto prima della spesa AI nei diversi ingressi | Il componente attuale avverte “prima di confermare i dati”, ma non è una guardia universale pre-invio. Misurare ritardi e falsi positivi prima di introdurre blocchi automatici |
| Evolutiva | Ritaglio/prospettiva e ombre come copia opzionale | Corpus con originali e coppie trasformate; cifre, esponenti e bordi preservati. Non sostituire l’originale né applicare filtri aggressivi di default |
| Evolutiva | Corpus annotato con classificazione, quantità/unità e provenienza per riga | Verità indipendente, campione separato per fornitore e difficoltà, risultati per campo e per tipologia; non usare i dati storici del gestionale come verità automatica |

## Test eseguiti e riproducibilità

Nessuna chiamata ai provider e nessun documento aziendale modificato.

Prima della correzione, i due nuovi test di regressione falliscono: quindici test esistenti passati, due falliti. Evidenza locale: `.tmp/ocr-quality-review-before.json`.

Dopo le correzioni: **81 test passati su quattro file**:

```sh
npx vitest run --config .tmp/vitest.ocr.config.mts \
  src/test/logic/smartDocumentImport.test.ts \
  src/test/logic/computoExtractionQuality.test.ts \
  src/test/logic/computoAiExtractRouting.test.ts \
  src/test/logic/ocrQualitaFormati.test.ts \
  --reporter=json --outputFile=.tmp/ocr-quality-review-after.json
```

La configurazione sotto `.tmp` abilita soltanto le dipendenze già installate nel worktree condiviso. Non modifica la configurazione di produzione e non deve essere pubblicata. In un checkout autonomo con dipendenze locali si può usare la configurazione Vitest ordinaria.

Sono passati anche ESLint dei due file modificati e `git diff --check`. Il controllo TypeScript mirato usa le opzioni di `tsconfig.app.json` e i tipi Node per il test; gli esiti sono in `.tmp/ocr-quality-review-types.json`. Queste prove non sostituiscono le verifiche globali del responsabile prima di una eventuale futura pubblicazione.

Le suite riproducono controlli di schema, totali computo, copertura incompleta, importi originali, salvataggio atomico simulato, scelta dei parser, limiti/formati e qualità immagini. Non dimostrano nuove percentuali di accuratezza AI, tempi P95/P99 o miglioramenti di lettura fotorealistica.

## Simulazioni consigliate per il seguito

- Un DDT intero leggibile deve fare una sola lettura; la mancanza reale di una pagina deve restare segnalata anche se la rilettura omette i metadati.
- Un contratto di noleggio caricato tra le bolle deve proporre il percorso corretto e lasciare disattivato il carico automatico merci.
- Un documento con quantità alternative deve mostrare entrambe le unità senza convertire arbitrariamente pallet in pezzi.
- Due versioni con identità uguale e righe diverse devono essere revisionabili separatamente; non sommarle per codice o posizione.
- Uno stesso materiale in m, m² e m³ deve restare dimensionalmente distinto in riconciliazione e magazzino.
- Una fattura con cedente presente non deve essere dichiarata priva del fornitore; numero, data e totale oltre la dodicesima chiave devono partecipare ai controlli.
- Un computo digitale senza anomalie deve usare il parser nativo dove disponibile; una pagina non letta deve bloccare il salvataggio del computo parziale.
- Una citazione senza corrispondenza nel testo deve restare “indicata dal lettore”; nessuna geometria o certezza verificata deve essere inventata dal programma.

## Affinamento successivo: quantità alternative nell’editor DDT

La sezione di revisione mostra ora anche le quantità alternative della stessa merce, per esempio pallet e pezzi. È informazione in sola lettura: non somma, non converte, non applica una proposta alla quantità primaria e non chiama i callback di modifica. Se non ci sono problemi o proposte, il riquadro è neutro e non genera un nuovo avviso.

La lettura avviene da `ai_originale` della riga corrente oppure dalla riga del contratto originale identificata univocamente da `_indice_ocr`. L’ordine attuale dell’editor e la posizione nel JSON non assegnano alternative. Una riga eliminata non ricompare; una nuova riga manuale non eredita le informazioni della vecchia riga nella stessa posizione. Sono mostrate al massimo otto alternative, conservando valori piccoli senza arrotondarli a zero.

Il pulsante “Vedi fonte” compare soltanto in presenza di un’evidenza normalizzata relativa all’alternativa o ai suoi campi `quantita`, `unita_misura`, `testo`. La citazione della quantità primaria non diventa automaticamente fonte dell’altra unità. Il pulsante resta consultabile in sola lettura, senza applicare correzioni.

File aggiuntivi: `src/components/ddt/RevisioneLetturaBolla.tsx` e nuovo `src/test/ui/ddtQuantitaAlternative.test.tsx`. I primi nove test della feature riportavano sette fallimenti prima dell’implementazione; aggiunti altri tre casi su identità, valori malformati e normalizzazione completa. Verifica finale: **37 test passati su quattro file** (dodici nuovi casi UI, sei della finestra bolla esistente, dodici sulle evidenze/revisione e sette sulle righe). ESLint e TypeScript mirato senza errori. Evidenze iniziali in `.tmp/ocr-quality-alternative-{before,after,types}.json`, verifica della pipeline in `.tmp/ocr-quality-alternative-pipeline-{before,after}.json`.

La verifica passa anche dal vero `normalizeDdtPayload`, non soltanto da dati costruiti per la UI: input `[null,A,B]` con evidenza sull’indice1 deve mostrare la fonte soltanto su A. La compattazione degli slot nel normalizzatore spostava quella fonte su B e il nuovo test falliva (undici passati, uno fallito). La correzione del contratto condiviso mantiene il segnaposto nullo e gli indici originali; la UI omette solo la visualizzazione dello slot nullo, conservando gli indici delle fonti. Il caso è ora passato insieme alle altre regressioni.

```sh
npx vitest run --config .tmp/vitest.ocr.config.mts \
  src/test/ui/ddtQuantitaAlternative.test.tsx \
  src/test/ui/finestraBollaFotoRighe.test.tsx \
  src/test/logic/evidenzeRevisioneDdt.test.ts \
  src/test/logic/righeBolla.test.ts
```

## Conferma massiva e controllo esplicito prima del magazzino

La verifica del vero flusso ha trovato un bypass: `pronte` e `problemiBloccanti` ignoravano `grezzo.revisione.completa === false`; il pulsante della finestra singola invocava inoltre `conferma([b])` direttamente. Una lettura incompleta o con proposte poteva quindi entrare nella registrazione massiva e nel successivo carico di magazzino senza controllo esplicito.

La guardia locale ora esclude queste bolle dalle idonee e dalla selezione massiva. Il riepilogo mostra i messaggi della revisione. Aprire o modificare un campo non attesta il controllo: soltanto “Usa questi dati” nella finestra con l’originale imposta `letturaControllata`; nel batch chiude la finestra senza chiamate di scrittura, poi l’utente conferma la registrazione massiva. Nella finestra incorporata la conferma continua a registrare come prima. Ogni nuova `conLettura` revoca l’attestazione; gli inserimenti manuali e legacy privi di metadati di revisione conservano il comportamento precedente. La guardia è ripetuta dentro `conferma(lista)`, non soltanto nel pulsante.

Un DDT già creato durante un tentativo interrotto resta non modificabile: è possibile consultare l’originale e attestare il controllo, quindi riprovare il completamento usando lo stesso ID senza crearne un altro. Le scelte di carico e i permessi restano quelli esistenti.

Verifica: prima dell’implementazione cinque nuovi controlli fallivano; dopo **68 test passati su sei file**, inclusi controllo incompleto, sola apertura/modifica senza conferma, batch misto, finestra incorporata, carico spento rispettato, retry senza duplicazione, manuali/legacy e revoca alla rilettura. ESLint e TypeScript mirati senza errori. Artefatti: `.tmp/ocr-quality-batch-{before,after,types}.json`.

```sh
npx vitest run --config .tmp/vitest.ocr.config.mts \
  src/test/logic/importBolle.test.ts \
  src/test/ui/bolleInBloccoFinestra.test.tsx \
  src/test/logic/ddtAzioniMultiple.test.ts \
  src/test/ui/finestraBollaFotoRighe.test.tsx \
  src/test/ui/ddtQuantitaAlternative.test.tsx \
  src/test/logic/evidenzeRevisioneDdt.test.ts
```

## Acquisizione: qualità locale prima dell’invio

Il controllo foto esistente arrivava in modo asincrono: nell’importazione smart era possibile inviare prima di conoscerne l’esito; dal campo gli strumenti di riordino, rotazione e sostituzione erano disponibili ma mancava la verifica prima dell’accodamento. Ora questi due ingressi attendono il controllo locale e, se ci sono indizi di bassa qualità o il decoder non è disponibile, consentono di tornare alle foto oppure inviarle comunque. I file buoni non richiedono una conferma aggiuntiva. Il percorso offline continua a salvare nella coda esistente.

L’analisi ha un budget totale di quattro secondi per l’insieme delle foto: un decoder bloccato diventa un avviso di verifica manuale, non un impedimento permanente all’invio. La cache in memoria usa l’identità del `File`, non nome/dimensioni, e conserva solo risultati riusciti; una sostituzione anche con lo stesso nome viene controllata nuovamente. “Ricontrolla le foto” forza un nuovo controllo. Ricreare l’array `[file]` durante un render non avvia una nuova analisi. Nessun filtro, ritaglio o correzione viene applicato automaticamente, e i byte originali restano invariati. PDF/Excel non sono dichiarati immagini verificate: il controllo pixel riguarda solo le foto.

Nel modal smart il nuovo helper di attesa integra il lavoro concorrente del server: una risposta `processing` viene seguita con sole letture dello stato autorizzato per ID/azienda, e l’ultima richiesta usa `cached_only_analysis_id`. Gli esiti incerti mostrano una richiesta di verifica anziché suggerire un nuovo tentativo AI. Il retry della stessa sessione conserva il checkpoint di originale e copia già caricati, valido soltanto per stesso File, azienda e bucket.

I PDF con gruppi documentali mostrano intervalli fisici e tipologie: la destinazione e l’importazione dell’intero file restano bloccate anche con metadati malformati. Dopo conferma esplicita l’utente può preparare e scaricare copie locali tramite il nuovo helper di separazione: non vengono importate, caricate o analizzate automaticamente. La verifica UI usa PDF reali, controlla gruppi di due e una pagina e la provenienza all’analisi originale; annullamento, errore di hash e chiusura prima della conferma non producono download. Il file originale rimane conservato.

Verifica aggregata di questa fase: **129 test passati su otto file**, incluse le regressioni DDT precedenti, l’invio offline con annullamento/conferma, timeout decoder e rilascio bitmap tardivo, cache/recheck, cambio file/chiusura durante il controllo, polling cache-only, riconciliazione su risposta HTTP 409 e retry senza nuovo upload. ESLint mirato e TypeScript sui file modificati senza errori; traduzioni nuove in tutte le otto lingue base e controllo placeholder invariati. Artefatti: `.tmp/ocr-quality-preflight-after.json`, `.tmp/ocr-quality-smart-after.json`, `.tmp/ocr-quality-preflight-types.json`. Nessuna nuova chiamata AI o operazione in produzione.

I controlli pre-invio aggiunti sono circoscritti all’importazione smart e all’acquisizione DDT dal campo. Non costituiscono una certificazione della leggibilità né una misura di accuratezza dell’OCR; ulteriori ingressi richiedono la stessa integrazione esplicita.

## Esito

L’architettura possiede già diversi elementi di intelligenza documentale: parser nativi, estrattori specializzati, controlli matematici, fonti, revisione e conservazione degli originali. Il beneficio più immediato viene dall’allineamento dei contratti e dai controlli semantici mirati ai casi reali, non da una riscrittura o da otto agenti AI per ogni documento.

Le correzioni della revisione smart, la visualizzazione delle quantità alternative, la guardia di conferma massiva, il controllo foto pre-invio e la revisione/separazione locale dei gruppi PDF sono locali e dimostrate dai test. Le altre opportunità restano esplicitamente distinte e richiedono implementazione e verifica: non vengono dichiarate risolte da questo rapporto.
