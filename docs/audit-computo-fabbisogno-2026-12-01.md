# Computo → fabbisogno materiali: audit e collaudo locale

Data: 1 dicembre 2026. Branch locale `codex/computo-fabbisogno-20261201`, base `4c387af09a9168aaaff1bddb6180ab26bc645cad`.

## Richiesta e verifica della cronologia

Il documento di riferimento è l'allegato `4d0d2e8d-10fa-4dbb-955b-2905bfc9bc14/Testo incollato.txt`, dedicato alla trasformazione del computo in fabbisogno, non il precedente master sul ciclo passivo/banca.

Sono stati consultati i messaggi della chat locale **Riprendi Edilizia in Cloud** (`01a1f25b-ad20-7922-8415-91542f1f81b0`), compresi gli allegati del turno del 1 dicembre. Lì erano in corso due richieste sul ciclo materiali, ricezioni, DDT e fatture: non risultava l'esecuzione di questo specifico master. La chat **Master prompt automazione edilizia** ne aveva prodotto il testo, senza un'implementazione nel repository. In questa chat il precedente rilascio riguardava banca/prima nota.

La nuova attività è stata quindi avviata qui, in un worktree separato. Le altre sessioni e i loro worktree non sono stati modificati. Nessun commit, push, deploy, DDL remoto o modifica a dati di produzione fa parte di questo lavoro.

## Architettura preservata e dipendenze

```text
ImportaVociDialog
  → leggiVociDaFile
    → PDF PriMus / XPWE / griglie Excel / CSV / tabelle Word: lettori deterministici
    → documenti non strutturati: estrazione server già esistente, se disponibile
  → daComputoStrutturato / daEstrazioneServer
  → useComputoCommessa.salvaComputoImportato
    → computo_uploads + computo_voci_estratte + computo_voci_misure
  → GeneraMaterialiDialog
    → interpretaComputo + generaDistinta
    → eventuali rettifiche tecniche, separate dalle voci originali
    → collegaMateriali: catalogo, listini, conversioni documentate
    → pianoAcquisti: ordini, riserve, quantità libere e date
    → materiali_proponi / revisione nativa
      → eventuale conferma autorizzata dei materiali, separata da ricezioni e acquisti
```

Erano già presenti e sono stati riutilizzati: biblioteca di scomposizioni, ricette aziendali, servizi/noli separati, abachi, gestione delle misure, verifica tecnica prima dell'acquisto, listini, alias, disponibilità e coperture, revisioni, proposte e conferme, salvataggio delle scelte sospese. Non è stato aggiunto un nuovo catalogo, un database a grafo, un motore OCR parallelo o un agente per ogni voce.

## Baseline verificata

Prima degli interventi, la prima suite selezionata ha dato **117 PASS e 4 FAIL su 121 test**. Le anomalie riguardavano aspettative UI/avvio Controllo, fasi e rappresentazione delle voci a corpo. Il nuovo dataset indipendente del master, congelato prima delle modifiche, ha dato **15 PASS e 9 FAIL su 24 casi**.

I nove casi inizialmente falliti erano: demolizione con ricetta, fornitura esplicita a sacchi, materiale del committente con ricetta, trasporto/conferimento come servizio, spessori diversi nel catalogo, ripetizione della stessa identità sorgente, alternative non scelte, riepilogo trattato come nuova fornitura e confezioni da 1,44 m².

Una seconda copia immutata della base è stata usata per verificare due ulteriori fallimenti già presenti nei test di Genzano. Un'aspettativa pretendeva di dedurre 9 cm dal rapporto fra superfici senza le misure che lo giustificavano: è stata corretta per verificare l'assenza di tale deduzione. L'altro caso aveva un riferimento abbreviato esplicito al cappotto, prima non riconosciuto.

## Modifiche effettive

### Classificazione e perimetro

- Demolizione, sola posa, materiale del committente, prestazioni e fornitura di terzi precedono la ricetta aziendale. Una keyword o un codice non cambiano la responsabilità contrattuale.
- Titoli, riporti e riepiloghi non diventano una seconda fornitura.
- Quantità non finite o unità mancanti non producono pezzi impliciti.
- Un codice esatto non supera l'incompatibilità fra unità della voce e base della ricetta. `cad` e `pz` rimangono compatibili.
- Ricette con pari evidenza non vengono scelte in base all'ordine di caricamento.
- Componenti già compresi, alternative e riferimenti da chiarire restano in verifica. Lavorazioni a corpo senza distinta sono consultabili e restano fra quelle da completare.
- Gli avvisi OCR nativi `warnings` del database vengono propagati alla verifica del materiale e al blocco degli acquisti automatici. Il solo prezzo di lavorazione mancante resta distinto dalla qualità della quantità letta.
- La stessa identità sorgente ripetuta non raddoppia la quantità. Se i suoi contenuti differiscono, il conflitto blocca l'acquisto automatico.
- Trasporto e conferimento dei materiali di risulta compaiono fra le prestazioni, senza creare materiale nuovo.

### Quantità, catalogo e provenienza

- Il calcolo conserva base, coefficiente, fattore di spessore, netto, sfrido, lordo, unità, ricetta e versione. Le confezioni documentate conservano anche il rapporto con la quantità tecnica.
- File, pagina disponibile, posizione logica, foglio e cella Excel effettivi vengono propagati dalle letture strutturate. Nessuna pagina OCR mancante viene inventata.
- Le confezioni a superficie sono supportate: 110 m² / 1,44 m² = 77 confezioni, 110,88 m² acquistati. Il collante conserva il proprio coefficiente e il proprio sfrido.
- Una confezione comune da 25 kg o 14 l resta un'ipotesi visibile. Non cambia la quantità salvata, non copre scorte/ordini e non viene trasformata in un nuovo SKU come se fosse documentata.
- Il matching controlla anche spessore, diametro, sezione, potenza e resistenza al fuoco, oltre a materia, dimensioni e classe già presenti. Un requisito assente dal candidato non viene considerato verificato.
- Scelte manuali tecnicamente incompatibili vengono segnalate; due prodotti equivalenti non vengono scelti arbitrariamente. Le giacenze incompatibili non coprono il fabbisogno per il solo codice.
- Il riferimento abbreviato «sovrapprezzo al cappotto» è utilizzato soltanto con una base univoca nello stesso capitolo. Un rapporto ambiguo non viene arrotondato per inventare uno spessore.

### Rettifiche e revisione

Le rettifiche tecniche di quantità, sfrido e soggetto fornitore conservano motivazione, fonte, autore, data e valori precedenti. Il computo originale non viene modificato. La rettifica si applica prima delle conversioni commerciali; una nuova impronta delle fonti la sospende e richiede revisione. Lo sfrido di origini diverse non viene trasformato implicitamente in zero.

Anche le esclusioni con acquisto a zero sono persistenti: il piano `_rettifiche_fabbisogno_v1` riusa il JSON del computo e l'adattatore CAS già impiegato dal piano risorse. Conserva gli altri metadati, gestisce risposta persa, reset e revisione concorrente. Non crea un articolo a quantità fittizia per aggirare i filtri. Se il successivo salvataggio delle proposte fallisce, l'interfaccia distingue le rettifiche già conservate dalle proposte non salvate. Il test SQL verifica questo percorso anche con la guardia contrattuale nativa attiva, senza poter cambiare la quantità originale.

Una fornitura del committente, di altra impresa o di recupero può conservare il fabbisogno tecnico ed essere esclusa dai nuovi acquisti. La proposta non diventa un movimento di magazzino.

Se una bozza locale differisce dalla rettifica conservata sul computo, l'interfaccia presenta entrambe e blocca Salva finché l'utente sceglie quale usare. Il confronto riguarda quantità, sfrido, responsabile della fornitura, motivazione e fonte, non una media di punteggi. La scelta azzera la preselezione e non cambia la voce originale; una chiusura prima della scelta conserva la bozza.

### Interfaccia e AI opzionale

Controllo include le anomalie semantiche oltre a quelle matematiche. L'AI delle fasi richiede un'azione esplicita; query e bozze sono legate all'identità/azienda/commessa e le risposte tardive non cambiano il nuovo contesto. Le etichette presentano le evidenze, senza percentuali arbitrarie di certezza. Un catalogo non leggibile viene segnalato con possibilità di riprovare, anziché apparire vuoto.

Il pannello mostra origine, calcolo e dati mancanti e consente rettifiche con confronto prima/dopo. Un materiale ancora da verificare non genera un articolo di catalogo incompleto. La biblioteca e il flusso di conferma nativo sono preservati.

Il prompt di scomposizione non prescrive più uno sfrido universale del 5–10%. Uno sfrido AI fuori limite viene rifiutato come dato da verificare, anziché essere corretto silenziosamente. Le protezioni già presenti per documenti non attendibili, permessi, tenant e validazione delle risposte sono state mantenute. Nessun provider AI è stato chiamato nel collaudo locale.

## Persistenza: proposta SQL locale

L'importazione precedente salvava la testata come completata prima dei blocchi di voci e misure. Il controllo dei duplicati era nel client, separato dalla scrittura, e l'archiviazione della precedente revisione avveniva in un'altra richiesta.

La proposta locale `docs/sql-proposte/computo-importazione-atomica.sql` riusa le tre tabelle native. La nuova RPC `computo_importa_commessa_atomico` è `SECURITY INVOKER`: usa i permessi/RLS esistenti, controlli espliciti sul perimetro, lock di transazione per commessa e ricevute di idempotenza nel JSON già disponibile. Scrive testata, voci, misure e archiviazione con verifica di versione nella stessa transazione; solo alla fine marca il lavoro completato. Non riapre periodi, non aggira i trigger contrattuali e non genera documenti economici o movimenti fisici.

Il client chiama questa RPC; se manca, restituisce un errore esplicito e non ripiega sul precedente salvataggio non atomico. La proposta SQL non è una migrazione pubblicata e **non è stata applicata a Supabase remoto**. Prima di un futuro rilascio occorre collaudarla con lo schema completo e includerla nel percorso di migrazioni autorizzato.

Rollback: `docs/sql-proposte/computo-importazione-atomica.rollback.sql`. È ammesso solo prima dell'utilizzo, con identità delle funzioni verificata e nessuna ricevuta già salvata. Dopo l'utilizzo occorre disabilitare l'interfaccia interessata conservando funzioni, ricevute e dati; non si deve riattivare il salvataggio non atomico. Il rollback non elimina computi o file.

## Verifiche e limiti di validità

Il collaudo finale sui sorgenti congelati ha eseguito 30 file selezionati con **463 test superati** (motore, importatori, hook, UI, SQL, CAS e regressioni). Le lingue hanno inoltre una suite distinta di **55 verifiche superate**. Non si sommano nuovamente i test UI eseguiti più volte durante lo sviluppo.

Ulteriori evidenze:

- 24/24 casi congelati del master passati, contro 15/24 della baseline. Il file indipendente non è stato adattato ai risultati del motore.
- PostgreSQL 17 effimero: cinque controlli con due connessioni reali, attesa del lock osservata e nessun duplicato. SQL e confini di autenticazione delle fixture sono descritti in `docs/computo-fabbisogno-20261201/importazione-atomica.md`.
- TypeScript mirato sui 18 file applicativi modificati e sui loro riferimenti: zero diagnostiche; non è il typecheck globale dell'intero monorepo. La dicitura del tool conta anche `vite-env.d.ts` (19 file).
- ESLint sulle sorgenti interessate: zero errori; i tre moduli shared, esclusi dalla configurazione ordinaria, sono stati controllati separatamente con `--no-ignore`.
- Build Vite dell'applicazione completata. Restano i warning generali sul peso dei chunk e sugli import misti statici/dinamici; non è stata eseguita una pubblicazione o una preview Cloudflare.
- Browser Chromium reale: 1280×800 e 375×812, dialogo e motore reali con hook sintetici, richieste esterne bloccate, zero chiamate AI. Verificati dettaglio fonte/cella, rettifica 50 × 1,10 = 55, selezione esplicita, salvataggio proposte, conflitto fra piani, footer visibile e assenza di overflow orizzontale. I cinque hash del manifest browser coincidono con le sorgenti testate. Il rendering dell'editor completo lazy del computo non è incluso nel test.

Il benchmark del motore puro usa 2.000 righe sintetiche, 20 materiali aggregati e 2.000 origini conservate, cinque esecuzioni per versione. Mediana osservata sulla base: **70,06 ms**; dopo: **50,31 ms**, con zero chiamate AI. Il carico concorrente della macchina e il numero ridotto di campioni impediscono di presentare questa differenza come un guadagno stabile o come una misura della scalabilità in produzione. Il tempo umano di revisione non è stato misurato.

Log locali: `.tmp/computo-collaudo-finale.log`, `.tmp/computo-tipi-consolidati.log`, `.tmp/computo-build-finale.log`, `.tmp/computo-benchmark-{prima,dopo}.log`. Manifest e screenshot browser: `.tmp/computo-browser/report.json`, `1280-materials.png`, `375-materials.png`.

Limiti che restano espliciti:

- Il dataset sintetico dei 24 casi misura il comportamento previsto, non l'accuratezza statistica dell'OCR su un archivio reale.
- L'isolamento nel browser usa risposte sintetiche; PostgreSQL usa identità e policy di confine di collaudo. Non equivale a una certificazione dell'intero insieme RLS della produzione.
- Non sono stati consumati crediti AI: qualità, latenza e costo dei provider OCR non sono stati nuovamente misurati.
- HEIC/HEIF, ODS e DCF non sono stati aggiunti ai formati nativi del computo. Il percorso corrente indica come convertirli; questo non va confuso con i formati del diverso modulo OCR/DDT.
- Per i formati non ammessi dal bucket esistente si conservano le voci e si segnala l'originale non archiviato. Non è stata modificata la configurazione dello storage remoto.
- Una fonte tecnica indicata dall'utente è un'evidenza da verificare dal responsabile: il testo del riferimento non certifica da solo una prestazione tecnica.
- Le rettifiche su materiale già ordinato/ricevuto richiedono il percorso di adeguamento nativo; i documenti collegati non vengono cancellati.
- L'eliminazione fisica autorizzata di un computo elimina anche la ricevuta incorporata; non è stata introdotta una tabella di tombstone.
- Non è stata abilitata un'automazione massiva che acquista o riceve materiali alla semplice importazione. La conferma nativa resta distinta dagli eventi fisici e contabili.
- Il benchmark di 2.000 righe sintetiche è indicativo del motore puro su questa macchina, non una prova di carico dell'intero gestionale multi-tenant.

## Rilascio successivo

Il ramo è locale e non committato. Per pubblicarlo serviranno una richiesta di rilascio, il riallineamento con il main del momento, la verifica delle migrazioni di altre sessioni e i controlli CI previsti. Applicazione SQL e frontend devono essere coordinati. Nessuna operazione di pubblicazione è stata avviata da questa attività.
