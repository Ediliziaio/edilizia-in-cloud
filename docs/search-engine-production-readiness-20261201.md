# Ricerca fatture: preparazione del rilascio del 1 dicembre 2026

Stato di questo verbale: prerequisiti live verificati in sola lettura; migrazione e recupero preparati e collaudati localmente. Non certifica un rilascio già eseguito. Il coordinatore applica il backend, completa lo storico e verifica il traffico autenticato prima di abilitare la ricerca sul sito ordinario. La copia PGlite di Demo Azienda 2 non è il database di produzione.

## Artefatto revisionato

- Migrazione: `supabase/migrations/20290801090001_search_engine_invoice_documents.sql`.
- SHA-256: `dffb9445e5da4c40aa67ae98a29796037cb76f1e012b4e81cf3d8ed74e32f70f`.
- SQL canonico: `supabase/search-engine/engine.sql`, SHA-256 `93e0aa43356f49bb108d814f871c01828aeb3828cbcd077bd7beadfee7ecf915`.
- Origine CLI: `supabase@2.102.0 migration new search_engine_invoice_documents`, che ha creato `20261201185311_search_engine_invoice_documents.sql`. Il file **non applicato** è stato rinominato dopo le versioni postdatate del repository e del registro live, come consentito dal README delle migrazioni. La vista operativa richiesta nasce nelle versioni `20290316…` e il saldo canonico aggiornato nella `20290628120000…`: mantenere il timestamp 2026 avrebbe rotto l'ordine del replay.
- Ultima versione remota osservata prima del rilascio: `20290801090000`; nessun oggetto `search_private`, RPC o trigger di ricerca era già installato. Il ramo principale continua ad avanzare durante il lavoro: il commit definitivo di integrazione è verificato dal coordinatore, non è fissato al vecchio riferimento di partenza.

La migrazione crea esclusivamente strutture derivate, RPC e trigger; **non esegue il backfill** e non modifica righe fiscali. Contiene un controllo dei prerequisiti e un lock timeout locale di due secondi, senza alterare ruoli o impostazioni globali. Il confronto del test nativo conferma che il corpo corrisponde al medesimo SQL canonico collaudato. Registrare la sola migrazione appena applicata nel journal con versione/nome coerenti, verificando gli statement realmente installati; non modificare migrazioni concorrenti né dichiarare applicate modifiche assenti.

## Controlli effettivi sul database live

Progetto `rsbrguhkodgnqfomrevo`, PostgreSQL **17.6**, UTF8, provider ICU `en-US`, locale `en_US.UTF-8`. Health advisor: nessun problema al livello interrogato. Tutte le dodici tabelle coinvolte nei trigger sono tabelle ordinarie con RLS attiva. Le altre dipendenze, colonne e firme delle funzioni sono presenti. La vista `documenti_fiscali_elenco_operativo` usa `security_invoker=true`; il ruolo API autenticato mantiene il timeout esistente di otto secondi.

L'indice e la RPC ricontrollano le policy delle fonti per risultati, righe importate, allegati, analisi e relazioni esplicite; i privilegi di indicizzazione restano al proprietario del database. La lettura non conferisce nuovi privilegi sulle tabelle originali. I controlli delle policy reali sono un audit, non una nuova prova autenticata di ogni ruolo: il coordinatore verifica la ricerca live con sessioni autorizzate dopo l'installazione.

| Volume aggregato osservato | Documenti | Righe JSON o strutturate |
| --- | ---: | ---: |
| Fatture ricevute, 14 aziende | 19.970 | 95.700 |
| Documenti nativi attivi e pertinenti, 5 aziende | 759 | 918 |
| Fatture importate attive non proforma, 12 aziende | 5.534 | 11.293 righe importate complessive |

Le ricevute includono 4.745 XML. Il backfill attraversa anche record esclusi dall'indice per consentire la pulizia; i conteggi di documenti elaborati e indicizzati possono quindi differire. Il numero di righe importate sopra è il totale della tabella, non la promessa che tutte appartengano a fatture attive. I numeri possono crescere prima del rilascio: i trigger vanno installati prima della ricostruzione e la verifica finale interroga nuovamente le fonti.

Il database osservato pesa circa 5,33 GB. La misura locale sintetica precedente (132,09 MB derivati per 10.000 documenti/100.000 righe) non è un preventivo dello spazio live: la duplicazione dei testi XML, le intestazioni e la distribuzione delle righe cambiano il risultato. Misurare i byte durante il primo tenant e alla fine tramite il verificatore; non estrapolare costi monetari o capacità da un singolo campione. Nessun servizio AI o OCR è invocato dalla ricerca o dal backfill.

## Rischi corretti e limiti transazionali

Un test PostgreSQL nativo ha dimostrato un difetto effettivo: se `affected_documents` falliva prima di `refresh_extras`, l'INSERT di un allegato veniva annullato. Ora il trigger intercetta l'errore recuperabile, elimina conservativamente i soli extras derivati dei tenant coinvolti e registra un marker `extensions:tenant` con SQLSTATE e metadati, senza contenuto documentale. La sorgente può così essere salvata senza mantenere testo derivato obsoleto.

L'isolamento copre errori della proiezione **quando la pulizia derivata e il ledger riescono**. Non costituisce una garanzia assoluta di importazione in presenza di cancellazione, deadlock, esaurimento risorse o fallimento della pulizia stessa. In questi casi resta il rollback standard di PostgreSQL, che conserva l'atomicità fra fonte e indice. Non si inghiotte un secondo errore lasciando lo stato originale cambiato con vecchio testo ricercabile. Il test locale inietta deliberatamente un trigger di cleanup che non esiste in produzione e verifica questo rollback consapevole.

Corretto anche un disallineamento riproducibile: le proforma importate venivano indicizzate pur essendo escluse dalla vista autorevole e dal conteggio di copertura. L'indicizzatore ora le esclude anche durante inserimento e backfill, senza modificare il documento originale.

## Prove ripetibili sulla versione finale

- `node scripts/test-search-engine.mjs`: **99 controlli PGlite**.
- `node scripts/test-search-engine-extensions.mjs`: **63 controlli PGlite**.
- `SEARCH_PG_MODULE=/tmp/eic-search-native-client/node_modules/pg/lib/index.js node scripts/test-search-engine-native.mjs`: **44 controlli PostgreSQL nativi**, tre connessioni reali, stessa major e locale ICU del servizio live. Il test rifiuta host non loopback e usa esclusivamente un cluster QA dedicato; non usarlo contro un cluster applicativo locale.

Report: `output/search-engine/sql-test-report.json`, `extension-test-report.json`, `native-test-report.json`. Il report nativo lega i risultati agli SHA-256 di SQL e migrazione. Le competizioni fra aggiornamenti dello stesso documento, spostamenti di righe in direzioni opposte e backfill/eliminazione verificano una vera attesa `Lock` con `pg_stat_activity`; non simulano concorrenza sulla singola connessione WASM. Sono verificati anche reinstallazione della migrazione reale e rollback delle sole strutture derivate. Questo non è il replay di tutte le migrazioni storiche Supabase, né un benchmark di rete API o un carico di cento utenti.

## Esecuzione del rollout da parte del coordinatore

1. Integrare l'ultimo `main` preservando i cambiamenti concorrenti. Verificare hash e collisione della versione al momento dell'applicazione.
2. Applicare la migrazione revisionata in una transazione. Un lock timeout deve produrre rollback, non un'installazione parziale. Controllare RPC, schema, policy, privilegi e trigger prima di procedere. Se il tool registra una versione diversa da quella del file, riallineare esclusivamente il record della nuova migrazione dopo averne confrontato gli statement; non riparare il journal indiscriminatamente.
3. Indicizzare prima Demo Azienda 2 come controllo operativo, poi **tutte** le aziende/sorgenti presenti nel piano. Batch seriali di 100 documenti iniziali, massimo 250, una transazione per batch. Salvare `last_id` soltanto dopo la risposta riuscita. `failed>0` ferma il processo; `indexed<processed` può essere legittimo per cancellati/proforma e viene riconciliato dalla verifica autorevole.
4. Un'interruzione prima del checkpoint può ripetere l'ultimo batch: è idempotente. Il nuovo runner salva il checkpoint mediante file temporaneo e rename atomico. Non saltare gli errori per terminare prima.
5. Eseguire `supabase/search-engine/verify-production.sql`: zero documenti mancanti, unità documento orfane, versioni errate, errori nel ledger e trigger mancanti; quattro tabelle private con RLS. Il controllo restituisce anche copertura per azienda/sorgente e spazio effettivo. Il runner blocca l'abilitazione se un requisito non è verificato.
6. Provare la RPC autenticata, ricerca breve e frequente, parole/frasi nelle righe, numeri/dimensioni, nota di credito, allegati/relazioni autorizzati, nuova modifica e comportamento senza permesso. Misurare nuovamente tempi, concorrenza appropriata e limiti del ruolo API. Solo dopo backend e storico verificati abilitare il frontend ordinario; mantenere il comportamento esplicito in caso di RPC assente o guasto.

Esecuzione opzionale del runner Management API, senza stampare credenziali:

```sh
SUPABASE_PROJECT_REF=rsbrguhkodgnqfomrevo node scripts/search-engine-rollout.mjs
# La modalità precedente verifica soltanto. Il backfill autorizzato usa:
SUPABASE_PROJECT_REF=rsbrguhkodgnqfomrevo node scripts/search-engine-rollout.mjs --backfill --execute --batch 100
```

Il token è letto da `SUPABASE_ACCESS_TOKEN`. In alternativa il coordinatore esegue le stesse query tramite MCP, usando `backfill-plan.sql` e `search_private.backfill` con il cursore confermato. Nessuna chiave privilegiata entra nel frontend.

### Recupero del marker tenant

`failed=0` nella risposta di un batch prova soltanto che quel batch non ha errori documentali: **non** significa che un marker `extensions:tenant` sia scomparso. Il verificatore finale legge tutti i marker, senza eccezioni.

All'avvio del recupero, il runner legge `company_id` e `failed_at` del marker, azzera i checkpoint delle tre sorgenti per quel tenant e ricostruisce tutte le relative fatture. Alla fine cancella il marker soltanto se tutte le sorgenti sono state completate, nessun altro errore del tenant rimane e `failed_at` coincide ancora con quello osservato. Un nuovo guasto concorrente cambia il marker e impedisce la cancellazione: la verifica resta negativa e il tenant deve essere ricostruito di nuovo. Il test nativo verifica anche che un vecchio acknowledgement non cancelli un marker più recente.

### Ripristino

Tenere la feature disabilitata o riportarla al comportamento precedente prima di rimuovere il backend. `supabase/search-engine/rollback.sql` elimina soltanto trigger, RPC e schema derivato in una transazione; non elimina o riscrive fatture, pagamenti, XML o documenti originali. Non usarlo per mascherare errori di registrazione delle migrazioni: il journal va riconciliato esplicitamente con quanto effettivamente installato.
