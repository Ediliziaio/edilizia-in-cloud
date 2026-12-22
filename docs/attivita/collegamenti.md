# Collegamenti delle attività

Verifica del codice locale. La presenza di una voce dipende dai permessi dell’utente e dalla disponibilità del record nell’azienda corrente. Le verifiche automatiche usano dati simulati.

## Dove si lavora

| Area | Dalla scheda attività | Percorso inverso e limiti |
| --- | --- | --- |
| Commessa | In **Collegamenti e organizzazione** cerca per codice, cliente o cantiere. La commessa già salvata è bloccata. | Da Cantiere → Attività si ritrova il lavoro della commessa. Le attività legate ai rapportini sono incluse nel riepilogo della commessa. |
| Progetto interno | Il selettore è disponibile agli amministratori quando non è scelta una commessa. | Vista Progetti. Non si può assegnare contemporaneamente lo stesso lavoro a un progetto interno e a una commessa. |
| Cliente e opportunità | Il selettore CRM associa anche il contatto dell’opportunità. | Le schede CRM usano LinkedTasks. Controllare i permessi separati per contatti e opportunità. |
| Magazzino | Cerca un articolo per nome. Il link apre le giacenze filtrate per ID, anche con quantità zero. | Dal filtro articolo si apre la lista delle attività. Il dettaglio articolo ha anche la sezione LinkedTasks. |
| Costi | Cerca il costo per nome e apri la scheda con il parametro costo. | La pagina Costi può mostrare le attività del costo selezionato. |
| Assistenza | Il ticket può essere un collegamento diretto oppure il documento di origine. | Il riepilogo in testata considera entrambi i riferimenti senza duplicare la riga. Il riquadro LinkedTasks del ticket usa il legame diretto. |
| Preventivo, ordine di acquisto, DDT, fattura, rapportino | In **Pianificazione → Documento di origine** si può selezionare una fonte. Il rapportino porta alla commessa. | RelatedTasks legge la fonte della scheda e apre l’attività in Posta tramite ID. Per le commesse cerca anche i rapportini. |
| Sottoattività, dipendenze, etichette | Si gestiscono in Incarichi e nella sezione Etichette e dipendenze. | Sono relazioni tra attività e strumenti di organizzazione. Le operazioni di collaborazione hanno un salvataggio separato. |
| Centralino e WhatsApp | Il centralino gestisce richiami con esito e pianificazione dedicati. La chat CRM usa le attività del contatto. | Non esiste nel selettore generale una ricerca per singola chiamata o messaggio. |

## Cosa resta da fare

1. **Uniformare i punti di ingresso esterni.** LinkedTasks e il centralino usano ancora TaskDialog. Prima di sostituirlo occorre conservare le azioni specifiche, tra cui ricorrenza, eliminazione, gestione dei richiami e valori iniziali del modulo. Allineare anche il conteggio dei ticket tra testata e riquadro.
2. **Estendere i documenti collegabili.** Il catalogo attivita_fonti copre sei tipi. Mancano nel selettore generale fornitori, fatture ricevute come record distinti, pagamenti, scadenze, appuntamenti, sopralluoghi e verbali di consegna. Per ogni nuova fonte verificare visibilità aziendale, permessi, record archiviati, apertura del dettaglio e ritorno all’attività.
3. **Supportare più documenti sulla stessa attività.** Oggi c’è una sola coppia source_kind e source_id. Conservare il documento principale usato dai controlli automatici. Prima di introdurre ulteriori relazioni servono vincoli contro duplicati, isolamento tra aziende e una migrazione reversibile.
4. **Rendere esplicita la riassegnazione della commessa.** Prima di abilitare lo spostamento di una scheda salvata, verificare gli effetti su fasi, incarichi, documenti, dipendenze e visibilità. La modifica attuale preserva il blocco.
5. **Verificare in ambiente autenticato.** Eseguire i percorsi in entrambe le direzioni con amministratore, operatore e profilo in sola lettura. Ripetere dopo revoca dei permessi e cambio azienda. Verificare anche la concorrenza tra due finestre e la chiusura senza salvataggio.

## Riferimenti tecnici

- AttivitaStaff, TaskDetailPanel, TaskById e TaskWorkspaceDialog per il modulo condiviso.
- TaskOrderLink, CollegaAttivitaPicker, TaskCorrelationPicker e TaskDocuments per i collegamenti.
- CompanyLayout, WarehouseStockTab, LinkedTasks e TaskDialog per il percorso inverso e i moduli dedicati.
- Migrazione 20291213180000_attivita_coordinamento.sql per il catalogo delle fonti.
