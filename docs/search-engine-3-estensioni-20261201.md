# Ricerca 3.0: estensioni e collaudo locale del 1 dicembre 2026

> **Visualizzazione finale dopo la prova dell’utente:** la pagina Fatture ricevute mantiene esclusivamente l’elenco originale. La barra filtra le righe della stessa tabella; non mostra schede, anteprime “Trovato in”, pannelli aggiuntivi o avvisi di copertura. Anno, filtri, ordinamento, colonne e azioni dell’elenco restano applicati. La presentazione inline a schede documentata nelle iterazioni sotto è stata rimossa dalle pagine fatture. Le emesse sono state riportate alla loro interfaccia originale.


Stato: **Collaudo con riserve**, limitato al perimetro della ricerca e alle sue integrazioni. I controlli locali superati non certificano l'intero gestionale online. Tutto il lavoro è nel branch locale `codex/ripresa-edilizia-20261201`, partendo da `main` `a7fba5d1d`. Nessun commit, push, deploy o modifica del database remoto.

La richiesta esplicita autorizza miglioramenti e correzioni in locale su Demo Azienda 2. I due master prompt allegati sono stati usati per organizzazione, revisione indipendente e collaudo; non estendono l'autorizzazione a pubblicazioni o scritture online. Il rapporto della prima fase è conservato in `search-engine-3-20261201.md` come storico.

## Comportamento realizzato

- Allegati: ricerca di nomi/descrizioni e del testo già estratto, senza nuove chiamate OCR o AI. L'abbinamento richiede azienda, bucket fisico `fatture-allegati` e percorso esatto; soltanto l'ultima analisi riuscita è utilizzabile. Un'analisi nuova in attesa, fallita o rimossa non fa riapparire una versione precedente.
- DDT e ordini: attraversamento delle relazioni esplicite esistenti, con provenienza e riga originale. Le proposte del linker AI non diventano associazioni confermate. DDT nativi collegati alle emesse inclusi.
- La corrispondenza OCR resta documentale; un testo con prodotti su più righe non viene promosso a riga fatturata. Prezzi presenti in un DDT o ordine non diventano prezzi della fattura. Ranking: righe/testate originali precedono allegati (50) e documenti collegati (40).
- Filtri: emissione, ricezione, scadenza, pagamento, residuo e stato pagamento; date libere e periodi relativi calcolati nel calendario `Europe/Rome`. I saldi sono letti dalle interfacce contabili esistenti, senza creare un secondo saldo persistito. NULL e informazioni mancanti non sono trasformati in zero o in «pagata».
- Barra originale indicata nello screenshot: resta un campo editabile e avvia direttamente la ricerca mentre si digita. I risultati sono nella pagina; non viene aperto un dialog. La ricerca avanzata è facoltativa. Nelle ricevute l’anno selezionato viene passato esplicitamente alla RPC. Gli altri filtri tradizionali non vengono applicati alla ricerca completa: la pagina lo dichiara e offre i filtri del motore. Cancellando il testo si torna all’elenco ordinario. Esportazione e azioni multiple dell’elenco precedente non operano sui risultati diversi del motore.
- Ricerche salvate e criteri ricordati su consenso: solo criteri nel browser, separati per azienda, utente, ruolo e direzione. Nessun risultato o testo documentale persistito; i risultati sono riletti con i permessi correnti.
- Apri origine: DDT e ordini aprono le route reali. Per gli allegati l'app apre il documento padre e indica il nome del file nella sezione Allegati; non esiste una route autonoma del visualizzatore file. Il laboratorio legge e mostra il record originale locale, distinguendo ID allegato e ID analisi.
- Importazioni: modifiche di soli prezzi/quantità non ricostruiscono i token. Gli aggiornamenti dei documenti collegati raggruppano i padri per istruzione SQL e aggiornano solo i contenuti aggiuntivi, preservando la proiezione originale.

## Dati e ambiente effettivi

Laboratorio isolato: `http://127.0.0.1:8109/`, Vite + PostgreSQL WASM/PGlite, un'unica connessione locale. Non importa il client Supabase reale. Il motore resta opt-in nell'app tramite `VITE_SEARCH_ENGINE_V3=1`; il SQL è preparato come artefatto locale e non installato online.

Snapshot privato: 30 ricevute, 20 documenti nativi, 11 importate attive con 22 righe, 1 allegato, 17 analisi, 10 DDT/31 righe/11 relazioni, 28 ordini/148 righe, 27 rate fornitori, 30 saldi ricevute e 47 righe della vista operativa emesse. Non è l'intero archivio. Letture remote esclusivamente SELECT, con azienda Demo2 fissa; nessun invio SDI, pagamento, ordine o movimento modificato. Per i saldi ricevute l'export ha usato il calcolo esistente e la relativa correzione dei pagamenti manuali, senza impersonare utenti.

Nelle analisi reali disponibili **non c'è testo OCR già estratto**. Le prove positive OCR, dei collegamenti e dei filtri finanziari usano quindi un overlay locale chiaramente marcato `COLLAUDO LOCALE — DATI SINTETICI`, oltre allo snapshot reale. Non è stato valutato il riconoscimento OCR di file reali né generato nuovo OCR.

I tre snapshot `demo2*.json` sono esclusi da Git e dall'accesso HTTP, anche con varianti di maiuscole/encoding verificate. Il laboratorio ammette solo loopback, origine locale esatta, tenant fisso e due RPC in whitelist. Le tabelle dell'ispettore sono in whitelist e i valori parametrizzati. Anche l'apertura degli originali applica RLS.

## Problemi trovati, correzioni e riprova

| Problema | Correzione | Evidenza |
| --- | --- | --- |
| Importazione di 100 righe DDT ripeteva la ricostruzione dell'intero indice per ogni riga | Trigger per istruzione con transition tables, deduplica dei padri e refresh dei soli contenuti aggiuntivi | Da circa 13.358 ms a circa 65 ms nella prova locale; zero riscritture delle unità originali |
| Variazione numerica di 100 fatture JSON riscriveva 2.300 unità e 12.400 posting | Confronto della proiezione lessicale e aggiornamento finanziario letto dalla fonte | Circa 496 ms prima, 64 ms dopo; zero riscritture lessicali e nuovo prezzo subito ricercabile |
| Payload OCR senza URL: risultato presente ma nessun pulsante Apri origine | URL al padre reale e fallback client controllato; apertura del record effettivo nel laboratorio | Browser OCR/DDT/OdA e test UI |
| Possibile risultato precedente conservato dopo revoca permessi | Dati nascosti anche quando TanStack mantiene la vecchia risposta in errore | Test UI e simulazione 42501 nel browser |
| Possibile differenza tra chiave della cache e periodo ricalcolato al momento della RPC | Stesso snapshot del calendario nella chiave e nel payload; aggiornamento del giorno su timer/focus | Test del cambio giorno e dei periodi |
| Possibile inversione dei lock fra watermark analisi e documento padre | Ordine uniforme padre → watermark → refresh e lettura senza lock per versioni già osservate | Revisione indipendente e 63 test SQL; prova concorrente reale ancora da eseguire |
| Filtri finanziari: dalla sesta esecuzione il piano generico portava le query da circa 100 ms a 7.335–7.703 ms su 10.000 documenti | `plan_cache_mode=force_custom_plan` esclusivamente nella funzione finanziaria; impostazione del chiamante ripristinata al ritorno | Confronto prima/dopo, 20 campioni finali per scenario e due test della configurazione/ripristino; nessun ALTER ROLE o SET globale |
| Ricerca salvata con soli filtri svuotava la barra e smontava il pannello inline | Criteri serializzati nella barra e campi visuali azzerati per evitare duplicazioni | Test con parent condizionale e prova browser dal dialog alla barra |
| Due pannelli aperti potevano perdere nuovi nomi salvati o ripristinare Ricorda dopo la revoca | Preferenze sincronizzate per scope, scritture basate sullo store corrente e writer fermato anche per timer in attesa | Test di sessioni contemporanee, storage event e opt-out; query attiva e focus conservati |
| Due vecchie asserzioni sulle date non riconoscevano le etichette già tradotte in main | Aggiornati solo i test, mantenendo verifica di etichette e campi data | Confronto con HEAD e 5 test superati |

Il controllo PostgREST ha superato la soglia iniziale di 5 secondi con più processi contemporanei; ripetuto con 20 secondi è passato, poi anche nella suite integrata. Durante la preparazione del benchmark finanziario la fixture non aveva l’indice sulle rate per fattura già presente nelle migrazioni originali (`rate_fornitori_fattura_idx`): il benchmark lo riproduce esplicitamente, senza introdurre un nuovo indice di produzione. Il caso del piano generico è rimasto riproducibile anche con quell’indice ed è stato corretto separatamente.

Un primo avvio a freddo del laboratorio Vite ha esaurito l'heap Node predefinito da 2 GB durante le trasformazioni; riavvio a cache calda, build e prove browser successive sono passati. La causa esatta della crescita dell'heap non è dimostrata e resta una riserva sull'avvio a freddo del laboratorio. Le esecuzioni finali di browser e build successive sono passate anche dopo gli ultimi riavvii. Il bootstrap del solo database con lo snapshot completo richiede circa 2,3 secondi.

## Prove ripetibili e risultati

Versione SQL finale: SHA-256 `3e8f9402769eec727eefab1eba754515da4f7335afcf47178117f0391e021c9a`.

| Controllo | Esito |
| --- | --- |
| Suite Vitest integrata, 10 file | 236/236 superati, inclusi 120 test nuovi di parser/criteri/UI |
| SQL del motore originale | 99/99 verifiche superate |
| SQL delle estensioni | 63/63 verifiche superate, ripetute indipendentemente |
| Importazione/aggiornamenti | 9/9 invarianti superate |
| Browser di base | 16/16 verifiche superate |
| Browser estensioni | 44/44 verifiche superate |
| Barra originale condivisa con le pagine fatture | 27/27 verifiche browser superate |
| TypeScript delle pagine coinvolte e lint mirato | Superati |
| Build del laboratorio | Superata |

La revisione indipendente non ha lasciato problemi P1 confermati aperti. Il rischio di inversione dei lock è stato corretto: prima tutti i lock dei padri in ordine stabile, poi i watermark delle analisi ordinati, quindi il refresh. Le versioni uguali o precedenti fanno una lettura senza acquisire un nuovo lock di riga. Due verifiche strutturali proteggono questo ordine; non equivalgono a una prova multiutente.

I risultati finali, l'hash SQL e le misure sono registrati nei file JSON di `output/search-engine/`. Le ripetizioni dei revisori non si sommano ai conteggi. Screenshot desktop 1440, tablet 768 e telefono 390 disponibili nella stessa cartella; i filtri espansi non causano scorrimento orizzontale dopo l'assestamento del ridimensionamento.

Comandi:

```sh
npm run test:search-core
npm run test:search-sql
npm run test:search-extensions-sql
npm run test:search-imports
npm run typecheck:search
npm run dev:search-local
# in un altro terminale, con il laboratorio avviato:
npm run test:search-browser
npm run test:search-extensions-browser
npm run test:search-bar-browser
node scripts/benchmark-search-engine.mjs
```

La suite integrata aggiunge ai tre file nuovi i test di filtri documentali, date ricevute, embed PostgREST, query elenchi, SQL emesse, saldi ricevute e relazioni DDT. TypeScript mirato include entrambe le pagine fatture modificate; lint dei componenti, parser, laboratorio e test aggiornato passa. La build verificata è quella del laboratorio. Il typecheck globale e la build completa Cloudflare del gestionale non sono dichiarati superati.


## Misure finali su 10.000 documenti

20 campioni per ciascuno dei 10 scenari, 100.000 righe sorgenti, 10.000 saldi e 10.000 rate non pagate sintetiche. Sessione `plan_cache_mode=auto`; soltanto l’helper finanziario usa la configurazione locale della funzione. Il benchmark riproduce l’indice sorgente sulle rate già esistente. Piani e dati grezzi in `output/search-engine/benchmark.json`; altre verifiche locali erano attive sullo stesso Mac, quindi le misure includono contesa di risorse.

| Scenario | P95 locale (ms) |
| --- | ---: |
| Prodotto tecnico selettivo | 30.24 |
| Termine comune | 67.40 |
| Anno documentale | 17.98 |
| Nessuna corrispondenza | 5.07 |
| Numero esatto | 77.15 |
| Prezzo di riga | 58.07 |
| Data emissione | 49.50 |
| Residuo | 144.96 |
| Pagamento parziale | 114.68 |
| Scadenza | 148.46 |

Proiezione derivata: 133.28 MB decimali. L’inserimento iniziale di 1.000 documenti/10.000 righe costa 36.5 ms senza indice e 4017.1 ms con indicizzazione: il costo di scrittura è esplicito, non nullo. Gli aggiornamenti numerici e le importazioni collegate sono misurati separatamente in `import-benchmark.json`. `xmin` confronta le versioni finali delle righe, non conta le riscritture intermedie dentro la stessa transazione.

## Riserve e confini

- RLS e revoche sono provati nella fixture locale e le sorgenti sono state confrontate in lettura con lo schema effettivo. Non è stata impersonata né certificata tutta la matrice di ruoli online.
- Il browser usa il medesimo componente della barra e del pannello integrati nelle due pagine reali, con RPC e originali locali; non è una sessione autenticata completa del gestionale. Il collegamento nelle pagine è verificato anche da TypeScript e dalla revisione del codice.
- PGlite serializza una connessione: non dimostra l'assenza di deadlock o anomalie di carico in PostgreSQL multiutente. L'ordine dei lock è oggetto di revisione indipendente; occorre una prova concorrente su un PostgreSQL separato prima di un rilascio.
- Nessuna verifica end-to-end live di SDI, banca, nuovo OCR, upload/download da Storage, Safari/iOS, concorrenza distribuita o milioni di righe.
- Le misure sono locali su dati sintetici, con costo di indicizzazione e spazio derivato espliciti. Non costituiscono SLA né stime dei costi della produzione.
- L'apertura file in produzione avviene dal documento padre già autorizzato; nel laboratorio sono disponibili i metadati e il testo estratto dello snapshot, non il download del file originale da Storage.

Il rilascio e qualunque modifica remota richiedono un incarico distinto. Il lavoro corrente resta interamente locale, senza push.

## Apertura dell’app completa in locale

Per aprire le pagine originali, oltre al laboratorio:

```sh
npx vite --config vite.search-app-local.config.ts
```

URL: `http://127.0.0.1:8080/azienda/documenti/fatture-ricevute`. Richiede l’autenticazione ordinaria e la selezione di Demo Azienda 2. La configurazione usa le due variabili pubbliche Supabase già presenti nella copia locale originale, salvate in `.env.local` escluso da Git. Nessuna credenziale viene inclusa nel nuovo file di configurazione.

Soltanto l’import del client nel hook di ricerca viene instradato al database del laboratorio su 8109; gli altri moduli dell’app mantengono autenticazione e connessioni normali. La ricerca locale contiene lo snapshot limitato descritto sopra. Il proxy è ristretto a origine locale, POST e tenant Demo2 a valle. Verificati: import del hook verso l’adapter locale, RPC con 20 risultati del campione, divieto HTTP dei file privati e lint del file di configurazione. Il server del laboratorio 8109 deve restare avviato. Nessun push o installazione SQL remota.

## Correzione finale: soltanto la tabella originale

`useInvoiceSearchIds` recupera tutte le pagine di identificativi corrispondenti (100 per chiamata), prima di pubblicare il risultato. Non limita l’elenco ai primi 25/100 risultati e non espone pagine parziali. La pagina ricevute interseca quegli ID con le fatture originali già caricate, conservando tutti i filtri e l’ordinamento esistenti. Se si svuota il campo, ritorna l’elenco ordinario. Colonne, azioni per riga e selezione/esportazione si riferiscono alle stesse righe visibili. Errori o richieste in corso non fanno riapparire l’elenco non filtrato. Oltre il limite server di 10.100 documenti viene chiesto di restringere la ricerca, senza troncare silenziosamente.

Verifica nella vera pagina locale autenticata di Demo Azienda 2: `prova` mostra due fatture nella tabella originale (tre righe DOM contando l’intestazione), una sola tabella, zero schede risultati e zero pannelli “Date, residuo e ricerche salvate”. Il filtro originale “Da leggere” restringe le corrispondenze a zero. Ripristinati tutti i filtri e la ricerca `prova`, rimangono le due righe. Nessuna azione su fatture o pagamenti eseguita, nessun push.

Nuove prove del hook: più pagine fino al 201° risultato, niente risultati parziali, revoca nella seconda pagina, richieste obsolete, cambio azienda, sintassi non valida senza RPC, risposta inconsistente, timeout con annullamento e superamento esplicito del limite. Le prove precedenti del dialog/laboratorio restano disponibili ma non descrivono più l’interfaccia richiesta dall’utente nella pagina reale.

Verifica finale dopo la correzione della tabella: 248 test superati in 11 file; typecheck mirato superato; revisione indipendente senza nuovi problemi concreti; `git diff --check` superato. I precedenti conteggi browser del laboratorio sono storici e non sostituiscono la verifica della pagina reale descritta qui.
