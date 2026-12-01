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

## Correzione delle quantità

`normalizeDdtPayload` usava `Number(...)`: `"1.234,56"` diventava `null`,
`"1.000"` diventava `1`, lo zero diventava assente e un booleano poteva diventare
una quantità. La confidenza non numerica poteva inoltre diventare `NaN`.

La correzione usa un parser numerico condiviso fra normalizzazione e interfaccia, rifiuta valute/unità nei
campi numerici, conserva zero e segno per la revisione e restituisce una
confidenza finita. Quantità assenti restano `null`; zero e valori negativi
continuano a essere segnalati dai controlli.

Validazione locale: 214 test passati in 12 file, inclusi 25 casi della nuova
regressione; lint dei due file modificati e controllo semantico TypeScript mirato
superati. La riproduzione precedente alla correzione falliva in 10 casi.
Il banco temporaneo abilita la sola cartella delle dipendenze condivise per i
test Vite: nessuna modifica alla configurazione di produzione.

## Implementazioni della release

- Seconda lettura accurata per DDT, carico rapido magazzino, ODA e fatture se quantità/unità/tabelle/pagine o totali richiedono verifica. Una sola rilettura, entro 135 secondi complessivi; quando esistono fonti si inviano solo le pagine interessate. JSON troncati sono rimborsati e non accettati come letture complete.
- I valori discordanti diventano proposte esplicite. Una seconda tabella non può perdere righe né sostituire un documento/fornitore diverso. Le modifiche manuali prevalgono.
- Nuovo DDT invia tutte le fotografie e tutte le pagine PDF in un documento di lettura unico: ordine, rotazioni PDF ed EXIF JPEG conservati, risposte tardive ignorate e data modificata manualmente protetta.
- Pagina e citazione per campo/riga nell’editor DDT. La posizione AI è indicativa; sui PDF con testo si cerca una citazione esatta univoca prima di ricavarne la geometria. Indici assegnati dal programma mantengono le fonti dopo il riordino.
- Avvisi locali conservativi su risoluzione, contrasto e possibile scarsa nitidezza. Non certificano l’assenza di riflessi o tagli. Originale conservato, copie HEIC/BMP distinte; nessun filtro aggressivo sui numeri.
- PDF/foto 18 MiB, formati nativi Excel/XPWE/DCF 50 MiB, controlli sui byte effettivi e sull’originale. Un PDF grande non viene più chiamato automaticamente computo.
- Memoria azienda/fornitore per correzioni confermate di codice, descrizione e unità; nessuna memoria di quantità, prezzi, importi, date o dati fiscali. Applicazione e rimozione esplicite, permessi verificati anche dal database.
- Confronti ordine/DDT senza equivalenze implicite fra colli, pezzi, peso o superficie. Guardia server aggiunta anche al vecchio percorso di registrazione, prima di somme/scritture, con controllo tenant e rollback.
- Fatture con lettura incompleta o proposte discordanti sospendono `auto_create`, anche quando richiesto. Nell’importazione massiva non vengono selezionate né registrate: gli avvisi restano visibili e il documento passa al modulo manuale. Doppioni e avvisi solo informativi conservano il proprio comportamento. Quantità e importi italiani sono normalizzati anche nel contratto fattura; un valore mancante non diventa zero.

Validazione aggregata locale: 560 test su 53 suite superati (prima degli ultimi affinamenti UI e dei controlli ODA), comprese migrazioni eseguite realmente in PGlite e gestori reali con servizi simulati. Controllo Deno dei sei ingressi modificati superato. Le due migrazioni OCR sono applicate con versioni 20290713100000 e 20290713110000, dopo le versioni già presenti in produzione; RLS, privilegi e guardia arrivi verificati, nessun nuovo tipo di avviso di sicurezza. Il banco `scripts/fixtures/ocr` contiene DDT multipagina, CMR, foto inclinata, ODA e fattura sintetici con risultati attesi. Le prove AI reali e lo stato del deploy vanno riportati nel verbale di rilascio: questi test da soli non certificano l’accuratezza di un provider.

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

## Affinamenti dopo le prove reali nel gestionale

Nella Demo Azienda 2, senza registrare documenti aziendali, il lettore online ha restituito:

- DDT PDF di due pagine: quattro righe, 1000 pz / 12,5 mq / 0,75 ml / 2 conf.
- CMR: 1250,5 kg e 3 colli, senza prezzi inventati.
- Ordine con sconto: prezzo netto 18, imponibile 250, IVA 55, totale 305.
- Foto della sola prima pagina: due righe visibili; seconda pagina mancante segnalata anche dopo la rilettura.
- Due fotografie: quattro righe e fonte della quarta riga aperta correttamente sulla seconda foto.

Le prove hanno evidenziato due problemi ulteriori: la testata legacy sommava unità diverse e il prompt fattura poteva indurre ad aggiungere IT alla partita IVA estera. La prima fattura di prova è rimasta bloccata nell’anteprima, senza scrittura contabile.

La correzione mostra gruppi separati per UM in editor, liste, magazzino e OdA, con prerequisiti di ricezione ricavati dalle righe/consegne e nessuna somma di dimensioni incompatibili. La migrazione 20290713120000 mantiene la compatibilità della colonna legacy e protegge i controlli concorrenti: righe e movimenti restano autorevoli. Si applica dopo l’uscita del frontend aggiornato. Una lettura incompleta propone lo stato atteso e il carico disattivato, rispettando le scelte già modificate dalla persona.

Il prompt fattura ora conserva il prefisso nazionale del fornitore e usa una versione cache distinta; la prova reale viene ripetuta dopo il rilascio di questa correzione. I download delle immagini ufficiali del banco SQL hanno tentativi limitati e timeout, dopo errori transitori osservati sui runner; un fallimento persistente continua a bloccare il controllo e non espone l’output SQL.
