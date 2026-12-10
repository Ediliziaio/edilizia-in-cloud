# Computi pubblici: confronto indipendente e gestionale locale

Verifica del 1 dicembre 2026. **La lettura senza AI passa da 1 a 3 PDF su 7. Le 21 righe campione dei documenti ora letti corrispondono al riferimento; altre 25 righe restano non lette.** Questo risultato non attesta un'accuratezza del 100% del sistema OCR o del fabbisogno materiali.

## Campione e metodo

Scaricati 7 originali pubblici, 243 pagine, da enti diversi. Un ottavo tentativo, Esercito/Livorno, non è riuscito per verifica del certificato TLS: non ho disattivato la verifica. URL, SHA-256, dimensioni ed esiti sono in [fonti.json](/Users/andriciuc/outputs/computi-pubblici-20261201/fonti.json).

Prima di eseguire il gestionale ho letto il testo con Poppler, controllato le pagine renderizzate e trascritto indipendentemente **46 righe**. Ho conservato quantità, unità, codici, prezzi e importi stampati, inclusi gli errori degli originali. Il riferimento è stato congelato prima della prima esecuzione: SHA-256 `233bf59c20caf53431ec1c6745fa235755e6108ae56413b1c42372b11614e352`.

Il campione è scelto per mettere alla prova formati e casi diversi; non è casuale né rappresentativo di tutti i documenti aziendali. Gli stessi documenti hanno guidato i fix: si tratta di un test di regressione sul campione, non di una validazione su un insieme indipendente mai visto.

Ho poi caricato gli originali con il vero **ImportaVociDialog** nel browser Chromium locale: lettore PDF.js, `leggiVociDaFile`, conversione `rigaDaVoce`, `generaDistinta`, `collegaMateriali` e `pianoAcquisti` sono codice nativo del gestionale. Non ho fornito al lettore le righe trascritte manualmente. Il riferimento viene usato soltanto nel confronto successivo.

La pagina QA usa la reale interfaccia d'importazione, isolando autenticazione e selettore dell'archivio non aperto. Il callback di conferma viene catturato in memoria; il motore materiali viene eseguito con libreria standard e catalogo, magazzino e ordini aziendali vuoti. Non è un test del gestionale live, della persistenza Supabase o delle configurazioni specifiche di Vulcano. La finestra completa di gestione proposte non è stata collaudata su questi originali.

AI disattivata, nessuna sessione reale, nessuna richiesta esterna dal browser, nessuna scrittura contabile, finanziaria, di magazzino o di ordini. Nessun costo API AI per queste prove. Nessun commit, push o deploy.

## Esiti per documento

| Originale e fonte | Pagine | Prima | Dopo | Righe campione |
|---|---:|---|---|---|
| [Manutenzione scuola media — Castrofilippo](https://win.comune.castrofilippo.ag.it/public/bandi/allegati/04-COMPUTO-METRICO-SCUOLA-MEDIA.pdf) | 3 | Richiede percorso assistito | Richiede percorso assistito | 11/11 non lette |
| [Ex scuola via Botta — Volpiano](https://www.comune.volpiano.to.it/it-it/download/computo-metrico-estimativo-114969-2-1209-fa7f96eafc7f6da1a31268ce8e5e10c1) | 78 | Richiede percorso assistito | Richiede percorso assistito | 6/6 non lette |
| [Impianti fotovoltaici — Gemona](https://cloud.municipiumapp.it/s3/7727/allegati/52-cme-computo-metrico-estimativo.pdf) | 47 | Richiede percorso assistito | 103 voci lette | 4/4 lette e corrette |
| [PalaLucca — impianti elettrici e speciali](https://allegatiatti.comune.lucca.it/Anno%202026/PALALUCCA/PFTE/PDF/IMP/IMPIANTI%20ELETTRICI%20E%20SPECIALI/IE%20CME-Rev1%20-%20COMPUTO%20METRICO%20ESTIMATIVO.pdf) | 36 | Richiede percorso assistito | 185 voci lette | 9/9 lette e corrette |
| [Opere stradali a corpo — Alta Valle Susa](https://www.umavs.it/wp-content/uploads/2024/04/Tav_B_Computo-metrico-estimativo-1.pdf) | 19 | Richiede percorso assistito | Richiede percorso assistito | 2/2 non lette |
| [Opere stradali e strutturali — Provincia Piacenza](https://www.provincia.pc.it/Allegati/Bandi/All_41484828354.pdf) | 14 | Richiede percorso assistito | Richiede percorso assistito | 6/6 non lette |
| [Nuovi bagni — Azienda ospedaliera Terni, allegato alla determina](https://www.aospterni.it/wp-content/uploads/2023/06/Determina-277-2025-2.pdf) | 46 | 69 voci lette | 68 voci lette | 8/8 lette e corrette |

In totale: **356 voci lette** dopo i fix, contro 69 iniziali. Non ho controllato manualmente tutte le 356 voci: il controllo numerico indipendente riguarda il campione indicato. Nel campione la prima versione rispondeva su 8 righe, 7 corrette e 1 differente; dopo i fix risponde su 21, tutte corrispondenti. L'intero campione contiene 46 righe: non bisogna escludere dal risultato le 25 rimaste senza risposta.

Il confronto verifica quantità, unità normalizzata, prezzo, importo e codice quando stampato. I codici vengono confrontati eliminando solo gli spazi del ritorno a capo; non vengono corretti automaticamente O/0 o I/1. Gli importi stampati vengono distinti da quelli ricalcolati. Nel documento di Terni il suffisso 02 produceva una voce fittizia: le voci passano da 69 a 68, senza alterare il totale.

## Correzioni effettive nel programma

1. Riconoscimento di “a corpo” quando l'unità è spezzata su due righe, e delle unità `ora` e `cad.mese`.
2. Lettura dei codici alfanumerici e numerici nella colonna corretta; conservazione del codice variante completo. Titoli e codici non entrano nella descrizione, e il margine dell'unità conserva le parole finali delle righe descrittive.
3. Riconoscimento dei totali lavori stampati, mantenendo il requisito di quadratura: nessuna lettura parziale viene accettata soltanto perché alcune righe sono interpretabili.
4. Il suffisso tariffa PriMus `02` non viene scambiato per il nuovo ordine 2; il piè di pagina vuoto `COMMITTENTE:` non contamina i codici.
5. Un'opera a corpo non usa una ricetta standard per singolo pezzo. Nel caso esplorativo Lucca, la struttura di sostegno aggiungeva un pannello ai 224 moduli: adesso i moduli restano **224**, e la struttura va completata con distinta verificata. Le ricette aziendali esplicite a corpo restano utilizzabili.
6. Le specifiche del modulo FV conservano i **600 W del documento**, senza ereditare l'esempio standard 400–450 W. Modello, stringhe, inverter e struttura richiedono verifica tecnica prima dell'ordine. Anche i quadri su misura richiedono configurazione e distinta, con provenienza documentale conservata.

I casi materiali esplorativi aggiunti dopo il primo congelamento sono distinti dal punteggio sulle 46 righe: non li ho usati per gonfiare il risultato del riferimento iniziale. Quantità di lavorazione corretta non significa distinta esecutiva completa o prodotto già ordinabile.

## Prove di stress e regressione

Tre varianti dichiarate, derivate dal PDF Lucca, con attese congelate prima dell'esecuzione: pagina duplicata, estratto privo del totale finale, scansione raster senza testo. **3/3** richiedono correttamente il percorso assistito e non vengono accettate come lettura completa.

**268 test passati in 15 file distinti**, di cui 10 nuovi test specifici; TypeScript: zero diagnostiche in 7 file selezionati, non un controllo globale del repository. ESLint dei file interessati: zero errori e un avviso Fast Refresh sull'entry point QA. `git diff --check` passato. Nessuna nuova build completa eseguita per questo ciclo: l'ultima build del lavoro precedente era riuscita, ma non costituisce una build di queste nuove modifiche.

Nel browser: zero richieste esterne e zero errori JavaScript. L'importazione Lucca è stata controllata anche a larghezza 375 px; [screenshot mobile](/Users/andriciuc/outputs/computi-pubblici-20261201/gestionale-finale/lucca-mobile.png). I tempi nei log includono avvio Vite, caricamento della UI e attese dell'interfaccia: non sono benchmark puri di OCR o di scalabilità.

## Errori degli originali

Il computo Castrofilippo presenta differenze già nel documento. Alla voce 3, 268,58 × 9,54 = **2.562,25 €**, ma l'importo stampato è **2.546,72 €**: differenza −15,53 €. Alla voce 10 testo delle misure, quantità di colonna e importo non sono coerenti. Altre differenze di un centesimo possono dipendere dalla precisione non stampata; non le classifico automaticamente come errori del progettista.

La somma degli 11 importi stampati di Castrofilippo è 38.885,25 €, uguale al suo totale lavori: dimostra che la sola quadratura generale non basta a verificare le singole righe. Non ho alterato i file originali né “corretto” i loro importi per farli tornare.

## Limiti rimasti e prossime priorità

- **Volpiano**: impaginazione con definizioni generali, sottovoci e totali a cavallo di pagina. Va esteso il lettore specifico preservando il contesto, poi verificato su un nuovo campione.
- **Castrofilippo**: unità nel testo invece che in una colonna autonoma, quantità mancanti e incongruenze originali. Serve estrazione assistita con evidenze e revisione, non valori impliciti.
- **Piacenza**: colonne riordinate e testo OCR già incorporato con ambiguità nei codici. Serve un lettore dedicato o OCR assistito confrontato con le immagini.
- **Susa**: il PDF comprende il computo principale e le relative analisi prezzi. Occorre distinguere le due parti e collegarle, evitando di sommare due volte le opere. Il rifiuto attuale evita una falsa lettura completa.
- **Descrizioni abbreviate**: ad esempio “sezione 3G4” o “delle dimensioni…” vanno collegate alla famiglia tariffaria precedente senza inventare caratteristiche. I numeri possono essere corretti mentre il materiale resta non riconosciuto.
- **Fabbisogno tecnico**: diverse voci restano senza scomposizione. Le rese standard non sostituiscono le schede prodotto, i prezzi di lavorazione non sono prezzi d'acquisto e i quadri diversi non devono essere ordinati come un unico articolo omogeneo. Le verifiche introdotte bloccano gli acquisti generici nei casi rilevati; la distinzione automatica delle configurazioni rimane da completare.
- **OCR/AI e live**: non misurati in questa prova. I 4 PDF non letti localmente non provano che il percorso AI del gestionale fallisca; il relativo risultato e costo non sono stati rilevati. Nessuna accuratezza generale del 100% è dimostrata.

## Riproduzione e file

Nel worktree `/Users/andriciuc/worktrees/computo-fabbisogno-20261201`, con le dipendenze già presenti e Chromium in cache:

```sh
COMPUTI_VARIANTI=1 node scripts/qa-computi-pubblici.mjs /Users/andriciuc/outputs/computi-pubblici-20261201 /private/tmp/eic-computi-ripetizione
```

Il runner rifiuta modifiche ai file che non corrispondono agli SHA-256 del dataset e blocca richieste esterne. Per confrontare un nuovo risultato adeguare il percorso finale in `confronta.py`, mantenendo immutato il riferimento congelato. I download non sono inseriti nei fixture Git.

- [Confronto riga per riga, CSV compatibile con Excel](/Users/andriciuc/outputs/computi-pubblici-20261201/Confronto-riga-per-riga.csv)
- [Riferimento indipendente congelato](/Users/andriciuc/outputs/computi-pubblici-20261201/riferimento-congelato.json)
- [Risultato iniziale del browser](/Users/andriciuc/outputs/computi-pubblici-20261201/gestionale-prima/report.json)
- [Risultato finale del browser](/Users/andriciuc/outputs/computi-pubblici-20261201/gestionale-finale/report.json)
- [Fonti e impronte degli originali](/Users/andriciuc/outputs/computi-pubblici-20261201/fonti.json)
- [Controlli matematici sugli originali](/Users/andriciuc/outputs/computi-pubblici-20261201/controlli-matematici-originali.json)

Le modifiche sono locali e non pubblicate; nessuna migrazione o modifica al database è stata necessaria per questo ciclo.
