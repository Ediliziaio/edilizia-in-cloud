# Collaudo dei casi aperti · 13 dicembre 2026

Il ramo locale include l'aggiornamento preventivi di main `6048e4296`. La [matrice](matrice.csv) distingue una prova riuscita su clone dalla certificazione dell'intero prodotto. I [risultati riproducibili](evidenze-demo2.txt) riportano gli esiti per singola esecuzione. Le suite si sovrappongono.

## Riscontri su Demo Azienda 2

Sul database condiviso ho eseguito [controlli in lettura](../../scripts/magazzino-integrato/diagnostica_demo2.sql). Le scritture di collaudo riguardano il laboratorio temporaneo. Il progetto condiviso risulta alla versione `20291213111000`, senza il nuovo campo di consumo né la procedura dei saldi di cantiere.

| Controllo | Risultato osservato |
|---|---|
| Anagrafica | 69 articoli. Nessuna quantità negativa, riserva oltre il fisico o disponibilità diversa dal fisico meno le riserve |
| Movimenti | Nessun movimento con riferimento allo stock assente nell'azienda |
| Ordini | 1.152 righe. Nessuna quantità ricevuta negativa o superiore all'ordinata |
| Documenti | 1.040 fatture ricevute e 263 DDT |
| Rapportini | 4.120 approvati e attivi con materiali, 15.279 voci in 164 commesse |
| Rendicontazione | 26 righe materiale, di cui 12 riconducibili a sei rapportini approvati. Undici rapportini hanno un rendiconto attivo nella stessa commessa e data |
| Riferimenti storici | 7.432 voci su 2.330 rapportini con 58 identificativi di magazzino oggi non risolti. Nessun movimento trovato per quei riferimenti. Nessun identificativo di riga commessa valorizzato e irrisolto |
| Unità | 240 differenze tra conf. e confezioni. La migrazione locale rende equivalenti le diciture senza dedurre quanti pezzi contiene una confezione |

Nel bimestre ottobre e novembre 2026 la demo condivisa contiene 34 ordini, 29 DDT e 38 fatture. I 12 collegamenti tra documenti nel periodo non presentano coppie ripetute o fornitori discordanti fra quelli confrontabili. Dieci DDT non hanno ordine in testata, 18 non hanno fattura nel periodo e 28 fatture non hanno DDT nel periodo. Sono condizioni da verificare anche fuori dall'intervallo. In 14 commesse risultano 65 rapportini con 201 voci materiali, di cui 54 con riferimento di magazzino assente.

La mancanza di un collegamento non dimostra l'omissione fisica di un consumo. Le righe a corpo possono raccogliere componenti diversi. I rapportini non riportano il campo di provenienza nelle 15.279 voci esaminate. Occorre distinguere i flussi aziendali che richiedono rendicontazione commerciale da quelli che registrano solo il lavoro. Prima di rettificare, confrontare archivi precedenti, articoli cessati, possibili fusioni, documenti e deposito originale. Simulare su copia il saldo e il costo prima e dopo per ciascun identificativo. Richiedere autorizzazione sulle rettifiche economiche, verificare backup e ripristino. Nessuna rettifica eseguita.

Nella copia locale in Chrome ho confrontato tabella e scheda dell'articolo di prova. Giacenza e disponibilità di 64 barre, impegno zero, costo unitario 8 euro, valore 512 euro. Il tentativo di prelevare 65 barre senza destinatario mostrava solo la richiesta del destinatario. Dopo l'annullamento risultavano ancora 64. La copia esponeva anche sei articoli senza costo e una riga di bolla da sistemare. Non sono stati attribuiti prezzi arbitrari.

## Correzioni e controlli locali

- La scheda di uscita anticipa il controllo della disponibilità alla compilazione e lo ripete se il saldo iniziale risulta insufficiente o la lettura fallisce. Conserva la verifica in fase di conferma. La modifica è coperta da test del componente.
- I consumi dei componenti sono aggregati per identificativo di magazzino e unità. Un cambio di descrizione non separa lo stesso prodotto. Due prodotti omonimi rimangono distinti.
- Il piano acquisti distingue bozze e consegne tardive. Per un ordine da 100 con 40 già ricevuti e arrivo previsto dopo la fase indica un ritardo di 60, senza generare un altro ordine. La riprogrammazione alla data di arrivo elimina l'avviso. Ordini duplicati con stesso identificativo vengono contati una volta. Versioni discordanti, riferimenti ambigui e dati di copertura incoerenti richiedono verifica.
- Il test di conservazione verifica 1.000 combinazioni. Il calcolo su 5.000 materiali, 200 fasi e 20.000 righe ordine usa indici in memoria. Sulla macchina locale la mediana delle tre misure isolate è passata da 3.408 a 250 ms. Le misurazioni concorrenti variano con il carico. Il dato riguarda il solo calcolo.
- Le prove HTTP locali usano PostgREST, utenti sintetici, richieste simultanee e un database senza porte pubblicate. L'ordine e i documenti vengono predisposti con SQL, le conferme e il calcolo dei saldi passano via HTTP. Il file fattura è sintetico e il collegamento al DDT predisposto. Il test massivo verifica la persistenza e l'indice sulla chiave naturale, separatamente dalla selezione dei file in interfaccia.
- Le prove del selettore di magazzino in WebKit e Chromium usano risultati di ricerca simulati. Verificano scelta, confezioni, unità incompatibile, larghezza della pagina, identificativo e rimozione. Il [bimestre sintetico](BIMESTRE.md) mantiene il profilo aggregato di Vulcano. I risultati di questa simulazione sono distinti dai conteggi della demo condivisa.

## Riproduzione e limiti del rilascio

Con la cache privata del progetto e le immagini Docker già disponibili, eseguire dalla radice del progetto.

```sh
python3 -Bu scripts/magazzino-integrato/laboratorio_docker.py --bimestre --http
python3 -Bu scripts/magazzino-integrato/laboratorio_docker.py
node scripts/magazzino-integrato/prova_prelievo_browser.mjs
```

La terza prova richiede il CSS della build locale e i browser di test. Le 14 migrazioni sono state provate su schema storico ridotto, con rollback, ripetizione e confronto di 14 impronte dopo ripristino. Le verifiche rimaste richiedono lo schema attuale completo, le procedure effettivamente utilizzate dal portale, l'autenticazione applicativa e due ruoli aziendali distinti. La sessione Chrome trovata dichiarava esplicitamente di essere una copia locale. I salvataggi su quella copia non certificano la pubblicazione. Le 14 modifiche di schema inciderebbero sull'intero database condiviso. Nessun aggiornamento dello schema condiviso, invio a fornitori o pubblicazione su main.

## Copertura verificata

Nella selezione estesa Vitest ha superato 2.739 prove su 232 file. Restano escluse due prove che richiedono credenziali HTTP. La sessione della demo locale è separata da queste credenziali. Il gruppo di 123 prove sui materiali e le 30 sulla selezione e il prelievo sono stati eseguiti separatamente, con possibili sovrapposizioni. Dopo la modifica finale del controllo sul prelievo sono passate tutte e 30 le prove dedicate. Il controllo ESLint e quello TypeScript mirato sui file modificati in src sono riusciti. Il controllo globale resta aperto. Durante Vitest è stato segnalato un file di mappatura sorgente mancante per PDF.js.

| Casi | Risultato e limite |
|---|---|
| 2, 3, 14, 64 | Superati sul clone nel perimetro di database indicato nella matrice. La verifica del portale completo resta distinta. |
| 4, 6–13, 15–18 | Provati casi di ricezione e valorizzazione parziale, nota di credito, conflitti, cambio anno e duplicazione. Rimangono i percorsi da file, contestazioni e rimborsi. |
| 28, 29, 32, 33, 35 | Verificati conteggio e causali, confezioni e acquisti dichiarati. Restano recuperi, quarantena, conversioni per singolo articolo e ciclo dei beni riutilizzabili. |
| 37–48 | Verifiche parziali su documenti e righe di commessa. Da verificare approvazione extra, riparto su più destinazioni e chiusura effettiva. |
| 50–53, 58, 61, 63, 65, 67 | Dichiarazioni libere e costo di fase provati separatamente. La generazione della bozza è invocata esplicitamente. Mancano attivazione automatica e verifica dei totali su periodi e origini miste. |
| 68–79 | Verificato il calcolo locale. Da provare pianificazione, prenotazione, salvataggio e concorrenza degli ordini dalla schermata completa. |
| 80, 82–84, 87, 90–99 | Provati sottoinsiemi di concorrenza, ripristino, importazione, ruoli e componenti mobili. Restano la sequenza integrata nelle sessioni applicative e l'allineamento storico. |
| 100 | Bloccato il ciclo da interfaccia sullo schema completo aggiornato. Integrazioni SQL e HTTP locali riuscite. |

La matrice resta a 33 scenari superati su copia, 66 parziali e uno bloccato. Questi conteggi non misurano il completamento globale delle 74 sezioni.

La build finale Rolldown è riuscita con 11.838 moduli. Restano gli avvisi sulle dimensioni dei pacchetti e sul caricamento di Sentry.
