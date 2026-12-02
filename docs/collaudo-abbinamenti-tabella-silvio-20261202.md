# Collaudo locale: corrispondenze tecniche e tabella Silvio

Ambiente: Demo Azienda 2, frontend 127.0.0.1:8080 e PostgreSQL privato di collaudo 8084. Nessuna preview, pubblicazione, migrazione remota o push. I dati dei file 2D originali non vengono modificati dalle prove inventate.

## Analisi delle voci da chiarire

Le 31 voci iniziali non erano 31 prezzi originali assenti. Le descrizioni ripetute comprendevano 8 comandi tapparella, 8 pose di corrugato, 7 quadri, 4 cassette senza unità, 2 punti citofono e 2 tracce per cassette. La ricerca e l'equivalenza tecnica sono problemi distinti: un candidato recuperato non autorizza automaticamente un prezzo.

Correzioni:
- Tracce per cassette riconosciute come opere murarie; un accessorio citato nella descrizione non cambia l'oggetto principale.
- Query mirate per cassette, citofoni, tubi per impianti elettrici e codici regionali letterali.
- Vincoli separati per PVC, diametro, posa sottotraccia, dimensioni, IP e moduli. Le chiusure escluse e la distinzione sola posa/fornitura e posa restano verificabili.
- Escluso il falso positivo del tubo corrugato fognario: escludere pezzi speciali non significa escludere la fornitura del tubo.
- Una prova con descrizioni più precise ha rilevato che i tubi per ventilazione occupavano la prima pagina della query generica. La query elettrica specifica precede ora le alternative generiche; i tubi di ventilazione non sono classificati come canalizzazioni elettriche.

## Esperienza del popup e contesto AI

Le proposte mostrano titolo breve, codice, prezzo e caratteristiche letterali. Un solo comando apre descrizione originale e differenze: niente doppio testo e niente pulsanti di scelta disabilitati senza spiegazione. «Completa dati della voce» apre l'editor della lavorazione. La domanda per Silvio contiene descrizione, capitolo, quantità, prezzo corrente e riscontri effettivamente letti, con le differenze da chiarire; non inventa un'equivalenza.

Corretto anche il ripristino della chat: una nuova richiesta di chiarimento scelta nel popup prevale sul vecchio campo di composizione vuoto, senza invio automatico.

## Modifiche dirette nella tabella Voci

Quantità, unità e prezzo sono modificabili dalla riga chiusa. L'importo netto è accanto al prezzo e si aggiorna con il motore progressivo: a corpo, omaggio, compreso, detrazione e percentuale conservano il trattamento corretto. Prezzo vuoto e zero esplicito sono distinti; senza unità il totale resta da completare.

Il dettaglio contiene titolo, descrizione, provenienza e inclusione, senza ripetere i tre campi numerici. Le righe archiviate rimangono in sola lettura. Su schermi stretti restano accessibili tutti i campi con etichette; i numeri di riga non vanno a capo.

Prova browser reale sulla bozza locale a1000000-0000-4000-a000-000000000076: quantità 10, prezzo 3,50 e unità equivalente pz mostrano 35,00 €. Il ricavo nell'analisi costi passa da 1.410,03 a 1.420,23 €, cioè +10,20 €. I costi assenti non diventano zero e il margine resta da completare. La modifica di prova è stata scartata dalla chat, senza applicarla al computo.

## Controlli automatici

- 110 test del gruppo residui/costi/card.
- 98 test del gruppo corrispondenze/prezzario.
- 68 test del gruppo chat/fonte/tabella, inclusi sette nuovi casi per modifiche dirette e importi.
- 3 test di inserimento zero/vuoto, salvataggio e riapertura.
- 44 test del gruppo costi completi e simulazioni numeriche.

Il controllo TypeScript dell'intero repository avviato con il limite Node predefinito di 2 GB ha esaurito lo heap; non è riportato come superato. Per questa modifica si usa il controllo del grafo interessato, con configurazione tsconfig-audit31.json e heap 3 GB. Il controllo completo dell'intero prodotto non equivale ai gruppi mirati elencati qui.

## Verifica indipendente dei costi già salvati

La bozza locale a1000000-0000-4000-a000-000000000075 conserva l’analisi versione 10 dei cinque scenari con composizioni proposte da AI reale e costi inventati inseriti esplicitamente. Ricalcolo Decimal: ricavo 1.897,00 €, costi 1.142,00 €, margine 755,00 € (39,79968%). Tornano anche i cinque margini di riga, compreso quello negativo di −35,00 €. Il prezzario regionale rappresenta il prezzo di vendita di riferimento, non il costo interno dell’impresa.

## Esito delle nuove prove browser

- File originale di 2D: 33 voci con candidati tecnicamente selezionabili dopo verifica, 30 da chiarire; nessun prezzo applicato. Le 8 pose di corrugato restano distinte dalla fornitura con posa; i quadri non assumono automaticamente dimensioni o IP. I candidati non sono equivalenze certificate.
- Bozza inventata 076: cinque tariffe scelte esplicitamente, D3.06.011.01, D3.06.001.01, D3.04.003.03, B.02.019.02, D3.15.007.01. Importi 24,80 + 300,05 + 534,01 + 243,00 + 251,22 = 1.353,08 € netti; IVA 22% 297,68 €, totale 1.650,76 €. Verificati nella UI, salvati localmente e ricalcolati con Decimal.
- Nuova simulazione AI reale sui tubi: tre risorse proposte (materiale, posa, accessori). Costi inventati espliciti 85×1,20 + 4×25 + 1×10 = 212,00 €. Ricavo della riga 300,05 €, margine di riga 88,05 €. Gli altri quattro costi mancanti mantengono il margine generale da completare.
- Nuovo chiarimento AI reale sul quadro 40×70/72 moduli: riceve subito fonte, riga e tre riscontri, spiega le differenze e chiede il perimetro cassetta/quadro senza modificare il computo. Non richiede nuovamente la fonte.
- Rilevato e corretto un messaggio diagnostico fuorviante: tra più voci, il risultato del quadro era spiegato usando un termostato con lo stesso numero di incompatibilità. Il feedback dà ora priorità allo stesso oggetto tecnico e mantiene tutti i vincoli. Test dedicato con riferimenti reali.
- Il confronto finale del payload e della revisione originale con lo snapshot iniziale è identico. Nessuna modifica remota.

## Controlli finali

TypeScript sul grafo interessato (tsconfig-audit31.json, heap 3 GB), ESLint sui sorgenti modificati e git diff --check: superati. Il nuovo confronto è verificato anche nel browser con «Cerca codice D3.04.003.03»: ora segnala «unità delle dimensioni del quadro da confermare», invece di usare l’incompatibilità di un’altra lavorazione. La ricerca locale non esegue una nuova chiamata AI. Chat salvata nel browser, tabella Voci lasciata aperta sul documento originale; nessuna modifica applicata ai suoi prezzi.
