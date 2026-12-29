-- Difetto 105: tra mezzanotte e l'una (le due d'estate) uscite di magazzino e bolle prendevano
-- la data di ieri, e l'1 gennaio l'anno sbagliato nel numero: CURRENT_DATE nel database è UTC.
-- Dentro queste funzioni (e nei trigger che fanno scattare) la data diventa quella italiana,
-- senza riscriverne il corpo. Un CREATE OR REPLACE successivo toglie l'impostazione.
--
-- Il suffisso delle copie private (commercial_raw_rpc_<oid>) è l'OID della funzione pubblica,
-- diverso in ogni database: si calcola. Dove le copie non ci sono, si imposta la pubblica.
SET LOCAL lock_timeout = '3s';

DO $$
DECLARE
  pubblica text;
  v_oid oid;
  f regprocedure;
  trovate int;
BEGIN
  FOREACH pubblica IN ARRAY ARRAY[
    'public.register_warehouse_uscita(uuid,jsonb,jsonb,jsonb,text)',
    'public.create_ddt_from_uscita(uuid,jsonb)',
    'public.prelievo_campo_genera_ddt(uuid)',
    'public.warehouse_register_uscita_v2(uuid,jsonb,jsonb,uuid,jsonb,text)',
    'public.warehouse_register_carico_v2(uuid,uuid,jsonb,uuid,uuid,text)'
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

ALTER TABLE public.warehouse_uscite ALTER COLUMN data SET DEFAULT ((now() AT TIME ZONE 'Europe/Rome')::date);
