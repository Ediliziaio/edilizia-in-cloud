-- Difetto 105: tra mezzanotte e l'una (le due d'estate) uscite di magazzino e bolle prendevano
-- la data di ieri, e l'1 gennaio l'anno sbagliato nel numero: CURRENT_DATE nel database è UTC.
-- NON APPLICATA: serve il sì di Florin. Il numero di versione si sceglie all'applicazione.
-- Dentro queste funzioni (e nei trigger che fanno scattare) la data diventa quella italiana,
-- senza riscriverne il corpo. Un CREATE OR REPLACE successivo toglie l'impostazione.
SET LOCAL lock_timeout = '3s';

DO $$
DECLARE
  nome text;
  f regprocedure;
BEGIN
  FOREACH nome IN ARRAY ARRAY[
    '243452',  -- uscita di magazzino
    '243454',  -- bolla da un'uscita
    '754032',  -- bolla dal prelievo di campo
    '1242201', -- uscita di magazzino (v2)
    '1242211'  -- carico merce
  ] LOOP
    FOR f IN
      SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'private' AND p.proname IN ('commercial_raw_rpc_' || nome, 'commercial_rls_rpc_' || nome)
    LOOP
      EXECUTE format('ALTER FUNCTION %s SET timezone = %L', f, 'Europe/Rome');
    END LOOP;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Funzione commercial_*_rpc_% non trovata', nome;
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.warehouse_uscite ALTER COLUMN data SET DEFAULT ((now() AT TIME ZONE 'Europe/Rome')::date);
