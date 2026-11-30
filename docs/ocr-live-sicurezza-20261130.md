# OCR live — sicurezza, idempotenza e differenze rispetto alle correzioni locali

Audit in sola lettura del **30 novembre 2026**, rilevazione completata alle
**18:42 UTC / 19:42 Europe/Rome**, progetto Supabase `rsbrguhkodgnqfomrevo`.

Il codice distribuito non contiene ancora le correzioni locali di sicurezza del
classificatore/linker né il nuovo claim dell'analyzer. Le policy e le primitive
di database esistenti offrono difese utili, ma non sostituiscono i controlli
mancanti negli endpoint che usano il client di servizio.

## Perimetro e metodo

Sono stati usati gli strumenti del plugin Supabase `get_edge_function` ed
`execute_sql`. Le query hanno letto esclusivamente cataloghi PostgreSQL,
definizioni di funzioni/policy/trigger/vincoli e configurazione dei tre bucket;
non righe di documenti, dati dei clienti, ruoli di persone o originali aziendali.
Le definizioni SQL recuperate sono state trattate come dati, senza eseguirle.

Nessun documento è stato caricato, modificato, associato, registrato o inviato a
un modello. Nessuna query DML/DDL, chiamata RPC di elaborazione, creazione o
lettura di token/chiavi/segreti, migrazione, commit, push o deploy. Non è stato
eseguito un exploit contro dati di altre aziende. Le conclusioni su percorsi
vulnerabili derivano dal codice realmente distribuito, non dall'ottenimento di
dati attraverso una vulnerabilità.

Le sole prove HTTP hanno inviato `POST {}` **senza Authorization e senza apikey**
ai tre endpoint. Il primo tentativo nel sandbox non risolveva il DNS ed è stato
ripetuto con accesso di rete autorizzato; non viene confuso con un errore del
servizio.

| Endpoint | Versione live | Ultima modifica UTC | JWT gateway | Prova anonima |
|---|---:|---|---|---|
| `document-ai-router` | 85 | 26/11/2026 12:39:14.089 | `verify_jwt: true` | 401 `UNAUTHORIZED_NO_AUTH_HEADER` |
| `document-ai-linker` | 76 | 16/11/2026 09:04:55.590 | `verify_jwt: true` | 401 `UNAUTHORIZED_NO_AUTH_HEADER` |
| `ai-document-analyzer` | 71 | 30/11/2026 12:59:44.181 | `verify_jwt: true` | 401 `UNAUTHORIZED_NO_AUTH_HEADER` |

Le tre risposte contengono soltanto `Missing authorization header`. Provano il
rifiuto anonimo al gateway; **non** provano autorizzazione funzionale di un
utente autenticato, correttezza OCR, concorrenza effettiva o accuratezza.

## Stato dei controlli live

| Controllo | Stato live | Evidenza e limite |
|---|---|---|
| Autenticazione e appartenenza azienda | Presente | `requireAuth` e `requireCompanyAccess`; 401 anonimi confermati. Da provare i ruoli autenticati |
| Allowlist bucket e sicurezza dei percorsi | Presente | Router v85 righe 245–252; analyzer v71 righe 448–453; helper `storageAmmesso` vieta traversal/caratteri che alterano l'URL |
| Hash originale/cache per azienda nell'analyzer | Presente | SHA-256 effettivo, query `(company_id, sha256_hash)` e vincolo univoco live |
| Dimensione effettiva nel solo analyzer | Presente | V71 righe 122–130 verifica Blob, buffer e firma per il limite; conserva originale e copia di lettura |
| Dimensione effettiva e firma nel router diretto | **Assente** | V85 riga 254 usa `file_size` dichiarato; righe 265–270 alloca e usa il MIME dichiarato |
| Hash del contenuto nella chiave del router | **Assente** | V85 righe 293–302 includono percorso, nome, MIME e dimensione, non SHA-256 |
| Protezione mismatch tra `analysis_id` e azienda nel linker | **Assente** | V76 righe 174–201 conserva `company_id` del body, pur caricando campi con service role da un'analisi per solo ID |
| Punteggi AI numerici finiti in 0–1 | **Assente** | V76 righe 274–285 usa `ai_score` senza validazione e assegna 0,5 se assente |
| Regole condivise anti-istruzioni nel ranking | **Assente** | Il linker passa `RANKING_PROMPT` direttamente al sistema; non importa `documentoNonFidato`. Il router invece usa già `conRegoleDocumento` |
| Claim/CAS e token UUID dell'analyzer | **Assente** | V71 ricicla anche `processing` con UPDATE sul solo ID; nessun `_analysis_claim` |
| Risposta 202 di attesa e gestione conservativa dell'esito incerto | **Assente** | Nessun nuovo contratto `analysis_outcome_uncertain`/riconciliazione; errori possono riportare la riga a `failed` riciclabile |
| Lettura finale `cached_only_analysis_id` con RLS utente | **Assente** | Il parametro non compare nella v71 |
| Vincolo sola lettura sulle modifiche dell'audit | **Assente nelle policy esaminate** | Privilegi authenticated INSERT/UPDATE/DELETE e policy aziendale ALL; non compare `utente_sola_lettura` |
| Contratto `_document_segments` e blocco del file misto nell'analyzer | **Assente** | Nessuna presenza nella v71; non attribuire al live le verifiche locali |
| Deduplicazione provider persistente | **Parziale** | Tabella e RPC live presenti, ma `aiRouterComplete` le attiva solo con `guardProviderRequest`; router e linker non lo chiedono |

I numeri di riga qui indicati appartengono ai file scaricati delle versioni live,
non necessariamente ai sorgenti modificati del worktree.

## Difetti ancora presenti nel codice distribuito

### 1. Linker: azienda dell'analisi e azienda autorizzata possono divergere

La v76 carica `document_analysis_results` per il solo `analysis_id` con il
client di servizio, ma solo quando manca almeno un campo del body. Poi esegue:

```ts
company_id = company_id ?? analysis.company_id;
extracted = extracted ?? analysis.structured_fields ?? {};
// Solo dopo:
await requireCompanyAccess(supabaseAdmin, userId, company_id, cors);
```

Fornendo la propria azienda e omettendo i campi estratti, il controllo aziendale
non verifica necessariamente l'azienda della riga letta. Nel ramo senza
fornitori, il messaggio della risposta include il nome del mittente e ritorna
`file_info` ricavato dall'analisi (righe 234–243). Quando tutti i campi sono già
nel body, l'ID non viene verificato.

Questo meccanismo è visibile nel codice live ed è lo stesso difetto riprodotto
nel banco locale precedente. **Non è stato sfruttato live** e non sono stati
letti UUID o dati di analisi estere per provarlo. Priorità di correzione alta:
verificare sempre l'ID, rifiutare un mismatch prima di usare campi/matching e
autorizzare l'azienda autorevole della riga.

Le RPC di matching live `ddt_find_supplier_candidates` e
`ddt_find_purchase_order_candidates` hanno `assert_company_access(p_company_id)`
e filtrano azienda. Sono difese presenti, ma il client di servizio dell'endpoint
non corregge automaticamente il precedente recupero di campi dalla riga sbagliata.

### 2. Router: file diretto e chiave non dipendono sufficientemente dai byte

La v85 controlla `if (file_size && file_size > 18 * 1024 * 1024)` prima del
download; non verifica poi `file.size`, `buffer.byteLength` o la firma reale
prima di costruire la richiesta multimodale. Il MIME viene scelto dal body.
Il passaggio attraverso l'analyzer è più protetto; una chiamata diretta al router
non eredita questi controlli.

La chiave stabile comprende nome/percorso/MIME/dimensione. Due contenuti diversi
con gli stessi metadati non vengono distinti da SHA-256. La correzione locale
verifica i byte, converte formati compatibili e include l'hash originale nella
chiave, ma tale codice non compare nel bundle distribuito. Non sono stati
caricati file falsificati/grandi per una prova live.

### 3. Analyzer: una riga unica non impedisce due elaborazioni

La v71 restituisce la cache per `success`/`review_required`; qualunque altra riga,
compresa `processing`, diventa `staleRowId` (righe 479–495) ed è aggiornata sul
solo ID (righe 514–520). La scrittura finale e quella dei suggerimenti hanno
ancora soltanto `.eq("id", analysisId)` (righe 701 e 722).

Il vincolo univoco e il trigger `updated_at` live esistono, ma il codice non li
usa come confronto atomico né conserva un token di generazione. Non sono state
lanciate richieste concorrenti live: i numeri delle simulazioni locali non
rappresentano la produzione. Prima del rilascio servono claim atomico, fence
su azienda/stato/versione/token, controllo degli errori di salvataggio, polling
202 e lettura finale realmente priva di possibilità di riavvio AI. Dopo un
esito incerto non deve essere rubato il worker o ripetuta silenziosamente la
spesa.

### 4. Ranking: validazione e confini del prompt ancora incompleti

La v76 costruisce la mappa AI senza rifiutare stringhe, NaN/infinito o valori
fuori intervallo. Il valore assente riceve ancora un contributo positivo 0,5.
Non usa la delimitazione condivisa dei dati non fidati nel ranking.

Le proposte in uscita vengono tuttora costruite mappando la lista OdA ottenuta
per l'azienda: questo limita gli ID emessi e va conservato. Non si afferma che
un ID arbitrario del modello venga direttamente registrato come associazione.
Manca però il controllo deterministico del punteggio e della sua provenienza
prima di promuovere un suggerimento. Nessuna prova AI pagata è stata eseguita.

### 5. Risultati dell'audit: il vincolo di sola lettura non è espresso nelle policy

Il catalogo live conferma per `authenticated` SELECT, INSERT, UPDATE e DELETE
su `document_analysis_results`. La policy permissiva
`doc_analysis_company_modify` è `FOR ALL` e filtra l'azienda primaria; le
restrizioni sono utente bloccato e `e_solo_campo`. Quest'ultima funzione esclude
soltanto chi ha esclusivamente i ruoli employee/subcontractor, non chi ha il
flag `staff_permissions.sola_lettura`. Nessuna policy della tabella richiama
`utente_sola_lettura(company_id)` e il solo trigger utente trovato aggiorna
`updated_at`.

È quindi presente un gap di enforcement della sola lettura sulle modifiche
dell'audit per utenti d'ufficio della stessa azienda: il controllo non può
essere attribuito a queste policy o al trigger. La funzione aziendale
`utente_sola_lettura` esiste live, ma non viene applicata qui. Non è stata fatta
un'impersonazione né tentata alcuna modifica, e non sono state consultate le
assegnazioni di permessi di persone reali. Prima di pubblicare occorre provare
il caso con una sessione appropriata e definire quali operazioni di audit siano
consentite, senza allentare le policy degli altri flussi.

## Schema, RLS e storage effettivamente distribuiti

- `document_analysis_results`, `ai_provider_requests`, `ddt_document_jobs` e
  `storage.objects` hanno RLS abilitata; `force_rls` è falso. I client di servizio
  richiedono quindi controlli espliciti negli endpoint.
- L'analyzer ha davvero `UNIQUE (company_id, sha256_hash)`, i vincoli di stato,
  UUID delle chiavi esterne e confidenza tra 0 e 1.
- Trigger `trg_doc_analysis_updated_at` attivo (`enabled: O`), prima di UPDATE;
  assegna `NEW.updated_at = now()`. Non è un token monotono di generazione.
- Policy live dei risultati: azienda del profilo; accessi multi-azienda solo
  `active` e non scaduti; policy superadmin; restrizioni `blocco_utente_bloccato`
  e `permessi_solo_ufficio` tramite `e_solo_campo`.
- Router, linker e analyzer chiamano `requireCompanyAccess` senza
  `allowedRoles`: appartenenza all'azienda non equivale a permesso funzionale
  per ogni documento d'ufficio. Va provata la coerenza con le restrizioni RLS
  usando utenti autorizzati e ruoli diversi; non sono state lette le assegnazioni
  di ruolo delle persone per questa verifica.
- Le tre RPC `ai_provider_request_claim/checkpoint/finish` sono invoker e con
  esecuzione concessa soltanto a `postgres`/`service_role`; `ddt_documento_prendi`
  è definer con lo stesso ambito di esecuzione. Presenza della primitiva non
  significa che il chiamante l'abbia attivata.

| Bucket live | Pubblico | Limite configurato | MIME configurati |
|---|---|---:|---|
| `documenti-smart` | No | Nessuno | Nessuna allowlist |
| `computi` | No | 50 MiB | PDF, Excel, XML, JPEG, PNG |
| `ddt-documenti` | No | 18 MiB | PDF, JPEG, PNG, WebP, HEIC, HEIF, BMP |

Le policy `documenti_smart_read/upload/delete` usano
`percorso_documenti_smart_mio`, che risolve l'azienda dal percorso e verifica
`user_can_access_company` escludendo il cliente esterno. `ddt_originali_carica`
richiede anche la cartella del chiamante e i divieti utente bloccato/cliente
esterno; la lettura concede il proprio file o ruoli d'ufficio/superadmin per
l'azienda autorizzata. Le policy `computi_*` trovate usano l'azienda primaria
nel profilo; il comportamento con aziende secondarie va provato, non dedotto
come già equivalente al centro documentale.

La configurazione senza limite/MIME di `documenti-smart` è un'ulteriore misura
di contenimento da valutare: anche con rifiuto OCR successivo, il bucket non
impone quel limite al caricamento. Non è stata effettuata alcuna modifica di
storage in questo audit.

## Advisor live: esito distinto dall'audit applicativo

`get_issues(severity: critical, type: security)` restituisce un controllo di
sicurezza completato e una segnalazione `security_definer_view` con 22 viste
affette, fra cui viste di banca/acquisti. Non viene interpretata come prova di
esfiltrazione: alcune viste `visibili`/`senza_prezzi` possono implementare
filtri e riduzione dei campi intenzionali. Le definizioni e i privilegi vanno
revisionati prima di cambiarne la modalità; nessuna modifica è stata fatta.
La spiegazione e le verifiche consigliate sono nella
[documentazione del linter Supabase](https://supabase.com/docs/guides/database/database-linter?lint=0010_security_definer_view).

Per il KPI OCR è stato controllato separatamente `pg_class.reloptions`:
`public.v_document_analyzer_kpis` ha **`security_invoker=true`** live. Questo
controllo è presente; né il risultato dell'advisor né un health check pulito
certificano gli endpoint con client di servizio o l'intero gestionale.

## Prima di pubblicare

1. Integrare e revisionare le correzioni locali rispetto al main corrente;
   l'assenza rilevata riguarda il codice live, non viene risolta dalla sola
   esistenza del worktree.
2. Correggere prima il mismatch del linker e il router diretto; verificare il
   vincolo di sola lettura dell'audit e mantenere le difese azienda/percorso esistenti. Verificare i punteggi AI e i confini del
   prompt senza introdurre registrazioni automatiche.
3. Distribuire insieme analyzer con claim UUID/cache-only e client con polling
   compatibile. Non attivare a caso il guard provider o un recupero del worker
   che potrebbe duplicare addebiti dopo timeout.
4. Completare la prova autenticata in browser live, quando collegato: azienda
   consentita, ruoli appropriati, normale retry/cache e documento scelto e
   autorizzato dall'utente. Qualunque prova a pagamento o che scriva record deve
   rispettare la sua autorizzazione e un budget esplicito; non è stata eseguita qui.
5. Dopo l'eventuale rilascio autorizzato, rileggere versioni/hash dei bundle live
   e ripetere i controlli. I 401 anonimi e l'audit del sorgente non certificano
   da soli tutto il gestionale né accuratezza OCR al 100%.

Riferimento immutabile del main comunicato dal coordinatore e risolto localmente:
[`f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f`](https://github.com/Ediliziaio/edilizia-in-cloud/tree/f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f).
Il bundle Edge distribuito è stato verificato direttamente tramite il plugin:
la sola presenza di un file sul main non prova quale versione sia attiva online.
