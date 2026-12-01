# Audit LIVE OCR — copertura documentale, revisione, memoria e monitoraggio

Data: 30 novembre 2026. Progetto verificato in sola lettura: `rsbrguhkodgnqfomrevo`. Baseline GitHub `main` identificata dal coordinatore: `f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f`.

## Perimetro e significato delle evidenze

Sono stati letti file di GitHub `main`, sorgenti di funzioni effettivamente distribuite, metadati delle funzioni e cataloghi SQL di colonne, RPC e policy. Non sono stati modificati sorgenti applicativi o dati. Nessun commit, deploy, invio AI, importazione o simulazione con identità reali. Il browser non era disponibile: non sono state usate alternative né un’anteprima locale.

**Questo rapporto verifica contratti e percorsi presenti, non la correttezza degli output su nuovi documenti reali.** “Parser presente” non significa “tutti i campi sempre corretti”; “riconosciuto dal classificatore” non significa “importazione completa nel modulo”. Anche la presenza di una colonna SQL non dimostra che venga valorizzata.

I **873 test locali** dell’altra fase restano prove del codice locale non pubblicato. Non sono test LIVE e non dimostrano che quelle correzioni siano già online. Il presente audit non li ha rieseguiti né rietichettati.

Gli snapshot in `.tmp/ocr-live-qualita/` conservano le letture di codice e cataloghi, senza documenti aziendali. `evidenze-manifest.json` registra blob GitHub e versioni distribuite. Per i file inizialmente letti con ref `main` sono registrati i rispettivi SHA di blob; le successive verifiche usano il commit immutabile indicato sopra.

## Stato distribuito attestato

| Funzione letta dal progetto LIVE | Versione | Ultimo aggiornamento UTC | Evidenza |
|---|---:|---|---|
| `ai-document-analyzer` | 71 | 30/11 12:59:44 | Entrypoint identico al file `main` scaricato. |
| `document-ai-router` | 85 | 26/11 12:39:14 | Entrypoint identico a `main`; classificatore a 18 tipi. |
| `ddt-ai-extract` | 92 | 30/11 12:59:56 | Entrypoint identico a `main`. |
| `ai-fattura-ricevuta-ocr` | 89 | 30/11 13:21:27 | Entrypoint identico a `main`. |
| `generic-doc-ai-extract` | 118 | 26/11 12:39:32 | Schemi specifici e fallback generico letti dal bundle distribuito. |
| `computo-ai-extract` | 103 | 29/11 11:02:12 | Estrattore verticale presente; nessuna nuova estrazione eseguita. |
| `ai-bank-statement-parser` | 41 | 20/11 11:39:43 | Schema movimenti e codice distribuito letti. |
| `ai-listino-extract` / `ai-tabella-finanziamento-extract` | 89 / 97 | 20/11 | Estrattori verticali presenti. |
| `oda-leggi-documento` | 10 | 30/11 13:00:09 | Lettura ordine/conferma e normalizzatore inclusi nel bundle. |
| `ai-rapportini-da-documento` | 21 | 24/11 07:26:51 | Rapportini giornalieri da documenti; restituisce bozze. |
| `campo-scontrino-leggi` | 5 | 24/11 09:00:24 | Lettura scontrino per la spesa dell’operaio. |
| `generale-documenti-leggi` | 10 | 26/11 18:42:12 | Pipeline dedicata alla commessa generale, distinta dall’importatore smart. |
| `fv-leggi-bolletta` / `bollette-riconosci` | 17 / 24 | 26/11 e 23/11 | Percorsi dedicati alle bollette; non equivalgono a una generica registrazione contabile. |

L’uguaglianza di un entrypoint non certifica l’uguaglianza dell’intero bundle di dipendenze, del frontend servito dalla CDN o delle configurazioni. Il confronto non sostituisce una sessione autenticata nel browser.

## Come leggere la matrice: percorsi, permessi e conferme

Le sigle seguenti evitano di confondere la lettura AI con l’azione finale. I permessi descritti sono quelli visibili nel codice/catalogo, non prove eseguite con utenti reali.

| Sigla | Percorso e autorizzazioni osservate | Conferma e persistenza |
|---|---|---|
| **S** | Import smart: autenticazione, accesso azienda, controllo bucket/percorso e gate pagamento AI. Il classificatore restituisce tipo e pochi `key_fields`. | Salva l’analisi/audit; può invocare un parser. Non prova da solo il permesso di registrare costi, DDT, paghe o pagamenti. |
| **I** | Fatture: XML/P7M/ZIP nel modulo dedicato; OCR per PDF/foto. `auto_create` verifica il permesso fiscale tramite helper dedicato. | Lo smart invia `auto_create:false`. Il modulo d’import mostra gli elementi e fa scegliere; l’auto-creazione diretta è sospesa quando revisione/campi critici non sono completi. |
| **D** | DDT: lettura autenticata e aziendale; registrazione e magazzino sono percorsi distinti. | Originale affiancato, correzioni e proposte disponibili. La conferma massiva LIVE ha ancora il limite sulla revisione incompleta descritto sotto. |
| **C** | Computi/preventivi: parser nativi dove supportati e lettore AI verticale. | Crea una bozza `computo_uploads`; la revisione delle voci precede l’uso nel preventivo/computo. Una bozza estratta non è una commessa registrata. |
| **O** | Ordini/offerte fornitore: estrattore dedicato e confronto con la richiesta; decisioni nel modulo acquisti. | Registrazione ordine o accettazione/confronto espliciti. Approvare una conferma non carica automaticamente merce e non paga fatture. |
| **R** | Rapportini da documento: autenticazione/azienda, commessa valida e `can_edit_orders` oppure assegnazione al cantiere. | Il lettore restituisce bozze con cataloghi della commessa. Salvataggio tramite percorso rapportini; approvazione e costo restano separati. |
| **B** | Estratti conto: azienda derivata dal conto e accesso aziendale, gate AI. CSV/Excel hanno percorso nativo distinto. | Movimenti in anteprima, importazione esplicita sul conto manuale. Non dispone bonifici. |
| **G** | Generico: `generic-doc-ai-extract` usa uno schema per il tipo richiesto o `documento_generico` come fallback; accesso aziendale e file autorizzato. | Restituisce JSON/sintesi; non dimostra una scrittura nel modulo corrispondente. Specifici flussi azienda/mezzi propongono date prima di salvarle. |
| **GC** | Commessa generale: flusso dedicato con cataloghi per appalto pubblico/privato, sviluppo e compravendita; avvio riservato a chi modifica commesse. | Raccoglie campi con citazioni, conflitti/controlli e destinazioni definite. Non estrae ogni contenuto del fascicolo: alcuni documenti sono esplicitamente solo archivio. |
| **H** | Paghe: lettore nativo locale di PDF/ZIP, riconoscimento template, CF/persona/mese. | Revisione dei documenti, attribuzione persona e scelta “bozza” o pubblicazione tramite RPC paghe. F24/presenze restano all’ufficio secondo le regole del modulo. |
| **P** | PSC: lettura per pagina sul server POS, identificata da documento/hash/revisione; query UI di stato e pagine. | Tabelle LIVE `pos_ocr_letture` e `pos_ocr_pagine` presenti. Testo letto non equivale a POS completo approvato. Runtime del server POS non provato nel browser. |
| **E** | Bollette: flussi specializzati energetici; il fotovoltaico distingue POD e consumi/importi. | Dati proposti per l’analisi energetica. Non implica contabilizzazione o pagamento della bolletta. |
| **T** | Planimetrie/elaborati: motore dedicato presente nell’inventario, distinto dal classificatore smart. | Geometria, simboli e quote richiedono revisione specifica; nessuna nuova prova LIVE di planimetria in questo audit. |
| **N** | Nessun contratto verticale attestato nelle fonti esaminate per quella famiglia. | Può esistere archiviazione o lettura testuale generica. Non va presentata come estrazione completa o automazione contabile. |

### Amministrazione e contabilità

| Famiglia del master | Percorso | Dati previsti realmente dal contratto letto | Conferma/limite da comunicare |
|---|---|---|---|
| Fatture ricevute cartacee/PDF/foto | I, S | Numero, data/scadenza, cedente, imponibile/IVA/totale, righe con quantità/UM/prezzi, riepiloghi IVA, revisione/fonti. | Controllo e import; non certificazione fiscale dell’immagine. |
| Fatture XML, P7M e ZIP | I nativo | Dati strutturati della fattura e direzione riconosciuta dal modulo dedicato. | Non passano necessariamente dall’OCR; selezione prima della scrittura. |
| Fatture emesse | I nativo; S classifica | Import XML e archivio dedicato; il prompt OCR letto è quello della fattura fornitore. | Non attestata estrazione simmetrica completa di ogni fattura attiva cartacea. |
| Note di credito | I | `TD04`, importi e righe; prompt conserva importi positivi e distingue il tipo. | La registrazione deve conservare natura e segno contabile; riconoscimento non equivale a pagamento/storno automatico. |
| Ricevute fiscali | S/I, scontrino campo | Classificatore: data/importo/beneficiario/modalità; percorso campo: totale/data/tipo/esercente. | Schema diverso dalla fattura completa; verificare il flusso scelto. |
| Scontrini | Dedicato `campo-scontrino-leggi` | Totale, giorno, categoria spesa, esercente. | Compila il modulo spesa, poi operaio controlla/invia. Non estrae tutte le righe o IVA dello scontrino. |
| Bonifici | B per movimenti; altrimenti G/N | Da estratto: data, causale, importo con segno. | Non attestato lettore specifico di contabile bonifico con CRO/TRN, beneficiario e riconciliazione completa. |
| Estratti conto bancari | B | Lista `{date,description,amount}`; CSV/Excel con mappatura entrate/uscite. | Anteprima/import esplicito; non attestati saldi iniziale/finale e quadratura per ogni banca. |
| F24 | H, G/N | Il fascicolo paghe riconosce il tipo e lo separa; questo non legge automaticamente tutti i righi tributo. | Manca una prova di schema verticale completo per codice tributo, periodo, debito/credito, sezioni e quietanza. |
| Quietanze | S come ricevuta, G/N | Campi essenziali di ricevuta o sintesi generica. | Non attestata associazione completa alla specifica rata/debito e verifica di pagamento effettivo. |
| Documenti assicurativi | G con schemi polizza/veicolo/documento azienda | Compagnia, contraente, numero, coperture/massimale, decorrenza/scadenza; veicolo/targa dove specifico. | Date proposte e confermate nel modulo; non verifica giuridica di validità/copertura. |
| Bollettini | G/N | Eventuale sintesi o dati di ricevuta. | Non attestato schema bollettino/PagoPA completo con IUV, ente, causale e stato pagamento. |
| Documenti finanziamento | Dedicato tabella finanziamento | Finanziaria, capitale/rate, TAN/TAEG e piano dove leggibili. | Revisione piano; non valida automaticamente contratto o pagamenti reali. |
| Leasing | G contratto o tabella finanziamento parziale | Sintesi contrattuale oppure rate del piano, secondo il flusso. | Non attestati tutti i campi specifici di leasing: riscatto, maxicanone, bene, IVA, spese e scadenze separate. |
| Bollette | E | Elettricità: forniture/POD, potenza, consumi, periodi e quote leggibili; gas distinto. | L’estrattore FV esclude gas/PDR e conversioni inventate. Non equivale a OCR contabile universale di utenze. |
| Documenti di noleggio | G/N; segnalazioni nel DDT | Schema contrattuale/sintesi oppure rilevazione di causale noleggio. | Non attestato schema completo macchina/matricola/periodi/tariffe/cauzione/ore; non forzare misure tecniche nelle quantità merci. |

### Cantiere

| Famiglia del master | Percorso | Dati previsti dal contratto | Conferma/limite |
|---|---|---|---|
| DDT e bolle di accompagnamento | D | Testata, parti, righe merce, quantità/UM, logistica, fonti e proposte. | Registrazione e carico distinti; limite batch LIVE sulla revisione incompleta. |
| Bolle di pesatura | D parziale, N verticale | Un DDT può contenere peso/colli. | Non attestato contratto tara/lordo/netto, doppia pesata, targa e bilancia con controlli dedicati. |
| Formulari identificazione rifiuti | N/G | Possibile testo/sintesi. | Non attestato estrattore FIR completo: EER, produttore, trasportatore, destinatario, quantità e firme/accettazione. |
| Rapportini giornalieri | R | Giorno, descrizione, persone/ore, fasi, mezzi, materiali, meteo. | Bozze da controllare e approvare. |
| Rapportini di trasporto | R parziale | Mezzi, materiali e ore nominati nel documento. | Non attestati viaggio/tratta/km, pesi, vettore, tempi e tariffe completi per rendiconto trasporti. |
| Rapportini di intervento | R parziale | Attività, persone, ore e materiali riconducibili a una commessa. | Non attestato schema specifico assistenza: guasto, diagnosi, seriale, ricambi e firma cliente. |
| Rendiconti lavori | R/GC parziale | Attività giornaliere o campi economici previsti dal catalogo. | Non attestata importazione universale del rendiconto con contabilità lavori completa. |
| Rendiconti trasporti | R/N | Dati giornalieri se espressi come lavoro. | Manca contratto verticale di rendiconto/logistica e quadratura con singoli viaggi. |
| Giornali dei lavori | R | Il prompt dedicato li ammette come sorgente di rapportini giornalieri. | Ricava bozze operative; non ricostruisce automaticamente il giornale ufficiale con tutti gli atti. |
| SAL | GC parziale; moduli SAL distinti | Condizioni SAL, soglie/cadenze/ritenute dal fascicolo; dati computo dove strutturati. | “Suggerisci/genera SAL” non prova OCR di un SAL firmato con libretti e certificato pagamento. |
| Libretti delle misure | C parziale, N verticale | Righe computo con UM/quantità se tabella compatibile. | Non attestati misure positive/negative, deduzioni, formule e progressivi certificati. |
| Verbali di sopralluogo | G documento generico | Titolo, data, soggetti, punti chiave, azioni/scadenze. | Non attestata importazione completa di misure, foto/zone, checklist e firme. |
| Verbali di consegna | GC/G | Nel fascicolo appalto è un documento atteso; estrazione dei campi previsti dal catalogo. | Non ogni campo del verbale; verifica con l’originale. |
| Verbali di collaudo | G con schema specifico | Opera, impresa/committente, data, esito, riserve, prescrizioni e collaudatore. | JSON da rivedere; non attestato aggiornamento completo automatico di scadenze e fascicolo. |
| Consegna materiali | D | Articoli, quantità, destinazione e riferimenti DDT. | L’arrivo effettivo e il carico non si deducono dal semplice titolo del documento. |
| Resi | D parziale | Causale e righe merce; controlli già distinguono reso/noleggio. | Confermare direzione e movimento; non caricare automaticamente come nuova entrata ordinaria. |
| Documenti di subappalto | GC/G contratto | Parti/oggetto e clausole economiche comprese nel catalogo; note/limiti subappalto. | Non attestata estrazione completa di autorizzazioni, qualifiche, congruità e atti collegati. |

### Commerciale

| Famiglia del master | Percorso | Dati previsti dal contratto | Conferma/limite |
|---|---|---|---|
| Preventivi | S→C; G `contratto_commessa` in flussi dedicati | Voci, quantità/UM, prezzi, capitoli/totali ove compatibili; alcuni flussi anche cliente/pagamenti. | Rivedere le voci: un preventivo non è necessariamente un computo. |
| Offerte fornitori | O | Posizioni e prezzi dell’offerta, confronto con richiesta/ordine. | Approvazione conserva la decisione; arrivi e fatture separati. |
| Ordini acquisto | O | Fornitore, numero/date/consegna, righe, quantità, sconti, IVA/totali, note. | L’estrattore non registra da solo l’ordine. |
| Conferme d’ordine | O | Righe fornitore e confronto con richiesta; decisioni e note sulle differenze. | Conferma esplicita; quantità non confermate restano aperte. |
| Richieste offerta | G/N | Eventuale oggetto e sintesi, oppure righe se lette come offerta/ordine. | Non attestato contratto RFQ completo con condizioni, scadenze e invii ai fornitori. |
| Contratti commerciali | S redirect; G/GC dedicati | Smart: parti/oggetto/importo/data/durata; schemi dedicati più ricchi in commessa. | Redirect “contratto” non equivale a estrazione completa; la review semantica è un altro servizio. |
| Listini prezzi | Estrattore dedicato | Prodotti/codici, descrizioni, unità e prezzi leggibili. | Mapping/import nel listino da rivedere; completezza su cataloghi lunghi non attestata qui. |
| Cataloghi prodotti | G scheda/prodotto, listino parziale | Caratteristiche o prodotti/prezzi quando tabellari. | Non attestato import universale di varianti, immagini, accessori e intere pagine impaginate. |
| Schede tecniche | G con schema specifico | Prodotto/produttore, codici, caratteristiche, certificazioni, classi, note posa. | Non significa conformità normativa o acquisizione di ogni tabella/diagramma. |
| Moduli rilievo misure | T o G/N | Quote nella pipeline planimetrie; testo generico altrove. | Non attestato parser universale di moduli serramenti/rilievi con formule e simboli. |
| Manoscritti | Trasversale ai lettori visivi | Solo i campi previsti dal parser di destinazione. | Non esiste qui una misura separata di affidabilità sulla grafia; richiede revisione e dati null dove incerti. |

### Tecnico

| Famiglia del master | Percorso | Dati previsti dal contratto | Conferma/limite |
|---|---|---|---|
| Computi metrici estimativi | C | Voci, codici, UM/quantità/prezzi/importi, capitoli e controlli totali. | Parser nativi + AI; tavole scansionate non equivalgono a dati nativi. |
| Elenchi prezzi | C/listino/GC | Codici, descrizioni, UM e prezzi. | Distinguere voce prezzario da quantità di una commessa. |
| Capitolati | GC/G | Il catalogo appalto dichiara espressamente la lettura delle clausole economiche. | Non lettura giuridica/tecnica esaustiva del capitolato. |
| Relazioni tecniche | G documento generico, GC mirato | Titolo/data/autore, sintesi, soggetti, azioni/scadenze; campi catalogati se pertinente. | Mancano contratti verticali per ciascuna disciplina e verifiche dei calcoli. |
| Tabelle dimensionali | G scheda tecnica o T | Caratteristiche/quote riconoscibili nei percorsi specifici. | Non attestata normalizzazione universale multiassi/tolleranze/unità dimensionali. |
| Schede prodotto | G scheda tecnica | Produttore, prodotto/codice, proprietà e certificazioni dichiarate. | Non garantisce tutte le varianti o collegamento al corretto articolo. |
| Certificazioni | G documento azienda/PA/tecnico | Tipo, emittente, numero, intestatario e date nei flussi appropriati. | Non verifica autenticità, revoche o campo di applicazione rispetto alla commessa. |
| Planimetrie | T | Motore dedicato per geometrie/simboli/misure; non il router smart. | Nessuna prova LIVE nuova di fedeltà geometrica, 3D o PDF nell’audit presente. |
| Elaborati tecnici | T/G | Campi geometrici o sintesi secondo il modulo. | Un elaborato impiantistico/strutturale non è automaticamente compreso in ogni dettaglio. |
| Simboli, misure e annotazioni | T e visuale trasversale | Dati previsti dalla pipeline specialistica. | Rilevamento grafico non certifica significato, scala o correttezza dimensionale. |

### Sicurezza e personale

| Famiglia del master | Percorso | Dati previsti dal contratto | Conferma/limite |
|---|---|---|---|
| POS | P/modulo dedicato; archivio in GC | Contenuti e atti del POS nel proprio sistema; lettura PSC come sorgente. | Nel fascicolo GC `PSC, POS, DUVRI` sono segnati **archivio**: non confondere archivio con estrazione automatica. |
| PSC | P | Testo per pagina con metodo native/OCR/blank/unreadable, stato e revisione/hash. | Da lettura testo a POS emesso servono verifiche e approvazioni distinte. |
| DURC | G documento azienda/PA | Ente, protocollo, intestatario, emissione e scadenza validità. | La UI propone e fa confermare date; non controlla validità presso l’ente. |
| Attestati formazione | G documento azienda o generico | Titolo/ente/persona/date quando presenti nello schema pertinente. | Non attestato parser completo corso/ore/abilitazione/aggiornamento e associazione affidabile al lavoratore. |
| Certificati del personale | G/N | Campi generici o date, secondo il tipo richiesto. | Necessaria distinzione sanitario/formazione/idoneità e autorizzazioni sensibili; non attestata copertura unica. |
| Documenti identità | S manuale | Tipo, intestatario, numero e scadenza come campi del classificatore. | Il router dichiara niente elaborazione automatica per privacy; non è estrazione completa del documento. |
| Patenti | S identità/manuale; G non specifico | Dati essenziali di identità/scadenza. | Non attestate categorie, limitazioni, CQC/ADR e rinnovi specialistici. |
| Cedolini | H | Tipo documento, persona/CF, mese/anno, netto/lordo e trattenute leggibili dai template. | PDF originali testuali; scansioni non lette vengono segnalate. Non è ricostruzione completa di ogni voce paga. |
| Fogli presenze | R; H per fascicolazione | R: ore/giorni/persone per commessa; H: riconoscimento e raggruppamento del documento. | Distinguere ore estratte da una tabella da semplice separazione del foglio nel fascicolo paghe. |
| Mezzi e attrezzature | G con schemi veicolo/libretto/polizza | Targa, marca/modello/telaio, immatricolazione, revisione, coperture/date dove previste. | Non attestata copertura di ogni manuale, verifica attrezzatura, patentino e manutenzione obbligatoria. |
| Documenti con scadenze obbligatorie | G documento azienda/mezzi + moduli scadenze | Date proposte con tipo ed emittente. | Mancano prova generale di regole di rinnovo per categoria e certezza della data; nessuna autorizzazione automatica basata sul solo OCR. |

## Revisione e acquisizione: cosa è LIVE e cosa è solo locale

Il prodotto LIVE ha già originali affiancati, proposte applicabili, citazioni con pagina e gestione manuale in caso di lettura non riuscita. L’import XML delle fatture e i PDF paghe hanno fasi di anteprima/conferma; la lettura delle date aziendali non scrive immediatamente una scadenza senza passare dalla conferma.

Restano differenze concrete con il worktree non pubblicato:

| Area | `main` / codice LIVE verificato | Miglioramento nel locale non pubblicato |
|---|---|---|
| Revisione smart | Metriche calcolate dopo `.slice(0,12)`; alias fornitore non include `cedente`. | Tutti i campi partecipano ai controlli; limite solo di presentazione; alias compatibile. |
| Qualità foto | Riquadro asincrono prima dell’analisi, ma il click può partire prima dell’esito; non è un gate atteso. | Preflight locale atteso nei percorsi smart e campo, con ritorno alle foto/invio consapevole, cache e budget attesa. |
| DDT massivi | `problemiBloccanti` verifica i campi base; non legge `revisione.completa`; singola finestra può chiamare direttamente `conferma([b])`. | Esclusione dal batch fino a conferma esplicita; nuova lettura revoca il controllo; guardia anche dentro conferma. |
| Quantità alternative | La sezione revisione mostra problemi/proposte, non il contratto informativo delle quantità alternative. | Visualizzazione sola lettura con identità OCR stabile e fonte specifica, senza conversioni automatiche. |
| PDF misti nello smart | Router a singolo tipo; nessuna proposta di confini nel contratto LIVE letto. | Segmenti validati, blocco override sull’intero file e copie PDF locali dopo conferma. |
| Attesa/retry smart | Riprova torna alla scelta; nessun percorso client di polling/cache-only attestato in questo file main. | Polling sullo stato, lettura finale cache-only, checkpoint upload e gestione di esiti incerti. |
| Impronta estratti conto | Il parser LIVE usa solo `file_base64.slice(0,4000)` nell’impronta. | Correzione hash integrale e prove locali, da non considerare distribuite. |

Il punteggio `reviewScore` è una penalizzazione euristica per avvisi/campi mancanti, non una probabilità di correttezza. Anche una citazione presente è un aiuto di verifica, non automaticamente una prova che l’AI abbia trascritto il valore giusto.

## Memoria: capacità reale e limiti

La memoria DDT è già presente in `main` e nel database LIVE: tabella `ocr_correzioni_fornitore`, RPC `ocr_correzioni_elenca`, `ocr_correzione_salva`, `ocr_correzione_togli`. Il codice frontend ed SQL accettano esclusivamente **codice articolo, descrizione e unità di misura**. Quantità, prezzi e dati fiscali non entrano nelle regole.

La regola è circoscritta a impresa e fornitore. Una modifica già compiuta dalla persona non viene sovrascritta; regole ambigue non producono una proposta automatica; applicare, ricordare e togliere una regola sono azioni esplicite. Le policy LIVE controllano accesso aziendale, fornitore della stessa azienda, utente non bloccato/non cliente esterno e permessi acquisti/costi; la scrittura esclude la sola lettura.

È una memoria di correzioni lessicali, **non** fine tuning del modello, non apprendimento autonomo di quantità/prezzi e non motore che migliora continuamente tutte le famiglie documentali. La disponibilità degli RPC è attestata dai cataloghi; il loro uso con un utente reale e una correzione nuova non è stato eseguito.

## Monitoraggio: esiste una base utile, non ancora una misura completa dell’OCR

Esistono `ai_call_ledger`, `ai_usage_logs`, `ai_test_runs` e `document_analysis_results`, oltre alla dashboard AI con consumi/costi, laboratorio modelli e salute dei tool. Il ledger contiene modello, token, costi reali/fatturati, durata, stato e metadati; il laboratorio registra rating e tempi, con viste p50/p95. Sono presenti soglie di consumo per piano nella UI amministrativa.

Limiti verificati:

- `document_analysis_results.cost_eur` viene scritto dal costo della **classificazione** (`routerOut.ai_meta.cost_eur`), non dalla somma completa di parser, riletture e operazioni successive. Non usarlo come costo totale per documento/pagina.
- Colonne come `pages_count`, `doc_subtype`, `raw_text` esistono, ma l’entrypoint esaminato non ne dimostra una valorizzazione completa. L’aggregazione LIVE del coordinatore su 13 analisi rileva zero `pages_count` valorizzati, un costo e due durate: campione troppo piccolo e incompleto per KPI di qualità/costo affidabili.
- Il coordinatore ha rilevato 131 job DDT: 66 registrati, 20 in revisione e 45 in errore. I 45 errori appartengono alla famiglia billing/subscription: **non sono 45 errori di riconoscimento OCR**.
- Rating utenti e concordanza fra due modelli non sono accuratezza misurata contro annotazioni indipendenti. Non sono attestati KPI per campo/righe/famiglia, P99 della pipeline OCR, tasso correzioni e falsi collegamenti con denominatori completi.
- Budget/health generici non equivalgono a un alert sul deterioramento dell’estrazione quantità o sulle pagine perse. Serve un collegamento end-to-end fra documento, pagine, tutte le chiamate, revisione e azione finale.

## Priorità emerse dall’audit LIVE

| Priorità | Intervento | Motivo / prova da richiedere |
|---|---|---|
| P0 | Autorizzazioni del registro analisi | L’audit sicurezza parallelo ha confermato grant di modifica e policy aziendale senza guardia specifica sola lettura su `document_analysis_results`. È un gap di enforcement da correggere e provare con ruoli, senza confonderlo con accesso cross-tenant dimostrato. |
| P0 | Revisione obbligatoria prima del batch DDT | Il codice main può ignorare la revisione incompleta. Le guardie locali sono pronte ma non online: serve validazione del flusso autenticato prima della pubblicazione autorizzata. |
| P1 | Idempotenza su contenuto completo anche nei lettori periferici | Oltre agli estratti conto, LIVE `ai-rapportini-da-documento` usa i primi 4.000 caratteri dei file/testo; `campo-scontrino-leggi` usa prefisso 6.000 più lunghezza. Documenti diversi con prefisso identico richiedono prove di collisione e hash integrale. Nessuna collisione reale è stata provocata in produzione. |
| P1 | Costo completo e pagine della pipeline | Registrare chiamate e riletture come figli del documento; distinguere costo provider, credito fatturato, errori billing e tempi di coda. |
| P1 | Copertura famiglie con azioni reali | Definire prima i contratti di F24, contabili bonifici/quietanze/PagoPA, FIR, pesature e noleggi. Usare il generico come supporto, senza presentarlo come importatore completo. |
| P1 | Benchmark indipendente per famiglia | Dataset autorizzato con campi/righe annotati, errori dimensionali, allegati mancanti, manoscritti e ruoli reali; classificazione distinta dalla correttezza dei campi. |
| P2 | Qualità immagini negli ingressi restanti | I miglioramenti preflight locali coprono smart/campo, non tutti i lettori dedicati. Verificare foto di scontrini, banche, ODA e documenti azienda senza applicare filtri indiscriminati. |
| P2 | Revisione coerente e reversibilità | Fonti, stato “non verificato”, differenza dato letto/corretto/salvato e cronologia devono essere consistenti fra moduli. Rettificare il documento operativo resta un flusso distinto dalla modifica del JSON d’analisi. |
| P2 | Scadenze e dati sensibili | Contratti specifici per attestati/patenti/certificati e regole di rinnovo; conservazione/minimizzazione non desumibili dalla sola classificazione. |

## Evidenze tecniche riproducibili

Le letture di funzioni sono state eseguite con `get_edge_function`, mai con `invoke`. Le query SQL hanno riguardato `information_schema.columns`, `pg_proc`/`pg_get_functiondef` e `pg_policies`, senza estrarre il contenuto dei documenti. Le informazioni aggregate sui job/analisi sono state fornite dal coordinatore e vanno interpretate con i limiti sopra indicati.

Riferimenti al commit verificato:

- [Router a 18 tipi e destinazioni](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/supabase/functions/document-ai-router/index.ts).
- [Orchestrazione, bozze computo, `auto_create:false`, costo classificazione](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/supabase/functions/ai-document-analyzer/index.ts).
- [Schemi del generico](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/supabase/functions/generic-doc-ai-extract/index.ts).
- [Revisione smart e punteggio euristico](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/documenti/smartDocumentImport.ts), [modal smart](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/components/documenti/SmartDocumentImportModal.tsx).
- [Guardie batch DDT main](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/ddt/importBolle.ts), [finestra massiva](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/components/ddt/BolleInBloccoDialog.tsx).
- [Memoria DDT](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/ddt/memoriaCorrezioni.ts), [RPC client](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/ddt/memoriaCorrezioniApi.ts).
- [Catalogo commessa generale](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/orders/generali/daDocumenti/catalogo.ts): clausole economiche e distinzione “archivio”.
- [Lettore nativo paghe](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/lib/paghe/lettoreBustePaga.ts), [revisione/pubblicazione](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/pages/azienda/personale/tabs/CaricaBustePagaDialog.tsx).
- [Dashboard AI](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/pages/admin/ai/AIMonitorPage.tsx), [consumi e soglie](https://github.com/Ediliziaio/edilizia-in-cloud/blob/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f/src/components/admin/settings/AIUsageMonitor.tsx).

Da completare, appena disponibile il browser autenticato: prove con documento autorizzato per ogni flusso prioritario, lettura sorgente→bozza→correzione→salvataggio, blocco ruolo sola lettura, confronto finale con originale e aggiornamento coerente degli oggetti collegati. Non dichiarato eseguito in questo audit.
