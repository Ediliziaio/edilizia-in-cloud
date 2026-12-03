# Personale — collaudo del rilascio del 3 dicembre 2026

## Ambito e autorizzazione

Il committente ha successivamente autorizzato pubblicazione su main e produzione, dopo completamento, integrazione dell’ultimo main e controlli. Questa autorizzazione sostituisce il precedente vincolo di solo locale. Nessun invio di messaggi a persone, denuncia a una Cassa o dato di prova online è incluso.

Il lavoro comprende anche le modifiche locali precedenti a WhatsApp Locale, Contatta, testata e pipeline delle commesse. Il relativo collaudo è descritto in `docs/qa/2026-12-03-whatsapp-locale-ux.md`.

## Funzioni e verifiche

| Area | Risultato implementato | Prova |
|---|---|---|
| Nuove persone | Nessun contratto, cittadinanza, monte ferie o calendario inventato; zero esplicito conservato | Mutazione reale e test UI |
| Contratti | Modelli aziendali e versioni individuali con decorrenza, qualifica, CCNL/versione, livello, calendario in minuti ed eccezioni | PostgreSQL, SQLite riaperto e browser Demo 2 |
| Saldi | Apertura esplicita, maturato, fruito, prenotato, rettifiche, regola saldo negativo per azienda/persona | Simulazioni con calendari differenti, controlli SQL e UI |
| Richieste HR | Proiezione delle approvazioni in minuti; durata ignota segnalata; consuntivo una sola volta; revoca e ripristino tracciati | SQL effettivo e motore TypeScript |
| Cassa | Destinazioni con decorrenze, persona/azienda e commessa, matricole e codici configurabili; periodi sovrapposti respinti | SQL, SQLite e browser |
| Esportazioni | Snapshot immutabile server, fonti HR, originali JSON, CSV, XLSX e PDF; niente doppio straordinario o assenza | Download effettivo, XLSX verificato e PDF ispezionato |
| Documenti | Upload multiplo, PDF/foto/Word/Excel, controllo PDF, originali e versioni, archivio/ripristino; nuove versioni sincronizzate con le fonti sicurezza esistenti | Upload e download effettivi su disco locale; migrazioni su PostgreSQL |
| QR | Visita prenotata distinta dal giudizio; file assente, data ignota, allegato archiviato o azienda errata mai positivi | Test PostgreSQL del verificatore |
| Autorizzazione | Permessi server ad ogni operazione, RLS, dati per azienda/persona, file privati e originali non sovrascrivibili | Prove con comandi manipolati, azienda errata, sola lettura e cancellazione file |

Le approvazioni legacy continuano a gestire i propri saldi in giorni: il nuovo registro non li riscrive. La proiezione usa durate approvate o calendari con decorrenza e date lavorative congelate. I casi non determinabili producono un avviso e non un saldo disponibile apparentemente completo. Le prenotazioni future incidono sul disponibile; le maturazioni future non vengono anticipate.

I permessi virtuali sono una voce distinta da configurare e non generano movimenti o corrispondenze ufficiali. Gli export sono riepiloghi per il consulente: non rappresentano un connettore MUT/DUE verificato né una trasmissione effettuata. Ogni azienda configura la propria destinazione e versione. Nessuna aliquota o periodicità normativa universale è introdotta.

## Evidenza browser su dati inventati

Gestionale completo in localhost:8087, Demo Azienda 2, Matteo DEMO Rossi, senza modifiche ai record HR remoti. Contratto locale dal 01/12/2026 con settimana `[0,240,300,240,300,240,0]`. Apertura ferie 1.200 minuti; assenza approvata e poi consuntivata di 240 minuti: residuo 960 minuti, senza doppia sottrazione. Stato conservato dopo chiusura e riavvio del server.

Cassa fittizia `CASSA DEMO — nessun ente reale`, matricole e causali dimostrative. Scaricato il nuovo PDF `registro-ore-2026-12-ddc017f1.pdf`: nome persona e azienda, 240 minuti fruiti, saldo 960 minuti e destinazione corretti. Un precedente XLSX è stato aperto come archivio e verificato; i file originali caricati corrispondono byte per byte ai download. Provati upload multiplo, sostituzione con storico, archiviazione e ripristino effettivi.

## Controlli e limiti

- Suite specifica: 50 test Vitest passati e 3 test Node SQLite passati, prima dell’aggiunta dei tre scenari TypeScript di proiezione.
- Regressione supplementare: 81 test passati in 9 file, inclusi richieste atomiche, calendario, export documenti, formazione, fascicolo e DPI.
- TypeScript della nuova integrazione: zero diagnostiche in 6 moduli selezionati.
- La build completa locale con Node e heap 4 GB ha esaurito la memoria durante la trasformazione Vite. Non è dichiarata superata: la build di produzione resta soggetta alla pipeline CI e ai suoi blocchi di deploy.
- Il server Vite è stato riavviato con heap 4 GB dopo un esaurimento della memoria del processo predefinito. Il browser è tornato operativo.
- Non sono stati inviati avvisi reali, email o messaggi WhatsApp, né fatte denunce Cassa. La consegna effettiva dei canali esterni non è provata da simulazioni.
- La matrice iniziale elenca anche ulteriori evoluzioni del fascicolo sicurezza complessivo. I moduli preesistenti di formazione, DPI e fascicolo sono riutilizzati e sottoposti a regressione; questo rilascio non dichiara completato ogni possibile sviluppo del master generale.

## Verifica di integrazione e pubblicazione

Integrato `origin/main` alla revisione `de6a0225f`, commit di integrazione `d8abe4151`. Pipeline preventiva su tag di verifica: la build completa di produzione e la ricostruzione integrale del database sono riuscite. Nessun ambiente preview creato. Rilevati e corretti sette testi non tradotti (otto lingue) e due codici di conflitto: `PT409` evita retry automatici del gateway su versioni obsolete. Le quattro suite pertinenti passano: 74 test. Lint locale completo: 699 errori pregressi e 4.052 avvisi, **zero nuove regressioni**; le soglie non sono state alzate.

La verifica dello stato Supabase precedente al rilascio segnala errori 500 su `company-openwa` e tredici viste preesistenti di tipo definer: non si dichiara che l’intero sistema sia privo di criticità. La lettura effettiva di elenco conversazioni e messaggi Demo 2 nel browser è riuscita; gli invii sono correttamente disabilitati con numero da ricollegare. Nessun invio esterno.

Applicate e riallineate le cinque migrazioni `20290810000000`–`20290810004000`: RLS delle nuove tabelle attiva, vista documentale security-invoker, nessun record di simulazione remoto e lettura del registro Demo 2 riuscita. Progetto Supabase ACTIVE_HEALTHY. Il controllo Cloudflare ha rilevato l’autobuild parallelo ancora attivo: disattivato con il workflow esistente `pages-stato`, verificato `automaticProductionDeploys: false`; la CI pubblica il proprio artefatto validato.

La pipeline preventiva ha inoltre individuato le fixture POS prive del nuovo default SQL `archiviato=false`: aggiornate e aggiunta la regressione che esclude l’attestato archiviato. Le tre suite interessate passano (93 test); le sei suite WhatsApp/testata/pipeline passano (49 test). Il controllo TypeScript globale della revisione integrata è riuscito. Lint mirato su tutti i 67 sorgenti cambiati ha trovato un errore nuovo di conservazione della causa PDF, corretto e ricontrollato. Non sono stati esclusi controlli né aumentate soglie.

Da completare: CI finale, deploy Cloudflare Pages e controllo della versione effettivamente servita. Un push riuscito non equivale a produzione aggiornata.
