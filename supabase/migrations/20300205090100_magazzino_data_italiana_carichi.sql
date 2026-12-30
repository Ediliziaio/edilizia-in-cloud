-- Difetto 105, seconda parte (30/12/2026): le quattro funzioni di carico che usano current_date
-- come data di riserva (quando la bolla del fornitore non ne ha una) lavorano in ora italiana.
-- Stesso metodo di 20300131212000: si imposta il fuso sulla funzione, senza riscriverne il corpo.
SET LOCAL lock_timeout = '3s';

DO $$
DECLARE
  pubblica text;
  v_oid oid;
  f regprocedure;
  trovate int;
BEGIN
  FOREACH pubblica IN ARRAY ARRAY[
    'public.conferma_carico_ddt(uuid,uuid)',
    'public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)',
    'public.materiali_regolarizza(uuid,jsonb,text,uuid,text,date)',
    'private.authorization_email_confirm_load(uuid,uuid)'
  ] LOOP
    v_oid := to_regprocedure(pubblica)::oid;
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'Funzione % non trovata', pubblica;
    END IF;
    trovate := 0;
    FOR f IN
      SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'private'
         AND p.proname IN ('commercial_raw_rpc_' || v_oid, 'commercial_rls_rpc_' || v_oid)
    LOOP
      EXECUTE format('ALTER FUNCTION %s SET timezone = %L', f, 'Europe/Rome');
      trovate := trovate + 1;
    END LOOP;
    IF trovate = 0 THEN
      EXECUTE format('ALTER FUNCTION %s SET timezone = %L', v_oid::regprocedure, 'Europe/Rome');
    END IF;
  END LOOP;
END $$;
