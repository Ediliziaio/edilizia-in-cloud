# Planner – matrice di verifica, 13 dicembre 2026

Base locale d70ddb2e9. La classificazione riguarda il flusso indicato, non l’intero modulo. Un file presente è solo un punto di controllo. La suite locale usa anche fixture sintetiche.

| Flusso | Evidenza iniziale e punto di controllo | Stato iniziale |
| --- | --- | --- |
| Documento → livelli → varianti | shared/planimetrie/modello, editor/adattatore e archivio. Documenti JSON versionati, RPC con versione attesa, verifica del conflitto in UI | Parziale, manca la riapertura su DB |
| Importazione | planimetria-genera, rispostaAI, tavolaDwg, ricalco e OCR. Quote incerte verificabili. Nessun importatore IFC trovato nel modulo | IFC mancante, provider da testare |
| Editor e misura | comandi, calibrazione, controlli per uso, scala e verificaDocumento. Conferma e passaggio quota già provati in Chromium | Funzionante nel caso sintetico, da estendere |
| Modello 3D | adattatore, edificio, scenaThree, aspetto, modificheCasa3D. DPR dipendente dalla vista, budget pixel assente | Da migliorare |
| Fotorealismo | fotogramma, renderInSerie, riscontroRenderLocale. Presenza di controllo geometrico e sessioni da verificare su immagini reali | Da testare |
| Assistente | contestoChatProgetto, anteprimaDaChatProgetto, genera e credito. Tentativi e costi per modello. Necessaria prova esterna di timeout, rimborsi e fedeltà | Parziale |
| Impianti | impianti, interferenze, circuitiRadianti, retiEnergeticheComputo, impianti3d. Percorsi stimati | Da testare per singola rete |
| Finiture, costi e preventivo | fabbisogno considera lo sfrido, studioVariante propone la posa, lavoriDaPianta la omette, preventivoDaPianta riceve un sottoinsieme | Non funzionante per il caso 25 m² |
| Preventivo rapido | PreventivoDaPiantaDialog scarta gli errori di associazione e inventa un numero in fallback, punto decimale rimosso | Non funzionante in questi casi |
| Budget e storico | importiLavorazioni, previsioneLavori, previstoReale, misure e prezzi manuali, computoDaVariante | Parziale |
| Relazione e tavole | fascicoloDati, fascicoloPdf, presentazioneClientePdf, primaEDopoPdf. Bozza e colori verificati su trilocale | Parziale |
| Commessa, SAL e acquisti | collegamenti, ComputoStudioInCommessa, installatoReale. Verificare ciclo fino a ordini ed effettivi | Da testare |
| Portale | VistaClienteDialog e presentazione PDF non dimostrano approvazioni, commenti e segregazione dei costi | Da testare |
| Aziende | migrazioni 20290601 e 20290605 per azienda attiva e storage, 20290210 per conflitti. Le policy vanno provate con identità distinte | Da testare |

Priorità iniziali: integrità del preventivo, fonte comune per fornitura e posa, protezione delle correzioni, limiti grafici, prove sintetiche ripetibili. Le prove esterne restano distinte.

## Esito della prima fase

**Accettazione complessiva aperta.** Lo sviluppo e le prove sono locali sulla branch codex/attivita1312. Nessun aggiornamento del database e nessun rilascio. Il punto di partenza è la revisione indicata sopra. Il ramo era indietro di 23 commit rispetto al riferimento locale origin/main. Verificare l’integrazione sul ramo aggiornato prima del rilascio.

### Dal progetto al preventivo

Nel pannello Studio immobiliare, con i permessi di lettura e modifica dei preventivi, aprire **Pavimenti · fornitura, posa e budget**. Si attiva per le normali voci di posa generate da una variazione di finitura. Selezionare piano e locale, impostare sfrido, fornitura e posa, controllare il confronto economico e salvare la variante. Le modifiche ai prezzi già presenti richiedono conferma. La demo locale è disponibile con il parametro ?planner. Usa lo storage del browser, senza connessione al gestionale.

- In precedenza una posa presente nello studio poteva essere omessa dal preventivo rapido. Adesso le righe relative al pavimento derivano da studioVariante. La fornitura usa i m² di posa dopo le detrazioni previste e i riscontri, moltiplicati per 1 + sfrido/100. L’arrotondamento è al centesimo. Non si aggiunge una seconda voce di superficie nel computo collegato quando la fornitura è separata.
- Si conserva la versione dello stesso documento. Il nuovo campo facoltativo forniturePavimenti della proposta collega il locale alla finitura e allo sfrido. Gli importi restano in prezziLavorazioni. Non si modifica la firma della geometria cambiando il solo sfrido. La conferma di quantità resta associata alla specifica misura. Nessuna tabella aggiunta. Occorre provare la compatibilità con lettori e scrittori di versioni diverse sul server.
- Un materiale diverso sospende le vecchie tariffe nel calcolo. L’anteprima di Silvio avverte della necessità di rivedere il computo. Una tariffa fornitura e posa generica rischiava di essere usata due volte. Le righe separate senza prezzo restano da quotare. Altre categorie mantengono le stime preesistenti. Il preventivo rapido rimane una sintesi e non copre ogni possibile voce dello studio.
- A 25 m² con sfrido 10% si ordinano 27,50 m² teorici. A 35 €/m² la fornitura è 962,50 €. Per il collaudo si è scelta una posa da 15 €/m² sui 25 m² effettivi, pari a 375 €. Parziale di 1.337,50 € con una voce ulteriore da quotare. Con un limite di 1.100 € si superano i fondi di 237,50 €. Con 8% e 26 €/m² la simulazione scende a 1.077 € per le due voci. I prezzi dell’esempio sono dati di prova. Il limite di budget è temporaneo. Le confezioni intere possono richiedere più materiale di quanto valorizzato nella fornitura.
- La rettifica manuale a 24 m², con motivo salvato e sfrido modificato al 12%, produce 26,88 m² anche in lista materiali. Excel esporta le selezioni per fase e stanza con quantità numeriche e senza prezzi. Il PDF tecnico mantiene i centesimi e omette anche le tariffe manuali in assenza delle fonti abilitate. Il test esamina il contenuto dei flussi PDF. Il PDF cliente segue un percorso distinto.
- Il preventivo rapido accetta 35.50 e 35,50, rifiuta input ambigui e impedisce l’inclusione di prezzi mancanti. Se la numerazione fallisce non inventa un numero. Un nuovo tentativo dopo un errore delle righe riusa la bozza nota al componente. Il collegamento verifica azienda e associazione libera. Se non è confermato viene segnalato. La sequenza resta composta da più chiamate. Un’interruzione dopo l’inserimento e prima della risposta o la chiusura del componente può lasciare una bozza da recuperare. Serve una transazione idempotente lato server. Nessun aggiornamento silenzioso di preventivi già emessi.

### Render e affidabilità

La pagina della stanza crea una nuova sessione per una rigenerazione, con un nuovo caricamento che può aumentare l’uso di storage. La richiesta è verificata rispetto all’ID restituito dal servizio. Si distinguono presa in carico, sessione elaborata, annullata e conclusa senza immagine. Nella pagina singola si prova anche il caricamento dell’immagine. Nella serie si verifica la presenza del riferimento. Il controllo automatico della serie si sospende dopo dieci minuti per le sessioni ancora in attesa. Si può riprendere la lettura senza nuova generazione. Un errore non dimostra l’avvenuto rimborso.

Analizzati i vincoli del render, i riferimenti 3D, il caricamento della pianta e il controllo della risposta. Restano da confrontare immagini reali con la geometria, anche se il caricamento del disegno ausiliario fallisce. Il fotorealismo resta indicativo. Nessuna modifica al modello del provider o garanzia di precisione delle immagini.

### Simulazioni

I test in planimetriePlanner.test.ts costruiscono piante con i comandi applicativi. I casi A–D verificano area, riapertura JSON, validazione, coordinate finite delle mesh, SVG, DXF, quantità e righe di preventivo. I disegni sono sintetici e semplificati. Le prove non costituiscono un collaudo integrale degli scenari.

| Scenario | Eseguito | Resta da provare nel percorso completo |
| --- | --- | --- |
| A · 55 m² | Soggiorno, camera, bagno, pavimento, divano, lavabo, doccia, finestra | Importazione e riconoscimento su scansione, render e offerta registrata |
| B · 100 m² | Quadro, presa, split, punto acqua, finestra, pavimento | Open space, demolizioni e impianti completi nello stesso caso con relazione |
| C · 220 m² | Due livelli da 110 m², scala a U, pompa di calore, inverter, arredi | Esterni, rete fotovoltaica, radiante e verifica completa del computo multipiano |
| D · bagno 10 m² | Lavabo, doccia, punto acqua, finestra e quantità | Rimozioni, sottofondi, sanitari, immagini prima/dopo e riscontri tecnici |
| E · budget | Superamento e seconda ipotesi, originale invariato | Suggerimento del provider e aggiornamento di una bozza ERP reale |
| F · irregolare | Contorno obliquo, esportazioni, JSON e geometria 3D | Interferenze combinate, quote differenti, prove di durata e concorrenza |
| G · anomalie | Sfrido non valido, materiale variato, numero mancante, errore righe, esito render incerto, annullamento, sospensione e ripresa | Caduta reale della rete, provider e storage, utenti concorrenti, RLS su infrastruttura isolata |

Le prove dei guasti usano risposte controllate nei soli test. Le verifiche di geometria e gli export usano i moduli applicativi. Non si è eseguito alcun intervento su dati clienti o su aziende di produzione.

### Prestazioni

Chromium headless, rendering software SwiftShader, progetto trilocale locale, Vite in sviluppo. Una misura iniziale e due successive per viewport. Tempi dal clic al primo canvas visibile più 500 ms, senza garanzia che tutte le texture siano caricate. La concorrenza con altri processi e la cache incidono sulle misure. Non sono benchmark FPS, GPU fisiche o prove di dispositivi reali.

| Viewport | Buffer iniziale → finale | Apertura iniziale | Prova intermedia | Ultima prova |
| --- | --- | ---: | ---: | ---: |
| 1440 × 900 | 2812 × 1076 → 2168 × 829 | 16,16 s | 25,58 s | 18,55 s |
| 820 × 1180 | 1572 × 1412 → 1415 × 1271 | 13,39 s | 18,54 s | 21,99 s |
| 390 × 844 | 744 × 1008 → 558 × 756 | 19,24 s | 14,53 s | 10,52 s |

L’anteprima usa un limite dinamico di 1,8 milioni di pixel, 850 mila per vista compatta o poca memoria, 520 mila per larghezze fino a 540 px. I limiti sono rispettati, con una possibile riduzione della nitidezza. I fotogrammi esportati hanno un percorso separato. Desktop e tablet sono risultati più lenti. Obiettivi per la prossima fase su hardware fisico con build ottimizzata: primo fotogramma entro 5 s al 95° percentile, almeno 30 FPS durante il percorso e nessun aumento persistente di risorse dopo dieci aperture e chiusure. Non ancora verificati. Servono anche misure di query, storage e memoria.

### Dipendenze e criteri aperti

Nessuna nuova dipendenza. ExcelJS già presente viene caricato su richiesta. Nessuna richiesta a pagamento effettuata e zero generazioni pilota in questa fase. Costo reale per immagine, tempi del provider e rimborsi non misurati. Credenziali e azienda demo isolata non disponibili nel percorso locale. Il tetto autorizzato di 15 prove non è stato usato. Non è stato eseguito il collaudo di licenze e disponibilità DEI, motore DWG remoto o importazione IFC.

1. Prima del rilascio verificare con due aziende di test e utenti distinti il ciclo DB, le versioni concorrenti, le policy di storage e le autorizzazioni sui file. Proteggere i dati economici anche a livello di payload, oltre ai filtri di presentazione. Testare backup e recupero.
2. Consolidare il passaggio da computo a offerta, commessa, richieste ai fornitori, ordini, cronoprogramma e SAL con conferma delle differenze, costo effettivo e riconciliazione. Estendere fornitura e posa a superfici speciali, cucine e bagni spostati, demolizioni, massetti e materiali accessori. Verificare cartelle e voci duplicate su più livelli.
3. Collaudare tutti gli input con file reali, il rendering di pianta commerciale, panorami, ritocchi localizzati, coerenza di camere e aperture e gestione dei crediti. Rimangono da completare il portale con approvazioni e commenti versionati, i livelli per tutti gli impianti, l’editor avanzato e il percorso guidato completo.
4. Dimensionamento, strutture, impianti, antincendio, conformità, relazioni firmate e prezzi definitivi richiedono validazione professionale documentata. I risultati qui prodotti non attestano idoneità esecutiva.

### Prove ripetibili e risultati

- Prima esecuzione estesa con 2.710 test verdi e una differenza sul formato euro. Il vecchio test richiedeva di scartare i centesimi. Aggiornata l’aspettativa per 2.642,40 € conservando un caso a euro interi. Seconda esecuzione estesa con 2.715 test superati in 282 file, durata 320,62 s. jsdom ha segnalato la mancanza di getContext senza canvas nativo.
- Dopo le ultime modifiche, 66 test mirati superati in 9 file, durata 20,24 s. Le due serie si sovrappongono e non vanno sommate. Controllo TypeScript mirato sui 32 file TS/TSX modificati senza diagnostiche. Build Vite della demo completata in 69 s. Rimangono avvisi per blocchi oltre 500 kB, tra cui aspetto, ExcelJS, index e HEIC. La build completa del gestionale non è stata verificata.
- Prova Chromium con salvataggio e ricarica dei prezzi, verifica della larghezza a 390 px, download Excel e riapertura di entrambi i fogli. Il file scaricato contiene 27,5 come numero in entrambi i fogli e riporta 20 pacchi nell’esempio con resa ipotetica di 1,44 m² per pacco.
- Per ripetere in locale con dipendenze installate, avviare la configurazione vite.planimetria-local.config.ts con host locale e porta 8248, aprire /?planner e impostare 10, 35, 15 e 1100 nei rispettivi campi. Per ripetere le verifiche di codice usare i comandi seguenti.

```sh
npm run test:planimetrie -- --testTimeout=25000 src/test/logic/computoDallaPianta src/test/ui/renderInSerieStato.test.tsx src/test/logic/renderPlanOrigin.test.ts src/test/ui/renderDettaglio.test.tsx src/test/ui/campioniFinitureRender.test.tsx src/test/logic/roomVisualCatalog.test.ts src/test/logic/referenceImages.room.test.ts src/test/ui/scelteVisiveStanzaRender.test.tsx src/test/logic/renderCoerenzaScelte.test.ts
node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=25000 src/test/logic/planimetriePlanner src/test/ui/planimetriePlanner src/test/logic/planimetriePrimaEDopo src/test/ui/renderInSerieStato.test.tsx src/test/logic/planimetrieFascicoloPrevisione src/test/logic/planimetrieComputoDallaPianta src/test/logic/planimetrieFraseErroreRender src/test/logic/planimetrieCollaudo src/test/logic/planimetrieFabbisogno
node_modules/.bin/vite build --mode planimetria-local --config vite.planimetria-local.config.ts
```

## Seconda fase · primo utilizzo e confronto prezzi

Il disegno nuovo si apre in modalità guidata. I documenti esistenti conservano la barra professionale con accesso alla guida. La pagina di creazione indica come scegliere fra file e misure. Il percorso a due lati usa i comandi e la cronologia dell’editor esistente. Disegno libero e chat restano disponibili. Il controllo della pianta richiama le verifiche di completezza già presenti.

- Un valore numerico senza suffisso nei campi della stanza ora segue l’unità selezionata. Prima il parser generico leggeva 50 come 50 cm anche quando l’etichetta indicava metri. Il dialogo converte le misure cambiando unità, evidenzia il lato da correggere, mostra forma e superficie, esplicita altezza e spessore preimpostati. La provenienza dei valori predefiniti nel modello resta da verificare. L’anteprima rettangolare non verifica lo spessore di muri confinanti esistenti.
- Su tablet il pannello copriva la parete destra durante l’inserimento della finestra. Si richiude scegliendo l’apertura. Su telefono i dettagli della stanza si aprono al tocco. La demo raggruppa gli esempi in un menu.
- Per i pavimenti si può confrontare un secondo prezzo a parità di quantità e posa, provarlo e salvarlo esplicitamente. Le modifiche richiedono una nuova conferma quando si interviene su dati confermati. Prezzi con unità diversa risultano da quotare nel riepilogo. Nessun residuo di budget se nessuna voce è valorizzata.
- Caso di prova con 25 m², 10% di sfrido e 15 €/m² di posa. Da 35 a 26 €/m² la fornitura scende da 962,50 a 715 €, la posa resta 375 €. Subtotale 1.090 €, risparmio 247,50 €. Con budget di 1.100 € restano 10 € sul quotato, una voce è ancora priva di prezzo. La demo salva 26 nel browser e lo recupera dopo il ricaricamento. Budget temporaneo e IVA esclusa.
- Chromium locale a 320, 390, 820 e 1440 px. Provati inserimento 3,50 × 4 m, conversione in centimetri, anteprima 14 m², inserimento e annullamento di porta e finestra, seconda stanza, controllo pianta, annulla, ripeti e passaggio agli strumenti completi. Ripetizione positiva su tutte le larghezze. Sono prove con viewport emulato e puntatore, da integrare con dispositivi touch reali e utenti al primo accesso.
- 89 test superati in 8 file in 13,29 s, TypeScript mirato sui 9 file TS/TSX senza diagnostiche. Nessuna migrazione o chiamata a pagamento. Nessuna nuova verifica di produzione o build dell’intero gestionale. Restano aperti i criteri esterni della prima fase.

```sh
node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=25000 src/test/ui/planimetrieEditorPagine src/test/ui/planimetrieStanzaGuidata src/test/ui/planimetriePlanner src/test/ui/planimetrieGenerazioneAttesa src/test/logic/planimetriePlanner src/test/logic/planimetrieCollaudo src/test/logic/planimetrieComputoDallaPianta src/test/logic/planimetrieInterventiChat
```

## Terza fase · dalla stanza al computo

La guida ora consente di scegliere un pavimento tra i campioni della stanza. La modifica passa attraverso i comandi e la cronologia della variante e mantiene la pianta di oggi. Il dialogo offre il passaggio allo studio dei costi o al computo nel gestionale quando la variante ha lavorazioni e l’utente può vedere e modificare i preventivi dell’azienda attiva. In presenza di problemi di scala, sovrapposizioni o spostamenti di bagni e cucine da rivedere, indirizza prima allo studio. Non genera un preventivo approvato. Le altre tipologie di intervento rimangono negli strumenti avanzati.

La stanza creata indicando due lati distingue il contorno dichiarato dagli spessori e dalle altezze stimati. La funzione dei muri richiede verifica. Corretto il caso del primo salvataggio in cui la ricostruzione delle facce perdeva la provenienza del contorno anche quando i vertici coincidevano. Il computo avverte quali misure controllare. Da verificare con rilievo e tecnico le strutture, le quantità dipendenti dalle altezze e gli impianti.

Il computo scaricabile dallo studio usa Excel e PDF. Il file Excel contiene Riepilogo, Computo, Ambienti e Verifiche. Le quantità sconosciute restano vuote. I prezzi con unità incoerente vengono esclusi. Le opzioni sono separate. Senza autorizzazione non si esportano le colonne economiche. Le prove dei permessi sono locali e non sostituiscono il collaudo delle policy del database.

### Prova ripetibile

Aprire /?percorso in un profilo di test nuovo della demo. Creare un soggiorno di 5 × 5 m, scegliere Interventi e applicare Parquet rovere naturale. Salvare nella variante con 10% di sfrido, 35 €/m² di acquisto e 15 €/m² di posa. Ricaricare e scaricare i due computi. La demo conserva il documento nel browser e usa la prima variante del primo piano, versione locale 0. La pagina del gestionale usa il salvataggio e la versione dell’archivio. I collegamenti cloud sono stati provati con sostituti di test.

Chromium a 1280 e 390 px ha permesso di scegliere la finitura, salvare, ricaricare ed esportare. La prima attesa PDF di 13,5 s è scaduta. Le successive prove con timeout di 42 s hanno scaricato i due file. Non è stato identificato il motivo del primo timeout. ExcelJS ha riletto 25 m², 27,5 m² e 1.337,50 € nel riepilogo. Il testo estratto dal PDF conferma fornitura di 962,50 €, posa di 375 € e battiscopa di 20 m ancora da quotare. Build Vite locale in 24,11 s, con avvisi su annotazioni di dipendenze e blocchi oltre 500 kB. Non è una misura del tempo di caricamento nel browser.

Nessuna migrazione di database, nuova dipendenza o spesa AI. Il checkout contiene solo .env.example. Nessuna prova del provider o del gestionale autenticato. Rimangono i criteri delle fasi precedenti per CAD e IFC, render reali, impianti, portale cliente, commessa, SAL, verifica su dispositivi fisici, accessi concorrenti e isolamento tra tenant.

Prove mirate con 252 test superati in 26 file in 16,51 s. Sono inclusi la mancata apertura dopo errore di salvataggio, il secondo tentativo, il controllo dell’azienda e dei permessi, la versione consegnata al computo e la rilettura Excel con e senza importi. Controllo TypeScript mirato sui file modificati senza diagnostiche.

```sh
node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=25000 src/test/ui/planimetrieEditorPagine src/test/ui/planimetrieStanzaGuidata src/test/ui/planimetriePlanner src/test/ui/planimetrieGenerazioneAttesa src/test/logic/planimetriePlanner src/test/logic/planimetrieCollaudo src/test/logic/planimetrieComputoDallaPianta src/test/logic/planimetrieInterventiChat src/test/logic/computoPlanimetriaCopertina src/test/logic/planimetrieEditor src/test/ui/planimetriePassaggioCosti src/test/logic/planimetrieComputo src/test/logic/planimetrieFascicolo
```

## Collaudo sulle planimetrie di Demo Azienda 2

Lettura delle 18 versioni correnti non eliminate dell’azienda demo. Nessuna scrittura sul database. Elaborazione su copie locali numerate, con sostituzione di nomi e testi e rimozione di titolo, lettura del documento, materiali comuni e modelli personalizzati. I duplicati dei nomi sono stati riprodotti con etichette neutre. I file dei clienti non fanno parte del repository.

| Pianta | Piani | Ambienti iniziali | Aperture | Varianti | Prove singole | Prove di gruppo |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 1 | 1 | 2 | 0 | 1 | 0 |
| 2 | 1 | 4 | 7 | 0 | 4 | 1 |
| 3 | 1 | 2 | 3 | 0 | 2 | 1 |
| 4 | 1 | 2 | 0 | 0 | 2 | 1 |
| 5 | 2 | 12 | 18 | 0 | 10 | 2 |
| 6 | 1 | 5 | 8 | 1 | 6 | 1 |
| 7 | 1 | 2 | 3 | 0 | 2 | 1 |
| 8 | 5 | 50 | 84 | 0 | 50 | 5 |
| 9 | 1 | 2 | 4 | 0 | 2 | 1 |
| 10 | 1 | 2 | 4 | 0 | 2 | 1 |
| 11 | 1 | 1 | 2 | 0 | 1 | 0 |
| 12 | 1 | 6 | 12 | 3 | 17 | 3 |
| 13 | 1 | 1 | 0 | 0 | 1 | 0 |
| 14 | 3 | 18 | 27 | 0 | 18 | 3 |
| 15 | 1 | 12 | 5 | 0 | 12 | 1 |
| 16 | 1 | 5 | 11 | 0 | 5 | 1 |
| 17 | 1 | 1 | 2 | 0 | 1 | 0 |
| 18 | 1 | 2 | 3 | 0 | 2 | 1 |
| Totale | 25 | 128 | 195 | 4 | 138 | 23 |

Le 138 prove contano i locali interni di ogni variante, oppure dello stato iniziale sui piani senza variante. Le 23 prove di gruppo comprendono tutti gli interni contemporaneamente per ciascun piano e variante con almeno due locali interni. I prezzi di 35 €/m² per il materiale, 15 €/m² per la posa e lo sfrido del 10% sono dati di prova. Il controllo singolo confronta quantità e prezzi dopo la serializzazione JSON e verifica che muri, locali, aperture ed elementi iniziali restino invariati. Il controllo di gruppo confronta il numero degli ambienti nel preventivo con quelli modificati. SVG e DXF generati per 29 viste. Verificata la presenza di geometrie 3D con coordinate finite, senza attestare la fedeltà dei render.

- Primo giro su un locale per piano superato. Estendendo a ogni stanza, 132 casi su 138 riuscivano. Le quattro parti di frazionamento conservavano la finitura precedente perché i dati della variante prevalevano sulla modifica. Due ambienti di un bagno spostato non collegavano posa e ripristino alla fornitura. Corretti gli aggiornamenti mantenendo le chiavi delle lavorazioni. Aggiunto un test separato di spostamento cucina.
- Quattro gruppi avevano accorpamenti tra omonimi. Tre piani passavano da 13 ambienti a 7 gruppi nel preventivo, un piano da 12 a 11. Ora guida, preventivo, costi e prospetti distinguono i nomi ripetuti con unità o progressivo. Il documento originale conserva i nomi. Corretto inoltre il ripiego su una variante diversa quando sul piano manca quella richiesta in 2D.
- Risultato dopo le correzioni di 138 su 138 singoli e 23 su 23 gruppi. Le simulazioni sono interne alla suite di 320 test superati in 32 file. TypeScript mirato senza diagnostiche. Per ripetere con copie numerate da 1.json, impostare EIC_CAMPIONI sulla cartella di test esterna e avviare Vitest su src/test/logic/planimetrieArchivioLocale.test.ts. Senza campioni il test di archivio viene saltato.
- Chromium locale sulle piante 6, 15 e 8 rispettivamente a 1400, 390 e 960 px. La nuova finitura rimane dopo ricarica. Nella 15 le quote automatiche delle pareti isolate invadevano la pianta. A 390 px ora sono nascoste finché non si seleziona la parete. Restano le quote manuali. Gli screenshot sono di viewport emulati.
- Nessun invio al provider AI, salvataggio cloud, prova su hardware mobile o controllo di conformità tecnica. Le verifiche non riguardano il riconoscimento del documento originale né i prezzi effettivi dell’impresa.

## 13 dicembre 2026 · Efficienza dei render in serie

La selezione collettiva parte dalle stanze mancanti per piano, versione e variante. Una stanza pronta può essere selezionata esplicitamente per un nuovo stile. Le sessioni in corso restano escluse. Se la scheda non ha caricato la galleria o il saldo è in errore, l’avvio resta bloccato. Si parte con uno stile. Il tetto facoltativo conta ogni tentativo avviato nella serie, inclusi i tentativi falliti anche quando il provider non ha addebitato nulla. Lo stop riguarda soltanto la coda locale.

Il contesto del lancio conserva i piani già costruiti e fino a otto fotogrammi. La stessa inquadratura richiesta contemporaneamente con più stili condivide la preparazione. Le immagini generate, gli upload e le sessioni rimangono separati.

### Prova locale

Con EIC_CAMPIONI impostato sulla cartella privata delle copie numerate, eseguire Vitest su src/test/logic/planimetrieCacheSerie.test.ts. La variabile opzionale EIC_REPORT_PIANI indica il percorso di uscita JSON dei soli conteggi e tempi in millisecondi.

Su 18 copie della demo, 25 piani e 128 locali, tre passaggi per locale hanno richiesto 25 costruzioni invece di 384. La somma dei tempi della sola preparazione dei piani è passata da 56,31 a 3,21 ms in una prova locale. Il test confronta le strutture e controlla la presenza di ciascun locale. Nessuna inferenza, cattura WebGL o scrittura sul gestionale in questa misura. Due esecuzioni di regressione con 330 e 54 test superati. Stato del provider simulato nei test della finestra. Controllo TypeScript mirato senza diagnostica. Nessuna migrazione.

### Verifiche aperte

Il limite è locale alla serie. Per evitare duplicati anche da schede concorrenti e dopo un’interruzione servono deduplicazione persistente sul server e riconciliazione degli addebiti per sessione. Restano da verificare la fedeltà delle immagini prodotte, i tempi del provider e la memoria su dispositivi mobili reali.

## 13 dicembre 2026 · Casa intera e fascicolo navigabile

La scheda apre una selezione di esterni, panoramiche di ogni piano, spaccati e singoli ambienti. La conferma mostra il numero di viste mancanti e i crediti previsti dal motore configurato. La coda procede in sequenza e si può fermare dopo la vista in elaborazione. Le viste già pronte restano scaricabili anche dopo un errore. I risultati della casa e delle stanze condividono la stessa serie locale per progetto, versione e variante. L'esportatore legge separatamente visita, stanze e dettagli ed evidenzia gli archivi non leggibili. La disponibilità su un altro dispositivo richiede sincronizzazione.

Il fascicolo distingue in copertina lo studio preliminare. L'indice ospita fino a 42 rimandi per pagina. La sintesi riporta superfici interne da contorno, aperture, ambienti e viste salvate, con rimandi diretti ai piani. Per una bozza fino a due piani riusa le anteprime disponibili. I confronti riportano anche i riscontri salvati con la vista.

Prova reale nel browser su copia tecnica 06 della demo, senza accesso di rete al gestionale. Esportati 35 fogli A4, 6 viste 3D conteggiate dal generatore, nessun avviso di esportazione e 67 collegamenti interni risolti. Pagine rasterizzate con Poppler e controllate in miniatura. Il fascicolo di prova è preliminare e non include render AI. Eseguiti 401 test in 45 file. Ripetuti 16 test dopo l'aggiunta delle verifiche sulle destinazioni PDF. TypeScript mirato senza diagnostica. I test della coda usano un motore simulato. Nessun credito consumato e nessuna migrazione del database.

Nel browser Chromium con SwiftShader lo spaccato fotorealistico a 720 × 480 non è terminato entro oltre due minuti e quello a 300 × 200 non è terminato entro 90 secondi. Prove interrotte senza immagine utilizzabile. Restano da collaudare GPU fisica, provider autenticato e riconciliazione dei crediti fra dispositivi.

## 13 dicembre 2026 · Guida e video della casa

Dalla scheda della pianta corrente si può passare alle verifiche, all’editor, ai tracciati degli impianti, al 3D, ai render, al computo, al fascicolo e al video secondo i permessi. L’importazione resta nel flusso di creazione. Si può scegliere un solo interno o una sequenza fino a cinque interni, anche su piani diversi. I numeri e le linee sulla pianta mostrano l’ordine delle riprese. Le scene si alternano con stacchi. Nessuna verifica di percorribilità tra le stanze.

Il browser ricalcola le prospettive dalla geometria del progetto. Ogni scena usa un movimento di telecamera sul posto. L’anteprima scaricabile è WebM VP8 senza audio a 12 fotogrammi al secondo. Richiede WebGL e codifica WebP. Lo ZIP contiene PNG e istruzioni ordinate con riferimenti @Image. I file restano sul dispositivo.

La prova iniziale in tempo reale con SwiftShader aveva perso fotogrammi. La codifica basata sull’indice ha prodotto 108 fotogrammi in 9 secondi a 640 × 360 per la sequenza soggiorno, camera, bagno della copia 06 e 60 fotogrammi in 5 secondi a 360 × 640 per il bagno. Verifiche con FFprobe, controllo visivo e test dell’integrità dello ZIP. Le copie MP4 sono state convertite per la consegna. Suite locale di 404 test in 46 file superata e nessun errore TypeScript nei file verificati. Rimangono da provare i dispositivi mobili fisici e l’integrazione a pagamento. Nessuna trasmissione al provider, spesa o modifica al database.

## Regia di dettaglio e recupero locale

La regia consente più scene dello stesso ambiente. Ogni scena può puntare a un elemento presente nella stanza. Anteprima e riferimento ZIP utilizzano la posizione iniziale del movimento. Le scene consecutive dello stesso ambiente riutilizzano la scena WebGL. La sequenza conserva nel browser solo identificativi, movimenti e formato, con chiave per utente, azienda, progetto, versione e variante. La funzione di svuotamento rimuove la bozza. File video e foto restano esclusi dal salvataggio.

Prova sulla copia 06 con vista del bagno, doccia e lavabo. Tre riprese distinte verificate visivamente nel video verticale 360 × 640, 108 fotogrammi in 9 secondi. MP4 convertito localmente dal WebM. Quattro timeout iniziali durante il rendering software. Ripetizione con due processi e soglia di 25 secondi, 542 test superati. Dopo il riuso della scena WebGL, sei test mirati superati compresa la verifica con motore simulato di quattro riprese su tre caricamenti. TypeScript mirato senza diagnostica. Nessun servizio video esterno utilizzato.
