# Magazzino e ufficio sullo stesso dispositivo

## Uso quotidiano

In Magazzino → Personalizza, chi dispone anche di indicatori economici può scegliere i riquadri dell'inventario con un clic.

- Magazzino mostra articoli a stock, sotto scorta e in arrivo.
- Ufficio aggiunge gli indicatori autorizzati, inclusi valore, giacenze senza costo e controlli fra bolle e fatture quando disponibili.
- Si possono modificare i singoli riquadri. I preferiti dei materiali e le scelte sulle commesse si conservano cambiando vista.
- Le scelte restano nel browser per azienda e utente. Al primo accesso si recupera la configurazione precedente, senza sovrascriverla. Ogni addetto deve usare il proprio account. I due pulsanti cambiano gli indicatori, non i permessi.

## Ricezione e prelievo

Un addetto può creare l'anagrafica dalla scansione senza anticipare la giacenza. Magazzino, zona e quantità dipendono dal carico. Il prezzo non disponibile resta da definire. L'ufficio può usare il filtro delle giacenze senza costo per individuare i materiali da controllare. La scheda creata può restare a zero se si annulla il carico. Non registrare un secondo carico per completarne il costo.

Il prelievo usa la modalità di uscita dello scanner anche senza commessa. Non richiede il prezzo di acquisto. L'inserimento del prezzo d'acquisto nello scanner è disponibile solo per il carico autorizzato. Un prezzo incompleto impedisce la conferma.

## Verifiche e limiti

Il 13 dicembre 2026 sono passati 486 test in 57 file selezionati. Le prove specifiche in src/test/ui comprendono magazzinoProfili, magazzinoStorageAmbito, magazzinoScannerMobile, magazzinoScannerRuoli e caricoConfermaP1. Verifiche in Chromium con componenti isolati e dati simulati a 390 e 1340 px. Lint e diagnostica TypeScript mirati ai file modificati. Nessuna modifica alle policy, alle migrazioni o alle autorizzazioni.

Prima del rilascio verificare sul portale autenticato due account separati della stessa azienda e un account di altra azienda. Provare la fotocamera fisica, confermare una ricezione nel deposito secondario e confrontare registro, articolo, commessa e documenti dell'ufficio. I test con servizi simulati non attestano le autorizzazioni effettive del database.

Per il rollback ripristinare il codice precedente con il revert del commit. Le preferenze aziendali precedenti rimangono nel browser. Il rollback del codice non annulla movimenti confermati.
