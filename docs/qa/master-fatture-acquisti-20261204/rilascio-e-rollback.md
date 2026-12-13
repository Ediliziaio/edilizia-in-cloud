# Procedura di rilascio e recupero

## Confini

Il candidato non esegue UPDATE, DELETE o backfill su fatture, pagamenti, scadenze o ordini già presenti. Le nuove regole si applicano ai comandi successivi e alle proiezioni di lettura. Le anomalie storiche ambigue rimangono nel report di audit; uno stato esterno «paid» senza dettaglio locale non autorizza la creazione di un pagamento.

## Prima del rilascio

1. Integrare main senza force push, mantenendo le modifiche concorrenti. Congelare il candidato con SHA identificabile.
2. Verificare su quel candidato: ricostruzione offline completa della storia Supabase, fixture reali con Auth/RLS/trigger, concorrenza PostgreSQL, suite unit/UI, TypeScript, lint e build. I tag `verify-automation-completion-*` escludono entrambi i deploy.
3. Le migrazioni controllano firme, attributi, ACL e hash dei corpi precedenti; un cambiamento inatteso interrompe atomicamente l'applicazione. Gli OID dei cloni commerciali si ricavano dai dispatcher dell'ambiente, non dal catalogo di produzione.
4. Prima del push finale verificare il ledger remoto in sola lettura. Il sistema può applicare automaticamente le migrazioni da main: evitare un secondo apply manuale concorrente.

## Pubblicazione autorizzata

Push ordinario su main, seguire la CI fino al risultato di tutti i controlli e dei deploy. Controllare il ledger Supabase e i corpi finali senza riscrivere dati. Verificare il sito pubblicato e gli asset corretti: un semplice HTTP 200 non prova che il codice sia online. Nessun test esegue pagamenti bancari, invii SDI o scritture sulle aziende reali.

## Identità dei processi server

Le fonti seguono le autorizzazioni del chiamante. Per leggere anche le fonti commerciali di aziende governate, un processo server deve usare un attore aziendale autorizzato; non basta una richiesta priva di identità. Il worker bancario esistente già seleziona il titolare, ne verifica i permessi e ripristina il contesto dopo il giro: la verifica del callgraph non ha richiesto modifiche a quel worker. La capacità minima di lettura SCAD resta disponibile al vero ruolo server.

## Rollback

- Ogni migrazione è transazionale: in caso di guardia o istruzione fallita l'intero file deve essere annullato. Non segnare manualmente come applicato un file fallito.
- In caso di regressione UI, ripristinare il bundle verificato precedente e sospendere le nuove azioni coinvolte. Le colonne aggiunte restano compatibili con le letture precedenti; non eliminarle come prima risposta.
- Dopo che sono stati registrati sconti fissi/globali, tornare alle vecchie formule lordo/percentuale può falsare costi e IVA. Prima di un rollback SQL inventariare gli ordini che usano i nuovi campi. Mantenere il calcolo netto canonico fino a una conversione verificata, senza riscrivere ordini ricevuti.
- Non eliminare le attestazioni private di provenienza o le loro identità residue dopo la cancellazione: distinguono INSERT effettivi, tentativi e righe preesistenti. Non ricostruirle automaticamente dallo storico.
- Non eliminare le ricevute idempotenti o i riferimenti dei pagamenti: perdere la memoria dell'operazione può consentire un secondo incasso dopo un timeout.
- Ripristini di funzioni o viste richiedono confronto con gli hash iniziali e preservazione delle ACL dell'ambiente. I corpi precedenti sono nelle fixture di metadata e nelle migrazioni storiche; non applicare copie con OID o owner di un altro ambiente.
- Una registrazione valida compiuta dopo il rilascio si annulla con il relativo comando contabile, con prova/audit; non con DELETE generici sulle tabelle. Nessun rollback deve «ripulire» movimenti delle aziende.

Questa procedura non costituisce una bonifica storica eseguita né una prova di un rollback distruttivo in produzione.
