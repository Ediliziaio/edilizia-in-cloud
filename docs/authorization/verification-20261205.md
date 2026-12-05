# Verifiche del candidato permessi — 5 dicembre 2026

Il registro comprende 65 attività verificate su 411. Le due attività aggiunte al
catalogo distinguono l'annullamento contabile e la correzione d'ufficio dal rifiuto
di un rapportino; non sono ancora certificate. Il conteggio non abilita binding
nel database, non modifica utenti e non autorizza il rilascio del modello completo.

- Commit verificato dal replay: `bce0f5c8431f7c67165f118b88e87737b03980c0`.
- [Ricostruzione canonica 47553013072](https://github.com/Ediliziaio/edilizia-in-cloud/actions/runs/47553013072): riuscita; 6.840 migrazioni applicative, 74 fondazioni Storage e 29 gruppi di contratti, senza rete o esecuzione dei cron. I dati sintetici delle prove vengono annullati.
- [Controlli generali 47551814207](https://github.com/Ediliziaio/edilizia-in-cloud/actions/runs/47551814207): tipi, build, lint e gruppi applicativi riusciti su `98a1387dfdb8f1218330b72d2b459e3a8ece884f`. Il successivo commit cambia soltanto la riproduzione del vincolo nativo NOT NULL nelle fixture Campo. Il gate di completezza resta fallito come previsto e il deploy è saltato; il vecchio errore di quella fixture è risolto dal replay successivo.
- PostgreSQL 17 locale: otto modalità native, 300 prove riuscite; tre controlli browser richiedono l'avvio separato. Le prove browser e HTTP dei relativi contratti sono elencate nel registro; una UI con trasporto simulato non vale come prova del server.
- Compatibilità: coorti anonime del 4 e 5 dicembre confrontate con risultati del mapper precedente conservati separatamente, inclusi i quattro account Vulcano. Federica conserva, fra gli altri, lettura/modifica commesse, fatturazione, pagamenti ed email; Prima Nota non viene aggiunta perché assente nella sua configurazione nativa. Questo confronto non è un accesso o un salvataggio effettuato con il suo account reale.

I manifest in `shared/authorization/resource-contracts.json` indicano migrazioni,
lettori, comandi, UI e prove dei singoli contratti. Fatturazione, Marketing email
e Giornale sono ancora in integrazione e non contribuiscono alle 65 attività.
L'attivazione e il rilascio richiedono il collaudo del candidato finale e il
mantenimento degli accessi legittimi preesistenti di tutte le aziende.
