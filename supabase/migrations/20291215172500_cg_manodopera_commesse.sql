-- Riutilizza la stessa proiezione autorizzata già usata per gli altri costi.
-- Mantiene null se la vista non concede i costi all'utente.
DO $cg$
DECLARE
  ramo record;
  ddl text;
  n integer := 0;
  col text := '      v.costo_errori,';
  campo text := $campo$        'costo_errori',          COALESCE(c.costo_errori, 0),$campo$;
BEGIN
  FOR ramo IN SELECT * FROM private.fattura_rpc_implementazioni('public.cg_get_marginalita_commesse(uuid,integer,text)'::regprocedure) LOOP
    ddl := pg_get_functiondef(ramo.funzione);
    IF length(ddl)-length(replace(ddl,col,'')) <> length(col)
       OR length(ddl)-length(replace(ddl,campo,'')) <> length(campo)
       OR position('costo_manodopera' in ddl)>0
       OR position('FROM public.v_ordine_marginalita v' in ddl)=0
       OR position('_cg_assert_lettura' in ddl) NOT BETWEEN 1 AND position(col in ddl)-1 THEN
      RAISE EXCEPTION 'Definizione marginalità inattesa %',ramo.funzione;
    END IF;
    ddl := replace(ddl,col,col||E'\n      v.costo_manodopera,');
    ddl := replace(ddl,campo,campo||E'\n        ''costo_manodopera'',      c.costo_manodopera,');
    EXECUTE ddl;
    n := n+1;
  END LOOP;
  IF n=0 THEN RAISE EXCEPTION 'Funzione marginalità non trovata'; END IF;
END;
$cg$;
