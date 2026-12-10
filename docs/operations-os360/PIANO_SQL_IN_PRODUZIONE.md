# OS360: le bozze SQL in produzione (08/12/2026)

Il codice OS360 chiama 17 funzioni del database che esistevano solo nel laboratorio
(`docs/operations-os360/2026-12-03/sql-candidates/`). Questo piano le porta in produzione
a tappe, ognuna provata prima e controllata dopo, e solo alla fine pubblica il codice.

## Cosa c'è già in produzione (verificato in sola lettura)

- Tutte le fondamenta che le bozze usano (`commercial_*`, `ai_action_proposals`,
  `automation_*`, `campo_*`, `tasks`…) esistono.
- Il vincolo `automation_enrollments_entity_type_check` contiene già `stock_movement`,
  `manutenzione` e `contratto_manutenzione`. `automation-tipi-manutenzione.sql` quindi
  non serve, e la parte del vincolo di `automation-carico-magazzino.sql` va tolta:
  con l'elenco scritto a mano cancellerebbe i due valori di manutenzione.
- `fire_stock_movement_automation` in produzione è la versione vecchia (senza `rientro_commessa`
  e senza prodotto/unità/commessa/destinazione nel payload).
- L'ultima versione nel registro è 20290823151200 (più recente dei file su main: un altro
  terminale ha applicato una migrazione). Le nuove partono da 20290824100000.

## Tappe

| Tappa | Versione | Contenuto (bozze, in ordine) | Cosa sblocca |
|---|---|---|---|
| 1 | 20290824100000 | attivita-elenco-pagina | Elenco Attività paginato dal server |
| 2 | 20290824110000 | campo-server-sync, campo-voice-receipts | Fine giornata del caposquadra, rapportino a voce |
| 3 | 20290824120000 | automation-carico-magazzino (solo la funzione) | Automazione «merce ricevuta» con prodotto e destinazione |
| 4 | 20290824130000 | operations-approvals, -trigger, -visibility, -verification, -source-rls, operations-approval-approvers, -decision-source, -worker-finish, -outcome-labels | Approvazioni a un livello |
| 5 | 20290824140000 | operations-approvals-multilevel, -next-notify, -followup, operations-catalog-activation | Approvazioni a più livelli, avvisi, promemoria (cron ogni 5 minuti), data «attivo dal» |

Restano fuori, di proposito:
- `documento-trash-adapter.sql`: dichiarato «non pronto per produzione», controlla impronte
  md5 dei corpi del laboratorio, nessuna chiamata dall'app.
- `os360-request-guard.sql`: serve solo al laboratorio (pre-request di PostgREST), nessuna
  chiamata dall'app; accenderlo in produzione filtrerebbe ogni richiesta.
- `automation-tipi-manutenzione.sql`: già in produzione.

## Per ogni tappa

1. Il file di migrazione nasce dalle bozze, senza `BEGIN/COMMIT`, con `lock_timeout` 3 s.
2. **Prova** in produzione in una transazione annullata: l'SQL entra senza errori e i
   controlli passano, poi `rollback`. Niente resta.
3. **Applicazione** con `apply_migration`, poi riallineamento della versione nel registro
   (CLAUDE.md, punto 3).
4. **Controllo dopo**: le funzioni ci sono, nessuna aperta ad `anon` per sbaglio
   (`v_funzioni_aperte_ad_anon` senza `NON CLASSIFICATA`), `v_regole_che_pretendono_la_riga`
   vuota, chiamata di prova da utente vero in transazione annullata.
5. Commit del file nel ramo.

Ogni tappa da sola non cambia niente per gli utenti: le funzioni nuove non le chiama
nessuno finché il codice non è pubblicato. Fa eccezione la tappa 3 (la funzione del
magazzino è già usata: cambia solo il contenuto dell'evento, il comportamento resta).

## Pubblicazione

Dopo le cinque tappe: allineamento a main, controlli (test critici, cricchetto tipi ed
ESLint, `deno check` delle funzioni toccate), push fast-forward su main. Il job CI
pubblica le edge function; Supabase Preview trova le cinque versioni già nel registro.

## Come tornare indietro

Ogni tappa crea solo oggetti nuovi, salvo:
- tappa 3: ripristinare `fire_stock_movement_automation` da `20270616110000`;
- tappa 4: `guard_ai_action_proposal_user_update` e la regola restrittiva su
  `ai_action_proposals` (ripristino da `20260505190000`, `drop policy operations_approval_frozen_visibility`);
- tappa 5: `select cron.unschedule('operations-approval-followup')`, drop dei due indici
  su `notifications` e del trigger su `ai_action_proposals`.
