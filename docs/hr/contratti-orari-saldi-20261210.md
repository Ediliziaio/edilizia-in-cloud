# Contratti, orari e saldi — 10 dicembre 2026

## Problemi risolti

- Una data di cessazione futura disattivava immediatamente il profilo al salvataggio.
- Contratto, orario e saldi precedenti si trovavano nell’anagrafica, separati dal registro contrattuale introdotto nel commit `e80ea95ab`.
- Il registro in minuti prenotava le assenze approvate, ma l’approvazione e i moduli di richiesta continuavano a controllare i vecchi saldi in giorni/ore.
- Le presenze sottraevano solo le pause timbrate. Il periodo 07:00–16:00 poteva quindi diventare nove ore anche con un’ora di pausa prevista.

## Comportamento

La scheda “Contratto e saldi” raccoglie rapporto, orario, configurazione CCNL con decorrenza e saldi. I dati precedenti e i ROL sono in un pannello chiuso; CCNL e livello precedenti sono conservati come riferimento. Costo per le commesse è espandibile. Calendario e movimenti si inseriscono in ore, conservando minuti interi nel registro.

La pausa ha inizio e fine. Durata e ore giornaliere nette si calcolano e si validano anche nel database. Le timbrature della pausa prevalgono sulla fascia prevista; uscite e rientri vengono sommati senza contare due volte il pranzo. Il calendario contrattuale valido alla data determina le ore previste; i giorni chiusi non vengono ricalcolati.

Per ferie e permessi retribuiti, quando esiste un saldo iniziale applicabile, l’approvazione usa il registro in ore e congela i minuti per ciascuna giornata. I saldi precedenti non vengono scalati. Le richieste anteriori al saldo iniziale mantengono il comportamento precedente. La revoca restituisce le ore e annulla con una nuova revisione un’eventuale consuntivazione collegata. I permessi parziali lasciano la giornata aperta alle timbrature.

L’invio della richiesta mantiene i controlli su date e sovrapposizioni; il controllo definitivo di calendario e saldo avviene atomicamente all’approvazione. I permessi non retribuiti registrati come tali non consumano ferie o permessi retribuiti. Le maturazioni sono registrate esplicitamente: non vengono dedotte quote annuali dal solo nome del CCNL o dalla qualifica.

## Verifiche

Test PostgreSQL/PGlite: 40 ore iniziali → 8 approvate → 32 disponibili; ripetizione senza duplicati; consuntivazione senza doppio addebito; revoca → 40; saldo insufficiente con rollback; permesso non retribuito; calendario e festività; snapshot immutato dopo una nuova configurazione; accesso in sola lettura; saldi precedenti e rimborso.

Test presenze: pausa prevista, pausa timbrata, uscita/rientro, sola mattina, sovrapposizione parziale con la pausa, pausa reale diversa; ore previste da calendario contrattuale e protezione dei giorni chiusi.

Test interfaccia: campi spostati fuori dall’anagrafica, salvataggio della fascia 07:00–16:00 con pausa 12:00–13:00 come otto ore nette, contratto futuro attivo, conversione di 40 ore in 2400 minuti, richiesta accettata in attesa anche con vecchio saldo zero.

Le suite funzionali mirate sono passate, insieme a ESLint sui nuovi componenti/calcoli e `git diff --check`. Il typecheck generale `tsc --noEmit -p tsconfig.app.json` non è completato: Node ha esaurito la memoria anche con `--max-old-space-size=12288`. Non è quindi dichiarato superato il controllo dei tipi dell’intera applicazione.

## Rilascio

Applicare prima del frontend:

1. `20290901460000_hr_orario_pausa.sql`
2. `20290901461000_hr_approvazioni_saldo_unico.sql`

Nessuna migrazione riscrive le presenze storiche o converte i saldi precedenti. I profili erroneamente cessati dal vecchio salvataggio richiedono la riattivazione esplicita, per distinguere il difetto dalle disattivazioni deliberate. Le due migrazioni sono state applicate il 10 dicembre 2026; versioni della cronologia allineate ai nomi sopra. Nessun saldo o profilo reale è stato modificato manualmente.


## Verifica Cassa Edile e anteprima

Le copie storiche esportano qualifica, CCNL/versione, livello e integrativo validi per ciascuna giornata, oltre alle due matricole. Una configurazione contrattuale soltanto futura viene segnalata come mancante per le giornate precedenti. Sono segnalati anche codici destinatari vuoti e motivazioni mancanti di non applicabilità. Il riepilogo resta destinato al consulente e non è una denuncia MUT/DUE.

Il localhost utilizza di default lo stesso backend configurato per contratti, documenti, saldi e richieste. Il vecchio archivio SQLite sperimentale richiede ora `VITE_PERSONALE_LOCALE=true`: non si mescolano più saldi locali e approvazioni remote involontariamente.

90 verifiche HR superate, incluse quattro simulazioni aggiuntive per qualifica storica, contratto futuro, modello aziendale e destinazione Cassa. Nessun errore ESLint nei file HR modificati.
