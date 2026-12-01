> Snapshot precedente al rilascio. La richiesta successiva autorizza la pubblicazione: vedi [verbale di rilascio](ocr-rilascio-20261130.md). Le assenze di autorizzazione e di deploy riportate sotto descrivono il momento dell’audit.

# Master OCR — stato verificato online e implementazioni mancanti

Verifica del **30 novembre 2026**, eseguita sui servizi live di Edilizia in Cloud.
Il master riallegato è identico al precedente. La richiesta esplicita di provare
dal live sostituisce il suo vincolo sulle prove locali; non è stata interpretata
come richiesta di pubblicare su main o cambiare i dati delle aziende.

## Metodo e versione realmente esaminata

- Plugin GitHub: HEAD `main` verificato come
  `f62d11be2a0bcb7c8a52fbbe8f290ffe887c8d7f`, identico al riferimento `main` al
  momento del controllo e avanti di otto commit rispetto alla base locale `b07f72abd`.
- Plugin Supabase: bundle delle funzioni effettivamente distribuite, cataloghi,
  policy, funzioni SQL, configurazioni e aggregati operativi.
- Prove funzionali delle funzioni SQL **installate in produzione**, esclusivamente
  con SELECT su valori sintetici, e prove HTTP anonime degli endpoint.
- Nessun benchmark locale, nuova chiamata AI, caricamento documentale, modifica
  dei dati aziendali, migrazione, commit, push o deploy durante questa verifica.

Il browser autenticato non è controllabile da questa chat nella configurazione
attuale. È stato richiesto il collegamento e accodato un comando di apertura del
gestionale nel pannello di Codex (risposta `queued`, apertura non attestata).
Non viene dichiarata eseguita una nuova
importazione OCR autenticata né una prova end-to-end dell'interfaccia.

Le 873 verifiche del precedente blocco rimangono **test locali**, non vengono
ricontate come test della produzione. Il frontend letto su main non è da solo
prova del bundle Cloudflare effettivamente visualizzato da un browser.

## Risultato principale

Il sistema online possiede già numerosi estrattori, parser nativi, controlli,
originali conservati, code, memoria circoscritta e monitoraggio. Non serve
riscriverlo integralmente.

Esiste però una distanza concreta fra il lavoro preparato e il live: i bundle
`document-ai-router` v85, `document-ai-linker` v76, `ai-document-analyzer` v71 e
`ai-bank-statement-parser` v41 non includono ancora le correzioni delle ultime
due fasi. Anche i componenti frontend esaminati su main non le contengono.

## 1. Pronto nel worktree, ancora da portare online

| Intervento | Stato verificato online | Passaggio ancora necessario |
|---|---|---|
| Verifica sempre dell'azienda di `analysis_id` nel linker | Fix assente nella v76 | Integrare e distribuire la correzione; provare ruoli e aziende autorizzati senza esporre dati esteri |
| Validazione score/candidati e regole anti-istruzioni nel ranking | Fix assente nella v76 | Distribuire regole e validazione già preparate |
| Dimensione/MIME reali e hash completo nel router diretto | Fix assente nella v85 | Distribuire guardie sui byte e nuova impronta |
| Claim concorrente e token di generazione analyzer | Assente nella v71 | Distribuire handler e client insieme, poi prova controllata online |
| Attesa 202, lettura finale cache-only ed esito incerto | Nuovo contratto assente nella v71 | Allineare backend e UI; evitare il retry che riavvia una chiamata già partita |
| Integrità DDT: pagine, noleggi, codici tagliati e quantità alternative | Nuove regole assenti nei bundle esaminati | Distribuire contratti/adattatori e provare gli originali autorizzati |
| Revisione batch e quantità alternative | Componenti main ancora precedenti | Pubblicare UI e guardie insieme ai contratti |
| Foto controllate prima dell'invio | Warning già esistenti, nuova attesa pre-invio assente | Pubblicare preflight, conferma e riuso upload |
| Segmentazione dei PDF misti | Nuovo contratto assente online | Distribuire classificazione, guardie, revisione e preparazione copie |
| Hash integrale degli estratti conto | La v41 usa ancora un prefisso base64 | Distribuire la correzione e verificare retry/documenti diversi |
| Revisione smart di tutti i campi | Main tronca prima della verifica dei campi critici | Distribuire la correzione già sviluppata |

Prima di una pubblicazione va preservato il lavoro già arrivato su main, in
particolare i dizionari condivisi e le modifiche a fatturazione/scadenzario.
L'esito del TypeScript globale del worktree precedente resta non completato;
non viene sostituito dalle prove live di sola lettura.

## 2. Nuovi gap da implementare o completare

| Priorità | Gap del master | Intervento concreto |
|---|---|---|
| Alta | Impronte ancora parziali in altri ingressi | Rapportini v21: prefisso file/testo di 4.000 caratteri; scontrini campo v5: prefisso di 6.000 più lunghezza. Passare all'intero contenuto preservando scope, budget e retry |
| Alta | Permessi funzionali sull'audit | Nei grant/policy esaminati manca un vincolo esplicito di sola lettura sulle modifiche. Verificare un account autorizzato di sola lettura e chiudere il bypass lato server/policy, senza bloccare i worker di servizio |
| Alta | Nuovo benchmark autentico del contratto modificato | Eseguirlo nel percorso live autorizzato dopo l'allineamento; confrontare riferimenti verificati per quantità, UM, codici, pagine e classificazione, con costi delle riletture |
| Alta | Errori operativi confusi con qualità OCR | Separare blocco abbonamento, crediti/provider, formato, lettura incompleta e associazione; offrire ripresa coerente dopo la risoluzione senza duplicare documenti |
| Media | Documenti specialistici coperti solo genericamente | Completare schemi e flussi per noleggi, pesatura/FIR, righi F24 e altri sottotipi indicati nella matrice; non basta aggiungere un nome al classificatore |
| Media | Fascicoli misti con relazioni persistenti | Dopo le copie separate locali, introdurre importazione dei figli con relazione al padre, range pagine, conferma e registrazione idempotente |
| Media | Duplicati tra formati e revisioni | Combinare SHA con identità documentale e somiglianza; distinguere fotografia/scansione dello stesso documento da una variante con quantità diverse |
| Media | Memoria generalizzata e reversibile | La memoria fornitore attuale è limitata a codice/descrizione/UM e applicazione esplicita. Aggiungere storico, versione, revoca/ripristino e ambiti ulteriori solo dopo conferma |
| Media | Affidabilità calibrata | Misurare per tipo, campo, riga e collegamento su riferimenti indipendenti; soglie diverse per rischi diversi. La confidence dichiarata dall'AI non è una percentuale verificata |
| Media | Catena ERP completa nei casi complessi | Estendere/provare consegne parziali, più ordini/DDT/fatture, cantieri diversi, resi e pagamenti cumulativi senza aggiornamenti o costi duplicati |
| Media | Monitoraggio OCR completo | Collegare documenti, pagine, tentativi e ledger; distinguere costo effettivo/stimato/ignoto, rilettura e credito cliente; integrare i pannelli esistenti |
| Evolutiva | Correzione geometrica delle fotografie | Crop/prospettiva/inclinazione e ombre come copie opzionali; misurare se preservano virgole, apici, codici e bordi prima di attivarli |
| Evolutiva | Ruoli sensibili e conservazione | Verifiche dedicate a personale/banca/sicurezza, retention, cancellazione e audit reversibile |
| Evolutiva | Capacità e interoperabilità | Prove autenticate desktop/mobile/Safari, file corrotti/protetti e carico reale; non confondere simulazione di concorrenza con capacità del servizio |

I rischi del linker sono confermati sul codice distribuito ma non sono stati
sfruttati contro dati di un'altra azienda. Il gap di sola lettura è confermato
nei grant/policy esaminati; manca la prova autenticata del ruolo. Non si dichiara
un incidente realmente avvenuto.

## 3. Prove realmente eseguite dal live

| Prova | Risultato | Cosa dimostra |
|---|---|---|
| `public.ddt_unita` | 10/10 casi passati | m, m², m³ restano dimensionalmente distinti; alias ordinari corretti |
| `public.ddt_confronto_numero` | 6/6 casi passati | Preserva serie e punteggiatura: `1/23` non diventa `12/3`; gestisce spazi e maiuscole |
| `public.unita_normalizzata` | 12/12 casi passati | Alias usati dai flussi generali, incluse quantità a corpo/ore/giornate |
| POST anonimo `{}` a router/linker/analyzer | Tre risposte 401 | Il gateway rifiuta l'assenza di autenticazione; non prova l'isolamento tra utenti autenticati |
| Health check Supabase | Nessun issue health al livello interrogato, controllo completo | Stato della diagnostica, non certificazione di correttezza o sicurezza |

Le 28 prove SQL hanno eseguito funzioni immutabili installate, senza creare o
modificare record. Lo [script ripetibile](../scripts/sql/audit-ocr-live-20261130.sql)
è stato eseguito con transazione READ ONLY e ROLLBACK. Non sono letture AI di
28 documenti e non misurano il riconoscimento delle fotografie.

### Stato operativo osservato

`ddt_document_jobs` contiene 131 job: **66 registered, 20 review, 45 error**.
I messaggi dei 45 errori appartengono alla categoria abbonamento; non sono
45 errori di riconoscimento. Non è stato alterato lo stato di alcun job.
Non risultavano lease processing scadute nello snapshot interrogato.

Il registro universale `document_analysis_results` contiene 13 analisi:
11 review_required, una failed, una success. Nello stesso snapshot:

- `pages_count` valorizzato su **0/13**.
- `cost_eur` valorizzato su **1/13**.
- `processing_time_ms` valorizzato su **2/13**.
- Nessun contratto nuovo `_document_segments` o `_analysis_claim`.

Queste tredici righe non rappresentano tutto l'OCR del gestionale: gli estrattori
dedicati usano anche archivi propri. Inoltre `cost_eur` dell'analyzer registra il
costo disponibile del classificatore, non necessariamente parser e riletture.
Il totale end-to-end deve riconciliare i ledger senza sommare duplicati.

### Consumi registrati, non una nuova prova AI

Aggregati di `ai_router_usage_log` dal 23 novembre 2026 UTC al momento della
verifica, sull'intera piattaforma, non sulla sola Vulcano:

| Task/modello | Chiamate success registrate | USD registrati | Durata media | P95 |
|---|---:|---:|---:|---:|
| pdf_vision_extract / Gemini 2.5 Flash | 98 | 0,319113 | 6.823 ms | 11.514 ms |
| fattura_ricevuta_ocr / GPT-4o mini | 18 | 0,011621 | 12.285 ms | 27.677 ms |
| computo_extract / GPT-4o mini | 7 | 0,006615 | 8.204 ms | 27.971 ms |
| pdf_vision_extract / Sonnet 5.5 | 5 | 0,195641 | 14.266 ms | 35.309 ms |

Sono numeri registrati nella tabella del router: una chiamata non equivale a un
documento, `success` non equivale ad accuratezza e il costo non viene qui
certificato contro la fattura del provider. Non si aggiungono al benchmark
storico come nuove spese di questa operazione. Non ci sono dati sufficienti
per dichiarare un costo completo per pagina o un nuovo modello vincitore.

## 4. Copertura del master e documentazione specialistica

- Architettura, tipologie, routing, riconciliazione, duplicati, apprendimento,
  confidence, computi, UX, centro documentale, prestazioni e costi (§§2–21):
  [matrice live architetturale](ocr-live-architettura-20261130.md).
- Famiglie documentali, schemi realmente estratti, conferma/persistenza e limiti:
  [matrice live qualità](ocr-live-qualita-20261130.md).
- Isolamento, file, ranking, permessi, concorrenza e endpoint (§22):
  [audit live sicurezza](ocr-live-sicurezza-20261130.md).
- Correzioni/reversibilità (§23): presenti nei flussi dedicati, non ancora una
  gestione generale di versioni, merge/split persistenti e annullamento coordinato.
- Benchmark/KPI (§24): baseline tecnica e consumi disponibili, nuova accuratezza
  live per campo ancora da misurare con riferimenti verificati.
- Monitoraggio (§25): pannelli esistenti da integrare con pagina/tentativo/esito,
  evitando duplicazione dei ledger.
- Test (§26): controlli live di sola lettura sopra; importazioni autenticate,
  concorrenza reale, mobile/Safari e carico operativo restano da completare.
- Metodo, sottoagenti e vincoli (§§27–29): tre audit coordinati, fonti live e
  conservazione di tutti gli sviluppi precedenti; nessuna modifica in produzione.
- Report e strategia (§§30–31): questa sintesi e i tre approfondimenti separano
  ciò che esiste, ciò che è pronto ma non distribuito e ciò che va ancora costruito.

## Passo successivo concreto

Prima unire e distribuire, quando autorizzato, il blocco già sviluppato mantenendo
le altre modifiche di main; poi provare nel browser live autenticato su azienda
demo gli ingressi principali e gli originali autorizzati. Per le prove live si
usa il percorso del gestionale con le chiavi configurate sul server: non serve
trasferire una chiave provider sul computer.

Finché questi passaggi non sono eseguiti, i fix locali non vengono presentati
come funzioni online e gli obiettivi 98%/99% del master rimangono obiettivi,
non risultati ottenuti.
