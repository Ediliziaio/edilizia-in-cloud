# Gare: job AI concorrenti e recupero, 28 novembre 2026

Collaudo soltanto nel laboratorio locale Demo Azienda 2. Nessun push, deploy,
acquisto, firma o presentazione. Commesse escluse dalle modifiche.

## Difetti riprodotti prima della correzione

Tre scenari HTTP hanno fallito sul codice iniziale:

1. Avviare il secondo worker trasformava un job ancora vivo da `running` a
   `interrupted`. Il primo processo poteva poi sovrascriverlo con `done`.
2. Cancellare dal secondo worker restituiva successo senza fermare il job del
   primo processo: il lavoro terminava normalmente.
3. Due sessioni che accodavano simultaneamente la stessa richiesta ricevevano
   rispettivamente 200 e 400, per la collisione su `gare_ai_one_active`.

Le prove del coordinatore e della UI hanno inoltre riprodotto il reset globale
della preparazione, l'assenza del recupero per una lease scaduta e la mancanza
di un identificativo stabile dopo una risposta persa.

## Soluzione

Il database gestisce accodamento, identificativi delle richieste, annullamento
e un'autorizzazione di esecuzione temporanea: lease di 30 secondi, rinnovata ogni
due secondi. Ogni scrittura verifica ancora il proprietario, il token della
lease e lo stato corrente. Un processo scaduto non può pubblicare risultati.
Bozza e completamento del job vengono salvati nella stessa transazione.

Avviare un worker non modifica più globalmente i job degli altri. Una sessione
autenticata riaggancia i lavori in coda del proprio autore. Per un'elaborazione
già iniziata e poi interrotta è richiesta l'azione **Riprova**; l'analisi recupera
i segmenti salvati quando fonti e perimetro corrispondono. Il segmento in corso
al momento dell'arresto può essere ricalcolato.

Le analisi registrano anche l'impronta delle pagine effettivamente consumate.
Se una lettura viene completata o corretta dopo un'interruzione, la preparazione
ricalcola il gruppo di documenti cambiato e ricontrolla tutti i gruppi prima di
concludere la fase. I risultati storici privi di questa impronta richiedono un
nuovo riscontro, senza presentare come aggiornate proposte basate sul vecchio testo.

La preparazione coordinata conserva i passaggi e i sottoinsiemi già salvati.
**Riprendi dai passaggi salvati** riacquisisce una preparazione abbandonata; una
cancellazione annulla anche i suoi job figli. Le letture del fascicolo aziendale
si recuperano per singolo file, senza reset globali. I token di sessione restano
in memoria e non vengono memorizzati nel database.

Migrazioni additive applicate solamente al PostgreSQL locale:

- `20290609100004_gare_ai_job_leases.sql`
- `20290609100005_gare_preparation_lease.sql`

Le nuove RPC sono riservate a `service_role`; il worker verifica sessione e
ruolo prima di usarle, e le RPC ricontrollano il ruolo corrente. Nessun nuovo
accesso diretto client alle tabelle private.

## Metodo e riproduzione

L'harness usa processi Node distinti, tre sessioni Auth (due dello stesso autore
e una di un secondo editor), PostgreSQL, PostgREST e Storage reali del
laboratorio. Un proxy su loopback interrompe richieste prima del commit oppure
distrugge la connessione dopo una risposta riuscita del database. I riavvii
usano SIGKILL/SIGTERM; il ritorno di un vecchio worker usa SIGSTOP/SIGCONT.

L'inferenza è un servizio HTTP NDJSON controllato e locale, con risposte
sintetiche valide. Questo verifica coordinamento e recupero, **non** la qualità
del modello. L'Ollama ordinario e i crediti OpenRouter non vengono usati da
queste prove. Per simulare una scadenza si modifica esclusivamente la lease
della fixture QA; non si abbassano i timeout del servizio normale.

```sh
GARE_REAL_AI_CONCURRENCY=1 \
GARE_AI_PREPARATION_TESTS=1 \
GARE_TRIAL_RUNTIME=/Users/agenteai/.local/share/edilizia-in-cloud/gare-local \
GARE_PYTHON=/Users/agenteai/.local/share/edilizia-in-cloud/gare-local/python/bin/python \
node dev/gare-local/ai-concurrency/run.mjs verify
```

Occorrono le migrazioni locali 01–05 e la cache PostgREST aggiornata. L'harness
rifiuta endpoint remoti e aziende diverse dal laboratorio. Crea nuove gare
sintetiche, poi le conserva ritirate/non pertinenti nell'archivio. Non elimina
gli originali o lo storico.

## Coordinamento

Applicato il metodo del documento di coordinamento fornito dall'utente.

| Incarico | Modello effettivo | Responsabilità |
| --- | --- | --- |
| AI-ENGINE | GPT-6.2 Sol, high | Job, coda durevole, lease, pubblicazione atomica, shutdown e SQL 04 |
| AI-PREP | GPT-6.2 Sol, high | Preparazione, recupero, stato UI, estrazione aziendale e SQL 05 |
| AI-REVIEW | GPT-6.2 Astra, high | Revisione indipendente, riproduzione dei difetti e verifica delle correzioni |
| Coordinatore | Modello principale della chat | RED HTTP, collaudo reale, integrazione locale e protezione di Castelcovati |

Le preferenze Claude indicate nel documento non sono disponibili nell'ambiente.
Token e costo degli agenti non sono esposti e non vengono stimati.

## Risultati e limiti

Incarico chiuso per il perimetro locale, con revisione indipendente favorevole.
Tutti gli incarichi AI-ENGINE, AI-PREP, integrazione e AI-REVIEW sono chiusi.

- **24/24 scenari HTTP** superati, con exit code 0. Accodamento simultaneo,
  cancellazione remota, permessi dei due attori, capacità condivisa dei filtri,
  replay dopo perdita della risposta, SIGKILL/SIGTERM e ritorno di vecchi processi.
  Confermati una sola bozza, checkpoint conservati, nuova analisi dopo scadenza,
  un solo gruppo ricalcolato dopo ampliamento della lettura e cache aziendale
  invariata dopo la scrittura rifiutata del processo scaduto.
- **445 test automatici** superati: 252 frontend su 48 file e 193 backend,
  senza skip, incluse prove Word, DGUE e OCR. Passati anche i quattro script SQL
  `test-gare-ai-jobs`, `test-gare-pilot`, `test-gare-template-publication` e
  `test-gare-handoff` in PGlite.
- Le nove RPC nuove risultano eseguibili dal solo servizio anche nel vero
  PostgreSQL del laboratorio. ESLint: zero errori e 14 avvisi preesistenti;
  `git diff --check` superato.
- Castelcovati invariata nel confronto dei record protetti prima/dopo. Nel
  localhost ricaricato: quattro documenti correnti, **4/4 consegne attuali**,
  DGUE revisione 5, nessuna elaborazione QA rimasta attiva. Hash del file
  principale Commesse invariato.

Worker ordinario riavviato su `127.0.0.1:9091`, modello locale disponibile;
gestionale verificato su `127.0.0.1:5173`. La pagina di revisione è rimasta aperta.
Il rapporto dettagliato del revisore è [AI-REVIEW-2026-11-28.md](AI-REVIEW-2026-11-28.md).

Evidenza finale: `verify-0a1c9c9e.json`, `backend-reviewed.log`,
`frontend-reviewed.log`, `privileges-final.log`, `localhost-final.json` e
`independent-review.md`, conservati privatamente in
`/Users/agenteai/.local/share/edilizia-in-cloud/gare-local/audits/2026-11-28-ai-concurrency/`.
Zero chiamate a provider a pagamento nel collaudo, zero crediti OpenRouter usati.

La revisione indipendente ha riprodotto ulteriori casi: rielaborazione di un job
completato, nuova analisi dopo scadenza con perimetro cambiato, cache aziendale
scritta da un processo scaduto, riuso del figlio completato da parte di un altro
amministratore e letture ampliate tra fine del figlio e checkpoint del genitore.
Sono stati aggiunti controlli specifici. La UI considera anche il trascorrere
del tempo quando i dati ricevuti dal polling restano identici.

Queste prove non costituiscono un benchmark di carico prolungato o un failover
fra macchine. Il limite condiviso copre i job AI e i filtri; non è una promessa
di serializzazione di ogni chiamata sincrona del servizio documentale. Non
attestano ammissibilità della gara o accettazione del DGUE da parte di Sintel.
Le tredici verifiche reali ancora aperte su Castelcovati restano aperte.
