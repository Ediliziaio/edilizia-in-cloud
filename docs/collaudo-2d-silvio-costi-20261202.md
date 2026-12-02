# Collaudo locale 2D: abbinamenti, Silvio e analisi costi

Ambiente: Demo Azienda 2, interfaccia su 127.0.0.1:8080 e persistenza delle prove isolata su 8084. Nessun push, pubblicazione o preview. File originali invariati.

## Problemi individuati e correzioni

- La ricerca riempiva gli slot disponibili anche con oggetti non pertinenti. Una caditoia B.15.057.01 a 193,69 €/cad compariva per il comando tapparella. Il ranking ora richiede pertinenza e scarta gli oggetti diversi; controlli specifici distinguono comandi tapparelle, punti luce, prese, termostati, cassette e corrugati. Un boiler che cita un termostato non diventa un comando ambiente.
- Rimosso il ripiego su parole generiche che perdeva l’oggetto originale della richiesta. Alternative tecniche vicine possono restare visibili per confronto, ma i controlli ne impediscono l’applicazione quando incompatibili.
- Popup più largo, ricerca nelle lavorazioni, schede compatte, dettaglio esteso su richiesta e nessuna doppia descrizione visibile quando aperto. Quantità e prezzo precedente sempre visibili.
- Le corrispondenze univoche per codice compatibile vengono preparate per la conferma. Prezzi manualmente sovrascritti, codici duplicati o unità incompatibili restano esclusi dall’automazione. Il pulsante Applica resta necessario.
- «Chiarisci con Silvio» trasferisce il caso ambiguo alla chat con lavorazione, capitolo, quantità e fonte scelta, senza avviare automaticamente richieste AI né applicare prezzi.
- La scelta della fonte entra nel contesto AI con nome ed edizione. Il controllo compatto sta nella testata; regione ed edizione si aprono su richiesta. I riferimenti di altre fonti non vengono sostituiti silenziosamente.
- Corrette conversione di quantità zero in mancanti e attribuzione di «corpo» alle unità vuote nel passaggio a Silvio.
- La prova reale del computo da 63 voci ha evidenziato «Contesto locale non valido» prima della chiamata AI: un singolo riepilogo superava 3.000 caratteri. Ora viene suddiviso senza troncare dati o decisioni, conservando i limiti complessivi di 20 messaggi/24.000 caratteri del protocollo.
- Analisi costi: accesso «Completa un costo» per iniziare da una lavorazione. Prezzo del prezzario e costo interno restano distinti; senza costi verificati il margine è mancante.

## Confronto indipendente su Codex

Lo script `work/import-2d-20261202/confronto-indipendente.py` legge direttamente le cache OOXML G/H/I dell’Excel originale e verifica quantità × prezzo = importo per tutte le 63 righe con Decimal. Conferma 5 quantità zero e 40.239,48 €. Gli importi sono arrotondati a centesimi per riga per neutralizzare residui binari delle formule Excel.

Sono stati confrontati 12 scenari distinti (sconti 0/5/12,5%, IVA 10/22%, costi sintetici 25.000/45.000 €), ripetuti su Excel e PDF. I costi degli scenari sono inventati per il collaudo: non sono costi reali di 2D né prezzi regionali trasformati in costo.

La simulazione selettiva D3.07.001.01 su 20 punti luce a 53,69 €/cad porta il netto da 40.239,48 a 40.613,28 €, delta 373,80 €. Con costo sintetico globale 25.000 €: margine 15.613,28 €, IVA ipotetica 22% 8.934,92 €, totale 49.548,20 €. È una prova aritmetica, non una conferma delle caratteristiche elettriche mancanti dal documento.

Risultati completi in `work/import-2d-20261202/confronto-indipendente.json`.

## Verifiche completate prima del browser finale

- 96 test su corrispondenze, recupero, blocchi tecnici, popup, codici esatti e passaggio a Silvio.
- 57 test su fonte della chat, flussi AI, contesto, letture e analisi costi.
- 44 test su documenti reali, conservazione dei dati e scenari di costo/IVA/margine, inclusa regressione del listino aziendale.
- Lint dei file modificati e controllo tipi mirato.

## Prima verifica nel browser

Rifatta la ricerca Basilicata 2026/DGR 494. La prima voce «Punto x apertura tapparelle» mostra nessuna corrispondenza al posto delle caditoie. I punti luce mostrano tariffe D3.07 pertinenti con varianti interrotto/doppio/deviato da verificare tecnicamente.

Applicata esplicitamente la tariffa D3.07.001.01 a una sola riga. L’analisi mostra ricavo netto 40.613,28 €, 0/63 costi completi e margine assente. Eseguito Annulla sul computo dopo la prova: capitolo originale 6.875,20 € ripristinato. La conversazione di prova è separata dai dati del preventivo.

## Compatibilita della prova AI reale

Dopo la suddivisione del contesto, la richiesta ha raggiunto il servizio configurato ma ha ricevuto HTTP 400. Ispezionata in sola lettura la funzione pubblicata, versione 110: il lettore delle righe esistenti non accetta quantita zero. Nessuna funzione online modificata.

Aggiunto adattamento al solo proxy locale quando usa il precedente servizio remoto: le cinque righe a zero restano nel documento locale e vengono trasmesse come fatti espliciti, completi di identita, titolo, unita e quantita zero, protetti da modifiche o duplicazioni. Le altre 58 righe rimangono nel campo strutturato compatibile. Lo zero non viene convertito in dato ignoto o uno. Ultima richiesta e contesto non vengono troncati. Nessun adattamento per backend locali aggiornati, audio o memoria.

Test aggiuntivi su conservazione input, righe zero, compatibilita e limiti. Gruppo chat/costi aggiornato a 59 test passati.

## Verifica finale nel browser

- Chiamata AI reale riuscita dopo l'adattamento locale. La risposta riporta esplicitamente «Prezzario Basilicata 2026 · DGR 494/2026», 40.239,48 € di vendita e cinque quantità zero da conservare. Non richiede una nuova scelta del listino.
- Corretta un'ambiguità rilevata nella prima risposta: l'estratto limitato del riepilogo non è più descritto come righe estratte dal file. Le 63 righe sono già nel documento. Precisato inoltre che il margine obiettivo non è necessario per calcolare il margine effettivo.
- Verificato il selettore in testata: un pulsante Basilicata · 2026 apre fonte, regione ed edizione su richiesta, senza occupare una fascia permanente.
- Rifatta la ricerca sulle 63 righe: 46 voci con proposte e zero ricerche da riprovare. Le proposte non sono equivalenze certificate: alcune hanno specifiche o unità da chiarire. Il comando tapparella non riceve caditoie.
- Aperto il dettaglio D3.07.001.01: la descrizione compare una sola volta, sostituendo l'anteprima quando il dettaglio è aperto.
- «Chiarisci con Silvio» precompila il caso dei 20 punti luce della Sala Riunioni. La risposta reale confronta candidati D3.07 e chiede soffitto/parete, senza cambiare la tabella. Inclusioni e varianti restano da confrontare sul testo ufficiale; la prosa AI non certifica l'equivalenza.
- Analisi costi sul documento originale: ricavo netto 40.239,48 €, 0/63 costi completi, costi e margine non valorizzati. Provata realmente «Scomponi con Silvio» sui punti luce: propone materiali, apparecchio/placca e manodopera, lasciando quantità e costi da compilare. Proposta annullata senza applicazione.
- Conversazioni salvate soltanto nella bozza locale della chat. Computo lasciato aperto con prezzi originali, capitolo iniziale 6.875,20 €, fonte Basilicata 2026 selezionata. Nessun costo sintetico salvato nel documento 2D.

Controlli finali: 59 test chat/costi rieseguiti dopo l'ultima correzione; 25 test aggiuntivi sul contesto della richiesta; lint mirato senza errori. Restano validi i 96 test di abbinamento e i 44 test su importazione e calcoli già passati. Nessun push, preview, aggiornamento della funzione pubblicata o scrittura di preventivi in produzione.
