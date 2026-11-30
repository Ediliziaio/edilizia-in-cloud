# Lettura documenti e OCR — verifica del 30 novembre 2026

Verifica su main `0671ccb17`, configurazione del router e metadati delle funzioni
attive nel progetto del gestionale. Le interrogazioni in produzione sono state
di sola lettura; i test usano dati sintetici e non chiamano provider AI.

## Flusso attuale

1. L'utente carica il documento dal desktop, dall'app di cantiere o da WhatsApp.
   I DDT persistenti conservano originale, impronta del contenuto e stato di
   lavorazione. La copia HEIC/HEIF per la lettura viene convertita in JPEG.
2. Nei flussi dedicati il tipo è già noto. L'importazione generale classifica
   prima il documento e sceglie un estrattore o indirizza al modulo appropriato.
3. I PDF con testo sufficientemente completo vengono letti come testo. Se una
   pagina è illeggibile, manca testo o non sono state ispezionate tutte le pagine,
   si conserva la lettura visiva del file. Questa ottimizzazione usa normalmente
   fino a 20 pagine e 120.000 caratteri; non è un limite universale dell'OCR.
4. L'AI estrae campi strutturati. Nel DDT: numero, date, mittente e destinatario,
   destinazione, vettore, colli/peso, righe merce, quantità, unità, prezzi eventuali,
   totali e riferimenti. Le istruzioni chiedono di conservare annotazioni e di
   non inventare prezzi o unità assenti.
5. Controlli deterministici segnalano dati mancanti, quantità non positive,
   incongruenze fiscali, date e totali. Il sistema propone associazioni con
   fornitori, ordini e commesse; l'utente verifica e conferma la registrazione.
6. La coda DDT riprende lavori interrotti, conserva gli errori e ritenta quelli
   transitori, con un massimo di cinque tentativi. L'originale resta disponibile.

## Tipi e formati

| Famiglia | Percorso attuale |
| --- | --- |
| DDT italiani e CMR | Estrattore specializzato, righe merce e dati di trasporto; confronto con ordini e verifica prima della registrazione |
| Fatture cartacee/PDF, scontrini e ricevute | Lettori dedicati per estrarre dati e proporre la registrazione |
| Fatture XML | Importazione strutturata dedicata, separata dall'OCR |
| Computi, preventivi e listini | Estrattori e importatori dedicati; nell'importazione smart anche Excel, XPWE e DCF |
| Contratti e varianti | Flussi dedicati e schemi di estrazione delle commesse |
| Polizze, libretti, documenti aziendali, schede tecniche, verbali e documenti PA | Lettore generico con schemi specifici; alcuni ingressi passano dai moduli dedicati |
| Biglietti da visita e tabelle di finanziamento | Estrattori dedicati |
| Documenti di identità | Il classificatore li riconosce, ma non avvia automaticamente l'estrazione |
| Tipi non riconosciuti | Revisione manuale o estrazione generica, secondo il flusso |

L'importazione smart accetta PDF, JPG/JPEG, PNG, HEIC, WebP, XLS/XLSX, XPWE e DCF.
Non equivale a supportare qualsiasi formato in ogni modulo. Il percorso DDT
persistente accetta ulteriori immagini, fra cui HEIF e BMP, fino a 12 allegati
e 18 MiB complessivi. La finestra smart accetta fino a 50 MiB, ma la
classificazione e diversi estrattori hanno un limite di 18 MiB.

## Configurazione e riscontri online

- Il task `pdf_vision_extract` ha primario `google/gemini-2.5-flash`, seguito da
  `anthropic/claude-haiku-4.5` e `openai/gpt-4o-mini` come fallback. Alcuni flussi,
  fra cui i contratti, scelgono esplicitamente un altro modello.
- Estrattori DDT, classificatore, analizzatore, lettore generico e coda persistente
  risultano attivi. È stata verificata anche la normalizzazione nella versione
  distribuita di `ddt-ai-extract` (v90).
- Nei sette giorni esaminati il task registra 91 chiamate Gemini riuscite, con
  media 6,8 secondi; altre cinque chiamate riuscite usano modelli Anthropic.
  Sono esiti tecnici del task, non una misura dell'accuratezza dei campi letti.
- La coda conserva anche errori storici. I 23 lavori desktop in errore nel periodo
  di 30 giorni hanno ultimo aggiornamento il 23 novembre: questo dato da solo
  non dimostra un guasto presente né una percentuale di accuratezza.

## Correzione preparata in locale

`normalizeDdtPayload` usava `Number(...)`: `"1.234,56"` diventava `null`,
`"1.000"` diventava `1`, lo zero diventava assente e un booleano poteva diventare
una quantità. La confidenza non numerica poteva inoltre diventare `NaN`.

La correzione riusa il parser numerico dei controlli, rifiuta valute/unità nei
campi numerici, conserva zero e segno per la revisione e restituisce una
confidenza finita. Quantità assenti restano `null`; zero e valori negativi
continuano a essere segnalati dai controlli. La correzione non è pubblicata.

Validazione locale: 214 test passati in 12 file, inclusi 25 casi della nuova
regressione; lint dei due file modificati e controllo semantico TypeScript mirato
superati. La riproduzione precedente alla correzione falliva in 10 casi.
Il banco temporaneo abilita la sola cartella delle dipendenze condivise per i
test Vite: nessuna modifica alla configurazione di produzione.

## Miglioramenti prioritari

1. Rilettura mirata dei DDT incompleti: il fallback tecnico esiste, ma una risposta
   JSON formalmente valida con righe mancanti non comporta una rilettura accurata
   uniforme in tutti gli ingressi.
2. Evidenza delle estrazioni DDT: restituire pagina e posizione del dato, per
   evidenziare sull'originale la riga corrispondente al campo selezionato.
3. Uniformare formati, limiti e messaggi fra importazione smart, desktop, app e
   WhatsApp, dichiarando il limite prima del caricamento e proponendo la divisione.
4. Rafforzare i controlli di completezza sulle tabelle lunghe e sul motivo di
   fine generazione: il lettore generico verifica esplicitamente `finish_reason`,
   mentre il lettore DDT non applica lo stesso controllo. Il parser condiviso
   rifiuta già il JSON troncato, ma questo non prova che tutte le righe siano state lette.
5. Banco di documenti annotati: misurare esattezza di numero, data, quantità,
   unità e righe per scansioni, foto storte, CMR e documenti senza prezzi.
   La confidenza dichiarata dal modello non sostituisce questa misura.

## Codice principale

- `supabase/functions/document-ai-router/index.ts`
- `supabase/functions/ai-document-analyzer/index.ts`
- `supabase/functions/ddt-ai-extract/index.ts`
- `supabase/functions/ddt-documenti-processa/worker.ts`
- `supabase/functions/_shared/documentoTestoPrima.ts`
- `supabase/functions/_shared/estrazioneDdt.ts`
- `supabase/functions/_shared/controlliDocumento.ts`
- `src/lib/documenti/smartDocumentImport.ts`
- `src/lib/ddt/documentiPersistenti.ts`
- `src/lib/ddt/preparaDocumento.ts`

I test verificano regole, conversioni e flussi simulati. Non certificano la
qualità OCR su documenti reali non ancora confrontati con una trascrizione corretta.
