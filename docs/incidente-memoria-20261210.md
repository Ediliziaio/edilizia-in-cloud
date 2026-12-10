# Riduzione della memoria dei controlli sulle fatture — 10 dicembre 2026

Le query che includono fatture importate espandevano dentro i propri piani il controllo della commessa visibile al cliente. Con viste e policy annidate il costo di pianificazione e la memoria trattenuta dalla connessione diventavano elevati anche senza molti risultati.

La migrazione 20290901400000 sposta la stessa sottoquery EXISTS in una funzione privata STABLE SECURITY INVOKER, con search_path vuoto. Un ordine nullo produce false; il ramo aziendale della policy precede quelli per cliente/commessa. Ruoli, RLS sottostanti e condizioni di accesso rimangono invariati. Nessuna nuova RPC pubblica, modifica dei dati o configurazione del pool.

## Verifiche

- PostgreSQL Supabase 17.6.1.084 in Docker, rete isolata, schema ricostruito e soli dati inventati; oltre 2.000 commesse, 550 documenti di prova e fatture ricevute indicizzate.
- 18 confronti esatti delle letture con amministratore e staff; 11 casi di revoca/cambio ruolo sulla stessa connessione preparata, incluse altre aziende e service_role; 31 casi della ricerca, comprese fatture native/importate, clienti, paginazione ed errori attesi. Accesso anonimo negato. Totale 60 confronti.
- Memoria anonima finale di una connessione nel carico misto: 458,668 → 155,527 MiB. Sono 23 forme di query riuscite, ripetute 7 volte ciascuna; due chiamate scadenzario restituiscono P0001 in entrambe le versioni e sono escluse dalle ripetizioni. Questo non è un test di capacità della produzione.
- Con 2.000 commesse, pagina staff di 50 fatture circa 3,76 → 3,74 secondi. Nessuna promessa di miglioramento per tutte le query: la pagina amministratore nel test completo varia 218 → 257 ms.
- SQL finale applicato due volte e ripristinato due volte. Protezioni su impronte e metadati, lock_timeout 1 secondo, esecuzione transazionale.

Impronta della policy (pg_get_expr pretty, search_path vuoto): originale `19f12092dcc55a48f7c1d970445a31e7`, nuova `aef570d23cba0975a33c710a4bb6468c`. Corpo helper MD5 `0bce1112fdac53effacacad94261e046`. SQL applicato SHA-256 `7854dc5ab0f3fae30179d760496871f9b05a8f1ce0a09e352102f7581d018c68`.

Il calo della RAM immediatamente dopo il DDL non prova la soluzione: il rinnovo delle connessioni libera memoria. Occorre osservare il successivo accumulo sotto carico reale. I timeout su Contatti e punto di pareggio sono ulteriori problemi ancora in analisi.

## Allineamento del registro

Il file 20290901360000 è recuperato dal testo esatto della migrazione già applicata e registrata, mancante su main. Non è stato rieseguito. Il registro 20290901400000 è stato allineato subito dopo apply_migration secondo CLAUDE.md.

## Fatture emesse: secondo intervento

La migrazione 20290901410000 sposta i due EXISTS sulle commesse delle fatture emesse in una singola funzione privata STABLE SECURITY INVOKER. Controlla prima il collegamento diretto e poi quello tramite fattura_ordine. Tutti gli altri rami della policy restano identici. Applicata il 10 dicembre alle 17:01, registro allineato e API verificata (200, 142 ms).

La combinazione dei due interventi supera gli stessi 60 confronti esatti (18 letture scalate, 11 revoche/cambi ruolo, 31 ricerche). Nel carico misto locale la memoria anonima finale passa da 458,668 a 136,152 MiB, circa il 70% in meno; pagina staff con 2.000 commesse da 3.640 a 412 ms. Sono risultati del laboratorio, non una garanzia sulla RAM globale in produzione. Applicazione e ripristino finali verificati due volte, con la prima correzione già installata.

Policy nativa originale MD5 `325ebf070db4beb4152c7644a6e397af`, nuova `1ea1d553530e43506fea7cbb2672d178`; helper MD5 `79770ef1be85e9a14162596aaec5ba6e`. SQL SHA-256 `dd472d0159134a5f64e2e44e8a6283ff032ccb7490bda782bf99a03446e0dad6`. Rollback separato preparato, nessun cambio al pool o alle risorse.

## Compatibilità dello Scadenzario

La verifica completa del commit 711025d16 ha rilevato che il contratto di sicurezza dello Scadenzario confrontava il testo precedente della policy invoices. La migrazione 20290901420000 aggiorna esclusivamente quella voce e aggiunge una verifica del corpo e dei privilegi del nuovo helper; gli altri controlli su policy, viste e colonne restano invariati. Sono ammesse solo le due impronte iniziali note (produzione e ricostruzione integrale).

Le fixture reali `imported-invoice-deadline-projection.sql` e `master-scadenze-saldi-operativi-contracts.sql` ora passano nel laboratorio completo, con soli dati inventati e rollback. Verificati anche rifiuto di helper alterato, rifiuto di policy ampliata e doppia applicazione. Le due chiamate P0001 escluse dai precedenti benchmark non vanno considerate funzionalità già verificate: questo intervento completa quel controllo.

SQL SHA-256 `0f0465d0d2b4c6f1c937b3d292cb444cc2d8b30ba0b838180204fd0f7225fc43`; corpo del contratto in produzione MD5 `336b25fc0751386e47126d7a046166b5`. Il rollback delle policy fatture richiede anche il ripristino coordinato di questo contratto.

## Contattabilità Contatti

La pagina avviava cinque conteggi esatti in parallelo sulle stesse righe. La migrazione 20290901430000 introduce `marketing_contatti_contattabilita`, una sola scansione SECURITY INVOKER con le RLS esistenti, azienda richiesta, filtro assegnatario facoltativo e esclusione degli eliminati. Il frontend usa la stessa chiave di cache e invalidazione, con una sola chiamata.

15 confronti SQL su dati inventati verificano gli stessi numeri, inclusi NULL, stringhe vuote/spazi, esclusioni, revoche sulla stessa connessione preparata, account bloccati, altre aziende e solo assegnati. Accesso anonimo negato. Doppia applicazione e doppio rollback collaudati. Nel caso amministratore il lavoro SQL dei cinque aggregati passa da circa 205 a 49 ms su 1.000 contatti; non è una misura del tempo browser in parallelo.

49 test UI/cache passano, compreso il cambio di perimetro dei contatori dopo una modifica dei permessi. Lint dei file interessati: stessi due errori e 19 avvisi già presenti in MarketingContacts, zero nuovi; nessun errore nel test aggiornato. SQL SHA-256 `c402f9651700d3ae25945cc55267db34b6b930b7eae58935c74353d5aadf06a7`.

## Blocco del rilascio frontend

La CI segnalava un errore `preserve-manual-memoization` in ContabilitaGenerale, già presente prima degli interventi. La nota sullo storico ora viene calcolata direttamente, senza una memoizzazione non preservabile dal compilatore React. Lint del componente passa; 27 test esistenti di Contabilità passano. Il controllo TypeScript completo e la nuova CI sono seguiti separatamente prima di dichiarare concluso il rilascio.
