# Collaudo locale — PDF e piantine direttamente con Silvio

2 dicembre 2026. Demo Azienda 2, frontend `127.0.0.1:8080`, persistenza privata di collaudo su `127.0.0.1:8084`. Nessun push, deploy o preview. L’originale 2D è identico allo snapshot precedente, compresa la revisione.

## Prove effettive nel browser

| Bozza locale | Documento / scenario | Percorso verificato | Esito |
|---|---|---|---|
| `…0080` | Capitolato pubblico, pagina 8 originale | PDF descrittivo → Silvio reale → revisione → aggiunta | 3 lavorazioni: 105,30 mq, 124,96 mq, 3 cad. Nessun prezzo inventato. Il riepilogo generale dell’appalto non è stato trasformato in una voce o distribuito sulle tre righe. |
| `…0081` | Preventivo lavori edili compilato | Tabella → automazione nel browser → salvataggio e riapertura | 7 voci, prezzi 350 / 35 / 58 / 26 / 12 / 280 / 32. Netto 5.292,00 €. IVA impostata esplicitamente al 10% come nell’esempio: 529,20 €, lordo 5.821,20 €. |
| `…0082` | Piantina bagno inventata e quotata, allegata direttamente nella chat | Testo PDF locale → conversazione reale → computo → analisi costi | Pavimento 6 mq × 40 € = 240 €. Rivestimento 19,32 mq × 35 € = 676,20 €. Netto 916,20 €. Con costi inventati dichiarati 25 e 22 €/mq: costi 575,04 €, margine 341,16 €, 37,24%. Costi salvati, versione 2, ricontrollati nel database locale. |
| `…0083` | Modello bagno di 5 pagine non compilato | Silvio reale → revisione delle 20 righe → salvataggio | 20 lavorazioni; tutte le quantità e tutti i prezzi vuoti. Nessun riempimento con zero o uno, comprese le voci a corpo. |
| `…0084` | Pianta pubblica con due appartamenti | Allegato nella chat, lettura visiva AI, selezione Unità 2 e conferma delle superfici → computo | Distinte Unità 1 rossa e Unità 2 gialla. Somma Unità 2: 20,71 + 15,30 + 5,03 + 1,50 = 42,54 mq. Due lavorazioni con prezzi inventati 12 e 28 €/mq: 510,48 + 1.191,12 = 1.701,60 € netti. Nessuna somma delle parti comuni o dell’altro appartamento. |
| `…0085` | Ripetizione bagno con richiesta libera | «Analizza immagine con AI: …» scritto nella chat → richiesta «Prepara … Mostra il totale netto» → salvataggio e riapertura | Lettura visiva avviata senza passare dal menu. Quote 3 × 2 m, porta 0,80 × 2,10 m, rivestimento h 2,10 m corrette. La richiesta mista crea effettivamente due voci, con netto 916,20 €, anziché mostrare il riepilogo vuoto. |
| `…0086` | Preventivo pubblico rifacimento terrazzo | Secondo formato di tabella → automazione → salvataggio e riapertura | 7 voci, netto 7.200,00 €. Descrizioni separate dalla riga precedente. Unità originali conservate. |

Gli ID completi sono `a1000000-0000-4000-a000-000000000080` fino a `…0086`. Le prove sono indipendenti: non sono state accodate lavorazioni di progetti diversi al computo originale.

## Fonti e confronto

File originali scaricati e relativi estratti sono in `work/import-2d-20261202/fonti-non-tabellari/`; `integrita.json` registra dimensioni e SHA-256.

- [Capitolato pubblico Esercito — sostituzione lavapiatti](https://www.esercito.difesa.it/comunicazione/Bandi-di-gara-Esercito/8-Reparto-Infrastrutture/Documents/Affidamenti/CAPITOLATO%20-%20SSE%20SOSTITUZIONE%20LAVAPIATTI.pdf): importata la sola pagina 8, estratta localmente e nominata come tale. Non è stato dichiarato di aver importato tutte le 26 pagine.
- [Esempio compilato FaiPreventivo](https://faipreventivo.it/modelli/preventivo-lavori-edili-esempio.pdf): confronto di tutte le sette quantità, prezzi, imponibile e IVA stampati. Sono importi dimostrativi del documento, non nuovi prezzi regionali o di mercato verificati.
- [Modello bagno Edilnet](https://blog.edilnet.it/wp-content/uploads/2026/01/modello_preventivo_rifacimento_bagno_edilnet.pdf): controllo delle 20 lavorazioni e dei campi non compilati sulle cinque pagine.
- [Esempio terrazzo Professione Ristrutturare](https://professioneristrutturare.it/images/esempio-di-preventivo-per-limpermeabilizzazione-rifacimento-terrazzo-costi-mq.pdf): totale stampato 7.200 €. La fonte usa «Metri Lineari» per la fornitura del pavimento e «Metri Cubi» per la posa: il sistema conserva `ml` e `mc`, senza sostituirli silenziosamente con `mq`. Queste unità vanno confermate prima di riutilizzare i prezzi per un lavoro reale.
- [Pianta quotata pubblicata dallo Studio Colucci](https://geomvincenzocolucci.com/assets/immobili/desio-adamello-quotato.pdf): confronto visivo con contorni, legenda e superfici. Il vano da 1,50 mq appare come disimpegno: Silvio non ha adottato automaticamente l’etichetta «locale tecnico» suggerita nella domanda.

La guida EPC è stata scaricata e ispezionata come ulteriore riferimento grafico, ma non è conteggiata tra le importazioni UI. Il download Villeroy & Boch ha restituito 403: non è conteggiato come prova riuscita.

## Correzioni apportate

1. **PDF digitale prima dell’OCR**: testo originale e decimali mantenuti; nessuna analisi AI parte dal semplice allegato.
2. **Tabelle compatte senza numerazione**: riconosciute colonne esplicite, anche senza la scritta «computo metrico». Ogni quantità × prezzo deve coincidere con l’importo; la somma deve coincidere con l’imponibile stampato. Celle mancanti o risultati ambigui fanno rinunciare al percorso automatico completo.
3. **Descrizioni**: esclusi i numeri di margine fuori dalla colonna; nei documenti numerati i confini della riga seguono gli ordinali, evitando di attribuire la categoria precedente alla lavorazione successiva. Eliminata la ripetizione del titolo quando è già contenuto nella descrizione estesa AI.
4. **Richieste libere**: «Analizza immagine con AI» seguito da una domanda attiva davvero la lettura visiva. Domande sulla funzionalità, negazioni e testo racchiuso nel documento non la attivano. Azione visiva disponibile anche dopo la lettura dell’allegato.
5. **Composizione e riepilogo**: «Prepara le lavorazioni e mostra il totale» mantiene l’intento di composizione. Il riepilogo non annulla più le proposte richieste.
6. **Importi incompleti**: il popup distingue il subtotale valorizzato dal totale completo e indica quanti importi mancano; i prezzi assenti restano vuoti.
7. **Adattatore di collaudo locale**: i PDF descrittivi usano il trasporto già configurato di Silvio senza creare `computo_uploads` o caricare file nel database/storage esterno. Il risultato passa sempre dalla revisione dell’importazione. Questo collegamento è attivo nella configurazione locale di collaudo, non è un rilascio del backend di produzione.

## Automazione e AI

- **Automazione**: lettura delle tabelle riconoscibili, conservazione dei valori, calcoli, controlli delle somme, applicazione e salvataggio dopo conferma.
- **AI**: riconoscimento delle lavorazioni nei testi descrittivi e interpretazione della pagina visiva richiesta dall’utente. Prezzi senza citazione verificabile nel documento e quantità non documentate restano da completare.
- **Piantine**: si allegano nella chat del preventivo, senza usare il modulo Planimetrie. Le quote lette sono distinte dalle misure confermate; l’analisi visiva non modifica automaticamente il computo. Le quantità confermate e i prezzi di prova sono poi diventati voci native modificabili.

## Controlli finali ed evidenze

- **92 test superati in 10 file**: importazione, campi mancanti, prezzi citati, lettura PDF, dossier, richieste visive, richieste miste e due formati pubblici di tabella. Incluse regressioni dei lettori già presenti.
- TypeScript sul grafo interessato: `tsconfig-documenti.json`, concluso senza errori.
- ESLint sui file frontend modificati e sul nuovo lettore condiviso: nessun errore.
- `git diff --check`: superato.
- Rilettura delle bozze dal database privato e ricontrollo monetario indipendente con `Decimal`; originale 2D identico allo snapshot iniziale.
- `esiti-documenti-silvio.json`: riepilogo numerico verificato.
- `documenti-simulati-salvati.json`: esportazione locale delle sette bozze e dell’analisi costi del bagno, per conservare le prove anche se viene fermato il server di collaudo in memoria.

Questi sono controlli mirati del flusso richiesto; non costituiscono una nuova build completa dell’intero gestionale. Nessuna preview né pubblicazione.
