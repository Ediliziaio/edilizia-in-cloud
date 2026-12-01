# Computi, fabbisogno e prova Haiku online — 1 dicembre 2026

## Ambito e autorizzazione

Il rilascio segue la richiesta esplicita di pubblicare le modifiche e provare i modelli online, senza richiedere una chiave locale. Integra i miglioramenti del worktree `computo-fabbisogno-20261201` nell'ultimo main disponibile al riallineamento (`a7fba5d1d`), preservando le modifiche concorrenti a fasi, fatture e traduzioni. Non crea un deploy Cloudflare di anteprima.

## Risultati realmente misurati sul server

| Documento pubblico | Perimetro inviato | Voci del riferimento confrontate | Esito sui campi misurati |
|---|---|---:|---|
| Castrofilippo — scuola media | Originale completo, 3 pagine | 11 | 11 corrispondenti |
| Piacenza — ponte sul Trebbia | Prime 3 pagine su 14, campione dichiarato | 6 | 6 corrispondenti |

Misurati identificativo, unità, quantità, prezzo unitario e importo. Il riferimento era congelato prima delle prime prove: SHA-256 `233bf59c20caf53431ec1c6745fa235755e6108ae56413b1c42372b11614e352`. Non sono state reinterpretate O/0 o I/1 per migliorare il punteggio. Il campione è stato anche usato per individuare e correggere i difetti: **non dimostra accuratezza generale né il completamento delle 14 pagine di Piacenza**.

Castrofilippo conserva gli errori aritmetici stampati e i due campi numerici mancanti; il validatore richiede revisione. Nel campione Piacenza risultano otto voci estratte: sei sono quelle del riferimento verificato; le altre non vengono considerate automaticamente corrette. Una voce continua oltre il campione e mantiene dati mancanti. Non viene certificato il totale del fascicolo.

Le chiamate usano **`anthropic/claude-haiku-5.5` effettivo**, senza fallback. Dieci generazioni distinte complessive, incluse le prove diagnostiche precedenti ai fix: **0,01803708 USD restituiti dal provider**. Le ricevute sono deduplicate per ID generazione; non si sommano due volte gli elenchi cumulativi. Questo costo è del collaudo circoscritto, non una tariffa universale per documento o pagina. Gemini era previsto nel banco locale opzionale, ma non è stato chiamato online.

## Due difetti trovati grazie alla prova a pagamento

1. **Budget della risposta consumato dal ragionamento.** Prima prova Castrofilippo: 8.000 token di uscita, di cui 5.598 di reasoning, risposta troncata e correttamente rifiutata. Impostato esplicitamente `reasoning.effort=low` nell'analisi computo e nell'OCR per pagina. La prova successiva conclude la lettura delle undici voci, conservando il blocco su `finish_reason=length`.
2. **Numero fisico dell'originale confuso con il PDF a pagina singola.** L'OCR riceve un allegato di una pagina, ma gli veniva chiesta la pagina n dell'originale: rispondeva che quella pagina mancava. Ora l'istruzione distingue allegato e provenienza e richiede la sola pagina ricevuta. Le risposte conversazionali di mancata trascrizione non possono più essere conteggiate come pagine lette. Il confronto Piacenza passa da due a sei voci corrispondenti nel riferimento.

Il nuovo test della pagina singola è incluso nel manifest della suite OCR eseguita dalla CI.

Allineato anche il timeout applicativo ai 120 secondi già usati nel collaudo, sia per l'analisi sia per l'OCR per pagina. Nel router questo seleziona un solo tentativo, senza ripetizioni automatiche costose. Il limite complessivo di copertura del PDF e il blocco delle estrazioni parziali restano attivi.

## Come è stato collaudato online

È stato distribuito un accesso QA temporaneo, autenticato con token casuale a scadenza verificato tramite hash e limitato alle impronte esatte dei due PDF pubblici. Verificati 401 senza autenticazione, 400 per documento estraneo e 400 per impronta non ammessa. Le chiavi OpenRouter e di servizio non sono state scaricate né mostrate.

Il server esegue il codice del vero lettore PDF, il callback OCR per pagina, il router Haiku, l'analisi e il validatore del gestionale. Solo gli aggiornamenti di stato e il salvataggio dei computi aziendali sono sostituiti con artefatti QA in storage privato. Il router registra il costo interno della piattaforma. Non è una prova dell'interfaccia autenticata, dell'addebito a un cliente o del salvataggio aziendale completo.

Ogni lavoro ha un claim esclusivo; si conserva la ricevuta prima di procedere; esito o costo ignoto bloccano altre chiamate. I tentativi diagnostici sono stati ripetuti esplicitamente solo dopo una correzione, conservando la ricevuta precedente. Riserva prudenziale di 1 USD prima di ogni chiamata e budget complessivo 2 USD. L'accesso temporaneo è stato sostituito con una risposta **410**, priva di accesso a servizi, dati e modelli. Le ricevute restano private per la tracciabilità.

**Nessun ordine, movimento di magazzino, pagamento, registrazione contabile o computo aziendale è stato creato dal collaudo.**

## Miglioramenti inclusi

Il rilascio include lettura nativa delle sottovoci e delle definizioni su più pagine, separazione delle analisi prezzi dagli allegati sicurezza, provenienza delle descrizioni abbreviate, aggregazione distinta dei quadri elettrici diversi, correzioni di unità e confezioni, decisioni di acquisto da verificare, rettifiche del fabbisogno persistenti con controllo di concorrenza e interfaccia di anteprima più leggibile. I rapporti dei cicli locali precedenti restano documentazione storica.

## Database e rollback

La migrazione `20290728120001_computo_importazione_atomica.sql` aggiunge due funzioni `SECURITY INVOKER`, senza nuove tabelle o modifiche ai documenti esistenti. Usa le tre tabelle native per salvare testata, voci, misure e ricevuta idempotente nella stessa transazione. Sono presenti controllo di versione, lock per commessa e verifica del perimetro/permesso. Nessuna esecuzione per `anon`; `authenticated` usa le guardie e RLS esistenti.

La migrazione è stata generata con la CLI e ordinata dopo le dipendenze del repository già datate 2028/2029. Dopo l'applicazione autorizzata, la sola voce nuova del registro migrazioni è stata allineata al nome del file; nessun record applicativo è stato alterato. Verificati in produzione hash dei corpi SQL, `SECURITY INVOKER`, privilegi e rifiuto della chiamata senza identità autorizzata, in transazione annullata.

Il rollback SQL in `docs/sql-proposte/computo-importazione-atomica.rollback.sql` rimuove soltanto queste due funzioni, con controllo di hash/owner/ACL e solo se non sono già state usate. Dopo l'uso conservare ricevute e funzioni; ripristinare il frontend precedente senza riabilitare l'importazione non atomica. Le estrazioni del collaudo non hanno usato questa nuova RPC.

### Riallineamento storico trovato durante il rilascio

Il controllo Supabase del primo push segnalava sette versioni già registrate online e senza file nel repository: `20290715150000`, `20290715151000`, `20290715152000`, `20290716110000`, `20290716110100`, `20290717150000`, `20290717160000`. Riguardano distinte Ri.Ba., classificazione/chiusura delle uscite senza documento e completezza dello storico bancario. I file sono stati recuperati dagli statement del registro remoto: tutti e sette corrispondono tramite MD5 del testo, ignorando solo i newline finali. Non sono stati rieseguiti né modificati dati bancari o contabili per questo riallineamento. La nuova migrazione computi risultava già correttamente allineata.

Durante i controlli un'altra sessione ha registrato anche `20290729100000_comunicazioni_scheda_email`: recuperato il file con lo stesso criterio, senza rieseguirlo. Il main successivo della landing (`14d5c9114`) è stato integrato senza conflitti. Il successivo errore di confezionamento funzioni risultava un timeout di 10 secondi nel download di `@supabase/auth-js` da esm.sh, durante la funzione `send-error-ticket`, non un errore del codice OCR.

Recuperato anche il successivo file già applicato `20290729110000_comunicazioni_scheda_permessi`, relativo ai permessi delle comunicazioni email: MD5 `afca0c41b07273fa8d6903390d69f5cc`, identico agli statement remoti ignorando i newline finali. Anche questo riallineamento aggiunge soltanto il file storico, senza eseguire SQL in produzione.

L'ulteriore verifica ha rilevato la migrazione concorrente già applicata `20290717170000_riba_ritiro_qualunque_riferimento`. Recuperato anche questo file storico: MD5 `a866ddb595ba90e128a851b5795171fd`, senza rieseguirlo. I dieci file recuperati documentano operazioni preesistenti di altre sessioni; non sono nuove operazioni bancarie del collaudo OCR.

## Verifiche del rilascio

- Suite allargata computo/fabbisogno/lingue/UI/SQL: 940 passati e uno escluso condizionalmente perché richiede `COMPUTO_SOURCE_JSON`, non configurato. La prova specifica della pagina OCR aggiunge sette casi nuovi, verificati insieme alle quattro regressioni di routing.
- Dieci test del banco su budget, costi ignoti, duplicati, helper reale, dati mancanti e rifiuto delle risposte troncate.
- Suite OCR completa del gestionale, incluso il nuovo controllo pagina: **944 test superati in 63 file**. Le suite si sovrappongono: questi numeri non vanno sommati alla suite computi per dichiarare un numero di casi distinti.
- Cinque controlli PostgreSQL 17 effimero con due connessioni concorrenti: lock realmente osservato e nessun duplicato.
- TypeScript selettivo: zero diagnostiche in nove file. Non equivale al controllo globale, demandato anche alla CI del rilascio.
- Il primo controllo globale ha trovato sedici diagnostiche nuove nelle fixture: array/null senza tipo e dichiarazione del modulo MJS mancante. Aggiunti tipi espliciti e contratto `.d.mts`, senza cambiare la logica applicativa o alzare la baseline. Verifica selettiva dei sei file interessati: zero diagnostiche con tipi Node; 108 regressioni passate in cinque file. Il controllo globale deve comunque riuscire nella CI del commit finale.
- `deno check` della vera funzione con lock congelato passato. Avviso relativo a canvas non installato nel controllo statico, senza esecuzione di OCR locale.
- Lint del frontend modificato senza errori; lint esplicito del server senza errori, con avvisi preesistenti di tipi `any` e codice non usato, documentati nel log.
- La build completa e i controlli globali vanno verificati sullo SHA effettivamente pubblicato: non usare le build dei cicli precedenti come prova del rilascio attuale.

La CI completa del codice applicativo finale `3f60b4347abfe274851dd97eb4a2938d88a59193` è riuscita (run `46697445322`), inclusi TypeScript globale, lint, tutte le suite, ricostruzione offline del database e deploy Edge Functions. Cloudflare Pages ha confermato il relativo deploy riuscito. L'ultimo riallineamento storico dei permessi email non modifica i sorgenti applicativi.

Ricevute e confronti locali: `/Users/andriciuc/outputs/computi-prova-ai-20261201/live`. Il collaudo UI locale precedente e i limiti dei sette documenti sono descritti in `computi-pubblici-evoluzione-20261201.md`.
