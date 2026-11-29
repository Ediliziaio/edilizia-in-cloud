-- Programmazione: la funzione di trigger non deve essere eseguibile da nessuno.
--
-- `programmazione_scrive_sul_ticket()` è nata (20290621100000) con l'EXECUTE che
-- Postgres dà a PUBLIC per difetto, più i GRANT a anon, authenticated e
-- service_role. È una funzione di trigger: restituisce `trigger`, quindi non la
-- si può chiamare direttamente (Postgres rifiuta «trigger functions can only be
-- called as triggers»), e allo scatto del trigger il privilegio EXECUTE non
-- viene controllato. Quei permessi non servono a niente e la facevano comparire
-- in `v_funzioni_aperte_ad_anon` come riga `NON CLASSIFICATA`: rumore proprio
-- nella vista che serve a trovare le funzioni rimaste aperte per sbaglio.
--
-- Il trigger `trg_programmazione_scrive_sul_ticket` su `programmazione_giornate`
-- continua a funzionare come prima: scatta solo quando una giornata passa a
-- `stato = 'pubblicata'` e porta tecnico e data prevista sul ticket
-- dell'assistenza.
--
-- Idempotente: `revoke` su un privilegio che non c'è non è un errore.

revoke all on function public.programmazione_scrive_sul_ticket()
  from public, anon, authenticated, service_role;
