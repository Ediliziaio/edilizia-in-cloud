# Ricerca nella tabella: proiezione degli identificativi

Questa correzione è successiva al backend di base già installato. Non riscrive `20290801090001_search_engine_invoice_documents.sql` né il relativo SQL canonico. Le tabelle fiscali e le policy rimangono inalterate.

## Evidenza sul servizio reale

Tredici verifiche in transazioni read-only, con identità già esistenti di Demo Azienda 2 e ruolo PostgreSQL `authenticated` senza bypass RLS, hanno verificato documenti noti, frasi originali, importi, date e contesto finanziario, documenti emessi, nessun risultato, isolamento fra aziende e permessi dello staff. I test HTTP con sessione firmata nel browser sono distinti e vengono eseguiti dal coordinatore.

Una prima asserzione diagnostica che contava tutte le unità del tenant sotto un utente senza permesso ha raggiunto il timeout di sette secondi. Era una scansione dell'audit, non il percorso della ricerca del client. È stata sostituita con la verifica di un documento noto letto dall'amministratore, conservando il controllo RPC a zero risultati e snippet non leggibili. La matrice ha quindi concluso tutti i tredici casi. Nessun documento o permesso è stato modificato.

Le latenze della RPC completa restano superiori all'obiettivo iniziale: tre chiamate consecutive sulla stessa connessione, anno 2026 e pagina da 100 risultati, hanno misurato:

| Ricerca | Prima esecuzione | Seconda | Terza |
| --- | ---: | ---: | ---: |
| Termine comune | 2.939,6 ms | 2.758,9 ms | 2.710,4 ms |
| Importo numerico | 2.517,8 ms | 2.067,7 ms | 2.043,1 ms |

Il JSON delle cento fatture con righe richiede circa 6,9 ms contro 5,1 ms dei soli dati sintetici. Il testo XML non fa parte della vista `search_private.documents`. L'ipotesi che la RPC rilegga l'XML o che il JSON da solo spieghi i secondi osservati non è quindi supportata da queste prove.

Un tentativo di sostituire il percorso con un unico join distinto su tutti i posting è stato scartato: con le policy reali ha raggiunto il timeout di sette secondi. La correzione mantiene la raccolta a bande e i suoi limiti, già funzionanti.

La stessa raccolta originale copiata in un blocco diagnostico read-only, fermata prima della preparazione delle evidenze, ha misurato:

| Raccolta diagnostica | Prima esecuzione | Seconda | Terza |
| --- | ---: | ---: | ---: |
| Termine comune, senza evidenze | 1.513,1 ms | 1.386,6 ms | 1.345,6 ms |
| Importo, senza guardia anticipata dell'anno | 2.323,9 ms | 2.070,1 ms | 1.921,2 ms |
| Importo con data autorevole controllata prima delle righe | 1.200,9 ms | 731,9 ms | 756,2 ms |

Sono misure diagnostiche, non risultati già dimostrati della nuova RPC installata. Il piano della banda monetaria precedente visita 1.039 documenti prima di filtrare le righe per anno; l'anticipo del confronto della data evita il lavoro finanziario sui documenti fuori periodo. I report non costituiscono un P95: tre campioni non dimostrano il comportamento delle code rare, del traffico contemporaneo o della rete.

## Modifica limitata a due funzioni

`supabase/search-engine/ids-performance.sql` sostituisce soltanto:

1. `public.search_invoice_documents`: `mode: "ids"` è accettato dopo le medesime validazioni e la costruzione del contesto finanziario autorizzato. Questa modalità usa il medesimo raccoglitore a bande; modalità malformate sono rifiutate. I consumatori che non inviano `mode` conservano la risposta completa.
2. `search_private.search_broad_documents`: la raccolta `gathered`, il ranking e la pagina restano gli stessi. La modalità IDs restituisce soltanto `source`, `id` e `hasMore` prima di costruire snippet, origini e conteggi delle evidenze che la tabella originale non usa. Un filtro `anno` valido può essere controllato sulla data **autorevole della sorgente** prima dell'espansione finanziaria; `filters_match` applica ancora tutte le condizioni sulla stessa unità originale.

La nuova migrazione è `20290801090002_search_engine_invoice_ids.sql`, generata mediante CLI e poi ordinata dopo la versione di base. Non introduce tabelle, indici, backfill, privilegi o policy. `CREATE OR REPLACE` conserva le ACL delle funzioni esistenti; il test nativo ne confronta esplicitamente le ACL prima e dopo. Entrambe restano `SECURITY INVOKER`. Il frontend della tabella può inviare la modalità opzionale senza cambiare filtri, ordinamenti, esportazioni o documenti mostrati.

## Verifiche locali della patch

```sh
SEARCH_TEST_IDS=1 node scripts/test-search-engine.mjs
SEARCH_TEST_IDS=1 node scripts/test-search-engine-extensions.mjs
node scripts/test-search-engine-ids.mjs
SEARCH_TEST_IDS=1 SEARCH_PG_MODULE=/tmp/eic-search-native-client/node_modules/pg/lib/index.js node scripts/test-search-engine-native.mjs
```

Le regressioni del comportamento precedente contano 99 e 63 verifiche. La matrice aggiuntiva confronta identificativi **ordinati** e `hasMore` con la risposta completa per 22 ricerche, anche oltre cento risultati: 115 controlli su PGlite e sul PostgreSQL nativo. Include stessa riga, frasi, dimensioni/codici, denaro, anno e anni contraddittori, note di credito, allegati/OCR, DDT collegati, emesse native e importate con lo stesso UUID, revoche indipendenti, isolamento fra aziende e input non validi. La matrice nativa completa conta 160 controlli, includendo quelli precedenti di concorrenza, rollback e conservazione delle ACL.

Le sei chiamate consecutive aggiunte alla matrice sono misure di client loopback del laboratorio, non latenze della rete di produzione. La verifica live successiva all'applicazione deve ripetere almeno sei invocazioni per scenario sulla stessa connessione e distinguere compilazione iniziale e chiamate successive, senza modificare i timeout globali dei ruoli. Non si dichiara raggiunto l'obiettivo dei 200 ms.

Artefatti: `output/search-engine/live-auth-report.json`, `ids-test-report.json`, `native-ids-test-report.json`. I report locali contengono hash dell'artefatto collaudato. L'applicazione remota e le misure della nuova modalità restano di competenza del coordinatore dopo revisione.

## Collaudo live dopo applicazione

Il coordinatore ha applicato la migrazione hash `76109f59184b1a50ba3620d4681cf6bdc9958b1d69ff0426bbe39e999f627070`; le misure seguenti sono state eseguite con identità reali esistenti, ruolo `authenticated`, transazioni READ ONLY e rollback. Il timeout di 60 secondi riguarda soltanto la transazione QA che contiene sei chiamate, senza modifiche ai ruoli.

| Ricerca anno 2026, limite 100 | Chiamata 1 ms | 2 | 3 | 4 | 5 | 6 | Risultati |
|---|---:|---:|---:|---:|---:|---:|---|
| Parola comune | 1662.681 | 1534.103 | 1454.566 | 1387.100 | 1265.768 | 1281.261 | 100, altre pagine |
| Numero 100 | 1195.831 | 744.304 | 763.237 | 753.640 | 727.845 | 742.878 | 28, nessun'altra pagina |

Ogni riga usa una sola connessione per tutte e sei le chiamate: non emerge la precedente regressione dopo la quinta invocazione. La prima chiamata è la prima della sessione di prova, senza garanzia di cache disco fredda. Sono tempi SQL misurati sul server, esclusi rete e rendering. La provenienza degli argomenti esatti delle precedenti misure non è certificata dal report salvato; in particolare il vecchio caso numerico restituiva un risultato, mentre il nuovo termine 100 ne restituisce 28. I fattori di miglioramento precedentemente indicati (~2x comune e ~2,7x numerico) sono ritirati: questi dati sostengono soltanto i tempi assoluti della modalità IDs e non un confronto prima/dopo a input identico. Non costituiscono una distribuzione statistica né dimostrano un P95. Il limite di 200 ms resta non raggiunto.

Verificati inoltre: identici 100 identificativi ordinati e `hasMore` rispetto alla risposta completa; utente senza permesso con zero risultati e zero unità private per documento noto; accesso ad altra azienda con zero risultati; modalità non valida rifiutata con 22023; filtro finanziario senza permesso rifiutato con 42501. Nessuna sorgente o policy è stata modificata dal collaudo.

Il generatore replicabile è `buildSearchIdsLiveChecks` in `scripts/search-engine-live-checks.mjs`: riceve identità e riferimento autorizzato dall'operatore, senza incorporare UUID di utenti. Il report sanitizzato è `output/search-engine/live-ids-performance-report.json`.

La verifica finale usa un unico snapshot `REPEATABLE READ READ ONLY`, ruolo autenticato reale, anno 2026 e pagine da 100: parola `demo`, 351 risultati su quattro pagine; termine numerico `100`, 28 risultati su una pagina. Identificativi ordinati e `hasMore` coincidono fra risposta completa e modalità IDs su ogni pagina; nessun duplicato. Il generatore è `buildSearchIdsFullParity`.
