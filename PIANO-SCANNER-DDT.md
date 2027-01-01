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
