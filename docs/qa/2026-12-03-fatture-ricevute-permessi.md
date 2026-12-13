# Fatture ricevute: ripristino del collegamento alle commesse

## Problema e causa

«A quale commessa va?» rifiutava il salvataggio con 42501 anche per utenti già autorizzati alla gestione acquisti. La RPC `fattura_collega_commesse` riceve l'ID di una fattura ricevuta. Il resolver commerciale riconosceva ordini, preventivi e altre entità, ma non `fatture_ricevute`: considerava quindi il target indeterminato e valutava anche aziende estranee configurate. Il conseguente ramo RLS raggiungeva la contabilizzazione interna senza i privilegi previsti dal percorso nativo.

La regressione riguarda il routing delle RPC introdotto con i controlli commerciali; non richiede correzioni alle anagrafiche o ai permessi delle operatrici. Il nuovo resolver usa l'azienda del documento effettivo, conservando il fallback prudenziale per i target realmente sconosciuti.

## Modifica

La migrazione `20290808110000_risoluzione_azienda_fatture_ricevute.sql` aggiunge una sola sorgente al resolver condiviso: `UNION SELECT company_id FROM public.fatture_ricevute WHERE id=ANY(p_entities)`. Non modifica wrapper, autorizzazioni native, colonne finanziarie, RLS o profili.

Il corpo precedente deve avere MD5 `66f0f5f055c28de9df1e355b54532203`; quello risultante deve avere MD5 `26f6f70d32b5a80c7b2599278a21722d`. La migrazione conserva e verifica firma, defaults, owner, ACL, search_path, modalità di esecuzione e altri metadati. Una sorgente diversa fallisce con 55000; la riesecuzione della correzione è un no-op.

## Verifiche

- 677 test commerciali passati su PostgreSQL 17 isolato, uno saltato; 75 file, fixture sintetiche. Nessun accesso alla produzione da questi test.
- 38 test sulle schermate di collegamento e sui controlli preesistenti passati.
- La migrazione reale è stata eseguita due volte su PGlite: 14 assertion su riproduzione, routing, metadati e idempotenza passate. Una fattura altrui non diventa autorizzata passando un'azienda propria come argomento.
- 11 test dedicati passati: errore originale, contabilizzazione annidata, caso sintetico da 55 euro, Gestione acquisti senza lettura delle colonne finanziarie, ripetizione senza duplicati, utenti senza diritti/sola lettura, azienda configurata, azienda estranea, target ignoto e deriva del corpo della funzione.
- Prove live esclusivamente di lettura sui tre profili acquisti interessati: diritto nativo di registrazione presente e fattura instradata correttamente dopo la correzione.
- Fingerprint delle autorizzazioni aziendali identico prima/dopo; ACL e proprietà del resolver invariati. Nessun salvataggio di prova su documenti reali, nessuna modifica a costi, movimenti, utenti o ruoli.

Il test dedicato `commercialFattureRicevuteRouting.test.ts` usa identità e tabelle sintetiche, il resolver canonico, i corpi nativi di collegamento e uno snapshot della contabilizzazione. Le dipendenze esterne al caso sono controllate: non sostituisce il replay completo delle migrazioni né una conferma operativa dell'utente sul suo documento.

## Rilascio e ripristino

La definizione corretta è stata verificata online il 3 dicembre 2026 alle 09:37:40, ora italiana. Il servizio di migrazione genera il proprio timestamp: il solo record di questa migrazione è stato riallineato alla versione canonica del repository, senza rieseguire la modifica. Il contenuto registrato ha MD5 `b85fd50161209c381327e9f282a29754`, identico al file.

Per un eventuale ripristino usare una nuova migrazione compensativa: verificare prima il corpo corretto, rimuovere soltanto l'UNION aggiunta e verificare il precedente MD5 e gli stessi metadati. Non cancellare la migrazione già applicata e non ripristinare in blocco permessi, dati o schema. Il ripristino reintrodurrebbe il difetto descritto.

Questa correzione non interviene sulla cancellazione degli account Auth o sulle ottimizzazioni delle letture commerciali gestite da altre sessioni. I risultati del collaudo completo del salvataggio e della CI sono conservati negli artefatti del rilascio.

## Estensione al pagamento dei costi

Una seconda segnalazione sul pagamento ha evidenziato lo stesso difetto per gli ID `company_costs`: `dettaglio_pagamento_costo` sceglieva il clone RLS e falliva sulla lettura di `bank_reconciliations`. Il permesso nativo dell'operatrice risultava già presente. La correzione precedente riconosceva le fatture; da sola non copriva questo secondo identificativo.

La migrazione `20290808130000_risoluzione_azienda_costi_pagamenti.sql` aggiunge esclusivamente la sorgente `company_costs` allo stesso resolver. Il corpo passa da MD5 `26f6f70d32b5a80c7b2599278a21722d` a `3eb269a98a8f9947e07dd474502504b1`, con gli stessi controlli di deriva, idempotenza e invarianti dei metadati. I permessi nativi di registrazione/storno e gli accessi alle tabelle bancarie non cambiano.

Applicata online il 3 dicembre alle 09:58:33, ora italiana; record normalizzato alla versione canonica 20290808130000. Il contenuto registrato ha MD5 `44b5fbd09b294ac46ae22a4f5a251ba5`, identico al file. La richiesta reale di dettaglio è stata eseguita in sola lettura con tutti e tre i profili acquisti interessati: restituisce correttamente i flag di registrazione e storno, entrambi true. Nessuna registrazione o revoca di pagamento è stata eseguita sui dati aziendali. Il fingerprint delle autorizzazioni aziendali resta identico.

Verifiche aggiuntive: 60 test preesistenti di permessi, registrazione e dialogo del pagamento passati; 14 assertion sulla migrazione effettiva dei costi passate. Il nuovo test `commercialCostPaymentsRouting.test.ts` riproduce il diniego bancario prima della migrazione e verifica il dettaglio corretto dopo, il rientro da un definer, gli utenti esclusi, i confini aziendali e l'assenza di concessioni bancarie. La registrazione/storno completa resta coperta dai test nativi dei pagamenti; il nuovo caso del dispatcher è una prova separata con schema e identità sintetiche.

Un eventuale ripristino deve partire dal corpo corrente `3eb269a98a8f9947e07dd474502504b1`: rimuovere soltanto l'UNION `company_costs` con una nuova migrazione compensativa e verificare il ritorno al corpo `26f6f70d32b5a80c7b2599278a21722d`. Non modificare la cronologia già applicata o i permessi degli utenti.
