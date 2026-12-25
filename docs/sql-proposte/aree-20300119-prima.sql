-- PRIMA delle migrazioni 20300119090000 → 20300119112000 (aree commercialista e agenzia).
-- Da lanciare in produzione SUBITO PRIMA della 20300119090000. Fotografa le funzioni che verranno cambiate, col loro
-- testo e i loro permessi: il file di ritorno le rimette da qui, non da una copia nel repository che può invecchiare.
-- Non cambia niente di quello che è in uso. Rilanciarlo non sovrascrive la prima fotografia.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS private.aree_20300119_prima (firma text PRIMARY KEY, schema text NOT NULL, nome text NOT NULL,
  definizione text NOT NULL, permessi aclitem[], presa_il timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON private.aree_20300119_prima FROM PUBLIC, anon, authenticated;

INSERT INTO private.aree_20300119_prima (firma, schema, nome, definizione, permessi)
SELECT format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)), n.nspname, p.proname, pg_get_functiondef(p.oid), p.proacl
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE p.prokind = 'f' AND NOT EXISTS (SELECT 1 FROM private.aree_20300119_prima) AND to_regclass('public.agenzie') IS NULL
   AND ((n.nspname IN ('public', 'private') AND p.proname ~ '^agenzia_')
     OR (n.nspname = 'public' AND p.proname IN ('can_accountant_access_company', 'user_can_read_accountant_company', 'user_can_write_accountant_company', 'fiscalita_dichiara_ricezione', 'fiscalita_imposta_detraibilita', 'contabilita_rettifica_scrittura', 'admin_backup_esclusioni', 'studio_decidi_richiesta'))
     OR (n.nspname = 'private' AND p.proname = 'commercial_raw_rpc_' ||
           substring(pg_get_functiondef('public.studio_decidi_richiesta(uuid,text,text)'::regprocedure) from 'commercial_guard_rpc_([0-9]+)')));

-- Verifiche prima: tutte e tre devono dare quello che dice il commento, altrimenti non si applica.
SELECT 'funzioni fotografate (atteso 46)' AS controllo, count(*)::text AS valore FROM private.aree_20300119_prima
UNION ALL SELECT 'righe agenzia già scritte (atteso 0)', ((SELECT count(*) FROM public.agenzia_clienti) + (SELECT count(*) FROM public.agenzia_obiettivi)
  + (SELECT count(*) FROM public.agenzia_report) + (SELECT count(*) FROM public.agenzia_marchi) + (SELECT count(*) FROM public.agenzia_attivita))::text
UNION ALL SELECT 'versioni 20300119* già nel registro (atteso 0)', count(*)::text FROM supabase_migrations.schema_migrations WHERE version LIKE '20300119%';
