# Scansione delle bolle

## Obiettivo e criteri di rilascio
Ridurre le correzioni manuali su numero, data, fornitore e righe senza perdere timbri, firme o note. Conservare file, ordine, impronta e allegati originali. Una sola chiamata AI per la normale lettura. Nessuna trasmissione durante l'anteprima.

## Piano di lavoro
1. Preparazione locale condivisa. Decodificare la foto orientata, cercare un foglio chiaro su fondo più scuro a bassa risoluzione, verificare i quattro lati e aggiungere un margine. Correggere la prospettiva sulla copia a colori. Se mancano prove sufficienti mantenere tutta la foto. Escludere PDF e immagini già a pieno formato.
2. Integrare la copia di lettura in Nuova bolla e nel caricamento persistente usato da Campo e importazione multipla. Preservare conversioni esistenti, limiti, coda offline e scanner nativi. Consentire in Nuova bolla di verificare la proposta, spostare i vertici, attenuare le ombre o ripristinare l'originale.
3. Verificare geometria, casi ambigui, errori del browser, annullamento, file multipli, persistenza e interfaccia. Collaudare con foto sintetiche, poi su iPhone e Android anche senza rete. Controllare uso di memoria, tempi, rotazione EXIF e ripresa dopo chiusura.
4. Prima di ampliare l'automazione, confrontare 100 DDT autorizzati con gli stessi parametri AI su originale e copia. Stratificare per dispositivo, luce, sfondo, scritte a mano e fornitore. Trascrivere a mano i valori corretti. Misurare riga per riga omissioni, quantità e unità esatte, tempo di verifica, costo e latenza p95. Nessun movimento di magazzino durante la prova. Bloccare il rilascio se si perdono dati ai margini o peggiorano le quantità. Ripristino tramite disattivazione della preparazione automatica e rilettura degli originali.
5. Con risultati favorevoli, riusare la geometria in un processo server con decodifica limitata per email e WhatsApp, rispettando isolamento aziendale, deduplica e budget. Per PDF digitali conservare il testo, per scansioni proporre la rilettura solo delle pagine problematiche. Aggiungere acquisizione guidata web e prove su dispositivi fisici.
6. Valutare rilettura delle singole celle solo con coordinate affidabili, costo esplicito e conferma umana dei conflitti. Estendere per tipo di documento dopo test separati su scontrini, fatture e rapportini. Non modificare foto di danni o allegati generici.

## Uso e verifiche ripetibili

In **Nuova bolla**, attivare **Leggi con l’AI** e scegliere **Regola foto** sulla singola pagina. Trascinare i punti o usare le frecce. **Anteprima** genera una copia locale. **Usa scansione** la approva, **Usa originale** esclude il ritaglio, **Automatico** riattiva il rilevamento. Campo e importazione in blocco usano il percorso automatico. I controlli manuali richiedono un browser con createImageBitmap.

L'automatismo scarta le foto con lato corto inferiore a 700 pixel, i contorni incerti e le copie più pesanti dell'immagine di partenza. Il lato lungo di elaborazione è limitato a 3000 pixel. L'attenuazione delle ombre è manuale. Impostare VITE_SCANNER_DDT_AUTO=false alla build per disattivare il solo automatismo. I file già caricati restano invariati.

Per il collaudo eseguire dalla radice del progetto con le dipendenze installate

```sh
node scripts/prova-scanner-ddt.mjs --ocr
npx --no-install vitest run src/test/logic/foglio.test.ts src/test/logic/ddtRipresaDesktop.test.ts src/test/ui/regolaFoto.test.tsx src/test/logic/preparaPagineBolla.test.ts src/test/ui/newDDTMultipagina.test.tsx
```

La prova browser richiede Chromium e WebKit di Playwright. Omettere --ocr se Tesseract non è installato. Il documento sintetico contiene quattro marcatori rossi presso i vertici e 30 righe con la stessa quantità. Il confronto OCR conta le occorrenze della coppia quantità e unità. Non misura il riconoscimento del fornitore o l'associazione dei valori alle righe del gestionale.

## Estensione ai canali di ingresso

- In Campo via browser e in Nuova bolla, **Scatto guidato** apre la fotocamera su richiesta. Cinque campioni consecutivi con contorno stabile e senza avvisi di qualità avviano lo scatto. La chiusura e il passaggio in background rilasciano la fotocamera. Restano disponibili le modalità manuali e lo scanner nativo di Campo.
- Su WhatsApp il processo di lettura prepara in memoria il singolo JPEG senza alterare l'impronta. In email l'azione manuale **Estrai dati** accetta anche JPEG, PNG e WebP. Il processo automatico continua a selezionare i PDF per evitare spese su firme e loghi. La correzione server opera sui JPEG senza EXIF fino a 4 MB e 2,5 megapixel. Gli altri file seguono la lettura ordinaria.
- In una rilettura mirata già prevista, il lettore DDT può allegare un ritaglio della quantità con la riga circostante. Occorrono un riferimento unico, la pagina richiesta e coordinate normalizzate. Si salta il dettaglio se la pagina non è un JPEG idoneo, se sono presenti PDF o se il tempo residuo è insufficiente. La verifica conserva il contesto della pagina e non autorizza movimenti automatici. L'immagine aggiuntiva può aumentare i token della seconda lettura.
- La preparazione locale è attiva anche nell'importazione intelligente, nella lettura ordini e nel controllo documenti del fornitore. Il parametro VITE_SCANNER_DDT_AUTO riguarda la preparazione automatica lato browser.

## Prove locali del 1 gennaio 2027

Su 100 file PDF distinti per impronta, archivio di bolle, è stata rasterizzata solo la prima pagina a 1450 pixel. Il rilevatore ha conservato 100 pagine su 100 senza ritagli. La lettura italiana di Tesseract ha restituito almeno 30 caratteri per ognuna, 138129 caratteri complessivi. Si riusa il risultato OCR quando i byte coincidono. La prova non misura la correttezza semantica delle righe, né il costo del modello in produzione. Su una foto sintetica inclinata Chromium e WebKit hanno conservato i quattro marcatori ai bordi e le 30 occorrenze della coppia quantità e unità. Restano da verificare la fotocamera su dispositivi fisici e l'accuratezza su fotografie con trascrizioni affidabili.

Per ripetere localmente con Deno, Poppler e Tesseract italiano, indicare cartelle contenenti PDF o ZIP di soli documenti autorizzati. Lo script stampa solo totali e non salva il contenuto.

```sh
deno test --no-lock --node-modules-dir=none scripts/scanner/scanner_test.ts
python3 scripts/scanner/benchmark.py /percorso/cartella
```

## Scontrini e condivisione dal telefono

### Flussi implementati nel ramo scanner-spese-condivisione

1. **Galleria e fotocamera.** In Campo → Le mie spese e nello scontrino del pranzo si può scegliere la foto ricevuta su WhatsApp, usare la fotocamera oppure lo scatto guidato quando disponibile. Le spese avviano la lettura alla scelta, il pranzo su richiesta. Regola foto permette di rivedere il ritaglio e tornare alla pagina intera. Il file per l’ufficio è una copia compressa dell’intera foto. Il ritaglio serve alla lettura. Una nuova scelta annulla la precedente, i campi toccati dall’utente restano suoi.
2. **Condividi → Campo.** La PWA installata registra un Web Share Target dove supportato. Prima aprire Campo con il proprio account e lasciare aggiornare il service worker. Se Campo manca nel menu, salvare la foto in galleria e aprirla dal modulo. La condivisione nativa delle app iOS e Android richiede un’integrazione separata. Il nuovo percorso web è riservato ai ruoli di campo previsti dalle rotte.
3. **Destinazione.** L’utente sceglie bolla (foto e PDF), spesa (una foto, personale interno) o foto di cantiere (immagini, cantiere assegnato). La scelta della spesa avvia l’AI. La bolla segue le preferenze aziendali. Gli invii restano espliciti. Le foto di cantiere condivise riportano la data di caricamento senza aggiungere le coordinate del destinatario. In caso di successo parziale si ritentano solo le mancanti.
4. **WhatsApp aziendale.** Classificare sull’immagine intera. Preparare una copia per l’OCR di scontrini, rapportini e altri documenti JPEG riconosciuti. Mantenere invariati l’originale, le foto generiche e i PDF. DDT accodati ed email usano già il preparatore JPEG. Se il foglio è incerto, troppo piccolo, con EXIF o oltre i limiti del decoder, mantenere il JPEG iniziale. Nessun nuovo invio verso chat o email.
5. **Isolamento.** Solo il POST di navigazione verso /campo/ricevi è intercettato. Entro 18 MB complessivi e 12 file. Il worker mantiene al massimo tre consegne in memoria per due minuti, ciascuna recuperabile una volta tramite identificatore casuale nel frammento URL. La chiusura del worker, il cambio di account e il ricaricamento possono richiedere una nuova condivisione. Nessuna cache dei documenti ricevuti. Dopo la scelta restano le regole ordinarie dei moduli, incluse le code offline.

### Collaudo ripetibile e rilascio

- Eseguire `node scripts/test-campo-share.mjs` per simulare il POST multipart su localhost con Chromium e verificare che al server non arrivino allegati. Dopo la build ripetere con `node scripts/test-campo-share.mjs --dist` per caricare il worker generato. Eseguire `node scripts/prova-scanner-ddt.mjs --ocr` per il confronto geometrico su Chromium e WebKit.
- Eseguire `npx --no-install vitest run campoCondividi scannerScontrino campoScontrinoPasto campoDdtPersistente whatsappPdfScansione regolaFoto scattoGuidato scannerBolle`. Le API esterne sono simulate. Verificare anche la build con il manifest, il worker e il modulo di ricezione.
- Prima della diffusione verificare su dispositivi fisici PWA già installata e installazione nuova, uscita e rientro, file da WhatsApp e da File, foto lunghe, HEIC, pieghe, scontrini termici sbiaditi e assenza di rete. Controllare che manchino scritture prima della conferma. Usare un numero e un’azienda di prova per il percorso WhatsApp effettivo.
- Misurare su documenti autorizzati gli errori su importo, data, esercente, righe e unità con e senza correzione, ritagli incompleti, tempo e costo. Bloccare l’estensione in caso di tagli o peggioramento. Per fatture e preventivi predisporre anteprima e verifica dei permessi specifici prima di proporre la destinazione. Nessuna registrazione contabile automatica.
- Per ritirare la condivisione rimuovere prima il target dal manifest, mantenendo il ricevitore durante l’aggiornamento delle installazioni. Le funzioni Galleria e fotocamera restano indipendenti.

### Collaudo della fotocamera mobile

Dopo la build eseguire `node scripts/prova-fotocamera-mobile.mjs`. La prova monta i componenti React con i fogli di stile compilati. Fornisce a Chromium e WebKit un video sintetico da canvas al posto della fotocamera fisica. Salva le schermate in `work/prova-fotocamera` o nella cartella indicata da `SCANNER_SCREENSHOTS`. Nessun accesso a webcam, microfono, API OCR o azienda.

Verificare che «Scatta foto» apra il selettore singolo con fotocamera posteriore richiesta e «Galleria» permetta più pagine per le bolle. Lo scatto guidato richiede cinque campioni stabili del video. «Scatta ora» permette di acquisire anche un foglio dai bordi incerti. All’anteprima la fotocamera è già spenta. «Rifai» riavvia la ripresa, «Usa foto» passa una sola immagine al modulo. Il rientro dopo una sospensione richiede un tocco su «Riprova».

Completare il controllo fisico con un iPhone e un Android. Provare Safari, Chrome e app installata, consentire e negare i permessi, passare a WhatsApp durante la ripresa, ruotare il telefono, ripetere una foto e annullare il selettore. Controllare orientamento, nitidezza del totale e spegnimento della fotocamera. Alla chiusura senza conferma verificare che gli allegati precedenti siano ancora presenti.
