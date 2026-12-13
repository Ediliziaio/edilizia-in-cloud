# Verifiche del candidato permessi — 5 dicembre 2026

Il registro comprende 65 attività verificate su 411. Le due attività aggiunte al
catalogo distinguono l'annullamento contabile e la correzione d'ufficio dal rifiuto
di un rapportino; non sono ancora certificate. Il conteggio non abilita binding
nel database, non modifica utenti e non autorizza il rilascio del modello completo.

- Commit verificato dal replay: `bce0f5c8431f7c67165f118b88e87737b03980c0`.
- [Ricostruzione canonica 47553013072](https://github.com/Ediliziaio/edilizia-in-cloud/actions/runs/47553013072): riuscita; 6.840 migrazioni applicative, 74 fondazioni Storage e 29 gruppi di contratti, senza rete o esecuzione dei cron. I dati sintetici delle prove vengono annullati.
- [Controlli generali 47551814207](https://github.com/Ediliziaio/edilizia-in-cloud/actions/runs/47551814207): tipi, build, lint e gruppi applicativi riusciti su `98a1387dfdb8f1218330b72d2b459e3a8ece884f`. Il successivo commit cambia soltanto la riproduzione del vincolo nativo NOT NULL nelle fixture Campo. Il gate di completezza resta fallito come previsto e il deploy è saltato; il vecchio errore di quella fixture è risolto dal replay successivo.
- PostgreSQL 17 locale: otto modalità native, 300 prove riuscite; tre controlli browser richiedono l'avvio separato. Le prove browser e HTTP dei relativi contratti sono elencate nel registro; una UI con trasporto simulato non vale come prova del server.
- Compatibilità: coorti anonime del 4 e 5 dicembre confrontate con risultati del mapper precedente conservati separatamente, inclusi i quattro account SampleTenant. SampleAccount conserva, fra gli altri, lettura/modifica commesse, fatturazione, pagamenti ed email; Prima Nota non viene aggiunta perché assente nella sua configurazione nativa. Questo confronto non è un accesso o un salvataggio effettuato con il suo account reale.

I manifest in `shared/authorization/resource-contracts.json` indicano migrazioni,
lettori, comandi, UI e prove dei singoli contratti. Fatturazione, Marketing email
e Giornale sono ancora in integrazione e non contribuiscono alle 65 attività.
L'attivazione e il rilascio richiedono il collaudo del candidato finale e il
mantenimento degli accessi legittimi preesistenti di tutte le aziende.


## Integrazione locale successiva

Il candidato `85d52e560802e49ab965b9fe05f68d9117d40997` integra i blocchi
Fatturazione, Giornale lavori e SMS, oltre alla compatibilità storica dei lettori
Marketing email. Restano esclusi dal conteggio certificato fino alla verifica
canonica. Nessun binding attivato e nessuna modifica a utenti o database online.

- Navigazione, SMS, compatibilità dei menu e compilatore: 99 test locali riusciti,
  un caso PostgreSQL già previsto saltato nella modalità PGlite.
- Endpoint SMS reali, SDK e trasporto provider simulato: 19 test riusciti; nessun
  messaggio inviato o addebito esterno.
- Giornale/rapportini su PostgreSQL 17 e PostgREST temporanei: 18 test riusciti,
  comprese le chiamate HTTP. Fatturazione sul medesimo motore: nove prove dei
  comandi e sette delle concessioni riuscite. Le fixture circostanti sono
  sintetiche: questi esiti non sostituiscono la ricostruzione completa di Supabase.
- Otto endpoint SMS, Giornale e SDI: controllo Deno con lock immutato riuscito.
- Diagnostica della ricostruzione: 24 prove locali riuscite; vengono esposti
  soltanto SQLSTATE e identificatori ammessi, mai corpi SQL o dati.

Il compilatore locale riusa facoltativamente la cache semantica di TypeScript;
il controllo completo in CI continua a partire senza cache e conserva la soglia
per file. Il test locale verifica anche che un errore introdotto in una dipendenza
sia rilevato sia con cache sia senza. L'intero codice applicativo viene verificato
su una copia isolata delle sorgenti, distinta dai file che gli altri agenti stanno
ancora completando. Una verifica parziale o su una copia intermedia non certifica
il candidato finale.


Il collaudo browser locale del 5 dicembre ha rilevato che il driver sintetico HTTP
non installava il nuovo preflight usato dal sender. Il driver ora esegue le
**definizioni reali** dei relativi helper e della RPC dalle migrazioni 2200/2210;
non sostituisce le decisioni con risposte simulate. Il nuovo giro è riuscito:
25 controlli Campo, 14 della pagina ufficiale permessi e 113 controlli HTTP/JWT.
Sono verificati il mantenimento della bozza dopo un rifiuto, il salvataggio senza
smontare la pagina, i conflitti di versione e la conservazione dei campi ereditati.
Gli account, il contesto Auth e lo schema circostante restano sintetici; le API e
le decisioni SQL sono reali su PostgreSQL 17 locale. Nessun accesso di produzione.

La ricostruzione completa del candidato 85d52e56 ha invece rilevato una guardia
storica in `20290913204000_action_permissions_billing_delete_commands.sql`
(SQLSTATE 55000, dopo 6.826 migrazioni); il caso resta aperto. Il fallimento non
viene contato come verifica riuscita né aggirato nel gate di rilascio.


Il controllo TypeScript completo sul commit isolato e pulito
`e5932c134261c8695d5263882951a251d505d03c` è terminato con zero errori;
nessuna modifica della baseline. Il successivo collaudo generale locale del gruppo
permessi ha superato 1.888 test in 138 file, con 12 casi che richiedono altre
modalità di esecuzione saltati come previsto. Il gruppo è stato eseguito nel
worktree di integrazione: il collaudo conclusivo sul candidato finale resta
obbligatorio e nessuno di questi numeri attiva permessi nel database.
