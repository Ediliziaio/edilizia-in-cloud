# Importatore computo, chiusura popup e cron contabile

## Problemi e correzioni

- Il piano acquisti cercava una riga anche con selezione nulla. Una riga con `chiave_materiale = null` apriva il dialogo senza azione dell'utente e lo riapriva alla chiusura. I due editor vengono ora montati solo dopo una selezione esplicita non vuota.
- La policy restrittiva dei computi usava l'insieme completo delle commesse visibili. Il nuovo `EXISTS` correla la ricerca alla PK della commessa del computo. Restano la stessa vista, ruolo, natura restrittiva, condizioni sui documenti senza commessa e tutte le altre policy; nessun aumento dei timeout.
- Il cron contabile nativo entra con identità di sessione `postgres`, ruolo SQL `none` e nessun utente Auth, mentre il controllo ammetteva solo il ruolo SQL del servizio API. È ammesso anche quel percorso di database, richiedendo congiuntamente sessione `postgres`, ruolo `none`, utente Auth assente e claim di servizio già impostato dal wrapper esistente. Un JWT di un utente ordinario non può impostare l'identità di sessione PostgreSQL. Restano i controlli aziendali per gli utenti. La migrazione verifica l'impronta del corpo precedente prima di sostituirlo e non cambia ACL o proprietario.
- Il lettore estratti conto inviava i PDF in una parte `image_url`, rifiutata dal provider. Ora usa una parte `file` per i PDF, conservando `image_url` per le immagini. Non cambia modello OCR. La versione della rappresentazione PDF entra nella chiave di idempotenza, per distinguere il nuovo input dalle richieste precedenti fallite. I quattro test del vero handler mockano il provider e verificano payload, MIME e isolamento delle chiavi per file/conto/azienda/utente.

## Verifiche

31 test mirati passati, con dati sintetici e PostgreSQL PGlite: salvataggio atomico di 72 voci e misure, replay senza duplicati, rollback, conflitti, isolamento, policy applicata due volte, dinieghi di lettura/scrittura, X/Annulla/Escape, selezione nulla e aggiornamento del componente dopo chiusura. La fixture cron riproduce il diniego precedente e verifica identità native, servizio API, utente autorizzato, utente non autorizzato e claim di servizio insufficiente. La versione inattesa della routine viene respinta.

La build frontend è passata con Node 24 e limite heap di 8 GiB. Il controllo completo TypeScript usa il comando CI `scripts/typecheck-ratchet.mjs`, con limite heap di 14 GiB e senza incremental. Gli avvii diretti fino a 12 GiB sono terminati per memoria insufficiente, senza produrre un risultato sui tipi. Consultare gli esiti definitivi del controllo completo e della CI prima di considerare concluso il rilascio.

Un campione in produzione, esclusivamente in lettura su un fascicolo esistente, mostra circa 1.011 ms per la lettura del computo con la policy precedente; il sottopiano percorre 1.446 commesse. La ricerca diretta della stessa commessa attraverso la stessa vista richiede circa 22 ms. Non è un benchmark dell'intero importatore né una garanzia per qualunque volume.

Non sono stati creati documenti di prova, movimenti, pagamenti o registrazioni contabili nelle aziende durante questi test. La correzione del cron, quando rilasciata, permette al processo aziendale già attivo di riprendere la generazione ordinaria delle scritture: questi sono effetti operativi del rilascio, non dati di collaudo.

## Rilascio e ripristino

Le due migrazioni cambiano solo policy/funzione; nessun DML di migrazione sui dati aziendali. Rilasciare con i controlli CI del repository, senza anteprime Cloudflare. Per ripristinare il controllo del computo, ripristinare `order_id IS NULL OR order_id IN (SELECT o.id FROM public.orders_visibili o)` in USING e WITH CHECK. Per il cron, ripristinare la routine precedente solo dopo verifica dell'impronta corrente e conservando proprietario e ACL. Non eliminare le scritture legittime eventualmente generate dal processo ordinario: eventuali rettifiche seguono il flusso contabile.
