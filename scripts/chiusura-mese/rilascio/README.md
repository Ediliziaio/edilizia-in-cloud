# Tesoreria e controllo mensile

## Perimetro

La migrazione 20300207180000 include in un solo passaggio i controlli bancari, il collegamento F24, i registri del mese e le deleghe. Richiede la base fino a 20300207120500 e una transazione del migratore. Nessun caricamento di dati, ricalcolo dello storico, job cron o invio esterno. Le funzioni private con suffisso numerico sono risolte tramite l'OID locale della rispettiva firma pubblica. Il codice SQL confronta le impronte dei corpi delle funzioni normalizzando gli spazi a fine riga. Per bank_proposte_movimento sono ammesse due coppie di impronte, con e senza cinque commenti storici. Ogni percorso deve conservare la propria variante anche dopo il ritorno. Una differenza inattesa interrompe la transazione.

Le funzioni di conferma precedenti possono rifiutare i documenti senza attestazione. Il nuovo client richiede le nuove RPC. Coordinare database, funzioni server e interfaccia. Le definizioni sperimentali nei due laboratori non vanno eseguite sulla versione migrata.

## Collaudo riproducibile offline

Usare unicamente il container temporaneo senza rete prodotto dal replay locale con cron spento e immagini già disponibili, verificate rispetto alle impronte del repository. Il primo collaudo di aggiornamento usa la base precedente con la nuova migrazione ancora esclusa dal replay. A schema aggiornato lo stesso test parte dal ripristino funzionale entro la transazione e verifica anche il rifiuto di una versione successiva. A schema aggiornato storico.py riproduce anche la variante senza commenti esclusivamente da codice locale e controlla le due impronte dopo il ritorno. Il test esige il registro locale allineato e l'assenza di utenti e movimenti. Disabilita i trigger solo per generare il passato sintetico. Le operazioni successive usano i trigger attivi.

Dalla radice del progetto, con DB impostato al nome del container dedicato e OUT a una cartella temporanea privata, dopo il replay completo eseguire in sequenza

```sh
python3 -B scripts/chiusura-mese/rilascio/storico.py "$DB"
docker exec -i "$DB" psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < scripts/chiusura-mese/rilascio/contratti.sql
python3 -B scripts/tesoreria-prudente/collaudo.py "$DB"
python3 -B scripts/chiusura-mese/due.py "$DB" "$OUT/quadri.json"
node scripts/chiusura-mese/verifica-due.cjs "$OUT/quadri.json"
node scripts/chiusura-mese/browser.cjs "$OUT/quadri.json"
python3 -B scripts/tesoreria-prudente/carico.py "$DB"
python3 -B scripts/chiusura-mese/simultanee.py "$DB"
```

Il controllo contratti.sql usa plpgsql_check per verificare il trigger sulle tre tabelle di origine e interrompe la prova in presenza di errori. La prova browser richiede la build. Il carico concorrente lascia dati sintetici per la prova successiva. Eliminare soltanto la propria fixture al termine. Non usare il confronto prestazionale storico per certificare lo schema definitivo perché sostituisce le funzioni nel container.

## Prima di un eventuale rilascio autorizzato

1. Confermare versione e firme, censire separatamente gli F24 pagati senza origine attestata e i percorsi di pagamento personalizzati. Nessuna attribuzione automatica mediante testo, data o importo.
2. Verificare su copia autorizzata il backup ripristinabile e la disponibilità degli artefatti applicativi precedenti. Sospendere scritture, importazioni e chiamate in corso prima della transizione. Gli indici ordinari e le modifiche a tabelle e trigger richiedono lock. Il limite di 3 secondi riguarda l'acquisizione dei lock. Dimensionare la finestra in base ai volumi e interrompere in caso di contesa.
3. Applicare la migrazione in transazione tramite il processo ordinario. Verificare registro, ruoli, API, saldi per conto, F24 e pagamenti prima di riattivare i client aggiornati. Non abilitare la pianificazione facoltativa durante questa fase.

## Ripristino funzionale

Se la migrazione fallisce prima del commit, annullare la transazione. Se è già confermata, mantenere sospese le scritture, salvare una copia coerente dei nuovi registri e disattivare i client nuovi. Verificare che non siano subentrate altre modifiche allo schema, ai permessi e ai trigger. Con autorizzazione dedicata eseguire ripristino.sql con arresto al primo errore nella sua transazione. Se un controllo fallisce, annullare, lasciare il sistema in manutenzione e confrontare le definizioni. Nessun CASCADE e nessuna cancellazione dello storico.

Il ritorno ripristina le implementazioni precedenti e rimuove le nuove RPC e i trigger di riesame e di attestazione. Restano archivi privati, campo origine e relativa protezione. Restano anche pagamenti già confermati, eventi, versioni e bozze. Un ritorno applicativo non annulla operazioni contabili. Il percorso precedente non mantiene la nuova provenienza F24. Tenere sospese le scritture interessate fino alla verifica di coerenza, soprattutto prima della riattivazione. Ripristinare gli artefatti applicativi coordinati e ricontrollare saldi, privilegi e scritture. Registrare la compensazione con una nuova migrazione versionata nel processo autorizzato. Non cancellare righe dal registro. Una nuova applicazione richiede una versione successiva. Per danni ai dati, isolare la copia di ripristino e riconciliare le operazioni successive prima di qualsiasi sostituzione.

### Compatibilità di companies

La migrazione separata 20300210173000 aggiunge solo le colonne mancanti per posta in ingresso e NPS. Verifica tipo, obbligatorietà e default, senza invii o ricostruzioni dello storico. Eseguire `python3 -B scripts/chiusura-mese/rilascio/companies.py "$DB"` sul replay isolato vuoto. Il test copre le due strutture iniziali, i valori preesistenti, la seconda applicazione e il rifiuto di un tipo errato. Il ritorno funzionale della tesoreria conserva queste colonne condivise. Non eliminare colonne per uniformare lo storico.
