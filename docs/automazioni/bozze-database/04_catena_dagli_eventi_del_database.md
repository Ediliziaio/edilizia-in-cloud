# Bozza di progetto (nessun SQL pronto): la catena attraverso gli eventi del database

**Il buco.** La catena (`_catena`, l'elenco delle automazioni già attraversate) viaggia con
l'iscrizione e passa quando un'automazione ne iscrive un'altra. Non passa quando un'automazione
*modifica un dato* (sposta una fase, cambia un campo, aggiunge un tag) e quella modifica fa
nascere un evento da un trigger del database: il trigger non sa chi ha fatto la modifica.
Oggi questo giro lo ferma solo il tetto delle 20 partenze all'ora sullo stesso elemento.

**Perché non c'è SQL.** Il motore scrive via PostgREST, una richiesta per scrittura: non c'è una
sessione su cui appoggiare una variabile (`set_config`) che i trigger possano leggere. Il campo
personalizzato l'ha risolto passando dalla sua RPC (`p_flow_path`, 20290311150000): la stessa
strada per tutte le altre scritture vuol dire una RPC per ogni azione che scrive, o un'unica RPC
«scrivi come automazione» che imposta la variabile e fa la scrittura nella stessa transazione.

**Proposta.** Una RPC `automazione_scrivi(p_queue uuid, p_tabella, p_id, p_valori jsonb)` che:
1. legge la catena dalla riga di coda (`context_json->'payload'->'_catena'`), non dal chiamante;
2. `set_config('app.automazione_catena', …, true)` (vale solo per la transazione);
3. fa l'UPDATE su una tabella in elenco chiuso;
e un trigger `BEFORE INSERT` su `automation_trigger_events` che, se la variabile è piena, la copia
in `payload._catena`. Il motore sa già leggerla (`catenaBloccata`).

**Da decidere prima:** quali azioni passano dalla RPC (oggi scrivono direttamente:
`aggiorna_campo`, `sposta_opportunita`, `aggiungi_tag`, `rimuovi_tag`, `aggiorna_stato_ordine`,
`assegna_agente`, `aggiorna_punteggio`), e se conviene farlo dentro l'adattatore
`createCommercialScopedDatabase`, che già lega ogni scrittura alla riga di coda.
