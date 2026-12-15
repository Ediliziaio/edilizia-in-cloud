-- Riusa gli stessi totali giornalieri per fatturato e primo superamento.
-- Modifica solo i blocchi riconosciuti, anche nelle implementazioni ristrette.
DO $cg$
DECLARE
  ramo record;
  ddl text;
  n integer := 0;
  prima text := $old$  SELECT COALESCE(sum(importo_imponibile), 0) INTO v_ricavi
  FROM public.v_cg_ricavi_classificati
  WHERE company_id = v_company_id AND anno = p_anno;

  SELECT
    COALESCE(sum(importo) FILTER (WHERE tipo = 'F'), 0),
    COALESCE(sum(importo) FILTER (WHERE tipo = 'V'), 0)
  INTO v_costi_fissi, v_costi_var
  FROM public.v_cg_costi_classificati
  WHERE company_id = v_company_id AND anno = p_anno;$old$;
  ricerca text := $old$    SELECT g.data INTO v_data
      FROM (
        SELECT r.data, sum(sum(r.importo_imponibile)) OVER (ORDER BY r.data) AS cumulato
          FROM public.v_cg_ricavi_classificati r
         WHERE r.company_id = v_company_id AND r.anno = p_anno
         GROUP BY r.data
      ) g
     WHERE g.cumulato >= v_bep_eur
     ORDER BY g.data
     LIMIT 1;$old$;
BEGIN
  FOR ramo IN SELECT * FROM private.fattura_rpc_implementazioni('public.cg_get_bep(uuid,integer)'::regprocedure) LOOP
    ddl := pg_get_functiondef(ramo.funzione);
    IF length(ddl)-length(replace(ddl,prima,'')) <> length(prima)
       OR length(ddl)-length(replace(ddl,ricerca,'')) <> length(ricerca)
       OR position('v_ricavi numeric;' in ddl) = 0
       OR position('private.fattura_collisioni_verifica_' in ddl) NOT BETWEEN 1 AND position(prima in ddl)-1
       OR position('_cg_assert_lettura' in ddl) NOT BETWEEN 1 AND position(prima in ddl)-1 THEN
      RAISE EXCEPTION 'Definizione pareggio inattesa %',ramo.funzione;
    END IF;
    ddl := replace(ddl,'v_ricavi numeric;', 'v_ricavi numeric;
  v_date_ricavi date[];
  v_totali_ricavi numeric[];');
    ddl := replace(ddl,prima,$new$  SELECT coalesce(sum(totale),0), array_agg(giorno ORDER BY giorno), array_agg(totale ORDER BY giorno)
  INTO v_ricavi, v_date_ricavi, v_totali_ricavi
  FROM (
    SELECT r.data AS giorno, sum(r.importo_imponibile) AS totale
    FROM public.v_cg_ricavi_classificati r
    WHERE r.company_id = v_company_id AND r.anno = p_anno
    GROUP BY r.data
  ) giornalieri;

  -- I costi fissi sono già determinati dal conto economico più sotto.
  SELECT coalesce(sum(importo),0) INTO v_costi_var
  FROM public.v_cg_costi_classificati
  WHERE company_id = v_company_id AND anno = p_anno AND tipo = 'V';$new$);
    ddl := replace(ddl,ricerca,$new$    SELECT min(g.giorno) INTO v_data
    FROM (
      SELECT giorno, sum(totale) OVER (ORDER BY giorno) AS cumulato
      FROM unnest(v_date_ricavi,v_totali_ricavi) AS t(giorno,totale)
    ) g
    WHERE g.cumulato >= v_bep_eur;$new$);
    EXECUTE ddl;
    n := n+1;
  END LOOP;
  IF n=0 THEN RAISE EXCEPTION 'Funzione pareggio non trovata'; END IF;
END;
$cg$;
