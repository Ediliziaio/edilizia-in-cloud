-- L'anno da cui partono i saldi si calcola una volta, non una volta per riga (22/12/2026).
--
-- `private.contabilita_anno_partenza` stava nel filtro delle righe e Postgres la richiamava per ognuna: 3.388 volte,
-- 1,7 secondi, per il confronto con la banca di un'azienda da 4.680 scritture. In una sottoquery scalare la calcola una volta.
-- I numeri non cambiano.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $una_volta$
DECLARE
  r record; v_def text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.contabilita_quadratura_banca(uuid,date)', '>= private.contabilita_anno_partenza(p_company, v_al)', '>= (SELECT private.contabilita_anno_partenza(p_company, v_al))'),
    ('private.cg_saldo_cassa_contanti(uuid,date)', '>=private.contabilita_anno_partenza($1,$2)', '>=(SELECT private.contabilita_anno_partenza($1,$2))'),
    ('private.cg_anticipi_fornitori_al(uuid,date)', '>=private.contabilita_anno_partenza($1,$2)', '>=(SELECT private.contabilita_anno_partenza($1,$2))')
  ) AS x(firma, prima, dopo) LOOP
    v_def := pg_get_functiondef(r.firma::regprocedure);
    CONTINUE WHEN strpos(v_def, r.dopo) > 0;
    IF strpos(v_def, r.prima) = 0 THEN RAISE EXCEPTION '% è cambiata, rileggere prima di correggerla', r.firma; END IF;
    EXECUTE replace(v_def, r.prima, r.dopo);
  END LOOP;
END $una_volta$;
