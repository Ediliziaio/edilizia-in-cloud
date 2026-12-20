# Sport e impianti sportivi

## Piano e percorso dei dati

1. Il catalogo in `sportCatalog.ts` alimenta `SALES_AREAS`, il selettore del preventivo e le schede in `ModuleTemplateLibrary`. L’area ha chiave `area:sport` in `company_modulo_preferenze`. Il permesso resta quello del modulo Ristrutturazione. Verificare che il piano del cliente lo includa.
2. Le 18 varianti in `sportEditorial.ts` usano `createFullRstTemplate` e la stessa struttura di sezioni, icone, ordine e foto dei modelli edili. Le immagini illustrative stanno in `public/pdf-stock/sport`. Portfolio e testimonianze iniziano vuoti. Le valutazioni online restano quelle aziendali.
3. `RstModuleTemplatePanel` carica la base aziendale e la copia per intervento. `RistrutturazioneTemplateEditor` usa il profilo, le condizioni, le opzioni e la libreria esistenti. `localRstTemplates.ts` salva tramite `archivioModelliAzienda` in `modelli_libreria_azienda` con chiave per azienda e modello e controllo della revisione. L’aggiornamento delle foto interne confronta il valore con il precedente standard. La copertina resta selezionabile manualmente.
4. `NewQuoteDialog` apre `RistrutturazioneWizard` con il modello scelto. Il tipo tecnico è `altro`. Il modello personalizzato viene congelato in `rst_progetti.modello_snapshot`. Il documento usa il titolo dell’intervento. La migrazione 20291213090000 estende l’elenco ammesso dal vincolo senza aggiornare le righe o le preferenze.
5. Il preventivo usa il computo ordinario. `templateDelPreventivo` verifica l’azienda e privilegia lo snapshot. `enrichRistrutturazionePdf`, `RistrutturazionePDF` e `DocumentoEdilePDF` producono il documento. Solo `buildRstModulePreview` aggiunge cliente, lavorazioni e prezzi dimostrativi. La navigazione di `PdfBlobLivePreviewPanel` usa le destinazioni PDF dopo l’impaginazione.

## Verifica ripetibile

Con Node 26, Bun, Poppler e dipendenze del repository, eseguire dalla radice

```sh
node scripts/qa-sport.mjs ../sport-qa
node_modules/.bin/vitest run src/test/logic/sportVendita.test.ts src/test/logic/moduleTemplateLibrary.test.tsx src/test/logic/newQuoteDialog.test.tsx src/test/logic/modelliPreventivoModuliEdili.test.ts
```

La cartella PDF contiene anteprime con importi fittizi. Prove contiene esportazioni da snapshot sintetici riaperti con titolo, cliente, voce, prezzo e ordine modificati. Matrice.json associa ogni modello agli asset. Navigazione.json riporta pagina del percorso e diario per ciascun documento. Il renderer può omettere foto in base allo spazio e sezioni prive di contenuti autentici.

## Prima della pubblicazione

Controllare la migrazione sullo schema aggiornato e applicarla prima di esporre la nuova area. In un ambiente di prova autenticato verificare con due aziende la visibilità, il caricamento di immagini proprie, il salvataggio remoto, le revisioni e la duplicazione dal gestionale. Verificare anche zoom, schermo intero, ricarica e download. Non cambiare preferenze di aziende reali. Confrontare con le impronte già registrate e controllare i PDF su stampa A4.

## Simulazioni per Demo Azienda 2

Con Bun e Poppler, eseguire `bun scripts/qa-sport-demo2.tsx ../sport-demo` per ricreare tre PDF e i dati sintetici. Il controllo confronta righe, codice, intestazione e importi con il testo estratto. Non legge né aggiorna il database remoto.

| Caso | Superficie | Sconto | Imponibile | Totale con IVA simulata al 22% |
| --- | ---: | ---: | ---: | ---: |
| Padel | 200 m² | 5% | 36.290,00 € | 44.273,80 € |
| Rifacimento calcetto | 800 m² | 0% | 34.890,00 € | 42.565,80 € |
| Palestra | 600 m² | 3% | 36.307,10 € | 44.294,66 € |

Le quantità e i prezzi servono a provare il preventivatore. Le tre copertine sono immagini generate a scopo illustrativo. La copia locale di Ufficio conserva le bozze nel profilo locale dell’utente. Il comando di verifica genera file separati e non importa le simulazioni nel gestionale.
