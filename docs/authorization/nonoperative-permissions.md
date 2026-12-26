# Voci senza funzione operativa

Il 5 dicembre la ricerca di `canApproveOrders` / `can_approve_orders` in UI ed edge, escludendo mapper, editor, default e test, non ha trovato alcun comando o lettore di approvazione commesse. Esistono il flag storico, il suo salvataggio e le descrizioni nell'editor.

Le due nuove azioni `can_approve_orders.1` e `.2` sono quindi escluse dal catalogo: non viene inventato un nuovo processo di approvazione per completare un elenco di permessi. Il catalogo conta 409 attività effettivamente da verificare. Questa esclusione non aggiunge contratti certificati e non aggira il gate di rilascio.

La colonna `staff_permissions.can_approve_orders`, il mapper `canApproveOrders`, i ruoli, i modelli e i valori degli utenti restano intatti. Le coorti anonime indipendenti del 4 e 5 dicembre comprendono sei configurazioni e otto account con quel valore vero; i confronti delle 115 capacità continuano a includerlo. Nessun aggiornamento dati o backfill.

La migrazione iniziale del nuovo catalogo è ancora una bozza mai applicata alla produzione: l'elenco SQL è allineato al catalogo condiviso senza toccare alcun helper legacy.
