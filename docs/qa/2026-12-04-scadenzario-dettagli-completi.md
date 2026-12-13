# Scadenzario: dettagli completi dei documenti

## Piano di miglioramento

1. Aprire dai pagamenti la stessa scheda operativa delle fatture ricevute, con righe, totali, note, allegati, ordini, commesse e operazioni consentite.
2. Aprire dagli incassi il dettaglio completo della fattura nativa o importata, conservando lo scadenzario e rendendo accessibile il PDF anche da telefono.
3. Usare finestre ampie su desktop e larghezza disponibile su mobile, con corpo scorrevole e comandi di chiusura raggiungibili.
4. Conservare permessi e separazione per azienda, annullare le aperture obsolete e aggiornare lo scadenzario dopo le operazioni.

## Implementazione

Il riepilogo ricevute viene riutilizzato attraverso `FatturaRicevutaOperativa`, che aggiunge le azioni prima fornite soltanto dalla pagina Fatture: scelta degli ordini, contabilizzazione con conferma e selezione delle fatture da stornare per le note di credito. Ripartizione tra commesse, note, allegati, XML, pagamenti e residuo continuano a usare i componenti condivisi esistenti. Navigando a un'altra ricevuta, anche le azioni seguono il nuovo ID.

Le letture condividono la stessa chiave di cache del riepilogo. La contabilizzazione usa la RPC esistente e non registra un pagamento. La scelta degli ordini usa la stessa RPC della pagina Fatture; gli errori mantengono aperta la scelta. Le azioni di scrittura richiedono accesso ai costi e assenza della sola lettura.

Gli incassi riutilizzano `DocumentoDetail` o `DettaglioFatturaImportata` nel contenitore documenti dello scadenzario. I comandi PDF nativi e importati restano visibili anche su telefono. La scelta del documento distingue ID ricevuta, costo associato, riferimento nativo e fattura importata; una scadenza senza fattura mantiene il proprio dettaglio finanziario.

Il riepilogo ricevute e i documenti aperti dallo scadenzario arrivano a 1.440 px, entro i margini dello schermo. Anche il dettaglio delle scadenze manuali usa l'ampiezza operativa. Su mobile la finestra occupa la larghezza disponibile.

Il contenitore si ricrea al cambio di utente o azienda. Le ricerche del documento sono limitate all'azienda, hanno timeout di 12 secondi e vengono annullate alla chiusura della pagina. Un'apertura più recente prevale su una risposta precedente. I dettagli fiscali richiedono il permesso di Fatturazione.

Non servono migrazioni, nuove tabelle, nuovi endpoint o modifiche ai permessi del database.

## Collaudo locale

- 59 test superati in 6 file: apertura ricevute, dettaglio nativo/importato nel popup, PDF, ritorno all'elenco, collegamento ordini, conferma/annullamento della contabilizzazione, errori, nota di credito, sola lettura e passaggio a un'altra fattura.
- TypeScript dei file modificati e delle dipendenze importate: zero errori.
- Chromium con componenti reali e backend sintetico, senza errori JavaScript o overflow: finestre misurate a 375, 720, 1.232 e 1.440 px su schermi larghi 375, 768, 1280 e 1920 px.
- Il controllo lint non aggiunge errori: il file `AzioniInvioImportata.tsx` contiene già un errore `react-hooks/set-state-in-effect` estraneo alla modifica di visibilità del PDF. Restano gli avvisi del riepilogo, compreso quello sull'esportazione della funzione di lettura condivisa.
- Compilazione locale finale `npm run build:fast`: superata, exit 0, 177,61 s; picco RSS circa 6,98 GiB entro il limite di 8 GiB. La prima esecuzione nel sandbox aveva generato il pacchetto ma non poteva interrogare i processi: ripetuta con il misuratore funzionante.
- Il nuovo test operativo è incluso nella suite CI delle fatture ricevute. La compilazione completa, il prerender e i controlli globali sono affidati anche alla pipeline del commit integrato.

Le prove usano dati sintetici e non modificano documenti cliente né inviano fatture, email o pagamenti reali. Il rapporto finale di rilascio, con commit e pipeline effettivi, viene conservato in `output/scadenzario-completo/`.
