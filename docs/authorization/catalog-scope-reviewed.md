# Perimetro verificato del catalogo

Il catalogo descrive le funzioni presenti nel gestionale. Una funzione soltanto progettata non viene certificata come implementata e non richiede di costruire un nuovo modulo per completare i permessi.

## Voce progettata esclusa

| ID riservato | Voce iniziale | Esito dell'analisi |
| --- | --- | --- |
| `can_view_marketing_contacts.6` | Archiviare contatto | Nessun comando o controllo di archiviazione contatti nel prodotto attuale. |

Il controllo delle superfici reali `MarketingContacts`, `MarketingContactDetail` e `ContactMergeDialog` trova lettori che escludono `deleted_at`, senza azione di archiviazione. Gli scrittori di `deleted_at` appartengono alla rimozione dei duplicati durante l'unione e all'annullamento dell'importazione, con i propri vincoli. Questi processi mantengono le loro autorizzazioni e non vengono trasformati in un nuovo comando generico.

La voce è rimossa dai soli metadati del nuovo catalogo, ancora non pubblicato. Il file di migrazione del candidato non esiste su `origin/main` alla revisione verificata. Non sono modificati dati, permessi attuali, funzioni native o cronologia applicata. Gli identificativi successivi restano invariati: eliminare un contatto rimane `.7`.

Conteggio trasparente: 411 operazioni progettate inizialmente; 1 voce inesistente esclusa; 410 operazioni nel catalogo attuale. Questa correzione non incrementa il numero dei contratti completati. Ogni ulteriore esclusione richiede prove delle superfici reali e una nota esplicita qui.
