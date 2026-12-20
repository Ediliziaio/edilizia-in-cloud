# Letture finanziarie e monitoraggio del 15 dicembre 2026

## Priorità

Nei log aggregati del 15 dicembre fino alle 13:50 i saldi delle ricevute hanno registrato 424 richieste, con mediana di 7.754 ms e 176 risposte 5xx. Per l’elenco bancario erano 234 richieste, mediana 4.306 ms e 64 risposte 5xx. Per i candidati alla riconciliazione erano 295 richieste, mediana 2.853 ms e 73 risposte 5xx. Queste durate delle richieste non sono confrontabili direttamente con i tempi SQL locali.

## Prove riproducibili

Usare `BENCH_LETTURE=1 node_modules/.bin/vitest run src/test/logic/lettureSaldiTesoreria.test.ts --maxWorkers=1`. Ripetere con `SENZA_STATISTICHE=1` per omettere ANALYZE. PGlite usa 401 fatture, 1.200 rate, 800 transazioni e funzioni di supporto in parte simulate. Ogni prova esegue per prime le letture precedenti e confronta i risultati completi con quelli dopo due applicazioni della migrazione. La cache può favorire la seconda esecuzione. Durate mediane di tre prove con ANALYZE in millisecondi, nell’ordine stampato dal test.

| Lettura | Prima | Dopo |
|---|---:|---:|
| Saldi annuali | 902 | 60 |
| Registro, cinque righe | 95 | 16 |
| Ordinamento per importo | 72 | 13 |
| Ricerca Test | 69 | 65 |
| Con collegamenti | 58 | 63 |
| Da lavorare | 60 | 9 |
| Candidati | 1259 | 47 |
| Candidati Test 2 | 571 | 33 |
| Candidati 25 | 1163 | 39 |
| Senza collegamenti | 69 | 65 |
| Filtro destinazione | 61 | 67 |
| Ricerca 100 | 68 | 68 |

Senza ANALYZE in una prova i saldi passano da 1.055 a 662 ms e i candidati da 1.521 a 848 ms. Il registro da lavorare passa da 74 a 111 ms. I filtri complessi richiedono ancora i collegamenti completi. Verificare su staging volumi, statistiche e indici rappresentativi, pagine da 50, anticipi reali simulati, movimenti storici, documenti singoli e aziende di diverse dimensioni prima di estendere il rilascio.

## Rilascio e ripristino

1. Salvare con pg_get_functiondef le quattro definizioni corrispondenti alle impronte della migrazione 20291215170000, le autorizzazioni e l'eventuale definizione precedente di admin_prestazioni. Gli identificativi interni dipendono dall’installazione. Non installare il file di fixture sul server.
2. In staging applicare le due migrazioni in ordine, ciascuna in transazione. Una firma non riconosciuta richiede un confronto della nuova definizione. Verificare che gli utenti ordinari e bloccati non possano leggere gli aggregati. Controllare l’accesso alle statistiche di pg_stat_statements per il proprietario della funzione e la ricezione delle metriche browser.
3. Verificare dalla pagina Salute del Super Admin la sezione Prestazioni. La media SQL è cumulativa dal reset disponibile. LCP misura il contenuto principale su caricamento pagina, con campioni delle ultime 24 ore. Mancano ancora misure della navigazione interna, storico degli errori per singola azienda e notifiche automatiche.
4. Dopo l’eventuale rilascio confrontare mediana, p95 e tasso di errori HTTP per operazione e volume equivalente. Se peggiorano, ripristinare il frontend precedente e le definizioni salvate in transazione dopo aver verificato che non siano intervenute altre revisioni. Rimuovere admin_prestazioni() solo se introdotta da questa versione e senza dipendenze. Non ripristinare tabelle di dati.

Rimangono da profilare le query specifiche di pagamenti da sistemare, ricerca fatture, scadenzario, punto di pareggio e riepilogo delle opportunità. La cancellazione delle richieste obsolete nel browser non garantisce l'arresto immediato del lavoro sul server.
