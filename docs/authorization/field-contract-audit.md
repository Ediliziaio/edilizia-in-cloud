# Contratto operativo — assegnazioni e percorsi da completare

La migrazione 20290809050000 è soltanto un primitivo privato, senza grant API, nuove policy o aggiornamenti di dati. Nessuna attività Campo è ancora registrata ready.

## Fonti verificate

`order_campo_assignments` può derivare da fasi, squadre o programmazione: i campi `da_lavori`, `da_squadra_id`, `da_programmazione` impediscono di interpretarla come un incarico manuale su tutte le fasi. Le fonti autorevoli sono `order_employees`, `order_phase_assignments`, `squadre_commesse`, `order_external_teams`, `programmazione_incarichi_cantiere` e le giornate pubblicate con persone assegnate. Il nuovo contesto legge queste fonti nello stesso tenant, senza acquisire visibilità sul CRM.

- Persona su una fase: quella fase; più assegnazioni: unione delle fasi.
- Incarico manuale generale o incarico continuativo generale: tutte le fasi operative della commessa. Questa è l’assunzione di lavoro sul caso generale discusso con l’utente; nessuna assegnazione esistente viene riscritta.
- Capocantiere nominato o caposquadra interno: coordinamento della commessa assegnata. I normali componenti non ereditano il titolo del responsabile della squadra.
- Referente di una ditta esterna: fasi della ditta, senza diventare automaticamente coordinatore delle altre ditte.
- Le vere durate degli incarichi, attivazione, revoca e chiusura sono riesaminate. La fine prevista del lavoro su una riga economica o sull’accesso manuale non diventa una nuova scadenza del permesso.
- Account bloccato, appartenenza sospesa, HR cessato/inattivo per incarichi HR, dipendente inattivo e riferimenti incoerenti a fase/tenant non concedono nuovi accessi.

Il risultato contiene soltanto booleani e ID delle fasi, non clienti, prezzi, costi, paghe o contenuti commerciali. Il primitivo non è invocabile neppure da authenticated/service_role con un actor arbitrario. I percorsi pubblici futuri dovranno fissare l’attore da identità verificata.

## Necessario prima dell’attivazione

1. DTO operativi minimi per elenco commesse/fasi/sottofasi e coerenza delle cache condivise (`fasiCommessa.ts`, rapportino, dettaglio, avanzamento).
2. Separare le capacità di ufficio e Campo senza negare una lettura legittima ottenuta da un altro percorso autorizzato. Il permesso operativo non concede automaticamente CRM o importi.
3. Collegare controlli alle RPC SECURITY DEFINER effettive e alle letture dirette. Non chiamare il dispatcher commerciale invoker da una nuova funzione definer: il contesto owner può far fallire il controllo di ruolo.
4. Verificare fase/sottofase nel payload del rapportino, ore, quantità, foto/storage, avanzamento e coda offline. Il giorno del lavoro non deve essere un parametro con cui ottenere arbitrariamente un accesso storico.
5. Includere il ruolo Operaio aggiuntivo, contesti multi-azienda, incarichi con ruoli personalizzati e i percorsi Tecnico/Subappaltatore. Il nuovo provider non è ancora collegato ai layout Campo/Tecnico/Commercialista.
6. Inizializzare il contesto una volta per richiesta/query; non aggiungere una query HR o uno snapshot completo per ogni fase.

26 casi isolati sul vero SQL del primitivo e 8 controlli nativi aggiuntivi passano. Questo certifica il contesto delle assegnazioni; non dimostra l’enforcement completo dei percorsi applicativi elencati sopra.

## Proiezione delle fasi in sviluppo (070000)

La lettura condivisa `leggiFasiCommessa` passa ora dalla RPC `authorization_field_phases`, conservando i cinque campi e la chiave di cache precedenti. Il percorso ereditato è SECURITY INVOKER e legge con le RLS già presenti; non ha fallback definer se una fonte è nascosta. La concessione operativa esplicita, quando il binding sarà completo, usa invece le assegnazioni autorevoli e restituisce soltanto id, nome, stato, percentuale e fine prevista. L’attore viene dall’identità verificata, senza parametro di impersonazione.

Undici casi SQL e nove controlli HTTP aggiuntivi verificano questa proiezione. Nei soli test la readiness viene temporaneamente abilitata per provare il ramo positivo: la migrazione non la abilita. Le policy della fixture simulano un confine di fonte controllato, non sono una ricostruzione delle policy commerciali di produzione.

Restano aperte le letture raw e le RPC precedenti, tra cui `campo_mie_fasi`, `campo_quantita_sottofasi`, le sottofasi del rapportino e l’avanzamento. La proiezione sicura non impedisce da sola altri percorsi ancora autorizzati dal vecchio sistema. Non certificare il contratto Campo né attivarlo prima di chiudere quelle superfici e le scritture/offline. Nessuna modifica alle vecchie routine commerciali è stata eseguita.
