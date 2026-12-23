-- DOPO: verifiche delle migrazioni 20300119090000 → 20300119112000 (aree commercialista e agenzia).
-- Solo letture. Ogni riga deve dare il valore atteso.
SELECT 'migrazioni registrate col numero del file (atteso 15)' AS controllo, count(*)::text AS valore FROM supabase_migrations.schema_migrations WHERE version LIKE '20300119%'
UNION ALL SELECT 'funzioni delle aree aperte ad anon (atteso 0)', count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname ~ '^(studio_|agenzia_|azienda_(studi|messaggi|scrivi|richieste|rispondi|deleghe|conferma))' AND has_function_privilege('anon', p.oid, 'EXECUTE')
UNION ALL SELECT 'tabelle delle aree senza RLS (atteso 0)', count(*)::text FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname ~ '^(studio_|agenzi)' AND NOT c.relrowsecurity
UNION ALL SELECT 'tabelle nuove leggibili dal browser (atteso 0)', count(*)::text FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
  AND c.relname IN ('studio_clienti', 'studio_attivita', 'studio_chiusure', 'studio_messaggi', 'studio_report', 'agenzie', 'agenzia_membri', 'agenzia_inviti', 'agenzia_deleghe') AND has_table_privilege('authenticated', c.oid, 'SELECT')
UNION ALL SELECT 'regole che pretendono la riga (come prima: 1, calendar_private_import)', count(*)::text FROM public.v_regole_che_pretendono_la_riga
UNION ALL SELECT 'il riparto è entrato nella decisione (atteso true)', bool_or(p.prosrc LIKE '%fattura_riparto%')::text FROM pg_proc p WHERE p.pronamespace = 'private'::regnamespace
  AND p.proname = 'commercial_raw_rpc_' || substring(pg_get_functiondef('public.studio_decidi_richiesta(uuid,text,text)'::regprocedure) from 'commercial_guard_rpc_([0-9]+)')
UNION ALL SELECT 'dichiarazione ricezione aperta alla delega operativa (atteso true)', (pg_get_functiondef('public.fiscalita_dichiara_ricezione(uuid,uuid[],date)'::regprocedure) LIKE '%fisco_puo_scrivere%')::text
UNION ALL SELECT 'agenzie create (atteso 0)', count(*)::text FROM public.agenzie;
-- A parte, da super admin: select * from public.admin_backup_tabelle_scoperte();  -- vuota
