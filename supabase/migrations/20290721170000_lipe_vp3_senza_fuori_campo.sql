-- VP3: gli acquisti fuori campo IVA (natura N2.2) non sono operazioni passive.
--
-- 20290422213539_lipe_tracciato_e_registri escludeva dal VP3 solo N1 (escluso art. 15),
-- mentre il VP2 esclude N1 e N2.2. Prova sui due periodi reali di Edilizia Scavolo,
-- dal foglio dello studio (docs/piano-liquidazione-iva-completa-20261130.md, verifica B):
--   marzo 2026   registro 188.283,26 → VP3 trasmesso 188.335,86 (+52,60  = esente art. 10)
--   ottobre 2026 registro 221.974,51 → VP3 trasmesso 222.116,11 (+141,60 = esente art. 10)
-- Nel VP3 entra l'esente (N4); non entrano né l'escluso art. 15 (N1) né il fuori campo (N2.2).
--
-- Patch testuale sul corpo attuale: se il punto non c'è più (il corpo è cambiato) la
-- migrazione si ferma invece di passare in silenzio. Idempotente: già corretta, non fa niente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $patch$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)'::regprocedure);
  prima text;
  vecchio constant text := $v$'vp3', round((SELECT coalesce(sum(r.imponibile), 0) FROM acq_righe r
        WHERE NOT r.integrazione AND r.natura <> 'N1'), 2),$v$;
  nuovo constant text := $n$'vp3', round((SELECT coalesce(sum(r.imponibile), 0) FROM acq_righe r
        WHERE NOT r.integrazione AND r.natura NOT IN ('N1', 'N2.2')), 2),$n$;
BEGIN
  IF position(nuovo IN d) > 0 THEN RETURN; END IF;
  prima := d;
  d := replace(d, vecchio, nuovo);
  IF d = prima THEN RAISE EXCEPTION 'LIPE: condizione del VP3 non trovata nel corpo di liquidazione_iva_periodo'; END IF;
  EXECUTE d;
END $patch$;
