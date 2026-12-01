# Correzione della generazione di Prima nota nella chiusura bancaria

Correzione del 1 dicembre 2026. Non contiene dati, UUID o importi aziendali. La migrazione è stata verificata con PostgreSQL 17 e applicata in produzione mediante Supabase MCP; la rettifica dei dati storici resta una procedura distinta, autorizzata e tracciata dal coordinatore.

## Scelta e perimetro

La sola funzione modificata è `private.tes_chiudi_senza_fattura(uuid,integer)`. Il ponte bancario, la chiusura pubblica e le relative autorizzazioni restano invariati. Disabilitare il ponte eliminerebbe la rappresentazione necessaria alle chiusure pubbliche manuali; cancellare e ricreare la sua riga perderebbe identità e collegamenti. La correzione riusa invece in-place la riga canonica appena generata.

Nel ramo generico, dopo la chiusura pubblica, deve esistere esattamente una riga di Prima nota della stessa azienda e dello stesso movimento, con origine `bank_alignment`, `is_auto=true`, importo/direzione/data coerenti, provenienza del payload `bank_transactions` sul medesimo identificativo e nessun documento, costo, pagamento, gruppo, storno o quota di riconciliazione collegati. La riga viene bloccata e categorizzata come `banca_senza_documento`/`generic_categorized`, senza il secondo INSERT. Identificativo, data, conto e provenienza vengono mantenuti.

Nel ramo rate, la medesima riga diventa la quota capitale; viene aggiunta soltanto la riga interessi/spese collegata al costo già previsto dalla funzione originale. Il totale firmato del movimento deve quadrare al centesimo e quel costo deve avere una sola rappresentazione in Prima nota. Resta la distinzione tra quota capitale e costo degli interessi; non viene mantenuta anche una copia dell’intera rata.

Se il ponte manca, produce più righe oppure una riga non corrispondente alle evidenze, viene sollevata un’eccezione nel blocco per-movimento già presente: il relativo subtransaction annulla chiusura, eventuali quote/costo e scritture, e restituisce il caso fra gli errori da verificare. Nessuna associazione approssimativa o eliminazione automatica di righe ignote. La configurazione di governance, i controlli di permesso, il lock bancario e l’esclusione iniziale dei movimenti già rappresentati sono preservati.

## Proposta e rollback

- `supabase/migrations/20290727100000_banca_prima_nota_chiusura_unica.sql`
- `docs/sql-proposte/banca-prima-nota-chiusura-unica-rollback.sql`

La migrazione applicata e il rollback separato accettano soltanto il corpo noto prima/dopo, conservano owner e ACL e rifiutano versioni future sconosciute. Nessun DML di riparazione storica è contenuto nei file. Il rollback ripristina il corpo precedente senza modificare righe, ricevute o stato bancario; ripristinerebbe anche il difetto, quindi richiede una decisione esplicita.

Fingerprint `md5(pg_get_functiondef(...))`:

| Versione | Fingerprint |
|---|---|
| Corpo corrente prima del fix | `9c34e02f66c8ed4c1524d77eb66cac6b` |
| Corpo corretto | `00e5ea1a885364bef9013ede253b617e` |

Le proposte usano `lock_timeout=3s`, `statement_timeout=15s` e richiedono una finestra senza DDL concorrente. Non usano lock globali di catalogo e non certificano la risoluzione di una corsa DDL fra verifica hash e sostituzione. L’agente principale resta l’unico responsabile dell’eventuale applicazione autorizzata in produzione.

## Verifiche locali

Runner separato e riproducibile offline `scripts/test-banca-prima-nota-fix-native.mjs`: i corpi reali sono nello snapshot di **solo codice** `src/test/fixtures/banca-prima-nota-chiusura-catalogo-20261201.sql` (cinque funzioni audit più sei dipendenze reali). Non legge più snapshot `.tmp`, documenti aziendali o dati di produzione. Il vecchio `test-banca-prima-nota-doppia-native.mjs` che dimostra il difetto è rimasto invariato.

- `--baseline`: FAIL atteso sul codice originale, due righe invece di una.
- Baseline repository `20290423122500_tesoreria_no_abbinamento_ambiguo.sql` confrontata su PostgreSQL 17 con il checkpoint source-only: entrambe **9c34e02f66c8ed4c1524d77eb66cac6b**, senza allargare la guardia a versioni ignote.
- Dopo il fix: **14 scenari PASS** su PostgreSQL 17 temporaneo con dati interamente sintetici.
- Generico: una sola uscita di 100 e riepilogo di 100; conto, identità di origine e payload del ponte conservati; ripetizione senza nuove righe.
- Mutuo `17.01`: capitale 95, interessi 4, spese 1 → due righe 95 e 5, un costo di 5, totale finanziario 100; ripetizione senza duplicazioni.
- Prestito `17.02`: capitale 90, interessi 9, spese 1 → due righe 90 e 10, un costo di 10, totale 100.
- Governance disattivata e permesso negato: nessuna nuova registrazione; il caso non autorizzato resta aperto.
- Chiusura pubblica manuale: il ponte originale continua a creare una sola riga `bank_alignment`.
- Ponte ambiguo e provenienza inattesa: rollback dell’intero movimento, nessuna nuova riga e nessuna chiusura lasciata a metà.
- Rollback/riapplicazione: hash precedente/corretto verificati, dati preservati. Override sconosciuto: sia forward sia rollback rifiutano senza toccare i dati.
- Registrazione manuale già collegata al movimento bancario: la chiusura automatica salta quel movimento e conserva l’intera riga, compresi ID, importo e `is_auto=false`.
- Una o due registrazioni manuali non collegate, con stesso conto/importo/data: il ponte richiede verifica; la chiusura privata annulla il proprio tentativo, conserva tutte le righe manuali immutate e lascia il movimento `pending`. Non trasforma arbitrariamente la fonte manuale in automatica e non crea una nuova uscita.
- Due movimenti bancari distinti con importo e data uguali restano due fatti: la funzione genera una rappresentazione per ciascun identificativo, senza fonderli per sola somiglianza.
- Registrazione manuale sul primo movimento e chiusura automatica sul secondo, identico per data/importo: entrambe le fonti restano distinte, quella manuale è preservata e solo il secondo riceve la propria riga automatica.
- `node --check` del runner: PASS. Nessuna dipendenza o servizio a pagamento introdotto.

Sono installati i cinque corpi reali letti dall’agente principale, il vero `bank_movimento_ripartizione`, il helper cassa del repository e i trigger reali del ponte, del conto, dell’azienda del pagamento e del ciclo di vita delle prove. Sono presenti anche i corpi reali di `costo_non_nasce_annullato` e `costo_allinea_rate_fornitori` con i trigger del repository: il secondo è AFTER UPDATE OF is_paid, quindi non scatta sull’INSERT del costo della rata. Schema ridotto e claim/permessi sono fixture dichiarate; automazioni esterne e l’intero insieme dei trigger aziendali non sono simulati. Il runner registra gli hash degli input e rimuove il cluster temporaneo al termine.

## Limiti e integrazione

Questo gruppo impedisce la futura doppia generazione nei due rami identificati; non elimina o rettifica automaticamente righe storiche. Non amplia le autorizzazioni, non disabilita trigger e non imposta bypass globali o di service role. I periodi contabili e i riferimenti dei casi storici devono essere controllati separatamente prima di ogni intervento autorizzato. La regressione locale non sostituisce la verifica post-intervento sui casi reali, affidata all’agente principale.

## Applicazione verificata

Migrazione `banca_prima_nota_chiusura_unica`, versione registrata `20290727100000`. Il catalogo online dopo l’applicazione restituisce il fingerprint corretto `00e5ea1a885364bef9013ede253b617e`, owner postgres e ACL invariata `{postgres=X/postgres}`. Nessun aggiornamento dello storico è incluso nella migrazione.

## Nuova registrazione manuale e possibili duplicati

Prima di caricare l’allegato o confermare una nuova registrazione libera, il modulo cerca anche le voci automatiche già presenti nella stessa azienda, sullo stesso conto, con data, importo e verso corrispondenti. Esclude gli storni e le righe già stornate. La ricerca è limitata a 50 candidati: se non può completarla, interrompe il salvataggio e permette di riprovare.

I candidati richiedono una decisione esplicita: l’utente può controllare l’operazione oppure indicare che si tratta di un pagamento diverso. Il modulo ripete la ricerca prima di proseguire e invalida la decisione se cambiano i dati, l’azienda, l’allegato o le registrazioni mostrate. Un importo e una data uguali non vengono trattati come prova di identità.

La sessione del modulo protegge dai clic ripetuti durante la verifica e impedisce di salvare dati precedenti dopo un cambio del modulo o la chiusura del dialogo durante un caricamento. La modifica di una registrazione esistente e i controlli specifici delle registrazioni divise restano separati dalla ricerca dei candidati.

È una protezione preventiva dell’interfaccia, non un vincolo di unicità sui movimenti bancari e non una garanzia di idempotenza fra client distinti o chiamate API dirette. Non riusa identificativi di autorizzazione al pagamento e non esegue scritture durante la verifica. Non introduce servizi o chiamate AI.

Verifiche della protezione manuale: **18 scenari dedicati**, inseriti anche nella CI; il gruppo di regressione esteso comprende **9 file e 85 test PASS** (interfaccia, conti, allegati, storni e contratti di sicurezza/riepilogo). ESLint sui tre file modificati: PASS. TypeScript mirato con le opzioni del progetto: zero diagnostici su 1.463 file coinvolti. Questi risultati non equivalgono a un collaudo di tutti i flussi finanziari del gestionale.
