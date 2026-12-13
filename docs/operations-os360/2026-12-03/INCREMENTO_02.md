# Incremento 02 — fine giornata e caricamento offline

Modifiche esclusivamente locali, senza push, deploy, DDL/DML remoto, invii, dati clienti di prova o nuove automazioni attivate. Nuove automazioni/bot futuri solo Meta / Business API. Baseline e branch del piano invariati.

## Risultato verificato

Fine giornata presenta materiali distinti per commessa e dichiarazioni del responsabile per azienda effettiva/utente/giorno/commessa. Non risposto conta fra i passi da fare. Si distinguono soltanto i due stati realmente rappresentati (non risposto/nessuna necessità dichiarata), senza equipararli a richiesta inviata, stock o consegna. Link al percorso richieste nativo e accesso alla timbratura sempre disponibile.

La verifica usa dati autorizzati dell’azienda selezionata: errore, copertura parziale, prima lettura offline sospesa e timbrature ignote non diventano zero o completamento. Sono stati corretti tre casi inizialmente rossi durante [revisione indipendente](incremento-02/review.md). Solo le schede verificate compaiono nel riepilogo. La dichiarazione è locale al telefono, esplicitamente indicata; il vecchio flag globale resta conservato senza attribuzione automatica. [Rapporto implementazione](incremento-02/implementation-fine-giornata.md).

Attività usa isPending per la prima lettura anche se sospesa offline: nessun elenco dichiarato vuoto e CSV non disponibile prima del dataset autorizzato. Esportazione disponibile nell’elenco completo caricato; query team ancora evitata nella sola giornata personale. Test aggiunti a unifiedTasksLocal.

## Verifiche

- B14:26test/3file PASS; revisione indipendente finale con CSV:33test/4file PASS. Sono sottoinsiemi dei controlli comuni, non vanno sommati.
- Controllo comune sulla versione congelata:42file / **1.337test PASS**, exit0. Runner riproducibile `NODE_OPTIONS=--max-old-space-size=3072 node scripts/operations-os360/verify-application.mjs`; elenco application-tests.json, cinque entrypoint UI e dipendenze reali in typecheck-ui.json.
- TypeScript dei cinque entrypoint e dipendenze: PASS, nessuna baseline aggiornata, nessun DB/auth shim. Non è compilazione di tutti i file del repository.
- Lint dei file interessati e diffcheck: senza errori nei controlli riportati; warninglegacy restano nel log.
- **Build completa finale PASS**, exit0,199,34s: controlli warehouse, immagini, renderer preventivi, bundle completo, browser/prerender, verifica249pagine pubbliche (0errori,2warningSEO) e routegenerate. Impronte dei sorgenti applicativi invariate tra controlli e consegna: [validation.json](incremento-02/validation.json), [runtime-source-hashes.json](incremento-02/runtime-source-hashes.json). Non è un rilascio o certificazione del piano intero.

## Limiti aperti e prossimo ordine

B14 non è completo: nessuna sincronizzazione server tra dispositivi, nessun ID squadra inventato, ricevuta server o riconciliazione acquisti/consegne. La RPC Campo giornata non espone tenant per ogni scheda; il preflight minimale orders sotto RLS può essere negato a un ruolo Campo pur autorizzato alla RPC. In quel caso si mostra verifica indisponibile, senza allargare privilegi o bloccare l’uscita. Occorre prova nativa con ruoli effettivi e contratto tenant-scoped prima di chiudere il work package.

Ancora aperti: matrice autorizzativa e replay nativo completi, contratto/policy aziendale a sei modalità, multi-conferma durevole Meta, receipt/idempotenza server voce, paginazione/aggregati task sul server, integrazioni di dominio/prontezza e scenari integrati S01–S14. Nessuna dichiarazione di intero OS completato o pronto al rilascio. Il SQL fiscale resta candidato locale fuori dalle migrazioni automatiche.


## Risorse e ripristino ambiente

Le riserve originali di build sono rimaste attive. I tentativi interrotti per spazio sono conservati nei log; non sono trattati come successi. Il picco dell’ultima build è stato reso possibile anche archiviando temporaneamente le dipendenze duplicate del gateway inattivo, senza toccare sorgenti/dati/sessioni: **28.475file/link ripristinati e verificati identici per contenuto, modalità e destinazione link**, archivio temporaneo rimosso dopo verifica. Le dipendenze congelate usate dalla app non sono state rimosse. Cache e download rigenerabili inattivi ripuliti con manifest, nessun profilo browser o file cliente cancellato.

Runner e configurazione riproducibili: scripts/operations-os360/verify-application.mjs, application-tests.json e typecheck-ui.json. Prove native separate in test-documento-trash-native.mjs. Nessun aggiornamento dello storico SQL o delle soglie CI.


## Verifica browser finale

Nel laboratorio locale senza backend (port8084, API/hook sostituiti con dati sintetici) sono stati osservati i componenti effettivi: materiale inizialmente non risposto mantiene1passo; dichiarazione esplicita porta ai controlli completati; “Rivedi risposta” riapre il passo. Nessuna richiesta HTTP di business eseguita dal laboratorio. Sulla viewport390px, clientWidth e scrollWidth entrambi390: nessuno scorrimento orizzontale. La viewport è stata ripristinata. Questo non è prova di sincronizzazione o RLS.


## Preflight del backend integrale ancora aperto

Docker CLI presente, ma `docker info` non raggiunge il daemon locale: socket /var/run/docker.sock assente. Supabase CLI locale2.90.0 presente, non aggiornata durante il lavoro. Il PostgreSQL sintetico isolato sulla6547 è funzionante per i19casi nativi; non è lo stack Supabase completo. Perciò il replay integrale e gli E2E API→RLS→storage/auth rimangono non eseguiti. La configurazione frontend8080 preesistente continua a puntare al cloud e non è stata usata per prove di scrittura. Nessun ambiente cloud è stato modificato per aggirare questa mancanza.

ESLint finale:13file applicativi/shared interessati,0errori e25warning di codice preesistente; gitdiffcheckPASS. Nessuna baseline o soglia di controllo aumentata.
