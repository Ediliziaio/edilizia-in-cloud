# Collaudo locale dell'area amministrativa

Avviare dalla radice del progetto con dipendenze già presenti e PostgreSQL 17 disponibile tramite `pg_config`. Usare un utente ordinario. La simulazione non richiede chiavi di servizio.

```sh
bash scripts/finance/verifica-locale.sh
node_modules/.bin/vitest run --maxWorkers=2 financeRateLocal financeComandiLocal financeControlli financeFiliera scenarioCantiere distyraHandlers libroGiornale mastrini saldoDocumento forecastRateFornitori forecastFattureDaRegistrare
node_modules/.bin/vitest run --config vitest.preventivatore.config.ts src/test/preventivatore/offline.test.ts
deno check --no-config --cached-only --no-lock --node-modules-dir=none supabase/functions/bank-distyra/index.ts supabase/functions/ai-fattura-classify/index.ts
```

## Prove e dati

- `verifica-locale.sh` crea un cluster vuoto con socket in una cartella temporanea privata, senza ascolto TCP. Lo spegne anche in caso di errore. Conserva nella cartella indicata all'avvio i dump sintetici, le firme dei confronti e i tempi individuali in microsecondi. Il p95 è il 57° valore ordinato su 60 letture. Usare un cluster nuovo ad ogni prova.
- `fixture.sql` è uno schema ridotto per i test. Crea ruoli e tabelle. Usarlo esclusivamente tramite il collaudo nel cluster vuoto o in PGlite. I permessi, la funzione delle quote e gli anticipi sono semplificati. Le regole simulate di isolamento valgono per quattro tabelle. La chiave univoca per il replay serve solo al banco di prova.
- Il ripristino pre e post migrazione confronta conteggi e impronte delle rate e delle fatture, conteggio e somma delle riconciliazioni, presenza della funzione e un privilegio. Non copre file XML, configurazioni, servizi di terzi o backup aziendali.
- `financeRateLocal.test.ts` carica anche funzioni del repository per sincronizzazione dei costi, saldo manuale, quadratura, immutabilità e chiusure. I test su documenti e SAL usano input sintetici e importi espliciti. Il test di classificazione misura il comportamento ai limiti del contesto.

## Controlli di sola lettura

Nel clone con le nuove migrazioni, un revisore con accesso autorizzato può eseguire `anomalie.sql` e `confronto.sql`. Sono transazioni in sola lettura. Il primo restituisce sei conteggi. Il secondo espone dati per posizione, da mantenere nell'ambiente segregato. Il delta è la differenza tra scoperto ricalcolato e aperto nominale in base allo stato. Un delta negativo può dipendere da un pagamento parziale regolare.

Un'anomalia richiede confronto con estratto, quietanza, prima nota, registrazione dello storno e compensazioni. Non dedurre un importo da pagare dal solo risultato. In caso di conflitto fermare il lotto interessato e registrare responsabile, motivo, riferimento e risultato della verifica. Evitare rettifiche massive e modifiche ai periodi definitivi.

## Ripetibilità e rilascio

Collaudare in ordine le sette migrazioni da `20290902090000` a `20290902100000` sul clone prima del rilascio. In un ambiente completo controllare prima le versioni delle funzioni sostituite e i privilegi. Ripetere le prove con i trigger e i permessi effettivi. Verificare che un revisore privo di accesso non legga né modifichi dati altrui. Confrontare lo stesso evento sulla scheda della fattura, in prima nota, nel conto bancario e nelle esportazioni. Verificare la visibilità delle rate stornate e dei costi condivisi.

In caso di errore mantenere il checkpoint precedente, ripristinare il dump in un database separato e confrontare le operazioni sopraggiunte. Non sovrascrivere l'istanza attiva. Le colonne aggiuntive si possono lasciare inutilizzate durante il ritorno alle vecchie funzioni. Non rimuovere i dati di provenienza già acquisiti.

## Misura delle proposte di commessa

`node scripts/finance/collaudo-ai.mjs` controlla soltanto l'aritmetica delle metriche su 200 risultati fittizi. Per un confronto cieco, far assegnare la commessa corretta prima di mostrare le proposte. Tenere separati i dati di valutazione da quelli usati per affinare le regole. Su un campione autorizzato e pseudonimizzato, `node scripts/finance/valuta-classificazione.mjs < campione.json` legge un array JSON locale. Il tracciato per documento è illustrato qui.

```json
[{"id":"d1","gruppo":"XML","attesa":"c1","proposta":null,"accettata":false,"costoMicroEuro":0,"cache":true,"retry":0,"secondiRevisione":35,"sovrascrittura":false}]
```

Assegnare un gruppo principale tra XML, PDF, scansione, nota e SAL. Usare null quando manca una commessa attesa o proposta. Il costo in milionesimi di euro comprende tutti i tentativi del documento e l'OCR. La precisione è calcolata sulle sole proposte, il costo unitario divide l'intera spesa del gruppo per le proposte accettate. In assenza di denominatore viene restituito null. L'uscita 1 indica dati malformati e l'uscita 2 segnala almeno una sovrascrittura o un errore accettato. Conservare il campione fuori dal repository.

## Secondo collaudo

Eseguire anche `node --test scripts/finance/storico-alert.test.mjs` e `node_modules/.bin/vitest run --maxWorkers=2 financeEsercizioLocal financeRateLocal financeComandiLocal forecast`. Il test di esercizio usa funzioni estratte dalle migrazioni e simula autorizzazioni e lista dei controlli di fine anno. Lo script PostgreSQL confronta due fotografie su una copia ripristinata e prova la funzione di magazzino su due connessioni a un database temporaneo dedicato. L'identità e la verifica di appartenenza della commessa sono simulate.

Su un clone segregato, un operatore autorizzato può acquisire due fotografie eseguendo `storico-alert.sql` con psql in modalità -X -qAt -v ON_ERROR_STOP=1. Conservare gli output JSON in file privati fuori dal repository, con permessi limitati. Il comando `node scripts/finance/storico-alert.mjs prima.json dopo.json` confronta le posizioni per azienda, causa e identificativo. Lo stato “non più rilevato” indica solo assenza nella seconda lettura. Verificare sempre parità di ruolo, provenienza e completezza dei dati. Le chiavi sono pseudonimizzate nel risultato, gli input contengono identificativi. Più righe orfane della stessa scrittura producono un unico avviso. Nessuna pianificazione automatica.

## Controlli prima del rilascio

- `npm run test:finance` esegue le prove Node, la simulazione di 200 esiti e la selezione Vitest. La configurazione locale del job treasury-personnel richiama lo stesso comando. La simulazione della funzione di classificazione usa gli adattatori fittizi di classifica-edge.test.mjs. Nessuna chiamata a pagamento.
- `bash scripts/finance/verifica-locale.sh` comprende 1.000 anticipi sintetici da 25 e uno di altra azienda. Le sei anomalie devono essere tutte a zero nel campione iniziale. La prova inietta separatamente una quota orfana sulla copia. Un conteggio inatteso ferma lo script.
- Dopo il bundle Vite, `node scripts/finance/scadenza-browser.mjs` controlla il modulo reale su Chromium locale già installato. Usa il CSS compilato, fornitori e ordini simulati, blocco delle richieste di rete e tre dimensioni dello schermo. Avviare dalla radice con Node 24 o successivo.
- Per la funzione di classificazione, usare il controllo Deno offline indicato sopra. Il browser richiede la versione corrispondente della funzione. Il nuovo parametro escluse impedisce che una fattura fallita torni nei lotti successivi della stessa esecuzione. Rilasciare prima la funzione compatibile e poi il client, dopo verifica su ambiente isolato. Se la chiamata scade, verificare gli esiti per singola fattura prima di riprovare. La scadenza del client non annulla il lavoro già avviato sul server.

In caso di memoria insufficiente per tsc, `node scripts/finance/verifica-tipi.mjs 6` esegue in sequenza sei processi con il programma completo di tsconfig.app.json. Il primo verifica configurazione, diagnostiche globali e sintassi. Ogni gruppo verifica semanticamente un sottoinsieme distinto dei file non esterni. Usare un checkout stabile per tutta la durata e controllare che tutti e sei i gruppi siano terminati. Non vengono modificati configurazione, baseline o cache incrementale.

## Controlli su documenti e recupero

La selezione comprende il confronto indipendente tra importo del documento e piano, l'anteprima di ricevute simili nel lotto, i lettori XML, i due comandi in blocco di modifica del saldo e il dettaglio della fattura. La differenza del piano viene usata per richiedere un riscontro. Non rappresenta l'importo ancora dovuto. I valori già memorizzati non vengono ricalcolati dall'interfaccia.

La prova PostgreSQL ripristina anche lo stato anteriore alle sette migrazioni locali, le riapplica sulla copia e riproduce due volte lo stesso lotto di eventi. Dopo ogni passaggio confronta impronte delle rate e delle fatture, conteggi, somme e riferimenti bancari. Il test copre il lotto sintetico e il relativo indice di unicità. Servono ancora i registri effettivi degli eventi e un backup completo per dimostrare il recupero del sistema reale.
