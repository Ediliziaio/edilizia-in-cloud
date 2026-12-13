# Design foto e AI nei preventivi

Solo locale, nessun push o preview. Gallery condivisa ridisegnata con ruoli distinguibili tramite icona, testo e colori tenui, anteprime compatte, select accessibile e comandi di rimozione. Footer secondario espandibile. Griglia guidata dalla larghezza del componente: una colonna nel popup stretto, due nella chat ampia; lista scorrevole e richiudibile. L’analisi resta esplicita e disponibile anche a gallery chiusa.

Nel singolo preventivo le descrizioni nella tabella AI occupano fino a due righe, con più spazio rispetto alle colonne prezzo/stato; sfondi meno marcati. Nessuna modifica a calcoli, AI o salvataggi.

## Verifica

43/43 test passati: gallery, workspace foto, dialog AI e campi delle lavorazioni. Lint gallery e test senza errori o avvisi. Revisione indipendente chiusa senza blocchi. Non ripetuta la build completa per modifica di presentazione.

Browser desktop: chat principale con tre immagini (attuale, desiderato, disegno), gallery larga 1047 px e alta 193 px, nessun overflow orizzontale. Chiusa: 46 px, comando analisi ancora visibile; riaperta con ruolo desiderato conservato. Popup a 1280×720 verificato visivamente: scheda a larghezza colonna, etichetta situazione attuale completa e tabella a titoli su due righe. Nessuna nuova chiamata AI o modifica al documento necessaria per il collaudo grafico. Mobile completo non dichiarato.
