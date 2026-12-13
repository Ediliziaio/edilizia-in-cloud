# Prima implementazione · 13 dicembre 2026

Il piano è in esecuzione. Nessun rilascio, migrazione, invio o modifica a dati di produzione. La [matrice dei 50 casi](verifiche.md) distingue prove locali e accettazione integrata. Tutti i 50 casi richiedono ancora verifica in staging. Percentuale di accettazione integrata per P0, P1, P2 e P3 pari a 0% per ciascuna. Nessuna percentuale stimata sulle ore di sviluppo.

## Evidenze e punti aperti

| Priorità | Risultato locale | Verifica ancora necessaria |
|---|---|---|
| P0 | Il popup verifica la riga scritta prima del successo o del log di eliminazione. Mantiene la versione originaria e la data di chiusura se lo stato resta invariato. Controllo della versione anche in dettaglio, modifica staff, rinvio, eliminazione staff e spunta contestuale dove disponibile. | Verificare due sessioni in concorrenza, permessi PostgreSQL, aggiornamenti massivi e revoche. La protezione dipende dalla presenza di updated_at e del trigger update_tasks_updated_at. |
| P0 | LinkedTasks ora inoltra anche area, ambito, data chiusura, ricorrenza, stima e versione. Il riepilogo email verifica azienda e utente, elimina ripetizioni fra sezioni, si ferma se non legge le preferenze e salta il destinatario se non verifica il registro. | Simulare un cambio azienda in staging. Provare cron concorrenti, paginazione oltre il limite REST e preferenze. Non è stato accertato alcun invio errato storico. |
| P1 | TaskDialog conserva il modulo per la durata della bozza, usa il corpo scorrevole condiviso, attiva Invio sul titolo, espone checklist e stima su telefono, differisce le opzioni e limita i selettori CRM ai permessi. Otto dizionari aggiornati. | Prova con tastiera, lettore di schermo e telefono reale. Verificare l'inserimento rapido nella distinta interfaccia staff, i collegamenti amministrativi e gli allegati. |
| P2 | TeamTaskPulse mostra carico per persona e senza assegnatario. Le attività in attesa sono incluse nel totale del carico, escluse dai ritardi azionabili. Distingue ore assenti e zero. | Riconciliare ore e visibilità con i responsabili, aggregare sul server per grandi volumi, aggiungere capacità, progetti e milestone. |
| P3 | Nessuna chiamata AI aggiunta. | Rimane subordinata alle fasi precedenti. |

Il codice SQL dell'elenco usa SECURITY INVOKER e controlla amministratore o can_view_team_tasks. La vista tasks_personali_e_aree filtra sulla persona o sull'appartenenza all'area. Questa lettura delle migrazioni non certifica le policy installate. Nessuna nuova tabella, regola di automazione o evento di sorveglianza. Per i prossimi incrementi riusare [matrice OS360](../operations-os360/2026-12-03/MATRICE_PERMESSI_F01.csv), [piano SQL](../operations-os360/PIANO_SQL_IN_PRODUZIONE.md) e [template T47–T50](../operations-os360/2026-12-03/INCREMENTO_23.md). Verificare in particolare i produttori magazzino e ferie prima di usarli.

## Prima e dopo

| Indicatore | Base | Modifiche |
|---|---|---|
| Test iniziali popup e dashboard | 40 superati | Inclusi nella suite ampliata |
| Letture di contatti e opportunità in creazione standard, cache vuota | 2 abilitate | 0 fino alle opzioni avanzate. Stima dal codice |
| Query aggiuntive per il carico | — | 0. Due colonne in più nella query team, una per la versione personale. Nessuna nuova sottoscrizione |
| Build | Primo tentativo interrotto per dipendenza locale mancante | Rolldown locale completata, 11.827 moduli. Avvisi su dimensione chunk e import di Sentry. Build standard interrotta per durata |
| Dipendenze | Bun audit 29 segnalazioni, 20 alte, 7 moderate, 2 basse | Manifest e lock invariati. npm audit non disponibile senza package-lock |
| File rimossi | — | 0 |
| Lighthouse, gzip comparabile, costo Supabase | Non misurati | Non misurati |

Il riepilogo del carico riutilizza le pagine da 250 righe della dashboard. Il polling preesistente di 30 secondi e il caricamento completo restano da ottimizzare. Nessuna stima economica attendibile senza telemetria di staging. Il digest usa ancora letture distinte per destinatario. Monitorare egress ed errori prima di estendere il rilascio.

## Microbenchmark teamWorkload

Node locale, dati sintetici già in memoria, 2 passaggi di riscaldamento e 30 misure per combinazione. Ogni settima attività in attesa, altre da fare, tutte con 1,5 ore previste. Verificati numero di gruppi e totale a ogni passaggio. Esclusi rendering, database e rete.

| Attività | Persone | p50 ms | p95 ms |
|---:|---:|---:|---:|
| 1000 | 5 | 0.13 | 0.34 |
| 1000 | 20 | 0.12 | 0.28 |
| 1000 | 50 | 0.10 | 0.41 |
| 1000 | 200 | 0.10 | 0.23 |
| 10000 | 5 | 0.42 | 0.83 |
| 10000 | 20 | 0.52 | 0.75 |
| 10000 | 50 | 0.64 | 0.77 |
| 10000 | 200 | 0.75 | 1.13 |
| 100000 | 5 | 5.08 | 6.01 |
| 100000 | 20 | 4.82 | 5.71 |
| 100000 | 50 | 5.32 | 6.41 |
| 100000 | 200 | 6.13 | 7.16 |

## Controlli finali del primo blocco

- Vitest, 237 test superati in 21 file, 47,99 s. Due worker, timeout 60 s per la scansione del repository. Risolti i primi errori di localizzazione, tipizzazione dei dati di prova e filtro nella lettura contestuale.
- TypeScript, zero diagnostiche sintattiche e semantiche sui 13 file applicativi e di test modificati in src esclusi i dizionari, con le opzioni di tsconfig.app.json. Il controllo globale è stato interrotto dopo oltre 10 minuti. I dizionari sono verificati da ufficioLingua.
- ESLint mirato su codice e test, zero errori e 49 avvisi. Deno check con cache locale superato. Deno lint segnala l'import HTTPS preesistente del client Supabase. Non è stato modificato il sistema di risoluzione delle dipendenze in questa fase.
- Build locale con dipendenze disponibili in un altro checkout, nessun invio esterno. La build standard ha rigenerato due renderer PDF estranei al modulo. Restano fuori dal commit.
- Non eseguiti test autenticati con due aziende, verifica diretta RLS, E2E e browser reali, console, dispositivi fisici, concorrenza PostgreSQL, prove di ripristino o misure del traffico Supabase. Restano condizioni di rilascio.

Per il primo blocco, ripristinare insieme il bundle e la versione precedente della funzione email se necessario. Prima di tornare alla versione precedente sospendere il digest in caso di anomalie di visibilità. Non ci sono dati da migrare. Non sono stati pubblicati aggiornamenti.
