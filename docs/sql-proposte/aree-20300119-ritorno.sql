-- RITORNO delle migrazioni 20300119090000 → 20300119112000 (aree commercialista e agenzia).
-- Rimette le funzioni com'erano, dalla fotografia presa con aree-20300119-prima.sql, e toglie trigger e regola aggiunti.
-- Le tabelle nuove (studio_*, agenzie, agenzia_membri, agenzia_inviti, agenzia_deleghe) e i loro dati RESTANO: sono chiuse
-- a tutti e nessuno le legge più. Restano anche le funzioni nuove, che la versione vecchia del sito non chiama.
-- Le righe scritte dall'agenzia nel frattempo restano, ma con l'identità nuova: la versione vecchia non le mostra.
-- Il sito va riportato indietro PRIMA di questo file.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $do$
DECLARE r record; v_ruolo text; t text;
BEGIN
  IF to_regclass('private.aree_20300119_prima') IS NULL OR NOT EXISTS (SELECT 1 FROM private.aree_20300119_prima) THEN
    RAISE EXCEPTION 'Manca la fotografia di prima: non si torna indietro alla cieca';
  END IF;

  DROP POLICY IF EXISTS studio_file_originali ON storage.objects;
  DROP TRIGGER IF EXISTS accountant_firms_campi_protetti ON public.accountant_firms;
  DROP TRIGGER IF EXISTS delega_non_attiva_chiude_proposte ON public.accountant_company_access;

  -- L'identità vecchia dell'agenzia è l'azienda di casa: le chiavi verso `agenzie` la rifiuterebbero.
  FOREACH t IN ARRAY ARRAY['agenzia_clienti', 'agenzia_obiettivi', 'agenzia_report', 'agenzia_marchi', 'agenzia_attivita'] LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_agenzia_fk');
  END LOOP;
  -- Il salvataggio vecchio dei report si appoggia a questo vincolo.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agenzia_report_agenzia_id_company_id_dal_al_key') THEN
    ALTER TABLE public.agenzia_report ADD CONSTRAINT agenzia_report_agenzia_id_company_id_dal_al_key UNIQUE (agenzia_id, company_id, dal, al);
  END IF;

  -- Stesso nome con firma nuova, o stessa firma con colonne diverse: CREATE OR REPLACE non basta.
  FOR r IN SELECT p.oid::regprocedure AS firma FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (SELECT nome FROM private.aree_20300119_prima WHERE schema = 'public' AND nome ~ '^agenzia_') LOOP
    EXECUTE format('DROP FUNCTION %s', r.firma);
  END LOOP;

  FOR r IN SELECT * FROM private.aree_20300119_prima LOOP
    EXECUTE r.definizione;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', r.firma);
    IF r.permessi IS NULL THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC', r.firma); END IF;
    FOR v_ruolo IN SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END
                     FROM aclexplode(r.permessi) a WHERE a.privilege_type = 'EXECUTE' LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', r.firma, v_ruolo);
    END LOOP;
  END LOOP;
END $do$;
COMMIT;
