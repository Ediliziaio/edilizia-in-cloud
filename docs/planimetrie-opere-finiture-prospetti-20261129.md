# Planimetrie: opere localizzate, superfici e prospetti

Il disegno salvato contiene le nuove funzioni; computo, tavole e scena 3D leggono gli stessi dati. Le prove del cliente restano fuori dal repository.

## Accesso dall'editor

- **Superfici e strati**: faccia sinistra/destra di una parete o zona poligonale di pavimento, soffitto o esterno. Quote e porzioni, fori, supporto reale, finitura, formato, posa, fughe, sfrido, stratigrafia, ciclo e fonte del prodotto.
- **Interventi edilizi**: dodici schede per risanamento, balconi/calcestruzzo, coperture, reti esterne, strutture locali, accessibilità, acustica, elettrico, gas, antincendio, dati/sicurezza e manutenzione/consegna.
- **Prospetti e sezioni**: Nord del documento, azimut dell'osservatore, tagli liberi nominati, verso dello sguardo e quote dei piani. I tagli sono salvati nello stato selezionato.

Le modifiche entrano nella cronologia. Salvataggio e riapertura conservano gli altri piani e varianti, senza ricostruire la geometria importata per una modifica dei soli metadati.

## Coerenza tra rappresentazioni

Le aperture e le sovrapposizioni delle finiture vengono detratte geometricamente. Le zone esplicite sostituiscono la stessa porzione delle superfici di base, anche nel computo; una fascia alta non detrae il rivestimento basso del bagno. I contorni delle opere sono presenti anche nel DXF privo delle texture decorative.

Le stratigrafie e le fughe sono geometria della scena nativa. Le reti specialistiche sono annotazioni di progetto: il simbolo non dimensiona un tubo. Una traccia senza quota resta in pianta, con avviso, anziché assumere una quota fittizia. La quota esplicita della base degli oggetti è distinta dalle convenzioni dei simboli precedenti.

Il fascicolo nativo include porzioni, stratigrafie, cicli, fonti, lavorazioni previste/opzionali/escluse, nodi e tratti, verifiche, riscontri, consegna e sezioni di tutti i piani selezionati.

## Dati tecnici e archivio

Non vengono inventati prezzi, diagnosi, portate, dimensionamenti o conformità. Dati, quantità e riscontri mancanti restano indicativi o sospesi. Un override generico della quantità non sblocca i riscontri tecnici della scheda. Le conferme decadono al cambiamento del relativo modello.

La scelta dell'installato interroga impianti e rapportini accessibili dell'azienda corrente. La verifica è runtime: un UUID nel documento o una risposta di Silvio non certificano l'esistenza e i permessi dell'archivio. Nel PDF offline il collegamento richiede una nuova verifica nell'archivio.

Silvio riceve un contesto limitato e validato delle nuove opere, finiture e sezioni. Tale ampliamento è consultivo: non aggiunge comandi generativi non supportati. Per attivarlo va distribuita anche la dipendenza aggiornata della funzione `planimetria-genera`.

## Verifica

Le suite mirate coprono geometria/quantità, tagli obliqui e Nord, stato tecnico, archivio aziendale, persistenza/annulla-ripeti, esportazioni e interfaccia. La consegna Interno 6 viene prodotta dai componenti del gestionale, con persistenza locale di collaudo e motore Blender nativo; scala e ipotesi impiantistiche richiedono riscontro e il fascicolo resta preliminare.

Il collaudo locale del motore non abilita il servizio fotorealistico remoto: la configurazione Cloudflare Containers richiede ancora credenziali con i permessi del servizio. Nessuna chiave, immagine del cliente o profilo del browser è incluso in questo cambiamento.
