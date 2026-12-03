# Anteprima foto e aggiunta rapida — Silvio

Solo locale, nessuna preview o push. Ogni miniatura apre un’anteprima con nome del file, ruolo e immagine intera. Dialog Radix per singola foto: Escape chiude solo l’anteprima, focus restituito alla miniatura. Gli URL temporanei vengono rilasciati. La gallery offre Aggiungi foto direttamente, bloccato durante le operazioni e al limite di quattro foto. Nessuna analisi automatica avviata dai nuovi controlli.

Durante il caricamento il messaggio indica preparazione locale senza analisi AI, con tempo azzerato; interruzione scarta il batch incompleto e conserva le foto precedenti. Il messaggio iniziale e il tooltip ora citano anche foto e disegni.

## Controlli

Suite integrata: 217/217 passati, zero fallimenti. Comprende foto/memoria, anteprima, Escape annidato con verifica della callback del padre, focus, rimozione ultima foto con rilascio URL, limite aggiunta, picker workspace, stop e precedenti regressioni dei preventivi. TypeScript mirato passato, lint dei cinque file interessati senza errori o avvisi. Build completa non ripetuta.

Browser reale: anteprima nel popup del singolo preventivo, Escape e ritorno al thumbnail con padre ancora aperto. Nella main: immagine desiderata visibile intera; aggiunta diretta della quarta foto stock, CTA disabilitata a quattro e riabilitata rimuovendo solo la nuova foto di prova; ruolo desiderato precedente conservato. Nessun turno AI durante questi controlli. Verifica visiva desktop completata; mobile completo non dichiarato.

Revisione indipendente: nessun difetto bloccante. Nessuna modifica a calcoli, backend o preventivi salvati.
