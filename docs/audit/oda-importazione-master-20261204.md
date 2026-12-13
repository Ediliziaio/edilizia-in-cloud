# Audit e miglioramenti importazione ordini d'acquisto — 4 dicembre 2026

Questo documento riguarda il solo ramo importazione ODA del master fatture/acquisti. Non certifica il rilascio complessivo. Tutto il lavoro è stato eseguito nella copia locale condivisa, senza dati aziendali reali, apply, commit, push o deploy da questa attività.

## Stato precedente preservato

Il ciclo acquisti aveva già creazione manuale e da materiali di commessa, catalogo/listino fornitori, lettura documentale assistita, collegamenti deterministici XML fattura–ODA–DDT, ricezioni parziali, destinazioni divise fra commesse e magazzini e ricezione autonoma idempotente. Queste infrastrutture sono riutilizzate.

Il dialog di importazione inseriva però testata e righe in due richieste indipendenti; il documento della commessa era registrato successivamente. Una risposta incerta poteva lasciare una testata parziale o generare un'altra bozza al nuovo tentativo. La comparazione dei totali non richiedeva approvazione. La lettura non era annullabile e il normalizzatore limitava silenziosamente a 300 righe.

## Implementazione locale

- Un solo dialog di lettura/revisione, raggiungibile anche dalla lista generale con «Importa da PDF, foto o Excel / CSV». La creazione manuale generale e la sua numerazione restano disponibili.
- Excel XLSX/XLSM e CSV/TSV tramite i lettori già installati, senza AI. Header riconosciuti, fornitore e riferimento univoci, quantità e prezzi distinti dagli importi, aliquote e codici, riepiloghi espliciti. Più fornitori/riferimenti/date non vengono fusi silenziosamente.
- Percentuali e sconti fissi di riga rimangono campi espliciti; totale e IVA usano il motore canonico `economiaOda`. Un prezzo dichiarato già netto non viene scontato due volte. Prezzi fino a quattro decimali e IVA/percentuali/sconti fissi fino a due sono verificati prima del salvataggio.
- Parser PDF nativo conservativo prima del lettore assistito: accetta soltanto tabelle con intestazioni riconoscibili e confini di cella completi, ripetuti su ogni pagina. Rifiuta strutture ambigue e immagini estese. Gli altri PDF/fotografie continuano a usare lo stesso servizio OCR/AI esistente.
- Normalizzatore fino a 1.000 righe; l'eccedenza è dichiarata con `lettura.incompleta`, e il dialog non presenta una lettura incompleta come importazione completa.
- Lettura annullata su chiusura/sostituzione/identità e timeout di 145 secondi, incluso segnale al fetch. Gli errori lasciano disponibile l'inserimento manuale e non provocano scritture ODA.
- Revisione obbligatoria di fornitore, righe e importi per i documenti; qualsiasi modifica invalida la conferma precedente. Codice fornitore, unità, IVA e sconti importati sono correggibili.
- Correzioni testuali con lo stesso componente, API e registro delle bolle: descrizione/codice/unità, proposte e memorizzazione soltanto su clic. Prezzi, quantità, IVA e totali non entrano nella memoria.
- Creazione atomica di testata, righe e registrazione allegato di commessa. Per acquisti generici il documento è nel percorso aziendale acquisti già autorizzato, con `stageCommercialUpload` e finalizzazione della testata; nessuna nuova policy o bucket.
- Richiesta salvata in sessionStorage prima del comando, con ID stabile e payload originale. Esito incerto: nuova creazione bloccata e azione «Recupera esito». Il recupero ripete la medesima richiesta e non esegue un altro upload.
- ID richiesta e impronta SHA256 del payload canonico sigillati dal server. Il sigillo controlla attore, bozza propria, appartenenza, acquisti/modifica commesse, sola lettura/blocco/cliente esterno e accesso commerciale attuale; confronta testata e tutte le righe economiche prima di annotare l'identità. Raw INSERT dei metadati respinto; identità sigillata immutabile.
- Impronta del file usata come deduplica assistiva per azienda, senza pretendere che l'hash del client attesti l'autenticità del contenuto. Stesso documento su altra commessa/fornitore: conflitto esplicito; stessa destinazione: apertura dell'originale senza modificarlo. Originale privo di righe: errore esplicito, non falso successo.

## Migrazione e rilascio

`20290811120000_oda_documento_creazione_atomica.sql` è stata creata con Supabase CLI e rinominata alla versione riservata. Dipende dal contratto economico `20290811110000` per gli sconti fissi/esclusioni. Aggiunge tre colonne nullable e indici unici, un trigger di protezione e due funzioni finite. Nessun backfill o UPDATE dei documenti precedenti.

La RPC pubblica di creazione è invoker: le INSERT continuano a essere soggette alle policy native. Il sigillo definer modifica soltanto i metadati di creazione dopo la verifica completa; non concede scritture economiche arbitrarie. Nessun grant sulle tabelle di base viene ampliato.

Per il rilascio occorrono replay completo della storia, controlli TypeScript/build integrati, deploy coordinato della migrazione, del lettore documentale e del frontend. Il parent mantiene la responsabilità del rilascio. Il rollback frontend può mantenere lo schema additivo: non eliminare le identità già sigillate, perché servono al recupero e alla deduplica.

## Verifiche eseguite

Lotto finale: 14 file, **177 test PASS** (importazione, revisione, correzioni, isolamento, storage commerciale e documenti non fidati). ESLint dei moduli modificati: zero errori; la pagina generale conserva quattro warning hook preesistenti fuori dal delta.

PostgreSQL 17 locale con due connessioni reali: medesima richiesta concorrente produce una sola testata/riga/allegato; richiesta diversa stesso file converge sull'originale; errore sulla seconda riga annulla l'intera creazione; accesso anonimo negato. Script: `scripts/test-oda-documento-native.mjs`, su cluster temporaneo con dati sintetici e socket privato. Nessun accesso alla produzione.

I test includono raw INSERT forgiati, richiesta con payload diverso, ordine vuoto/altrui, sola lettura, revoca acquisti/accesso commerciale, campi economici manipolati, precisione non rappresentabile, ripresa dopo reload, doppio clic, timeout/abort reali del fetch simulato, risposta malformata, foto illeggibile e istruzioni malevole trattate come testo. Non sono state effettuate chiamate AI a pagamento.

Il TypeScript completo è delegato al controllo integrato del parent: un primo tentativo locale con heap 6 GiB è terminato per memoria, senza certificare il controllo dei tipi. Non è stato eseguito un secondo compilatore completo concorrente.

## Limiti residui espliciti

- Il formato binario XLS richiede conversione in XLSX o CSV; il progetto dispone di ExcelJS, non di un lettore BIFF/SheetJS già installato.
- CSV multilinea supportato mediante PapaParse già installato; virgolette o delimitatori non validi interrompono la lettura senza importazioni parziali. Uno sconto esplicito non viene eliminato perché il totale di riga è ambiguo: la differenza rimane da verificare.
- PDF strutturati complessi o scansioni richiedono il servizio assistito oppure compilazione manuale. Il parser nativo intenzionalmente non deduce colonne ambigue.
- La riconciliazione contabile ODA già presente confronta valori aggregati e documenti collegati. Non costituisce un abbinamento completo riga-per-riga molti-a-molti fattura/DDT/ordine. Per completarlo occorre censire e verificare lo storico dei collegamenti, definire allocazioni quantitative e monetarie e collaudare resi, note di credito e fatture cumulative senza modificare automaticamente gli importi corretti.
- Gli upload precedono la transazione del database. Un upload riuscito seguito da rifiuto definitivo, o un nuovo upload di file già importato, può lasciare un oggetto non collegato. Non viene eliminato automaticamente un file dopo un esito di rete incerto, per non cancellare allegati di una creazione effettivamente riuscita. L'eventuale pulizia richiede verifica dei riferimenti autorevoli.
- La creazione di un nuovo fornitore rimane il comando esplicito già presente: va verificata separatamente l'idempotenza del relativo endpoint in caso di risposta incerta.
- Le prove UI di questa attività sono locali con dati sintetici/mocks. Non si dichiara un collaudo di scrittura su aziende reali o un benchmark generale della produzione.
