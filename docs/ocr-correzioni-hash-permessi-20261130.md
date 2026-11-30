# OCR — hash completi e rispetto della sola lettura

Intervento preparato nel worktree il 30/11/2026, dopo l'audit dei bundle live.
Questo documento descrive codice e SQL pronti per il rilascio del coordinatore;
non attesta che l'agente abbia applicato migrazioni o pubblicato funzioni.

## Identità completa di rapportini e scontrini

`ai-rapportini-da-documento` considerava soltanto i primi 4.000 caratteri dei
file base64 e del testo; `campo-scontrino-leggi` soltanto i primi 6.000 caratteri
della foto e la sua lunghezza. Due documenti della stessa lunghezza con una
coda diversa potevano quindi condividere l'identità di lettura/addebito.

Le impronte ora usano SHA-256 dell'intero contenuto base64 effettivamente
inoltrato, attraverso il helper crittografico già esistente. Per i rapportini,
si calcola un digest per file e si compone l'identità con MIME/nome dei file,
ordine e testo completo accettato (il limite esistente di 60.000 caratteri non
cambia). La foto dello scontrino comprende anche il MIME effettivamente inviato.
Il contenuto originale non viene sostituito né scritto nei log. Restano separati
azienda, utente e, per i rapportini, commessa. L'azienda dello scontrino continua
a provenire dal profilo, non dal body.

La chiave forte non viene presentata come garanzia autonoma di deduplicazione
del provider: usa il sistema di cache/ledger esistente. La scelta dei modelli
è gestita separatamente dal coordinatore e dall'agente architettura; i test
ammettono la relativa versione nella chiave finale.

Sette prove eseguono i veri handler con DB e router simulati: code differenti
a parità di prefisso/lunghezza, testo oltre 4.000 caratteri, retry identico,
separazione dei contesti, MIME/nome/ordine e integrità del contenuto inoltrato.
Nessuna chiamata a pagamento o registrazione è necessaria per queste prove.

## Policy di sola lettura dell'audit

La nuova migrazione
`20290724101000_document_analysis_sola_lettura.sql` aggiunge tre policy
**RESTRICTIVE** per INSERT, UPDATE e DELETE, esclusivamente al ruolo
`authenticated`, basate su `not utente_sola_lettura(company_id)`. UPDATE controlla
sia la riga precedente (`USING`) sia quella risultante (`WITH CHECK`).

Non amplia grant, letture, accessi ad altre aziende o accessi di campo. SELECT e
le restrizioni già presenti su azienda, blocco utente e ruoli d'ufficio restano
in vigore. Il worker che opera con `service_role` mantiene le sue operazioni,
quindi i controlli applicativi prima del worker sono altrettanto necessari.

Il file è stato creato con `supabase migration new` e riordinato su indicazione
del coordinatore dopo l'ultima versione del main (`20290723120000`), evitando
che preceda la creazione della tabella o del helper. È idempotente: rimuove e
ricrea soltanto le tre policy di questo intervento. Nessuna tabella, funzione
definer, dato storico o regola contabile viene modificata.

Sette test PGlite caricano tabella/trigger e helper originali, riproducono il gap
precedente (un UPDATE da utente readonly riusciva), applicano due volte la
migrazione e verificano blocco INSERT/UPDATE/DELETE con lettura conservata,
editor legittimo, isolamento aziendale, ruoli bloccati/solo campo e acquisizione
con token/completamento del worker di servizio.

## Il gateway applicativo prima della spesa

La sola RLS non basta: `ai-document-analyzer` usa il client di servizio per
scrivere l'audit. Nel percorso che avvia o ripete una lettura, prima del claim e
del gate di pagamento, verifica con il **JWT utente** i helper
`utente_sola_lettura`, `utente_bloccato` ed `e_solo_campo`. Il client di servizio
non viene usato per queste verifiche dipendenti da `auth.uid()`.

- Sola lettura: 403 `read_only`, senza creare/riciclare audit, avviare provider o
  controllare una nuova spesa.
- Utente bloccato o esclusivamente di campo: 403 senza avviare il worker.
- Errore o risultato non booleano dei controlli: 503, senza autorizzazione
  implicita e senza chiamata AI.
- Analisi esistente: lettura permessa soltanto se la RLS del JWT utente rende la
  riga visibile. Questo vale anche per la cache trovata tramite hash nel normale
  ingresso, non soltanto per `cached_only_analysis_id`. La lettura non richiede
  il gate di una nuova spesa.

Le condizioni atomiche di claim e salvataggio — azienda, stato, versione e UUID
`_analysis_claim` — restano invariate. Non viene introdotto alcun recupero che
rubi un worker o ripeta una spesa incerta. Sette prove aggiuntive del vero handler
verificano readonly, cache, retry failed, errore permessi, cache negata dalla RLS,
utente bloccato e ruolo di campo.

## Verifiche e rilascio

**163 test passati su sei suite**, comprendendo le nuove prove e le regressioni
su handler, limiti, metadati, percorsi e documenti non fidati. Deno check di
analyzer, rapportini e scontrini passato; lint dei test e `git diff --check`
passati. Le simulazioni non certificano accuratezza dei modelli remoti.

La migrazione è soltanto preparata su disco: l'applicazione e la registrazione
nel registro migrazioni spettano al rilascio autorizzato del coordinatore.
Pubblicare insieme il codice e la protezione SQL evita di attribuire alle sole
policy una protezione che il client di servizio potrebbe altrimenti aggirare.

## Endpoint diretti

La verifica finale ha esteso lo stesso controllo JWT di scrittura anche a
`document-ai-router` e `document-ai-linker`, prima di download, provider e
salvataggio dei suggerimenti. Il client di servizio non concede implicitamente
accesso a utenti readonly, bloccati o esclusivamente di campo. Quattordici prove
aggiuntive sui veri handler verificano i tre divieti, errori/risposte non booleane
dei permessi, JWT assente e conservazione dell'header utente nelle RPC.
