# Piano di completamento e rilascio del ciclo materiali

## Stato verificato

- Base locale `4c387af09`, allineata a `origin/main` alla verifica del 1 dicembre 2026. Lavoro ancora non pubblicato.
- Sequenza di 21 proposte provata due volte con rollback su uno schema locale parziale: ricezione, fattura e DDT sintetici superati; impronte delle dieci tabelle monitorate invariate dopo rollback. Log: `/private/tmp/eic-sequenza-rilascio-20261201.log`.
- In produzione esistono le funzioni di valorizzazione DDT e la preview v4; non esiste la nuova RPC `warehouse_receive_oda_autonoma`.
- Confronto delle definizioni: `insert_goods_receipt_atomic`, `warehouse_register_carico_v2` e la preview v4 corrispondono tra la copia locale di partenza e produzione; `ddt_conferma_consegna`, `oda_registra_arrivo`, `receive_from_oda_via_scans` e `warehouse_receipt_totals_v4` differiscono. I confronti sono sulle impronte delle definizioni, non dimostrano l'equivalenza dello schema o dei permessi.
- Le quattro funzioni divergenti e le due funzioni di valorizzazione effettive sono state copiate in un ulteriore database locale `eic_materiali_baseline_prod_test`. La sequenza completa è stata applicata due volte in transazione e annullata: firme e marcatori controllati, flusso sintetico ricezione–fattura–DDT superato, impronte delle dieci tabelle monitorate invariate dopo rollback. Log: `/private/tmp/eic-sequenza-baseline-prod.log`. Questa prova copre le sei definizioni copiate, non dimostra che tutte le altre funzioni, tabelle, policy e trigger del clone corrispondano alla produzione.
- Preview produttiva Demo Azienda 2: 15 saldi storici da preservare; 33 righe ricevute senza lavorazione escluse dai totali produttivi, da includere nella revisione. Le simulazioni sintetiche sul clone aggiornato le includono, ma non autorizzano la modifica dei dati produttivi.

## Passaggi da completare

1. Confrontare in dettaglio le quattro definizioni divergenti, dipendenze, trigger, permessi, firme e cronologia delle migrazioni effettive. Non sostituire funzioni produttive senza aver conservato le modifiche esistenti.
2. Riprodurre su database isolato uno schema completo corrispondente alla produzione, senza esportare credenziali o dati non necessari. Integrare le 21 proposte in una migrazione versionata, con controlli espliciti sulle versioni supportate e rollback previsto.
3. Eseguire migrazione due volte, prove di autorizzazione e isolamento aziendale, concorrenza e vecchi percorsi di scrittura; verificare ricezione senza DDT, DDT successivo, resi, fatture e costi senza duplicati.
4. Generare la preview dei saldi su copia aggiornata; verificare 15 saldi e 33 righe senza lavorazione con un piano ripetibile, senza carichi aggiuntivi o alterazioni di costi. Prevedere backup e ripristino verificato.
5. Provare nell'app con sessione autorizzata su ambiente isolato completo, inclusi salvataggio, riapertura, mobile, errori, RLS e integrazioni reali di test; rieseguire build, lint, typecheck e test sulla versione finale.
6. Riallineare nuovamente `main`, eseguire controlli finali e soltanto allora applicare le migrazioni autorizzate, pubblicare e verificare il deployment attivo.

Il completamento del presente piano non è attestato dal solo superamento delle prove sintetiche. Non sono state eseguite scritture su produzione.
