# Ricerca documentale — proposta locale P0 ed estensioni operative

`engine.sql` è uno script sperimentale verificato nel PostgreSQL WASM PGlite locale. Non è una migrazione Supabase: nessuna esecuzione remota, pubblicazione o modifica del database di Demo Azienda 2 è implicita. Il laboratorio può caricare una copia locale autorizzata dei documenti dimostrativi.

## Contratto e fonti

RPC `search_invoice_documents(company_id, direction, query, limit=25, offset=0)` con direzione `ricevute`/`emesse`, query versione 1 prodotta da `shared/search/query.ts`, massimo 400 caratteri, 20 termini/frasi/esclusioni, 10 filtri, 100 risultati/pagina e offset 10.000. Query vuote, versioni mancanti e filtri senza termini validi sono rifiutati sul server. SQL parametrizzato; nessuna query dinamica costruita dal testo utente.

Le fonti sono `fatture_ricevute` (righe JSON e XML del solo `indice_corpo`), `documenti_fiscali` (righe JSON e riferimenti strutturati) e `invoices` + `invoice_lines`. Le note di credito mantengono il proprio tipo. Fonti e identificativi rimangono distinti: non si deducono duplicati fiscali dalla somiglianza.

Una riga o un campo originale è un'unità. I termini devono corrispondere nella stessa unità; non si uniscono caratteristiche di prodotti diversi né righe vicine senza un collegamento verificato. Filtri di documento si combinano con filtri della medesima riga. I riferimenti XML di testata sono distinguibili dalle righe; non si inventa una relazione riga-DDT. L'originale non cambia.

La tabella privata è una cache ricostruibile di testo, token e piccoli dati tecnici XML derivati, non una fonte contabile. Totali/stati provengono dalle tabelle originali a ogni query. Prezzi/IVA di righe JSON e importate provengono dalle righe originali; per XML senza righe JSON una proiezione minima, transazionale e dichiarata conserva prezzo, imponibile, IVA e codici, evitando di rileggere XML a ogni ricerca. Nessun dato di `company_costs` o marginalità interna viene copiato.

Un singolo termine numerico cerca anche importi NUMERIC esatti: prezzo unitario, imponibile/totale riga e totale/imponibile/IVA documento, dichiarando il campo. Non si scambia quantità per prezzo. I filtri `prezzo`, `iva`, `importo` eseguono confronti numerici. Il filtro `importo` indica il totale documento; non indica il residuo.

Ranking: riga originale 100, campo originale del documento 60, allegato/OCR documentale 50, documento collegato 40; sequenza esatta di token su una fonte originale +20, corrispondenza monetaria originale 90. Gli allegati e le righe collegate non ottengono il bonus di riga fatturata. Nessun premio per il numero di righe. Ordinamento stabile `score DESC, data DESC, id, source`; 5 anteprime per documento e `match_count` completo. Una ricerca solo per filtri documentali mostra un'unica evidenza `filtri_documento`, non tutte le righe come se il loro testo fosse stato cercato.

## Allegati, OCR acquisito e relazioni esplicite

I metadati degli allegati provengono dalle FK dirette di `fattura_allegati`. Il testo viene riutilizzato da `document_analysis_results.raw_text` soltanto quando coincidono azienda, bucket fisso `fatture-allegati` e percorso, e l'analisi più recente ha stato reale `success`. `related_entities` contiene suggerimenti, non collegamenti confermati, e non viene usato; neppure l'intero JSON di campi proposti viene trasformato in testo originale. Stato pending/processing/failed/review_required non autorizza il riuso silenzioso di una vecchia lettura. Il watermark privato di versione conserva solo identificativi e timestamp: eliminare l'ultima analisi non resuscita una vecchia versione. Non dimostra che un file binario sovrascritto fuori dal flusso sia identico all'ultimo analizzato; il file deve essere nuovamente acquisito dal percorso documentale autorizzato.

Il testo OCR dell'intero allegato è una corrispondenza documentale, non una riga di prodotto: «tubo 30x30» e «pannello 20x20» nello stesso allegato non diventano una riga esatta «tubo 20x20». Nessun nuovo OCR, download, parser remoto o chiamata AI parte durante la ricerca.

Per le ricevute, i percorsi ammessi sono FK `fattura_ddt.ddt_ricezione_id` → `ddt_ricezione`/`ddt_righe`, e `purchase_order_id` diretto o `fattura_ricevuta_ordini` → `purchase_orders`/`purchase_order_items`. Le fatture native possono ritrovare DDT nativi con FK `ddt_fattura_id`. La profondità è uno: i target non innescano ulteriori attraversamenti, neppure in presenza di cicli. Gli identificativi di target e riga sono canonici; più associazioni verso la stessa riga non moltiplicano i risultati. Un semplice numero XML senza FK resta un riferimento testuale.

Ogni risultato correlato dichiara origine, identificativo, numero e riga quando disponibili. DDT e ordine non attestano fatturazione, consegna o pagamento; il loro prezzo non viene copiato né confrontato come prezzo fatturato. Gli allegati aprono la sezione del documento padre, che contiene l'allegato originale; DDT e ordini usano le route esistenti, e i documenti nativi la lettura `/dettaglio`, senza forzare l'editor.

Le policy controllano a ogni query padre, allegato, analisi, relazione e target, ciascuno con le sue RLS e la stessa azienda. Revocare un accesso o un collegamento rimuove subito snippet, conteggi e paginazione, anche prima di una ricostruzione dell'indice. I lock seguono lo stesso ordine: tutti i genitori ordinati, poi i watermark dei file ordinati, infine l'aggiornamento degli extras. Le prove strutturali non sostituiscono una futura verifica PostgreSQL a connessioni concorrenti reali.

## Date, residui e stato del pagamento

I filtri canonici `data_emissione`, `data_ricezione`, `data_scadenza` e `data_pagamento` confrontano date ISO validate; i periodi relativi e i criteri salvati sono risolti dal parser in base al calendario corrente di Europe/Rome. Una selezione futura di «ultimi 30 giorni» viene ricalcolata alla nuova ricerca. I timestamp di ricezione e pagamento vengono convertiti esplicitamente al giorno italiano; le date documentali pure restano date pure.

`residuo` e `pagamento:pagata|parziale|da-pagare|non-previsto` usano una mappa transitoria calcolata una sola volta per ricerca, soltanto quando servono filtri finanziari. La fonte delle ricevute è la RPC esistente `fatture_ricevute_saldi`, comprese le sue correzioni delle rate segnate senza pagamento registrato; per le emesse è `documenti_fiscali_elenco_operativo`. Le scadenze delle ricevute vengono dalle rate non pagate/stornate registrate, con fallback al piano disponibile. Nessun saldo viene salvato nell'indice. I tipi non pagabili sono riconosciuti con le regole fiscali esistenti: una nota di credito con residuo zero non diventa una fattura pagata. Un dato sconosciuto resta NULL.

Questi filtri richiedono un permesso finanziario lato server (fatturazione, tesoreria, scadenzario, prima nota, report finanziari/controllo, commercialista o amministratore autorizzato). La sola visibilità del documento non basta a dedurre il pagamento attraverso risultati o conteggi. `payment_info` nella risposta è opzionale e proviene esclusivamente dalle fonti autorevoli, non dai testi OCR, dai DDT o dagli ordini.

## Sicurezza e aggiornamento

RPC e vista sono `SECURITY INVOKER`. Le policy della cache ricontrollano le policy delle tabelle originali, comprese quelle di `invoice_lines`: negare una riga importata ne nasconde anche lo snippet. Le funzioni definer di indicizzazione sono in schema privato, senza EXECUTE ad anonimi o utenti autenticati. Nessun utente applicativo può scrivere cache, errori o avviare backfill. Gli spostamenti di una riga fra due fatture acquisiscono i lock advisory delle due fatture in ordine deterministico, così come le modifiche degli identificativi; il laboratorio a connessione singola non costituisce una prova di carico concorrente multiutente.

Trigger sincroni aggiornano la cache nella stessa transazione; nessuna coda asincrona può resuscitare una fattura eliminata. Una modifica a una riga importata aggiorna solo quella riga, evitando ricostruzioni quadratiche negli import. Pagamenti/stati e modifiche ai soli prezzi, quantità, IVA e sconti delle righe JSON non cambiano token e non rileggono l'XML: un fingerprint puro confronta il contenuto lessicale preservando tutti i testi, codici, unità, date, XML e FK. La query restituisce subito i valori finanziari autorevoli aggiornati. I trigger degli allegati e delle fonti collegate usano transition tables AFTER STATEMENT: deduplicano i genitori coinvolti e aggiornano una volta i soli extras per genitore e istruzione, senza ricostruire testata, righe fiscali o XML per ogni riga DDT importata.

L'XML ammette al massimo 8 MiB e rifiuta DOCTYPE/ENTITY. XML malformati, corpi assenti o fuori intervallo vengono marcati `copertura_xml`; le altre informazioni disponibili rimangono indicizzate. Campi oltre 50.000 caratteri e token oltre 400 caratteri sono limitati e marcati `copertura_dati`. Questi marker non vengono mostrati come corrispondenze. La risposta dichiara sempre copertura parziale, senza promettere la completezza degli allegati.

Gli errori imprevisti di indicizzazione sono isolati da `try_index_invoice`: la fattura può essere importata, le unità obsolete vengono rimosse e `index_errors` registra solo SQLSTATE, identificativo, azienda e data. Nessun contenuto documentale o messaggio di errore sensibile viene copiato nei log. La tabella errori è consultabile solo dal proprietario DB. La stessa funzione viene usata dal backfill per recuperare gli errori. Cancellazione esplicita della query e problemi non recuperabili della transazione conservano il comportamento standard PostgreSQL.

## Backfill e ripresa (solo laboratorio/ambiente successivamente autorizzato)

Dopo installazione locale di `engine.sql`, il proprietario esegue batch per sorgente e azienda. Non usare un ruolo browser né una chiave service-role nel frontend.

```sql
select search_private.backfill('ricevute', 'AZIENDA_UUID'::uuid, null, 250);
-- {processed:250,last_id:"..."}
select search_private.backfill('ricevute', 'AZIENDA_UUID'::uuid, 'ULTIMO_UUID'::uuid, 250);
```

Ripetere per `native` e `importate` finché `processed=0`. Il limite ammesso è 1–500; il cursore è l'UUID sorgente, non il numero fattura. Ogni batch va in una transazione separata. Registrare `last_id` solo dopo il commit; dopo un'interruzione ripartire dall'ultimo batch confermato. Ripetere un batch è idempotente: la proiezione è sostituita per documento, non aggiunta con nuovi identificativi. Nuovi documenti con UUID precedenti al cursore vengono coperti dai trigger installati prima del backfill. Non cambiare le regole di normalizzazione durante un backfill: incrementare la versione e ripartire per la nuova versione.

Per errori: il proprietario consulta `search_private.index_errors`, corregge l'ingresso/normalizzatore e richiama `search_private.try_index_invoice(source, document_id)` su un insieme limitato; la riuscita elimina il marker. Nessuna correzione automatica della fattura originale. L'eliminazione consentita della sorgente toglie le unità; il backfill non le ricrea se la fonte non esiste più.

## Timeout, prestazioni e limiti di copertura

Non si usa `SET statement_timeout` dentro la RPC come garanzia della chiamata corrente. Il coordinatore ha verificato in sola lettura un timeout esistente di 8 s sui ruoli API autenticati; il client usa il timeout proprio. Nessun ALTER ROLE globale è introdotto. Il solo helper read-only `financial_context` usa `plan_cache_mode=force_custom_plan`: un confronto locale ripetuto ha dimostrato che il passaggio al piano generico dopo cinque chiamate peggiorava il join dipendente da azienda/anno. La configurazione è limitata alla funzione e il valore del chiamante viene ripristinato; non cambia ruoli, autorizzazioni o impostazioni globali. Il laboratorio prova funzionalità e latenza locale, non dimostra i tempi di PostgREST o di milioni di documenti in produzione.

La ricerca lessicale usa posting privati per token con B-tree `(company_id, token, source, document_id, unit_key)` e un indice per la cancellazione delle unità. Ogni posting ricontrolla le stesse policy della fonte, incluse le righe importate. Il token candidato è scelto deterministicamente dando priorità ai token con cifre e poi ai più lunghi; il confronto completo di tutti i termini avviene sulla singola unità. Il prototipo GIN su array è stato rimosso: sotto le policy RLS il predicato `@>` non veniva anticipato e produceva una scansione sequenziale. Le uguaglianze testuali dei posting consentono invece un Index Only Scan, seguito dalla ricerca tramite chiave dell'unità, senza dichiarazioni LEAKPROOF o bypass di autorizzazione. I posting contengono solo token, numero dei token, presenza di un numero riga e riferimenti, nessun prezzo o testo originale aggiuntivo. Un indice aggiuntivo sul numero di token permette di identificare rapidamente le corrispondenze esatte. La data documentale è duplicata soltanto sull'unità metadata `document`, aggiornata nella stessa transazione e usata da un indice parziale per l'ordine della ricerca. Data, importi e stati restituiti provengono comunque dalle fonti originali.

Per le query frequenti, la ricerca raccoglie prima al massimo offset + pagina + 1 identificativi, poi costruisce le evidenze soltanto per la pagina scelta. Le bande di ranking sono elaborate nell'ordine 120, 100, 90 monetaria, 80, 60, 50 per allegati e 40 per documenti collegati; una rara corrispondenza esatta più vecchia resta prima delle corrispondenze generiche recenti. Ogni banda usa posting diretti se selettiva o metadati in ordine di data con verifiche LATERAL per documento se frequente. Il campione decisionale è limitato a 201 posting visibili. Le uguaglianze fra ID rimangono tipizzate UUID; nessun cast della chiave originale in testo impedisce l'uso del relativo indice. Le ricerche monetarie ricontrollano le righe originali: i test su volumi reali e i piani della configurazione RLS live restano necessari prima del rilascio. Nessun nuovo indice contabile o cancellazione di indici esistenti viene applicato automaticamente.

Copertura ancora esplicitamente parziale: i file senza testo acquisito non vengono riletti e non viene promessa la qualità OCR del contenuto già disponibile. Restano esclusi attraversamenti oltre una relazione, fuzzy search, equivalenze di marca inventate, raggruppamenti automatici delle righe, una ricerca globale di ogni modulo ERP e aggregazioni di storico acquisti/prezzi medi. Il motore non modifica catalogo, magazzino, documenti fiscali o registrazioni di pagamento.

## Verifica e rimozione

```sh
node scripts/test-search-engine.mjs
node scripts/test-search-engine-extensions.mjs
```

Il test crea un database effimero con schema fixture e RLS, applica lo stesso `engine.sql`, prova i casi tecnici/finanziari/XML/sicurezza e misura un volume sintetico locale. I report vengono scritti in `output/search-engine/sql-test-report.json` e `extension-test-report.json`. La seconda matrice prova revoche indipendenti, versioni OCR, collegamenti tra aziende, dati finanziari sconosciuti, permessi, fuso orario, ranking e paginazione. I dati di Demo Azienda 2, se presenti, restano nel file locale escluso da Git.

`rollback.sql` rimuove solo trigger, RPC e schema derivato in una transazione locale; nessuna fattura, riga originale, pagamento, movimento, XML o storico viene modificato. La UI deve mantenere il fallback informativo quando la RPC non è installata. L'eventuale rilascio richiede una migrazione revisionata, test sulla configurazione live e un incarico distinto: qui non è stato eseguito.
