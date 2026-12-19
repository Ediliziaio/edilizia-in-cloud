# Presenze da orario individuale

Modalità facoltativa per persona in **Profili → Contratto e saldi → Presenze da orario individuale**. Salvare prima orario, pausa e giorni lavorativi, quindi scegliere la decorrenza e attivare. Il calendario del contratto con decorrenza ha la precedenza; in assenza si usano giorni e ore nette salvati nel profilo. Nessun valore fisso di otto ore.

Aprendo Presenze, il server completa e salva il periodo consultato fino alla data corrente di Roma, entro il rapporto di impiego. Non è un processo notturno. Le giornate sono riconoscibili dalla fonte **Da orario individuale**, senza entrate o uscite fittizie. Festività e riposi sono esclusi, salvo eccezioni esplicite del calendario. La disattivazione conserva lo storico.

Le assenze approvate riducono le ore automatiche. Dal modulo Ferie e permessi, le ore lavorate si aggiornano mentre si cambia la durata dell’assenza; una modifica esplicita alle ore lavorate rimane una variazione manuale. I saldi vengono modificati soltanto dalle RPC esistenti di approvazione/revoca, mai dal generatore, evitando consumi doppi.

Registrazioni manuali e giornate con timbrature reali non vengono sostituite. Una timbratura successiva a una giornata già compilata viene segnalata da verificare. I mesi chiusi non vengono modificati. I permessi storici su più giorni senza ripartizione congelata vengono segnalati per verifica. Le ore previste delle giornate automatiche già create restano congelate.

## Prova Demo Azienda 2 — 11 dicembre 2026

Due profili dedicati, senza timbrature, nel reparto Prova presenze automatiche:

- DEMO Orario Tempo pieno: 8 ore previste e 8 ore registrate automaticamente.
- DEMO Orario Part-time: 4 ore previste; dopo 1 ora di permesso, 3 ore lavorate, 1 ora di assenza, 0 mancanti. Saldo permessi 40 → 39 ore.

Verifica effettuata dall’interfaccia localhost e confermata con lettura del database. Laura Bianchi e Giulia Ufficio avevano già timbrature simulate per oggi: nessuna giornata automatica è stata aggiunta. La modalità è stata disattivata per entrambe; nella prova i loro orari sono stati salvati rispettivamente come 08:30–17:30 con pausa 12:30–13:30 e 08:30–12:30 senza pausa.

## Verifiche

Test database con PostgreSQL PGlite: giorni lavorativi, 8 ore, part-time di 4 ore sabato/domenica, festività, idempotenza, approvazione/revoca, prevalenza manuale, timbrature, disattivazione, nessuna generazione futura, mesi chiusi e autorizzazione configurazione.
Test UI/query: caricamento completo, sottrazione automatica delle assenze e conservazione della variazione esplicita. 13 test mirati superati, inclusi salvataggio dei giorni lavorativi e protezione della modalità durante il salvataggio dell’anagrafica. ESLint senza errori (avvisi già presenti in HrProfiloSheet).

Migrazione 20290901463000 applicata. Frontend verificato in localhost 8097. Il rilascio in produzione segue i controlli della pipeline su main, incluso TypeScript.
