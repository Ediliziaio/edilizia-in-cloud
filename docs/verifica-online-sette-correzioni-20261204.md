# Verifica online delle sette correzioni

Controllo effettuato il **4 dicembre 2026, ore 20:43 Europe/Rome** (19:43 UTC).

**Esito: il sito risponde, ma il pacchetto delle sette correzioni non è stato pubblicato.** Il codice corretto rimane nel ramo `codex/sette-correzioni-documenti-20261204`, commit `bda1af77b`.

La verifica è stata eseguita in sola lettura su repository remoto, JavaScript servito dal sito, catalogo del database Supabase `rsbrguhkodgnqfomrevo` e sorgenti delle funzioni Edge effettivamente installate. Nessun documento aziendale creato, modificato o trasmesso.

## Riscontro per ciascun problema

| # | Problema | Riscontro online |
| --- | --- | --- |
| 1 | Ricerca fatture parziale | **Correzione assente.** Entrambe le funzioni di ricerca conservano `tokens @> terms` e il confronto esatto `p.token = candidate`. Non esiste `search_private.contains_terms`. |
| 2 | Autosalvataggio note | **Correzione assente.** Il modulo pubblico `NoteInterneFattura-BLBlYiUI.js` contiene ancora il pulsante “Salva la nota”; non contiene lo stato dell'autosalvataggio implementato. Anche `origin/main` conserva la vecchia mutazione manuale. |
| 3 | Due rapportini/rendiconti nello stesso giorno | **Correzione assente.** Sono ancora presenti gli indici univoci `rendiconti_giornalieri_un_giorno` e `ux_campo_rapportini_tipo_giorno`. Nel modulo pubblico `CampoRapportino-UnmAmOaR.js` è ancora presente il blocco “Esiste già un rapportino per questa giornata”. Mancano `richiesta_id` e i nuovi overload per il destinatario esplicito. |
| 4 | Permessi dei rendiconti | **Correzione assente.** Non esiste `private.rendiconto_accesso_commerciale`. Il core ristretto `commercial_rls_rpc_1438215` è ancora invoker e richiama la guardia privata non eseguibile da `authenticated`: è la struttura che causava il problema. Non è stato simulato un utente reale per eseguire scritture sul database. |
| 5 | Prezzi dei trasporti | **Correzione assente.** I core online non contengono la nuova risoluzione dei trasporti per nome/unità; mancano le modifiche del pacchetto al salvataggio dei rendiconti. Non sono stati inseriti rendiconti o alterati prezzi reali. |
| 6 | Modifica documenti già creati | **Correzione assente.** Il modulo pubblico `PurchaseOrderDetail-B15wkOV6.js` continua a limitare la modifica agli stati `bozza`, `inviato`, `confermato`, `parziale`, escludendo `ricevuto`. In `origin/main`, la correzione del rapportino è ancora esclusa quando `compatto` è attivo. |
| 7 | Fattura di riferimento nella nota di credito | **Correzione assente.** Mancano colonna `fattura_riferimento`, RPC `cerca_fatture_nota_credito` e trigger `nota_credito_verifica_riferimento`. Le funzioni installate `invia-sdi` e `generate-native-pdf`, compresi i rispettivi generatori XML condivisi, non includono il nuovo riferimento persistente o il validatore. |

## Repository e pipeline

Il `main` remoto al controllo è `26203d9ded557f8b64df6d2118d8d661b6e0b939`. Il commit delle sette correzioni **non è un suo antenato** e le modifiche caratteristiche non sono presenti nei file confrontati.

La [pipeline GitHub Actions del main corrente](https://github.com/Ediliziaio/edilizia-in-cloud/actions/runs/47410189229) risultava ancora in corso, con il job di produzione in compilazione. Questa pipeline riguarda il codice di `main`, che non include il pacchetto delle sette correzioni: un suo eventuale completamento non pubblica automaticamente il ramo locale corretto.

Le funzioni Edge lette erano:

| Funzione | Versione | Ultimo aggiornamento UTC | Nuovo riferimento fattura |
| --- | --- | --- | --- |
| `invia-sdi` | 224 | 2026-12-04 16:53:47 | Assente nel gestore e nel generatore XML distribuito |
| `generate-native-pdf` | 219 | 2026-12-03 21:36:35 | Assente nel generatore XML e nella vista condivisa distribuiti |

## Interfaccia realmente servita

La [pagina di accesso](https://www.ediliziaincloud.com/login/) ha risposto **HTTP 200**. Da essa sono stati letti gli indici pubblici dei moduli e i relativi file JavaScript; non è stata usata la sola versione del repository come prova della pubblicazione.

Gli asset controllati comprendono:

- `assets-cb3/index-sY7R5_a1.js`
- `assets-cb3/companyRoutes-B1217BYS.js`
- `assets-cb3/campoRoutes-Bm1b5JYX.js`
- `assets-cb3/NoteInterneFattura-BLBlYiUI.js`
- `assets-cb3/CampoRapportino-UnmAmOaR.js`
- `assets-cb3/EditorDocumento-D_xBwBzP.js`
- `assets-cb3/PurchaseOrderDetail-B15wkOV6.js`

Copie locali, hash SHA-256 e riscontri sono in `output/sette-correzioni/verifica-online-20261204/`, con `frontend-evidence.json` e `backend-evidence.json`. I sorgenti Edge sono stati letti tramite il connettore Supabase; nelle evidenze sono stati salvati soltanto metadati e presenza delle modifiche, senza dati di fatture o credenziali.

## Ostacolo aggiuntivo da risolvere prima del rilascio

Il prefisso di migrazione `20290802100000`, libero quando era stata preparata la correzione, è ora già registrato online per **`pos_modelli_documento`**, che riguarda un altro modulo. Le migrazioni remote sono inoltre avanzate fino a `20290810110000` al momento del controllo.

**I tre file del pacchetto non devono essere applicati con i vecchi prefissi.** Prima del rilascio occorre riallineare il ramo con il nuovo `main`, assegnare alle tre migrazioni versioni nuove successive a quelle esistenti, aggiornare i test che le caricano e ripetere i controlli pertinenti. Poi vanno pubblicati database, funzioni Edge e frontend nell'ordine indicato nel rapporto di implementazione. Questo controllo non ha eseguito integrazioni, pubblicazioni o migrazioni remote.

## Limiti della verifica

Il sito raggiungibile non dimostra che le sette funzionalità siano corrette: qui l'assenza del rilascio è confermata separatamente da asset, schema e funzioni installate. Non è stato effettuato un collaudo con un account aziendale autenticato, né una verifica generale di sicurezza dell'intera applicazione. I test locali e la compilazione descritti nel rapporto precedente rimangono validi per il commit corretto locale, non attestano l'installazione in produzione.
