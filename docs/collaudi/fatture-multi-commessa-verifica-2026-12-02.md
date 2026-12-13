# Ulteriore verifica fatture e incassi

Stato: modifiche locali, non pubblicate; il ciclo completo non è ancora verificato per il rilascio.

## Correzioni locali

- La deduplicazione nel riepilogo commessa e nel registro vendite distingue i tipi fiscali. Una fattura e una nota di debito con gli stessi dati non sono più accorpate; sono riconosciuti gli alias XML usati dall'app.
- Per una scadenza con costo ripartito tra più commesse la tesoreria segnala che l'attribuzione è da completare, evitando di perdere o creare centesimi nell'arrotondamento. La ripartizione automatica resta da implementare con una fonte verificabile, non è stata simulata.
- L'aggiornamento finanziario invalida anche le tre query delle rate nel portale cliente, evitando che un'altra scheda lasci dati precedenti in vista.
- La vecchia funzione per le rate del cliente segnala esplicitamente i piani da verificare. Il nuovo riepilogo distingue le rate dei piani sani da quelli incerti. I permessi dei proprietari delle funzioni sono adattati anche quando la migrazione è applicata da un altro ruolo.
- Il dettaglio dei documenti di credito per una singola commessa limita il controllo alle fatture che la riguardano, pur mantenendo tutte le quote della fattura nel calcolo.
- È in sviluppo un'importazione delle fatture emesse multicorpo che salva insieme tutti i documenti; non è ancora pronta per il rilascio, perché rimangono da verificare la concorrenza fra fonti e lo storage reale.
- Un incasso parziale senza imputazione certa su una fattura condivisa non viene più presentato come importo effettivamente incassato da ciascuna commessa. Il riepilogo mostra un avviso specifico, tradotto nelle lingue supportate; l'attribuzione effettiva resta da implementare.

## Problemi ancora aperti

1. La protezione della funzione storica è stata aggiunta localmente; resta da verificare la compatibilità dei client e delle migrazioni nell'ambiente di rilascio.
2. La corrispondenza tra fatture native e importate non è accertata per ogni fonte, specialmente per XML multicorpo; confrontare solo campi fiscali o numero/data non prova sempre che siano lo stesso documento. Va inoltre verificato il caso di due copie entrambe importate senza corrispettivo nativo. Occorre un legame verificabile e la riconciliazione degli incassi collegati.
3. Il calcolo aziendale può fallire anche su una commessa sana se un'altra fattura è ambigua; il prototipo che isola la commessa non è integrato in tutte le tipologie e i riepiloghi globali.
4. Lo storno del primo di due incassi su due scadenze può fallire per il vincolo sulla prima nota. Un prototipo mantiene le imputazioni per movimento, ma una prova concorrente ha individuato un possibile blocco tra incasso e storno: occorre uniformare anche l'ordine dei blocchi del percorso bancario prima di integrarlo.
5. Non è ancora attiva un'idempotenza end-to-end degli incassi né un registro storico completo; i prototipi isolati non dimostrano l'assenza di duplicati nell'app.
6. La ripartizione proporzionale di un incasso parziale fra commesse non dimostra l'effettiva destinazione del pagamento. Le operazioni e le visualizzazioni devono usare quote di incasso esplicite e verificate, oppure indicare l'incertezza.

## Verifiche

Suite mirata su tipologie fiscali, proiezioni tesoreria e aggiornamento viste: 61 test su 5 file superati. Una suite precedente alla modifica ha superato 216 test in 23 file. Le migrazioni sono state provate su PostgreSQL locale senza aziende in una transazione annullata; non sono state applicate in produzione. Vanno ripetuti i test integrati e nell'app su tutte le modifiche prima di un eventuale rilascio.

Un'ulteriore prova PostgreSQL con dati sintetici e transazione annullata ha verificato che il vecchio endpoint segnala un piano incerto e il nuovo distingue un piano sano da uno incerto. Nel clone è stato necessario un permesso temporaneo aggiuntivo per un'altra funzione preesistente, dovuto ai proprietari diversi delle funzioni: la prova non sostituisce la verifica dei permessi nell'ambiente di rilascio.

Sulle modifiche attuali sono passati 172 test mirati in 16 file, 41 test dell'importazione XML dopo la protezione multicorpo e il controllo tipi senza errori. I prototipi isolati di rate per singola commessa coincidono con i riepiloghi aziendali nei casi provati senza movimenti, incluse vendite immobiliari e commesse a misura; non sono integrati e non verificano ancora gli incassi effettivi.

Dopo l'aggiunta della guardia sugli incassi parziali sono passati 176 test mirati in 17 file. Nuove prove PostgreSQL nel clone hanno confermato che la commessa sana può leggere i propri crediti mentre una commessa con quote incerte viene bloccata e che un incasso parziale su due commesse non viene mostrato come certo; le transazioni sono state annullate.

Nell'app locale, su due commesse sintetiche della demo isolata, è stato riaperto il dialogo di creazione fattura: il piano regolare consente la creazione, mentre il piano incerto e un errore simulato di verifica la disabilitano. La prova non ha inviato scritture di fatture; non rappresenta una prova completa di emissione o incasso.

Un'ulteriore prova nell'app ha simulato la risposta del servizio per un incasso parziale senza attribuzione: compare l'avviso specifico e il riepilogo incerto è nascosto, senza scritture sui documenti. È una simulazione della risposta, non una registrazione di incasso end-to-end.

Altri prototipi, non integrati, hanno superato simulazioni con storno di incasso immobiliare, bonifico ripartito e bonifico parlante e con due documenti XML salvati nella stessa transazione. Una revisione ha però rilevato che il registro delle quote economiche deve essere aggiornato anche dagli accessi diretti alle RPC; la soluzione XML deve inoltre verificare l'identità dell'utente e l'origine dei dati senza consentire di aggirare i controlli dell'Edge. Queste prove non dimostrano ancora l'assenza di duplicati tra canali diversi.

La variante XML multicorpo locale salva tutte le testate e righe nello stesso statement; nel clone PostgreSQL sono stati verificati rollback su errore, ordine dei documenti, permessi, caso senza righe e distinzione di anno, DDT e cestino. Il dialogo distingue file da fatture confermate; 142 test mirati passano. La prova del servizio simula l'identità verificata, non esercita l'Edge HTTP o Storage reali. I file P7M vengono letti senza verifica crittografica della firma e non provano l'invio allo SDI. Una risposta persa può lasciare un file orfano: non esiste ancora una procedura automatica verificata per eliminarlo senza toccare allegati condivisi.

La protezione incrociata tra sorgenti resta incompleta: in due transazioni simultanee nel clone, l'importazione XML e la creazione nativa hanno potuto inserire lo stesso numero in archivi differenti; entrambe le transazioni sono state annullate. Numero e data non sono una prova generale di identità: anno, serie e tipo non sono sempre ricostruibili dagli archivi storici e l'identificativo SDI può mancare. Non è stato applicato alcun registro unico basato su una chiave presunta. Il candidato non è pronto per il rilascio finché la concorrenza e le prove end-to-end non sono risolte.

Aggiornamento locale: il candidato conserva l'indice del corpo nel file condiviso, distingue gli identificativi di fattura e nota di credito e riconosce i vecchi identificativi. Uno storico senza file originale non viene più collegato automaticamente sulla base di campi coincidenti: la provenienza richiede verifica. Sono passati 166 test mirati e il controllo Deno; il cestinamento di un corpo è stato verificato solo come permanenza del riferimento dell'altro corpo nel database, non come prova sullo Storage reale. La corsa fra sorgenti resta aperta e blocca il rilascio.

La bozza locale del registro incassi 14100 è intenzionalmente bloccata. Su un clone dedicato e un servizio PostgREST reale sono stati provati incasso con quote 20/10, ripetizione dopo risposta persa, storno e saldi delle due commesse nell'app. Le verifiche hanno inoltre individuato e corretto nella bozza un riferimento bancario alla rata sbagliata. Restano da completare e verificare la scelta delle quote nei flussi banca/effetti, lo stato degli effetti dopo storno e la revisione indipendente della versione finale.

La bozza locale 14200 sulle collisioni è anch'essa intenzionalmente bloccata. Le simulazioni hanno verificato segnalazione e conferma esplicita di documenti distinti, ma il controllo deve essere portato in tutti i riepiloghi reali; la riconciliazione di copie dello stesso documento e il censimento storico non sono ancora completati. Nessuna delle due bozze è stata applicata in produzione.

La bozza bloccata 14200 prova un registro di possibili corrispondenze, che non dichiara identici i documenti. Nel database sintetico dedicato due transazioni con commit, in entrambi gli ordini XML/nativo, producono una segnalazione da verificare. Sono stati provati anno, tipo, serie, provider, dati storici incerti, conferma esplicita «distinti», audit, versioni obsolete e isolamento tra due aziende. Una RPC paginata sperimentale protegge il registro vendite e il relativo lettore locale non deduce più l'identità dai campi. La vista contabile esistente continua invece a sopprimere automaticamente righe con numero/data/tipo coincidenti; la sostituzione e la protezione degli altri lettori non sono state completate. Una vista con sola guardia per riga non è sufficiente: con RLS può restituire zero righe senza eseguire il controllo. La lettura va protetta esplicitamente nello stesso statement o funzione e verificata con i ruoli effettivi.
