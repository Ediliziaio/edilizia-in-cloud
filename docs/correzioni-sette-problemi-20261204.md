# Correzione dei sette problemi documentali — 4 dicembre 2026

> Aggiornamento delle 20:43 Europe/Rome: la verifica diretta ha confermato che queste correzioni non sono online. Nel frattempo un prefisso di migrazione è stato usato da un altro modulo: prima del rilascio occorre riallineare e rinumerare i tre file. Vedere [verifica online](verifica-online-sette-correzioni-20261204.md).

## Consegna e perimetro

Le sette correzioni sono implementate nel ramo `codex/sette-correzioni-documenti-20261204`, commit del codice `bda1af77b`, derivato da `origin/main` al commit `2d7b22cb51f760afb0af15fa2114f741f3345d7e`.

Il lavoro è isolato in `/Users/andriciuc/worktrees/sette-correzioni-documenti-20261204`. Le modifiche già presenti nella cartella principale del progetto non sono state toccate. Il catalogo delle funzioni del database collegato è stato consultato in sola lettura per ricostruire il problema dei permessi.

**Stato del rilascio:** codice e migrazioni preparati e verificati localmente; nessuna migrazione applicata al database remoto, nessuna funzione o interfaccia pubblicata, nessuna fattura trasmessa allo SDI. Le prove con database e browser usano dati sintetici e non equivalgono a un collaudo con un account reale in produzione.

## Situazione iniziale e risultato

| Problema | Causa riscontrata | Correzione e verifica |
| --- | --- | --- |
| 1. Ricerca fatture solo con parole complete | L'indice confrontava token esatti anche per descrizioni, fornitori e numero fattura. | Ricerca per sottostringa letterale nei documenti emessi e ricevuti, comprese le risposte contenenti solo gli ID. `tub` trova `tubo`, `ross` trova `Rossi`, `123` trova `FT-2026-00123`. Frasi tra virgolette e misure/codici tecnici mantengono le regole esatte esistenti. Copertura SQL di filtri, pagine e separazione tra aziende. |
| 2. Note delle fatture da salvare con pulsante | Il componente condiviso richiedeva il comando Salva e bloccava il testo durante l'invio. | Autosalvataggio dopo 500 ms e all'uscita dal campo; richieste serializzate, indicazione dello stato, recupero della bozza, gestione esplicita dei conflitti e Riprova in caso di errore. Verificati modifica, cancellazione, errore di rete e chiusura/riapertura durante l'invio. |
| 3. Impossibile creare due rapportini/rendiconti nello stesso giorno | Controlli dell'interfaccia, indici univoci per data e salvataggio del rendiconto rifiutavano il secondo documento. | Documenti distinti con ID e numero propri, anche per la stessa persona e data; identificativo di richiesta per non duplicare gli invii ritentati. Raccolta e copia dall'editor indicano il documento destinatario, evitando di modificare un altro rendiconto della stessa giornata. Conservato il vincolo separato del foglio ore HR. |
| 4. Errore di permessi nella creazione dei rendiconti | Il percorso invoker richiamava helper privati volutamente non eseguibili dal client. | Riutilizzati i core atomici esistenti con controllo puntuale di azienda, commessa e diritto di modifica. Verificati il salvataggio autorizzato e il rifiuto per altra azienda, assenza del diritto di modifica e sola lettura. Nessuna apertura degli helper dei costi al client. |
| 5. Prezzi assenti nei rendiconti trasporti | Voci senza tariffa collegata non venivano risolte dal catalogo; il payload convertiva inoltre il prezzo mancante in zero. | Risoluzione server per nome esatto e non ambiguo, con unità compatibile, tramite la gerarchia tariffaria esistente. Conservati prezzi manuali e zero esplicito; un prezzo ignoto resta mancante. Prova sul core reale: 2 viaggi × 75 = 150; correzione manuale 3 × 90 = 270; errore di quantità con rollback delle righe. |
| 6. Documenti già creati difficili da modificare | L'elenco compatto non esponeva la correzione del rapportino; gli ordini ricevuti escludevano la modalità modifica; i rendiconti erano colpiti anche dall'errore dei permessi. | Accesso alla correzione anche dal rapportino compatto, modifica dei prezzi negli ordini ricevuti e ripristino delle operazioni dei rendiconti. Le quantità già ricevute seguono la correzione della ricezione; la modifica dei prezzi non riporta indietro lo stato né altera il magazzino. Restano le chiusure definitive e i vincoli dei documenti fiscali trasmessi. |
| 7. Nota di credito con riferimento commessa anziché fattura | Mancava un riferimento persistente e completo alla fattura originaria inserita a mano o importata. | Sezione Fattura di riferimento: ricerca e selezione delle fatture emesse native/importate dello stesso cliente oppure inserimento manuale di numero e data. Estremi persistenti nel database, visibili nel PDF e inseriti nell'XML TD04 in `DatiFattureCollegate/IdDocumento` e `Data`. Validazione nel client, nel database e prima dell'invio. Restano i riferimenti PA/CIG/CUP eventualmente necessari. |

## Verifiche eseguite

| Controllo | Esito | Evidenza locale in `output/sette-correzioni/` |
| --- | --- | --- |
| Test applicativi Vitest | **324 superati, 23 file** | `test-finale.log` |
| Nuove ricerche parziali su PostgreSQL PGlite | **38 controlli superati** | `search.log`, `search-report.json` |
| Regressione SQL del motore di ricerca | **99 controlli superati** | `search-regressione.log`, `search-regression-report.json` |
| Estensioni ricerca, relazioni, RLS e autorizzazioni economiche | **63 controlli superati** | `search-estensioni.log` |
| Ricerca con soli ID e paginazione | **115 controlli superati** | `search-ids.log`, `search-ids-report.json` |
| Core operativi reali, permessi simulati, prezzi e documenti multipli | **18 controlli superati** | `operativi.log`, `operativi-report.json` |
| Trigger reale delle note di credito, RPC e RLS sintetica | **17 controlli superati** | `note-credito-db.log`, `note-credito-db-report.json` |
| Chromium con componenti reali e backend sintetico | **10 scenari superati, nessun errore JavaScript** | `browser-test.log`, `browser-report.json`, `browser-*.png` |
| XML note di credito native, importate e manuali | **3 XML validati con XSD 1.2.3**, oltre allo schema 1.2.2 del repository | `nota-credito-{native,importate,manuale}.xml`, `test-finale.log` |
| TypeScript sui file modificati e sulle loro dipendenze | **0 errori**, opzioni ereditate da `tsconfig.app.json` | `typecheck-file-modificati.log`, `tsconfig.verifica.json` |
| ESLint dei file interessati | **0 errori, 14 avvisi preesistenti**; controller e componente autosalvataggio senza avvisi | `lint-finale.log`, `lint-autosalvataggio-finale.log` |
| Compilazione definitiva `npm run build:fast` | **Superata, exit 0** con Bun 1.4.4: 12.184 moduli, pacchetto e PWA generati, 152,44 s; picco RSS dell'albero circa 5,59 GiB su limite 8 GiB. | `build-definitiva.log`, `work/build-memory/last-build.json` |
| Integrità del diff | `git diff --check` | Eseguito prima del commit |

Il totale dei controlli SQL è **350**. Il test operativo è stato ripetuto anche con un suffisso diverso dei core privati (`OPERATIVI_CORE_SUFFIX=999999`) per verificare che la migrazione non dipenda dagli OID dell'installazione consultata.

I test aggiunti sono `scripts/test-sette-correzioni-{search,operativi,note-credito}.mjs` e i test Vitest `autosalvaNota`, `notaCreditoRiferimento` e `notaCreditoFatturaRiferimento`; le suite esistenti di rapportini, rendiconti e ordini sono state aggiornate per le nuove regole. Nessuna dipendenza aggiunta o aggiornata.

### Ripetere i controlli SQL

```sh
node scripts/test-sette-correzioni-search.mjs
node scripts/test-sette-correzioni-operativi.mjs
node scripts/test-sette-correzioni-note-credito.mjs
SEARCH_TEST_PARTIAL=1 node scripts/test-search-engine.mjs
SEARCH_TEST_PARTIAL=1 node scripts/test-search-engine-extensions.mjs
SEARCH_TEST_PARTIAL=1 node scripts/test-search-engine-ids.mjs
```

Le ultime tre suite rigenerano i propri report di ricerca già tracciati nel repository. Gli artefatti di questa consegna sono stati copiati nella cartella dedicata e i report preesistenti ripristinati.

### Schema XML usato

Schema scaricato dalla [fonte ufficiale dell'Agenzia delle Entrate, versione 1.2.3](https://www.agenziaentrate.gov.it/portale/documents/d/guest/schema_vfpr12_v1-2-3), conservato localmente in `output/sette-correzioni/xsd-1.2.3/originale.xsd`.

SHA-256 dell'originale: `152944f6eef9f5d69ef6e955ee173b32142b00a8c1c5222fc97dfab5910e8a8c`.

La copia `schema.xsd` risolve localmente l'import dello schema di firma, senza modificarne i vincoli fiscali. La validazione usa `xmllint`. Le prove non costituiscono un invio allo SDI.

## Sicurezza e coerenza dei dati

- Non sono state disattivate RLS, verifiche dell'azienda o autorizzazioni commerciali. Non sono stati concessi al client i permessi di esecuzione degli helper privati dei costi.
- I test includono altra azienda, altro cliente, sola lettura e utente senza modifica; conservano il confronto atomico delle note per evitare sovrascritture concorrenti.
- Le note gestionali non cambiano XML o PDF fiscali. Le bozze locali delle note sono separate per utente, azienda, tabella e documento; un errore non cancella la bozza.
- La selezione della fattura originaria è filtrata prima del limite dei risultati e soggetta alla visibilità RLS. Il server ricava numero e data canonici dalla fattura selezionata; l'inserimento manuale non crea una fattura fittizia.
- Il riferimento di una nota già trasmessa resta immutabile. Gli avanzamenti SDI/pagamenti delle note storiche, comprese quelle anteriori alla nuova colonna, restano possibili. Annullare una bozza incompleta è consentito; la successiva emissione richiede gli estremi validi.
- Le note storiche con la nuova colonna inizializzata a `{}` continuano a usare il collegamento precedente alla fattura anche nella validazione e nell'esportazione XML; un riferimento manuale incompleto continua a bloccare l'emissione.
- Gli invii ritentati usano lo stesso identificativo; due nuovi documenti usano identificativi distinti. Un errore sulle righe del rendiconto annulla l'intero salvataggio atomico.

## Accessibilità, interfaccia e prestazioni

Il salvataggio automatico comunica lo stato con `role="status"` e `aria-live`; gli errori mantengono un'azione esplicita di recupero. Le azioni compatte di modifica hanno un nome accessibile. I nuovi campi numero/data sono etichettati; i risultati della ricerca si possono scegliere con pulsanti.

In Chromium sono state verificate le larghezze **375, 768, 1280 e 1920 px**, senza overflow orizzontale. La ricerca della fattura originaria usa debounce, annullamento della richiesta e timeout; la cache è separata per identità e azienda e non viene persistita.

La suite sintetica della ricerca comprende 1.014 documenti: mediana locale circa 84 ms nel controllo completo. È un dato di PGlite, non una misura o garanzia delle prestazioni in produzione. Non sono state rimosse route, funzionalità o protezioni per far passare i controlli.

La compilazione finale è stata eseguita sul codice fermo del commit `bda1af77b` con il comando standard e i limiti di risorse del progetto. Restano gli avvisi di Rollup sui chunk grandi già presenti, che non impediscono la generazione del pacchetto; non è stata eseguita una revisione generale del peso dell'applicazione.

## Ordine di rilascio

Applicare, nell'ordine e dopo le migrazioni già presenti:

1. `supabase/migrations/20290802100000_fatture_ricerca_parziale.sql`
2. `supabase/migrations/20290802100100_documenti_operativi_multipli.sql`
3. `supabase/migrations/20290802100200_nota_credito_fattura_riferimento.sql`

I prefissi seguono la sequenza futura già presente nel repository; i file sono stati inizialmente generati con Supabase CLI e poi ordinati dopo le dipendenze esistenti. La migrazione operativa ricava i nomi dei core dai wrapper e interrompe l'applicazione se non riconosce le definizioni attese.

Pubblicare quindi le funzioni che consumano il codice condiviso modificato, in particolare `invia-sdi` e `generate-native-pdf`, e il frontend. Le nuove colonne e RPC devono essere disponibili prima del nuovo frontend. Dopo il rilascio verificare con un account autorizzato ricerca parziale, secondo documento nella stessa data, rendiconto con tariffa trasporto, modifica dei documenti esistenti e riapertura di una nota di credito con il riferimento salvato.

## Limiti e controlli non conclusi

- Il typecheck globale era passato con **0 errori** sulla base e in una verifica intermedia. L'ultima ripetizione globale è stata interrotta dopo oltre 26 minuti, perché impegnava la macchina insieme ad altri lavori ed era iniziata prima delle ultime modifiche. Sulla versione finale è passato il controllo TypeScript dei file modificati e delle dipendenze importate con le stesse opzioni del progetto. Non dichiarato un typecheck globale finale completato.
- Il comando verificato per il pacchetto di produzione è `build:fast`; il prerender SEO e l'intera pipeline `npm run build` non fanno parte di questo collaudo.
- Non eseguiti collaudo con account reale, invio fiscale effettivo, prove Firefox/Safari, Lighthouse o revisione completa di tutte le dipendenze.
- **Audit npm online respinto dalla revisione automatica:** avrebbe inviato al registro esterno i metadati delle dipendenze del progetto. Il tentativo offline non è eseguibile senza `package-lock.json` (`ENOLOCK`; il repository usa `bun.lock`). Non è stata aggirata la limitazione e non sono state cambiate dipendenze.
- Gli artefatti `output/sette-correzioni/` sono evidenze locali, non codice da pubblicare. Nessun contenuto cliente è necessario per ripetere i test aggiunti.
