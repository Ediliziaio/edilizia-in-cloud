# Evoluzione del lettore computi · 1 dicembre 2026

**Nel browser la lettura senza AI passa da 3 a 5 originali su 7: 642 voci. Nel riferimento indipendente congelato risultano corrette 29 righe su 46; 17 rimangono non lette.** Nessuna percentuale generale di accuratezza è dimostrata da questo campione.

## Modifiche effettive

1. **Sottovoci e definizioni su più pagine.** Un lettore deterministico riconosce le tabelle “INDICAZIONE DEI LAVORI E DELLE PROVVISTE”, collega soltanto codici appartenenti alla stessa famiglia e attende il totale della voce anche nella pagina successiva. Legge Volpiano: 275 voci, 1.410.153,43 €. Quantità e importi stampati rimangono quelli originali; misure di dettaglio e formule non vengono inventate.
2. **Descrizioni abbreviate.** Le varianti “sezione 3G4” o “delle dimensioni…” ereditano la definizione della stessa famiglia tariffaria nella stessa sezione, sostituendo la variante dimensionale precedente. Una famiglia differente o non disponibile non viene copiata. Si conservano voce, codice e pagina della definizione di origine.
3. **Computo, analisi e sicurezza.** Il fascicolo Susa contiene due opere, 13 pagine di analisi prezzi e un computo sicurezza di quattro pagine con nove voci. Ora vengono importate **11 voci**, per **181.975,84 €**, confrontate con l'importo a base d'asta stampato. I dettagli delle analisi non sono sommati due volte. Gli oneri non diventano acquisti diretti di materiali.
4. **Quadri elettrici su misura.** Le specifiche del documento entrano nella chiave di aggregazione: quadri con caratteristiche diverse restano distinti; quelli con caratteristiche identiche sommano le quantità. Configurazione e distinta devono comunque essere verificate prima dell'ordine.
5. **Interfaccia.** Anteprima desktop allargata con le dimensioni native del gestionale, per mostrare insieme quantità, prezzi e importi; controllo del margine sul telefono. Le note di lettura e di perimetro sono visibili nell'importatore. Quando si seleziona un perimetro documentale, il messaggio conferma il totale delle voci lette e descrive quali allegati sono esclusi.
6. **Regole condivise.** Il lettore tabellare vive in `_shared`; browser e backend importano la stessa funzione. L'Edge Function usa la lettura deterministica anche per questi formati, prima del ripiego AI. Il risultato strutturato conserva note e provenienza.

## Risultati nell'interfaccia nativa locale

| Originale | Voci prima | Voci dopo |
|---|---:|---:|
| [Manutenzione scuola media — Castrofilippo](https://win.comune.castrofilippo.ag.it/public/bandi/allegati/04-COMPUTO-METRICO-SCUOLA-MEDIA.pdf) | Assistita | Assistita |
| [Ex scuola via Botta — Volpiano](https://www.comune.volpiano.to.it/it-it/download/computo-metrico-estimativo-114969-2-1209-fa7f96eafc7f6da1a31268ce8e5e10c1) | Assistita | 275 |
| [Impianti fotovoltaici — Gemona](https://cloud.municipiumapp.it/s3/7727/allegati/52-cme-computo-metrico-estimativo.pdf) | 103 | 103 |
| [PalaLucca — impianti elettrici e speciali](https://allegatiatti.comune.lucca.it/Anno%202026/PALALUCCA/PFTE/PDF/IMP/IMPIANTI%20ELETTRICI%20E%20SPECIALI/IE%20CME-Rev1%20-%20COMPUTO%20METRICO%20ESTIMATIVO.pdf) | 185 | 185 |
| [Opere stradali a corpo — Alta Valle Susa](https://www.umavs.it/wp-content/uploads/2024/04/Tav_B_Computo-metrico-estimativo-1.pdf) | Assistita | 11 |
| [Opere stradali e strutturali — Provincia Piacenza](https://www.provincia.pc.it/Allegati/Bandi/All_41484828354.pdf) | Assistita | Assistita |
| [Nuovi bagni — Azienda ospedaliera Terni, allegato alla determina](https://www.aospterni.it/wp-content/uploads/2023/06/Determina-277-2025-2.pdf) | 68 | 68 |

Il riferimento di **46 righe** è quello congelato prima delle prove del ciclo precedente: SHA-256 `233bf59c20caf53431ec1c6745fa235755e6108ae56413b1c42372b11614e352`. Non è stato modificato per adattarlo ai risultati. Prima di questo ciclo: 21 corrispondenze e 25 righe non lette; dopo: **29 corrispondenze, zero differenze nel campione risposto e 17 righe non lette**.

La nota descrittiva iniziale di Susa chiamava tutte le 17 pagine successive “analisi”: era imprecisa. Il controllo completo ne ha identificate 13 di analisi e quattro di computo sicurezza. La rettifica è documentata in `errata-riferimento.json`; nessun valore numerico delle righe campione è stato cambiato.

Gli stessi originali sono stati usati per sviluppare i fix e verificarne la regressione: non sono un campione statistico indipendente di documenti mai visti. Le verifiche aggiuntive sulla sicurezza di Susa sono esplorative e separate dal punteggio sulle 46 righe; il loro riferimento è stato registrato prima di implementare la lettura dell'allegato sicurezza.

La prova usa il vero `ImportaVociDialog`, il lettore nativo e i motori di conversione, distinta e piano acquisti. Autenticazione e selettore dell'archivio non aperto sono isolati. La conferma è catturata in memoria, con catalogo e magazzino aziendali vuoti. Nessun record contabile, finanziario, di magazzino o di ordini è stato scritto.

## Verifica del server reale, eseguito in locale

Ho eseguito anche il lettore PDF server effettivo, con PDF.js 4 e gli stessi parametri di copertura della funzione: non soltanto il parser sulle coordinate prodotte dal browser.

- **Volpiano** viene letto anche su questo percorso senza AI: 275 voci. Confrontati ordine, codice tariffa, quantità, prezzo unitario e importo stampato con il browser: **zero differenze su 275 righe**.
- **Castrofilippo** ha testo nativo completo ma una struttura non ancora supportata.
- **Gemona** si arresta sulla pagina 1; il lettore server segnala riferimenti PDF problematici. Non ho ignorato la pagina per dichiarare completa la lettura.
- **Lucca e Susa** richiedono OCR della pagina 1; **Terni** delle pagine 6, 7 e 46.
- **Piacenza** richiede OCR delle pagine. Il callback locale rifiuta l'AI: dopo il limite di 12 richieste la copertura resta incompleta, senza importare risultati parziali.

Quindi il risultato server senza OCR è **1 originale su 7** in questa prova, distinto dai **5 su 7 nel browser**. Le richieste di OCR registrate sono soltanto richieste al callback di prova: nessun modello o servizio AI è stato chiamato. La funzione pubblicata non è stata invocata, né aggiornata.

## Test e controlli

- **410 test passati in 24 file**, compresi 19 casi nuovi su sottovoci, collegamenti di famiglia, perimetro degli allegati e aggregazione dei quadri.
- Le tre varianti di stress preesistenti (pagina duplicata, PDF incompleto, scansione raster) continuano a richiedere revisione/OCR: **3/3**.
- Nel browser nessuna richiesta esterna e nessun errore JavaScript; verificata anche la vista a 375 px.
- TypeScript selettivo: zero diagnostiche in nove file, incluso `vite-env.d.ts`; non è un controllo globale del repository.
- `deno check` della funzione Edge e del runner server passato con lock congelato; ESLint dei file interessati senza errori o avvisi; `git diff --check` passato.
- La build completa Vite è stata avviata e poi interrotta per non sovrapporla al controllo pesante già attivo di un'altra sessione. **Non c'è una build completa nuova conclusa per questo ciclo.** Il collaudo browser usa il codice reale servito da Vite in sviluppo.

## Cosa resta

Castrofilippo richiede una lettura che gestisca unità dentro il testo, quantità mancanti e incongruenze già stampate; Piacenza una gestione affidabile del testo OCR e delle colonne riordinate. Sul server vanno ancora migliorate le pagine problematiche e collaudato il ripiego OCR/AI sui singoli originali. Non ho aggirato i controlli di copertura per aumentare il numero di file accettati.

Una quantità di lavorazione corretta non certifica una distinta esecutiva completa. Restano necessari i dati del prodotto, le rese documentate e la verifica delle configurazioni, oltre a un test su un nuovo campione non usato per il tuning.

## File e riproduzione

- [Confronto riga per riga per Excel](/Users/andriciuc/outputs/computi-pubblici-evoluzione-20261201/Confronto-riga-per-riga.csv)
- [Risultato finale del browser](/Users/andriciuc/outputs/computi-pubblici-evoluzione-20261201/gestionale-ui-verificata/report.json)
- [Risultato del lettore server](/Users/andriciuc/outputs/computi-pubblici-evoluzione-20261201/backend-lettura.json)
- [Confronto delle 275 voci browser/server](/Users/andriciuc/outputs/computi-pubblici-evoluzione-20261201/parita-browser-server.json)
- [Riferimento aggiuntivo della sicurezza](/Users/andriciuc/outputs/computi-pubblici-evoluzione-20261201/sicurezza-riferimento.json)
- [Fonti e impronte degli originali](/Users/andriciuc/outputs/computi-pubblici-20261201/fonti.json)
- [Log dei 410 test](/Users/andriciuc/outputs/computi-pubblici-evoluzione-20261201/test-suite-completa.log)

Nel worktree `/Users/andriciuc/worktrees/computo-fabbisogno-20261201`:

```sh
COMPUTI_VARIANTI=1 COMPUTI_VERIFICA_SICUREZZA=/Users/andriciuc/outputs/computi-pubblici-evoluzione-20261201/sicurezza-riferimento.json node scripts/qa-computi-pubblici.mjs /Users/andriciuc/outputs/computi-pubblici-20261201 /private/tmp/eic-computi-nuova-prova
```

Le modifiche sono **locali**, senza commit, push, deploy o migrazioni. Nessuna chiamata AI a pagamento. Il worktree era già in uso per le modifiche precedenti, che sono state preservate; non ho integrato i quattro commit nuovi di main durante questo ciclo locale.

Per un rollback limitato al ciclo sono disponibili le copie dei file preesistenti in `/Users/andriciuc/outputs/computi-pubblici-evoluzione-20261201/prima`; confrontarle prima del ripristino per preservare eventuali interventi successivi. Non utilizzare un reset dell'intero worktree. I nuovi moduli e i runner sono elencati nel manifest con SHA-256.
