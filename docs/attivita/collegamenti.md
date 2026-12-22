# Collegamenti delle attività

Verifica del codice locale. La presenza di una voce dipende dai permessi dell’utente e dalla disponibilità del record nell’azienda corrente. Le verifiche automatiche usano dati simulati.

## Dove si lavora

| Area | Dalla scheda attività | Percorso inverso e limiti |
| --- | --- | --- |
| Commessa | In **Collegamenti e organizzazione** cerca per codice, cliente o cantiere. Sulle attività autonome di ufficio l’amministratore può confermare lo spostamento tra due commesse operative. | Da Cantiere → Attività si ritrova il lavoro della commessa. Le attività legate ai rapportini sono incluse nel riepilogo della commessa. |
| Progetto interno | Il selettore è disponibile agli amministratori quando non è scelta una commessa. | Vista Progetti. Non si può assegnare contemporaneamente lo stesso lavoro a un progetto interno e a una commessa. |
| Cliente e opportunità | Il selettore CRM associa anche il contatto dell’opportunità. | Le schede CRM usano LinkedTasks. Controllare i permessi separati per contatti e opportunità. |
| Magazzino | Cerca un articolo per nome. Il link apre le giacenze filtrate per ID, anche con quantità zero. | Dal filtro articolo si apre la lista delle attività. Il dettaglio articolo ha anche la sezione LinkedTasks. |
| Costi | Cerca il costo per nome e apri la scheda con il parametro costo. | La pagina Costi può mostrare le attività del costo selezionato. |
| Assistenza | Il ticket può essere un collegamento diretto oppure il documento di origine. | Il riepilogo in testata considera entrambi i riferimenti senza duplicare la riga. Il riquadro LinkedTasks del ticket unisce i riferimenti diretti, di origine e secondari per ID. |
| Preventivo, ordine di acquisto, DDT, fattura, rapportino | In **Pianificazione → Documento di origine** si può selezionare una fonte. Il rapportino porta alla commessa. | RelatedTasks legge la fonte della scheda e apre l’attività in Posta tramite ID. Per le commesse cerca anche i rapportini. |
| Sottoattività, dipendenze, etichette | Si gestiscono in Incarichi e nella sezione Etichette e dipendenze. | Sono relazioni tra attività e strumenti di organizzazione. Le operazioni di collaborazione hanno un salvataggio separato. |
| Centralino e WhatsApp | Il centralino gestisce richiami con esito e pianificazione dedicati. La chat CRM usa le attività del contatto. | Il selettore aggiuntivo mostra data, ora e direzione delle chiamate AI e dei messaggi visibili, senza copiare il testo nella scheda. |

## Scheda condivisa

Agenda, Progetti, Team, Posta e Report condividono l’editor delle attività esistenti con i moduli che usano LinkedTasks e con i richiami del Centralino. La creazione contestuale conserva valori iniziali, modelli e checklist nel contenitore comune. Le attività di assistenza interna alla piattaforma (cs_tasks) sono un archivio distinto.

In **Collegamenti e organizzazione** si possono aggiungere fino a 20 riferimenti oltre al documento di origine. Si salvano insieme alla scheda. I riferimenti sono coppie di tipo e ID. L’etichetta si legge con la sessione corrente. Un riferimento divenuto inaccessibile si può togliere senza aprire il record. La presenza di un collegamento non concede l’accesso al modulo.

| Elemento | Destinazione |
| --- | --- |
| Fornitore, fattura ricevuta, sopralluogo | Anagrafica operativa, fattura o scheda sopralluogo |
| Pagamento fattura, verbale di consegna, rapportino | Fattura o commessa di appartenenza |
| Appuntamento | Calendario commerciale alla data dell’appuntamento. La scheda si apre se rientra nei filtri correnti. |
| Scadenza, chiamata AI, messaggio WhatsApp | Modulo di origine con identificativo nella URL. Il ritorno è nella testata Attività. Il singolo elemento può richiedere ricerca nel modulo. |

Lo spostamento richiede il salvataggio preventivo delle modifiche. La procedura controlla azienda, ruolo, versione, stato, ambito, fasi, ricorrenze, collegamenti, allegati, attività figlie e dipendenze. Non sposta automaticamente gli oggetti correlati.

## Rilascio

Le migrazioni 20291229185500 e 20291229185600 aggiornano Posta e collegamenti. Verificare il registro prima di applicarle. I rispettivi script in supabase/rollback ripristinano la funzione Posta e conservano i riferimenti in una colonna di backup. Ripristinare il client precedente prima del rollback. Nessuno script abilita regole automatiche.

Per il collaudo con sessioni autenticate usare amministratore, operatore e profilo in sola lettura. Ripetere apertura e ritorno dopo revoca dei permessi e cambio azienda. Provare due finestre sulla stessa attività e la chiusura senza salvataggio.

## Riferimenti tecnici

- AttivitaStaff, TaskDetailPanel, TaskById e TaskWorkspaceDialog per il modulo condiviso.
- TaskOrderLink, CollegaAttivitaPicker, TaskCorrelationPicker e TaskDocuments per i collegamenti.
- CompanyLayout, WarehouseStockTab, LinkedTasks e TaskDialog per il percorso inverso e i moduli dedicati.
- Migrazione 20291213180000_attivita_coordinamento.sql per il catalogo delle fonti.
