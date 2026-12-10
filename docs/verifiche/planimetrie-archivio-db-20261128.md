# Archivio planimetrie: collaudo PostgreSQL locale

## Esito

Il comando `node --test scripts/planimetrie/archivio-db.test.mjs` ha superato 10 test su PostgreSQL 17.12 locale. Il cluster temporaneo ascolta solo su socket Unix, viene arrestato e rimosso alla fine. Nessun dato aziendale è usato o modificato.

Il test applica le migrazioni originali di archivio, cliente diretto, azienda scelta e storage. Le funzioni di autorizzazione sono estratte dalle migrazioni del prodotto: ruolo, blocco, sola lettura, azienda della scheda e accessi multipli. Le relazioni degli altri moduli sono fixture minime; le loro policy e l'autenticazione HTTP non sono coperte da questa prova.

Verifiche effettuate:

- Creazione e riapertura con documento, quantità, commessa e preventivo persistiti.
- Due processi PostgreSQL concorrenti: il secondo attende il lock e rifiuta il numero di versione superato. Rimane una sola nuova versione.
- Rollback dell'intera creazione per documento non valido o commessa/preventivo di altra azienda.
- Cliente diretto salvato nella stessa transazione, cliente di altra azienda respinto.
- Ripristino della RPC mancante e doppia applicazione della migrazione: policy identiche, funzione invoker, anon escluso.
- Isolamento tra aziende, header non autorizzato e impossibilità di spostare la pianta in un'altra azienda.
- Sola lettura, utente bloccato e cliente esterno.
- Accesso multi-azienda, header per scheda e revoca immediata.
- Versioni immutabili, coerenza aziendale di file e misure, nessuna esecuzione RPC anonima.

La regressione del client `archivio.ts` e della scheda archivio ha superato 13 test in 2 file. Il client ora può passare `collegamenti.customerId` alla RPC atomica `planimetria_crea_cliente`, mantenendo la RPC precedente per i chiamanti senza cliente.

## Controllo remoto in sola lettura

Progetto ufficiale `rsbrguhkodgnqfomrevo`, rilevato `ACTIVE_HEALTHY`. RLS attiva su `planimetrie`, `planimetrie_versioni`, `planimetrie_file`. Le RPC `planimetria_crea` e `planimetria_salva_versione` sono `SECURITY INVOKER` e non eseguibili da `anon`.

Il trigger `planimetrie_cliente_stessa_azienda` e la sua funzione sono presenti e controllano azienda del profilo e ruolo `customer`: il ripristino della RPC riutilizza questa protezione già attiva.

**Deriva da risolvere prima del rilascio:** la colonna `customer_id` e la registrazione della migrazione `20290201100000` esistono, ma manca la RPC `planimetria_crea_cliente`. È pronta la migrazione `20261128222329_planimetria_crea_cliente_atomica_ripristino.sql`, creata con Supabase CLI, che ripristina soltanto quella funzione con gli stessi grant/revoke della migrazione originale. Non cambia dati o policy. Il collaudo parte dalla funzione rimossa, applica due volte il ripristino e riesegue creazione, associazione cliente e rifiuti cross-tenant. Non è stata eseguita alcuna DDL remota durante questa verifica. La migrazione va applicata prima di attivare la creazione con cliente diretto.

## Integrazione e pubblicazione

All'ispezione il worktree è sul commit `d690dfed4`, ramo `codex/planimetrie-collaudo-20261128`; `main` locale è `e0193305c`, con divergenza 149/22 commit. Il dirty va preservato e integrato in un checkout isolato dell'ultimo main. Le cinque sovrapposizioni nei componenti delle planimetrie riguardano i messaggi di errore: `EsportaPiantaDialog`, `PreventivoDaPiantaDialog`, `PrimaEDopo`, `UnitaEdificio`, `VerifichePianta`.

Il README e i documenti di rilascio descrivono il frontend su Cloudflare Pages, con attivazione dal push a main. Il job `frontend-build` di `.github/workflows/ci.yml` costruisce e conserva l'artefatto `frontend-<SHA>`: quel job verde da solo non prova la pubblicazione. Occorre controllare il risultato Cloudflare Pages relativo allo stesso SHA, aprire l'URL immutabile del deploy e confrontarlo con l'app ufficiale, quindi collaudare i flussi autenticati.

La stessa CI pubblica le Edge Function modificate su main. Il workflow separato `.github/workflows/planimetria-motore.yml` pubblica Worker e container Cloudflare se cambiano i percorsi del motore e dei renderer; richiede i segreti già previsti dal workflow. Nessun fetch, merge, commit, push o deploy è stato eseguito da questo incarico.


Aggiornamento coordinatore: ripristino applicato al progetto ufficiale tramite MCP Supabase e registrato nella versione 20261128222329. Il file locale è allineato al numero effettivo del registro. Verifica successiva: SECURITY INVOKER, search_path vuoto, EXECUTE negato ad anon e concesso ad authenticated; nessun avviso advisor relativo alla RPC. Nessun record aziendale modificato.
