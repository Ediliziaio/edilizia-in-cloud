# Rapportini e calendario personale · 13 dicembre 2026

Revisione di partenza 6b1b710ba. Le modifiche sono locali e non richiedono migrazioni. Per ripristinare il comportamento precedente si può ripristinare la versione dei componenti e dei calcoli di quella revisione. Nessun aggiornamento dello storico, dei permessi o delle tariffe.

## Cosa cambia

- CampoPresenze dispone calendario e prospetto in due colonne quando lo spazio lo permette. Su telefono resta una colonna. La data selezionata evidenzia il giorno corrispondente in OreApprovateMese. Il dettaglio mostra le commesse del registro e gli stati di approvazione. Le respinte sono visibili per controllo e restano escluse dalle ore lavorate. Una timbratura valida continua ad avere precedenza sul rapporto. Nessuna lettura aggiuntiva per selezionare un giorno.
- TabellaDocumentiCantiere lascia più spazio a commessa e squadra e consente due righe per i testi lunghi. Sotto 1.000 pixel di spazio utile la stessa riga va a capo. Le colonne, la selezione, i comandi e l'ordinamento mantengono le stesse sorgenti. RapportiniCommesse su telefono mostra la ricerca sopra i tre filtri.
- rapportiniMese arrotondava i totali al decimo, la mappa mostrava ore intere e il CSV due decimali. Un turno di 7 ore e 15 minuti ora compare come 7,25 ore in elenco, totale, mappa e CSV italiano. Le quantità già registrate non cambiano. Il controllo riguarda la visualizzazione delle ore, non il calcolo di un cedolino.

## Prove

Eseguite 148 prove in sette file con Vitest. I tre file UI sono campoPresenzeRegistro, rapportiniCommesse e presenzePagina. I quattro file di logica sono rapportiniMese, campoPresenzeDaRapportini, campoGiorniDiRoma e ufficioLingua. Il primo passaggio segnalava la perdita del titolo sul testo della lavorazione. Ripristinato il titolo sul testo e ripetuti i test senza rimuovere l'asserzione.

Per il controllo del calendario con CSS della build isolata usare EIC_DIST_CLONE e scripts/operativo-2/presenze.mjs. Il test usa risposte simulate, la pagina e il CSS reali. Controlla che il dettaglio si apra e si chiuda, che la riga sia evidenziata e che il layout usi una o due colonne. Le immagini delle due pagine sono esempi indipendenti, non una riconciliazione fra il registro e le squadre. Non includono la cornice del portale autenticato. Per la copertura complessiva resta valida la [matrice](MATRICE.md).

Build isolata riuscita. Lint e controllo dei tipi mirato su otto file superati. Calendario, dettaglio e cambio mese superati su WebKit a 375 px e Chromium a 360, 768 e 1280 px con quattro letture per mese nel caso simulato. A 360, 375 e 768 px nessuno scorrimento orizzontale della pagina nelle due viste. La tabella dei rapportini occupa rispettivamente 310, 325 e 718 px.
