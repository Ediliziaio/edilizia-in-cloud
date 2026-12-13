BEGIN;
-- Created with Supabase CLI, then sequenced after the verified canonical history.
-- Repair restricted invoker implementations and the exact older canonical
-- platform aggregate. The 35 guarded raw implementations, public dispatch,
-- role grants and financial activation guard stay intact. Existing closed
-- commission/margin callbacks bind to owner-only native helpers below.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE TEMP TABLE eic_commercial_financial_targets(signature text PRIMARY KEY, body_md5 text NOT NULL, raw_md5 text NOT NULL) ON COMMIT DROP;
INSERT INTO pg_temp.eic_commercial_financial_targets VALUES
('public.acquisti_materiali_da_ordinare(uuid)','6253da8b7b6597d11915eeef86665fea','6253da8b7b6597d11915eeef86665fea'),
('public.calculate_order_salesperson_commission(uuid,uuid,text,numeric)','64972587c87a287d646dd86b2d0165cd','64972587c87a287d646dd86b2d0165cd'),
('public.campo_acquisto_verifica(uuid,text,numeric,uuid,text)','09fe43b2c0dd769b2eb88ad0cfc697cd','09fe43b2c0dd769b2eb88ad0cfc697cd'),
('public.cg_lavori_in_corso(uuid,integer)','e3c29f24b0774b9b4e1f0612693d385b','9e14fb81d7cbf4297db2aff7ab7c8f23'),
('public.chiudi_movimento_senza_fattura(uuid,text,text,text,text,text,uuid,uuid,uuid)','43d26de1e7134826bcfcd4d6e2b90c2d','43d26de1e7134826bcfcd4d6e2b90c2d'),
('public.cliente_rate_commesse(uuid)','4ef0428bd2c7d7e050b679e6ee375ad8','4ef0428bd2c7d7e050b679e6ee375ad8'),
('public.commessa_aggiungi_voci(uuid,jsonb)','be794f5ebf185393a660c968b63a2033','be794f5ebf185393a660c968b63a2033'),
('public.commessa_avvia(uuid)','21ca2f4bfff7f9af000793edd0310a36','21ca2f4bfff7f9af000793edd0310a36'),
('public.commessa_crea_con_silvio(uuid)','59792976a4a44d1f2de727f1e81ffe41','59792976a4a44d1f2de727f1e81ffe41'),
('public.commessa_generale_crea(uuid,text,text,uuid,numeric,text)','d909fdf0c160d29223375b2595e904c1','d909fdf0c160d29223375b2595e904c1'),
('public.commessa_generale_riepilogo(uuid)','06a0cccaf1abe5af5f7f66b14ba3343e','06a0cccaf1abe5af5f7f66b14ba3343e'),
('public.commessa_prepara_forniture(uuid,jsonb,uuid)','289de2519e9777bca021a301aae42232','289de2519e9777bca021a301aae42232'),
('public.commessa_salva(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)','3a21f3a707bc958cbe95d436a543de83','3a21f3a707bc958cbe95d436a543de83'),
('public.commesse_da_completare(uuid,uuid,integer)','3b50ca5aabd9f9721cd70034523c2002','3b50ca5aabd9f9721cd70034523c2002'),
('public.contratto_importato_collega(uuid,text,text,text,date)','62bcfeb489d99875083c888e318bf8f2','62bcfeb489d99875083c888e318bf8f2'),
('public.converti_modulo_commessa_atomic(text,uuid,boolean,boolean,text,uuid[])','e90505808d05ad150c2b5a3ffd4ea801','e90505808d05ad150c2b5a3ffd4ea801'),
('public.crea_commessa_preventivo_atomic(uuid,jsonb,jsonb,jsonb,jsonb,integer)','a462163d3e751323e6ebabcd7718a3d6','a462163d3e751323e6ebabcd7718a3d6'),
('public.create_order_atomic(jsonb,jsonb,jsonb,uuid,jsonb)','262b896f418788420a6f0ec2febf6c46','262b896f418788420a6f0ec2febf6c46'),
('public.cruscotto_indicatori(uuid)','3b61a9418061bd2f8fddc15b320a5b89','3b1b32ceb75fb7bee1aa376a468059db'),
('public.cruscotto_trend_12m(uuid)','f187cd4025c99996ed22533b5f834305','f187cd4025c99996ed22533b5f834305'),
('public.data_attesa_rata(text,date,uuid,uuid,timestamp with time zone,date,date,date,date,uuid,integer,numeric,text)','cea0f92c7ff36ce29e28fb0760e3ea25','cea0f92c7ff36ce29e28fb0760e3ea25'),
('public.duplica_lavoro_atomic(text,uuid,boolean,boolean,text,uuid)','736112aec3b7a4c76e34c8cd62ad7b84','736112aec3b7a4c76e34c8cd62ad7b84'),
('public.generale_applicativo_crea(uuid,uuid,jsonb)','8482efa2d5d0829fcf210daddf76aaf1','8482efa2d5d0829fcf210daddf76aaf1'),
('public.generale_figlia_prezza(uuid)','c56af299f35719895f1d901cb4873c3a','c56af299f35719895f1d901cb4873c3a'),
('public.generale_unita_elenco(uuid)','a1e56f13059a49d93f03bee74c6d945d','a1e56f13059a49d93f03bee74c6d945d'),
('public.generale_unita_movimento_aggiungi(uuid,text,numeric,date,text)','23de2ab62bcc99f4c651236f59796434','23de2ab62bcc99f4c651236f59796434'),
('public.get_company_order_stats()','9b54a0451c1d030a9bbc69c9cab2ca74','9b54a0451c1d030a9bbc69c9cab2ca74'),
('public.get_cruscotto_stats(uuid,date,date)','532c03ba54317e4f2e0c561ab197ad98','532c03ba54317e4f2e0c561ab197ad98'),
('public.get_dashboard_kpis(uuid,timestamp with time zone,timestamp with time zone,uuid)','2465c3bf384d8a386eadd830947e0fa8','2465c3bf384d8a386eadd830947e0fa8'),
('public.get_total_orders_value()','74b3c241fa3017438d0bd710f5589b2c','74b3c241fa3017438d0bd710f5589b2c'),
('public.materiale_rientro_magazzino(uuid,numeric,uuid,numeric)','5b1c7daf6e524aa930d57e9911175808','5b1c7daf6e524aa930d57e9911175808'),
('public.set_order_trashed(uuid,uuid,boolean,boolean)','3d1f3d4efc2a9b80f1784b5cecc4335d','3d1f3d4efc2a9b80f1784b5cecc4335d'),
('public.silvio_detect_frodi_anomalie(uuid)','8a12cbc0fd791201797f0cf6ac8eb908','8a12cbc0fd791201797f0cf6ac8eb908'),
('public.silvio_universal_search(uuid,text,integer)','04d6b9dfa2a97d412c9055e4b771e370','04d6b9dfa2a97d412c9055e4b771e370'),
('public.warehouse_register_uscita_v2(uuid,jsonb,jsonb,uuid,jsonb,text)','32bb9e8e751d567bc6529a484ceae257','32bb9e8e751d567bc6529a484ceae257');
-- Guard-only alignment of the exact historical SQL aggregate to the already
-- deployed platform-only implementation. Never accept an independently mixed
-- clone/raw baseline. Public dispatcher, ACLs and audit originals stay intact.
DO $aggregate_platform_guard$
DECLARE entry record;inv record;raw record;impl record;definition text;wrapper_hash text;
 protected_body text := $protected_body$
BEGIN
  -- [audit sicurezza 2026-08-27] solo staff piattaforma (era esposta a chiunque: totale ordini di TUTTE le aziende)
  IF NOT public.is_platform_staff(auth.uid()) THEN
    RAISE EXCEPTION 'accesso negato: solo staff di piattaforma' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT COUNT(*)::bigint, COALESCE(SUM(o.total_amount), 0)::numeric
    FROM public.orders o;
END;
$protected_body$;
BEGIN
 SELECT * INTO entry FROM pg_proc WHERE oid=to_regprocedure('public.get_total_orders_value()');
 IF NOT FOUND OR entry.prosecdef OR strpos(entry.prosrc,'private.commercial_rpc_restricted(')=0 THEN RAISE EXCEPTION 'EIC_FINANCIAL_TOTAL_ENTRYPOINT';END IF;
 wrapper_hash:=md5(entry.prosrc);
 SELECT * INTO inv FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_rls_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 IF inv.oid IS NULL OR raw.oid IS NULL OR inv.prosecdef OR NOT raw.prosecdef OR entry.pronargs<>0
 OR pg_get_function_result(inv.oid)<>'TABLE(total_count bigint, total_value numeric)'
 OR pg_get_function_result(raw.oid)<>'TABLE(total_count bigint, total_value numeric)'
 OR md5(protected_body)<>'74b3c241fa3017438d0bd710f5589b2c' THEN RAISE EXCEPTION 'EIC_FINANCIAL_TOTAL_BOUNDARY';END IF;
 IF md5(inv.prosrc)='74b3c241fa3017438d0bd710f5589b2c' AND md5(raw.prosrc)='74b3c241fa3017438d0bd710f5589b2c'
 AND inv.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql') AND raw.prolang=inv.prolang THEN RETURN;END IF;
 IF md5(inv.prosrc)<>'845917e3ba98100c1acb9455eff8d094' OR md5(raw.prosrc)<>'845917e3ba98100c1acb9455eff8d094'
 OR inv.prolang<>(SELECT oid FROM pg_language WHERE lanname='sql') OR raw.prolang<>inv.prolang THEN RAISE EXCEPTION 'EIC_FINANCIAL_TOTAL_UNREVIEWED_PAIR';END IF;
 FOR impl IN SELECT * FROM pg_proc WHERE oid IN(inv.oid,raw.oid) LOOP
  definition:=pg_get_functiondef(impl.oid);
  IF cardinality(string_to_array(definition,impl.prosrc))<>2 OR cardinality(string_to_array(definition,'LANGUAGE sql'))<>2 THEN RAISE EXCEPTION 'EIC_FINANCIAL_TOTAL_DEFINITION';END IF;
  definition:=replace(replace(definition,impl.prosrc,protected_body),'LANGUAGE sql','LANGUAGE plpgsql');
  EXECUTE definition;
  IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=impl.oid AND (p.prosrc<>protected_body OR p.prosecdef IS DISTINCT FROM impl.prosecdef OR p.proacl IS DISTINCT FROM impl.proacl OR p.proconfig IS DISTINCT FROM impl.proconfig OR p.prorettype<>impl.prorettype OR p.proretset<>impl.proretset OR p.provolatile<>impl.provolatile OR p.proisstrict<>impl.proisstrict OR p.proowner<>impl.proowner)) THEN RAISE EXCEPTION 'EIC_FINANCIAL_TOTAL_PRESERVATION';END IF;
 END LOOP;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=entry.oid)<>wrapper_hash THEN RAISE EXCEPTION 'EIC_FINANCIAL_TOTAL_WRAPPER_CHANGED';END IF;
END $aggregate_platform_guard$;

-- Reviewed canonical source variants. Exact paired hashes select a baseline;
-- other bodies remain unapproved. No original implementation is rewritten here.
CREATE TEMP TABLE eic_commercial_financial_alternates(signature text PRIMARY KEY,body_md5 text NOT NULL,raw_md5 text NOT NULL,post_md5 text NOT NULL) ON COMMIT DROP;
INSERT INTO pg_temp.eic_commercial_financial_alternates VALUES
('public.cruscotto_trend_12m(uuid)','cbc91c80c21c2964ff2d8393c797b027','cbc91c80c21c2964ff2d8393c797b027','8989c2ab858af7462f379f179fa8a3b6'),
('public.data_attesa_rata(text,date,uuid,uuid,timestamp with time zone,date,date,date,date,uuid,integer,numeric,text)','a42ceeb924570e7c530e4929a54fa562','a42ceeb924570e7c530e4929a54fa562','fddee678248b22fabc1dd5c8bce000ad'),
('public.silvio_universal_search(uuid,text,integer)','6de5e0b3f2ed46755b1c1b89e5c94643','6de5e0b3f2ed46755b1c1b89e5c94643','95a7ccee825bd6311f1d764472d23770'),
('public.campo_acquisto_verifica(uuid,text,numeric,uuid,text)','947bec147f1a4fea7aea9c17e96ede41','947bec147f1a4fea7aea9c17e96ede41','947bec147f1a4fea7aea9c17e96ede41'),
('public.commessa_avvia(uuid)','67f8ed225329b2fb153c54eac74fb0a4','67f8ed225329b2fb153c54eac74fb0a4','3c1b168cbba45081b1a70fcbb0d55f82'),
('public.commessa_generale_crea(uuid,text,text,uuid,numeric,text)','12c62bc2932d30f8f6279959e7908cad','12c62bc2932d30f8f6279959e7908cad','12c62bc2932d30f8f6279959e7908cad'),
('public.converti_modulo_commessa_atomic(text,uuid,boolean,boolean,text,uuid[])','d1f72c5df52bdd6c8c7a175e252f9241','d1f72c5df52bdd6c8c7a175e252f9241','d1f72c5df52bdd6c8c7a175e252f9241'),
('public.crea_commessa_preventivo_atomic(uuid,jsonb,jsonb,jsonb,jsonb,integer)','cc125fbd3d88f099d236f84cc6001817','cc125fbd3d88f099d236f84cc6001817','cc125fbd3d88f099d236f84cc6001817'),
('public.generale_applicativo_crea(uuid,uuid,jsonb)','2bc0094a17392394fabc8efe22977a71','2bc0094a17392394fabc8efe22977a71','2bc0094a17392394fabc8efe22977a71');
DO $reviewed_source_histories$
BEGIN
 UPDATE pg_temp.eic_commercial_financial_targets t SET body_md5=v.body_md5,raw_md5=v.raw_md5
 FROM pg_temp.eic_commercial_financial_alternates v
 JOIN pg_proc entry ON entry.oid=to_regprocedure(v.signature)
 JOIN pg_proc inv ON inv.pronamespace='private'::regnamespace AND inv.proname='commercial_rls_rpc_'||entry.oid AND inv.proargtypes=entry.proargtypes
 JOIN pg_proc raw ON raw.pronamespace='private'::regnamespace AND raw.proname='commercial_raw_rpc_'||entry.oid AND raw.proargtypes=entry.proargtypes
 WHERE t.signature=v.signature AND NOT inv.prosecdef AND raw.prosecdef
 AND md5(inv.prosrc)=v.body_md5 AND md5(raw.prosrc)=v.raw_md5;
END $reviewed_source_histories$;
DO $preflight$
DECLARE t record; entry record; inv record; raw record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.orders_visibili'::regclass AND reloptions @> ARRAY['security_invoker=true','security_barrier=true']) THEN
  RAISE EXCEPTION 'EIC_FINANCIAL_MASKED_VIEW_CONTRACT';
 END IF;
 FOR t IN SELECT * FROM pg_temp.eic_commercial_financial_targets LOOP
  SELECT * INTO entry FROM pg_proc WHERE oid=to_regprocedure(t.signature);
  IF NOT FOUND OR entry.prosecdef OR strpos(entry.prosrc,'private.commercial_rpc_restricted(')=0 THEN
   RAISE EXCEPTION 'EIC_FINANCIAL_ENTRYPOINT_CONTRACT %',t.signature;
  END IF;
  SELECT * INTO inv FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_rls_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
  IF NOT FOUND OR inv.prosecdef OR md5(inv.prosrc)<>t.body_md5
    OR NOT has_function_privilege('authenticated',inv.oid,'EXECUTE')
    OR has_function_privilege('anon',inv.oid,'EXECUTE') THEN
   RAISE EXCEPTION 'EIC_FINANCIAL_INVOKER_CONTRACT %',t.signature;
  END IF;
  SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
  IF NOT FOUND OR NOT raw.prosecdef OR md5(raw.prosrc)<>t.raw_md5 THEN
   RAISE EXCEPTION 'EIC_FINANCIAL_RAW_CONTRACT %',t.signature;
  END IF;
 END LOOP;
END $preflight$;
-- Existing reviewed entries retain their historic behavior. New entries below
-- always carry an exact body digest; later code changes invalidate the exception.
ALTER TABLE private.commessa_importi_lettori_verificati ADD COLUMN body_md5 text
 CHECK(body_md5 IS NULL OR body_md5 ~ '^[0-9a-f]{32}$');
CREATE OR REPLACE VIEW private.commessa_importi_lettori_scoperti AS
SELECT n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS funzione
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE p.prokind='f' AND n.nspname IN('public','private') AND (
 (NOT p.prosecdef AND has_function_privilege('authenticated',p.oid,'EXECUTE')
  AND p.prosrc ~* '\morders\M'
  AND p.prosrc !~ 'ordine_riga_reale|ordine_valori_protetti|orders_visibili'
  AND NOT EXISTS(SELECT 1 FROM private.commessa_importi_lettori_verificati v
    WHERE v.funzione=n.nspname||'.'||p.proname
      AND (v.body_md5 IS NULL OR v.body_md5=md5(p.prosrc)))
  AND EXISTS(SELECT 1 FROM private.office_projection_fields f
    WHERE f.table_name='orders' AND p.prosrc ~* ('\m'||f.column_name||'\M')))
 OR EXISTS(SELECT 1 FROM private.commessa_importi_lettori_verificati v
   WHERE v.funzione=n.nspname||'.'||p.proname AND v.body_md5 IS NOT NULL
    AND (v.body_md5<>md5(p.prosrc) OR p.prosecdef
      OR NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
      OR has_function_privilege('anon',p.oid,'EXECUTE')))
);
REVOKE ALL ON private.commessa_importi_lettori_scoperti FROM PUBLIC,anon,authenticated;

-- Read-only implementations: use the financial projection in the existing
-- RLS invoker clones only. Legacy raw definers, public wrappers and audit
-- definitions remain byte-for-byte unchanged. No production OID is embedded.
DO $arcore_readers$
DECLARE r record; target record; step jsonb; public_oid oid; clone_oid oid; raw_oid oid;
 original text; revised text; definition text; arguments text; occurrences integer;
 wrapper_hash text; raw_hash text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('acquisti_materiali_da_ordinare(uuid)', '[{"expected_clone_md5": "6253da8b7b6597d11915eeef86665fea", "expected_raw_md5": "6253da8b7b6597d11915eeef86665fea", "replacement_md5": "0d8d9e96fa1585fbe68187206d194194", "steps": [{"old": "join public.orders o on o.id = v.order_id", "new": "join public.orders_visibili o on o.id = v.order_id", "count": 1}]}]'::jsonb),
  ('cg_lavori_in_corso(uuid,integer)', '[{"expected_clone_md5": "e3c29f24b0774b9b4e1f0612693d385b", "expected_raw_md5": "9e14fb81d7cbf4297db2aff7ab7c8f23", "replacement_md5": "9105d650d3804be4696d3d826dac69c3", "steps": [{"old": "from orders o\n", "new": "from public.orders_visibili o\n", "count": 1}]}]'::jsonb),
  ('cliente_rate_commesse(uuid)', '[{"expected_clone_md5": "4ef0428bd2c7d7e050b679e6ee375ad8", "expected_raw_md5": "4ef0428bd2c7d7e050b679e6ee375ad8", "replacement_md5": "c05a43fbf120a0c44747b8eeb32d4a44", "steps": [{"old": "from public.orders o\n", "new": "from public.orders_visibili o\n", "count": 2}]}]'::jsonb),
  ('commessa_generale_riepilogo(uuid)', '[{"expected_clone_md5": "06a0cccaf1abe5af5f7f66b14ba3343e", "expected_raw_md5": "06a0cccaf1abe5af5f7f66b14ba3343e", "replacement_md5": "956e301a15fdc7f1914d2fd2cd098b24", "steps": [{"old": "from public.orders o\n", "new": "from public.orders_visibili o\n", "count": 2}, {"old": "from public.orders gg where", "new": "from public.orders_visibili gg where", "count": 2}]}]'::jsonb),
  ('commesse_da_completare(uuid,uuid,integer)', '[{"expected_clone_md5": "3b50ca5aabd9f9721cd70034523c2002", "expected_raw_md5": "3b50ca5aabd9f9721cd70034523c2002", "replacement_md5": "8d4ea0cc9ab4faa7982545483e6b8336", "steps": [{"old": "from public.orders o\n", "new": "from public.orders_visibili o\n", "count": 1}]}]'::jsonb),
  ('cruscotto_indicatori(uuid)', '[{"expected_clone_md5": "3b61a9418061bd2f8fddc15b320a5b89", "expected_raw_md5": "3b1b32ceb75fb7bee1aa376a468059db", "replacement_md5": "a8adf0e1ffa73117d6c5ba8751c094ca", "steps": [{"old": "from orders o\n", "new": "from public.orders_visibili o\n", "count": 1}]}]'::jsonb),
  ('cruscotto_trend_12m(uuid)', '[{"expected_clone_md5": "f187cd4025c99996ed22533b5f834305", "expected_raw_md5": "f187cd4025c99996ed22533b5f834305", "replacement_md5": "798bc08fcc4ccfc91c4b42fb58f2012f", "steps": [{"old": "from public.orders o, bounds b", "new": "from public.orders_visibili o, bounds b", "count": 1}]}, {"expected_clone_md5": "cbc91c80c21c2964ff2d8393c797b027", "expected_raw_md5": "cbc91c80c21c2964ff2d8393c797b027", "replacement_md5": "8989c2ab858af7462f379f179fa8a3b6", "steps": [{"old": "from public.orders o, bounds b", "new": "from public.orders_visibili o, bounds b", "count": 1}]}]'::jsonb),
  ('data_attesa_rata(text,date,uuid,uuid,timestamp with time zone,date,date,date,date,uuid,integer,numeric,text)', '[{"expected_clone_md5": "cea0f92c7ff36ce29e28fb0760e3ea25", "expected_raw_md5": "cea0f92c7ff36ce29e28fb0760e3ea25", "replacement_md5": "eaed9bd447c27f9c352907c89316441b", "steps": [{"old": "FROM public.orders o WHERE o.id = p_order_id", "new": "FROM public.orders_visibili o WHERE o.id = p_order_id", "count": 2}]}, {"expected_clone_md5": "a42ceeb924570e7c530e4929a54fa562", "expected_raw_md5": "a42ceeb924570e7c530e4929a54fa562", "replacement_md5": "fddee678248b22fabc1dd5c8bce000ad", "steps": [{"old": "FROM public.orders o WHERE o.id = p_order_id", "new": "FROM public.orders_visibili o WHERE o.id = p_order_id", "count": 2}]}]'::jsonb),
  ('generale_unita_elenco(uuid)', '[{"expected_clone_md5": "a1e56f13059a49d93f03bee74c6d945d", "expected_raw_md5": "a1e56f13059a49d93f03bee74c6d945d", "replacement_md5": "65aad6f2bd283efdd507822a2528dedc", "steps": [{"old": "from public.orders o\n", "new": "from public.orders_visibili o\n", "count": 1}]}]'::jsonb),
  ('get_company_order_stats()', '[{"expected_clone_md5": "9b54a0451c1d030a9bbc69c9cab2ca74", "expected_raw_md5": "9b54a0451c1d030a9bbc69c9cab2ca74", "replacement_md5": "1f120855d76efe2660526937a9c99ec0", "steps": [{"old": "FROM public.orders o\n", "new": "FROM public.orders_visibili o\n", "count": 1}]}]'::jsonb),
  ('get_cruscotto_stats(uuid,date,date)', '[{"expected_clone_md5": "532c03ba54317e4f2e0c561ab197ad98", "expected_raw_md5": "532c03ba54317e4f2e0c561ab197ad98", "replacement_md5": "46bbe1554de5042fa89fae2d3fe2af71", "steps": [{"old": "FROM orders\n", "new": "FROM public.orders_visibili\n", "count": 8}, {"old": "FROM orders o\n", "new": "FROM public.orders_visibili o\n", "count": 1}, {"old": "JOIN orders o ON", "new": "JOIN public.orders_visibili o ON", "count": 1}]}]'::jsonb),
  ('get_total_orders_value()', '[{"expected_clone_md5": "74b3c241fa3017438d0bd710f5589b2c", "expected_raw_md5": "74b3c241fa3017438d0bd710f5589b2c", "replacement_md5": "84b34365f38af40d3ce24ffa9b5ef607", "steps": [{"old": "FROM public.orders o;", "new": "FROM public.orders_visibili o;", "count": 1}]}, {"expected_clone_md5": "845917e3ba98100c1acb9455eff8d094", "expected_raw_md5": "845917e3ba98100c1acb9455eff8d094", "replacement_md5": "7538170aeb6d854f852404c9578244ca", "steps": [{"old": "FROM public.orders;", "new": "FROM public.orders_visibili;", "count": 1}]}]'::jsonb),
  ('silvio_detect_frodi_anomalie(uuid)', '[{"expected_clone_md5": "8a12cbc0fd791201797f0cf6ac8eb908", "expected_raw_md5": "8a12cbc0fd791201797f0cf6ac8eb908", "replacement_md5": "ebbc803009a38a54c03eecf3940a80c7", "steps": [{"old": "FROM public.orders\n", "new": "FROM public.orders_visibili\n", "count": 2}]}]'::jsonb),
  ('silvio_universal_search(uuid,text,integer)', '[{"expected_clone_md5": "04d6b9dfa2a97d412c9055e4b771e370", "expected_raw_md5": "04d6b9dfa2a97d412c9055e4b771e370", "replacement_md5": "8dfbe56ece3214dca30dcbee49a066a1", "steps": [{"old": "FROM public.orders\n", "new": "FROM public.orders_visibili\n", "count": 1}]}, {"expected_clone_md5": "6de5e0b3f2ed46755b1c1b89e5c94643", "expected_raw_md5": "6de5e0b3f2ed46755b1c1b89e5c94643", "replacement_md5": "95a7ccee825bd6311f1d764472d23770", "steps": [{"old": "FROM public.orders\n", "new": "FROM public.orders_visibili\n", "count": 1}]}]'::jsonb)
 ) AS approved(signature,variants) LOOP
  target:=r;
  public_oid:=to_regprocedure('public.'||target.signature);
  IF public_oid IS NULL THEN RAISE EXCEPTION 'Missing approved reader %',r.signature;END IF;
  SELECT oidvectortypes(p.proargtypes),md5(p.prosrc) INTO arguments,wrapper_hash FROM pg_proc p WHERE p.oid=public_oid;
  clone_oid:=to_regprocedure(format('private.commercial_rls_rpc_%s(%s)',public_oid,arguments));
  raw_oid:=to_regprocedure(format('private.commercial_raw_rpc_%s(%s)',public_oid,arguments));
  IF clone_oid IS NULL OR raw_oid IS NULL THEN RAISE EXCEPTION 'Reader boundary missing for %',r.signature;END IF;
  IF (SELECT p.prosecdef FROM pg_proc p WHERE p.oid=clone_oid) THEN RAISE EXCEPTION 'Reader clone must remain invoker: %',r.signature;END IF;
  SELECT p.prosrc INTO original FROM pg_proc p WHERE p.oid=clone_oid;
  SELECT md5(p.prosrc) INTO raw_hash FROM pg_proc p WHERE p.oid=raw_oid;
  SELECT target.signature AS signature,v.* INTO r
   FROM jsonb_to_recordset(target.variants) AS v(expected_clone_md5 text,expected_raw_md5 text,replacement_md5 text,steps jsonb)
   WHERE v.expected_clone_md5=md5(original) AND v.expected_raw_md5=raw_hash;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unreviewed reader body drift: %',target.signature;END IF;
  revised:=original;
  FOR step IN SELECT value FROM jsonb_array_elements(r.steps) LOOP
   occurrences:=(length(revised)-length(replace(revised,step->>'old','')))/length(step->>'old');
   IF occurrences<>(step->>'count')::integer THEN RAISE EXCEPTION 'Reader query marker drift: %',r.signature;END IF;
   revised:=replace(revised,step->>'old',step->>'new');
  END LOOP;
  IF md5(revised)<>r.replacement_md5 THEN RAISE EXCEPTION 'Reader replacement hash mismatch: %',r.signature;END IF;
  definition:=pg_get_functiondef(clone_oid);
  IF strpos(definition,original)=0 THEN RAISE EXCEPTION 'Reader definition contract changed: %',r.signature;END IF;
  EXECUTE replace(definition,original,revised);
  IF (SELECT p.prosecdef OR md5(p.prosrc)<>r.replacement_md5 FROM pg_proc p WHERE p.oid=clone_oid)
   OR (SELECT md5(p.prosrc)<>wrapper_hash FROM pg_proc p WHERE p.oid=public_oid)
   OR (SELECT md5(p.prosrc)<>raw_hash FROM pg_proc p WHERE p.oid=raw_oid) THEN
   RAISE EXCEPTION 'Reader boundary preservation failed: %',r.signature;
  END IF;
 END LOOP;
END $arcore_readers$;

-- Boolean-only dependency adapter; no financial rows or privileged DML leave it.
CREATE FUNCTION private.commercial_order_has_history(p_order uuid,p_company uuid,p_trashed boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $history$
DECLARE o public.orders;motivo text;actor uuid:=auth.uid();superadmin boolean:=coalesce(public.has_role(auth.uid(),'super_admin'::public.app_role),false);
BEGIN
 IF actor IS NULL OR p_company IS NULL OR p_trashed IS NULL OR (p_company IS DISTINCT FROM public.get_my_company_id() AND NOT superadmin)
 OR (NOT superadmin AND (public.utente_bloccato() OR public.utente_e_cliente_esterno() OR NOT coalesce(p_company=ANY(public.aziende_con_permesso('can_delete_orders')),false))) THEN RAISE EXCEPTION 'Operazione non consentita' USING ERRCODE='42501';END IF;
 SELECT * INTO o FROM public.orders WHERE id=p_order AND company_id=p_company FOR SHARE;
 IF NOT FOUND OR private.office_visible_order(o.id) IS NOT TRUE OR public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id) IS NOT TRUE
 OR private.commercial_ancestor_allowed(actor,p_company,to_jsonb(o),'view') IS NOT TRUE
 OR private.commercial_ancestor_allowed(actor,p_company,to_jsonb(o),'edit') IS NOT TRUE
 OR (p_trashed AND (public.commercial_document_access(p_company,'orders',o.id,'view') IS NOT TRUE
 OR public.commercial_document_access(p_company,'orders',o.id,'edit') IS NOT TRUE)) THEN RAISE EXCEPTION 'Operazione non consentita' USING ERRCODE='42501';END IF;
 IF p_trashed THEN
  IF EXISTS(SELECT 1 FROM public.orders WHERE parent_contract_id=o.id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Il contratto ha interventi attivi: gestisci prima gli interventi collegati.';END IF;
    motivo := case
      when coalesce((to_jsonb(o)->>'deposit_paid')::boolean,false) or coalesce((to_jsonb(o)->>'deposit_2_paid')::boolean,false)
        or coalesce((to_jsonb(o)->>'balance_paid')::boolean,false) or coalesce((to_jsonb(o)->>'financing_paid')::boolean,false)
        or exists(select 1 from public.order_installments where order_id=o.id and (is_paid or invoice_id is not null or documento_fiscale_id is not null))
        then 'ci sono rate già incassate o fatturate (Economia → Piano pagamenti)'
      when exists(select 1 from public.invoices where order_id=o.id)
        or exists(select 1 from public.documenti_fiscali where ordine_id=o.id and deleted_at is null)
        or exists(select 1 from public.fattura_ordine where ordine_id=o.id)
        then 'ci sono fatture collegate (Fatturazione)'
      when exists(select 1 from public.sal_records where order_id=o.id and coalesce(stato,'bozza')<>'bozza')
        then 'ci sono SAL del cliente già emessi (SAL e verbali)'
      when exists(select 1 from public.sal_subappaltatori where order_id=o.id)
        then 'ci sono SAL dei subappaltatori (Subappaltatori → SAL)'
      when exists(select 1 from public.contratti_subappalto where order_id=o.id)
        then 'ci sono contratti di subappalto (Ditte e contratti)'
      when exists(select 1 from public.company_costs where order_id=o.id)
        or exists(select 1 from public.company_costs c where jsonb_typeof(c.allocations)='array'
                   and c.allocations @> jsonb_build_array(jsonb_build_object('order_id', o.id::text)))
        then 'ci sono costi registrati o ripartiti su questa commessa (Materiali e acquisti → Fatture e costi)'
      when exists(select 1 from public.purchase_orders where order_id=o.id)
        then 'ci sono ordini d''acquisto (Materiali e acquisti)'
      when exists(select 1 from public.stock_units where reserved_order_id=o.id or delivered_to_order_id=o.id)
        then 'ci sono materiali di magazzino impegnati o consegnati'
      when exists(select 1 from public.order_items i where order_id=o.id and (
          coalesce((to_jsonb(i)->>'is_paid')::boolean,false) or coalesce((to_jsonb(i)->>'deposit_paid')::boolean,false)
          or coalesce((to_jsonb(i)->>'balance_paid')::boolean,false)))
        then 'ci sono articoli già pagati'
      when exists(select 1 from public.order_employees where order_id=o.id and (hours_worked>0 or total_cost>0))
        then 'ci sono ore o costi del personale registrati'
      when exists(select 1 from public.order_external_teams t where order_id=o.id and (total_cost>0 or coalesce((to_jsonb(t)->>'is_paid')::boolean,false)))
        then 'ci sono costi o pagamenti delle ditte registrati'
      when exists(select 1 from public.order_salespeople where order_id=o.id and is_paid)
        then 'ci sono provvigioni già pagate'
      when exists(select 1 from public.campo_rapportini where order_id=o.id and stato in ('inviato','approvato'))
        then 'ci sono rapportini inviati o approvati'
    end;
  RETURN motivo IS NOT NULL;
 END IF;
 IF o.parent_contract_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.orders WHERE id=o.parent_contract_id AND deleted_at IS NOT NULL) THEN RAISE EXCEPTION 'Ripristina prima il contratto principale.';END IF;
 RETURN false;
END $history$;
REVOKE ALL ON FUNCTION private.commercial_order_has_history(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.commercial_order_has_history(uuid,uuid,boolean) TO authenticated;

DO $native_guards$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('private.commessa_guardia_importi(uuid,uuid,jsonb,jsonb)')) IS DISTINCT FROM 'efab5b7fccc57c567faf117e634f0577'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.generale_unita_puo_incassare(uuid)')) IS DISTINCT FROM '28dbde62db6c0a069e643e4cba363d21' THEN RAISE EXCEPTION 'Reviewed native authorization guard changed';END IF;
END $native_guards$;
CREATE FUNCTION private.commercial_order_save_guard(p_company uuid,p_order uuid,p_campi jsonb,p_rate jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $save_guard$
DECLARE o public.orders;actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR p_company IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
 OR public.user_can_access_company(p_company) IS NOT TRUE
 OR public.has_permission_for_company(actor,'can_edit_orders',p_company) IS NOT TRUE THEN RAISE EXCEPTION 'Operazione non consentita' USING ERRCODE='42501';END IF;
 SELECT * INTO o FROM public.orders WHERE id=p_order AND company_id=p_company FOR SHARE;
 IF NOT FOUND OR private.office_visible_order(o.id) IS NOT TRUE OR public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id) IS NOT TRUE
 OR private.commercial_ancestor_allowed(actor,p_company,to_jsonb(o),'view') IS NOT TRUE
 OR private.commercial_ancestor_allowed(actor,p_company,to_jsonb(o),'edit') IS NOT TRUE
 OR public.commercial_document_access(p_company,'orders',o.id,'view') IS NOT TRUE
 OR public.commercial_document_access(p_company,'orders',o.id,'edit') IS NOT TRUE THEN RAISE EXCEPTION 'Operazione non consentita' USING ERRCODE='42501';END IF;
 PERFORM private.commessa_guardia_importi(p_company,p_order,p_campi,p_rate);
END $save_guard$;
REVOKE ALL ON FUNCTION private.commercial_order_save_guard(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.commercial_order_save_guard(uuid,uuid,jsonb,jsonb) TO authenticated;
-- Nine exact, reviewed invoker-clone adaptations. Public wrappers and raw
-- legacy/definer bodies remain byte-identical. Resolve clones from canonical
-- public signatures, never deployment-specific OIDs. A source change fails closed.
DO $mutators$
DECLARE r record;pair jsonb;public_oid oid;clone_oid oid;before text;after text;definition text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('calculate_order_salesperson_commission(uuid,uuid,text,numeric)','64972587c87a287d646dd86b2d0165cd','d13cabc1d0f5a5e32677d8cf93f1e6ff',$pairs$[{"old": "    id, company_id, total_amount, vat_rate,\n    deposit_amount, deposit_paid,\n    deposit_2_amount, deposit_2_paid,\n    balance_amount, balance_paid,\n    financing_amount, financing_paid,\n    financing_cost", "new": "    id, company_id, total_amount, vat_rate"}, {"old": "  FROM public.orders\n  WHERE id = p_order_id;", "new": "  FROM public.orders_visibili\n  WHERE id = p_order_id;"}, {"old": "  IF p_commission_type = 'percentage_sold' THEN\n", "new": "  IF p_commission_type = 'percentage_sold' THEN\n    IF NOT coalesce((private.office_diritti_commessa_visibile(v_order.company_id)->>'amounts')::boolean,false) THEN RAISE EXCEPTION 'Permesso importi commessa richiesto' USING ERRCODE='42501';END IF;\n"}, {"old": "  IF p_commission_type = 'percentage_collected' THEN\n", "new": "  IF p_commission_type = 'percentage_collected' THEN\n    IF NOT coalesce((private.office_diritti_commessa_visibile(v_order.company_id)->>'amounts')::boolean,false) OR NOT coalesce((private.office_diritti_commessa_visibile(v_order.company_id)->>'payments')::boolean,false) THEN RAISE EXCEPTION 'Permessi importi e incassi commessa richiesti' USING ERRCODE='42501';END IF;\n"}]$pairs$::jsonb),
  ('commessa_avvia(uuid)','21ca2f4bfff7f9af000793edd0310a36','d16985b3c3b7d2b43b1d866cec89e85a',$pairs$[{"old": "  select s.modello_fasi_predefinito into v_modello", "new": "  perform 1 from public.orders where id=p_order_id;\n  if not found then raise exception 'Commessa non accessibile' using errcode='42501';end if;\n  select s.modello_fasi_predefinito into v_modello"}, {"old": "      from public.orders o where o.id = p_order_id;", "new": "      from private.ordine_riga_reale(p_order_id) o where o.id = p_order_id and exists(select 1 from public.orders visible_order where visible_order.id=o.id);"}]$pairs$::jsonb),
  ('commessa_salva(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)','3a21f3a707bc958cbe95d436a543de83','23c673516b678b8fce8300dd7017a4b1',$pairs$[{"old": "perform private.commessa_guardia_importi(v_company, p_commessa, p_campi, p_rate);", "new": "perform private.commercial_order_save_guard(v_company, p_commessa, p_campi, p_rate);"}, {"old": "        from public.orders o2 where o2.id = p_commessa", "new": "        from private.ordine_riga_reale(p_commessa) o2 where o2.id = p_commessa and exists(select 1 from public.orders visible_order where visible_order.id=o2.id)"}]$pairs$::jsonb),
  ('contratto_importato_collega(uuid,text,text,text,date)','62bcfeb489d99875083c888e318bf8f2','2931a24127b9f856cdfd2918b58fd7e3',$pairs$[{"old": "  select * into o from public.orders where id = p_order for update;", "new": "  select id,company_id,deleted_at,quote_id into o.id,o.company_id,o.deleted_at,o.quote_id from public.orders where id=p_order for update;"}, {"old": "  if p_path is null or p_path like '%..%'", "new": "  if not coalesce((private.office_diritti_commessa_visibile(o.company_id)->>'amounts')::boolean,false) then raise exception 'Permesso importi richiesto per collegare il contratto' using errcode='42501';end if;\n  o:=private.ordine_riga_reale(p_order);\n  if p_path is null or p_path like '%..%'"}]$pairs$::jsonb),
  ('duplica_lavoro_atomic(text,uuid,boolean,boolean,text,uuid)','736112aec3b7a4c76e34c8cd62ad7b84','15d705cb6c1593c7d41814e1c7b5f8b7',$pairs$[{"old": "  select to_jsonb(o) into q from public.orders o where id=p_source_id and deleted_at is null for share;", "new": "  select o.company_id into azienda from public.orders o where o.id=p_source_id and o.deleted_at is null for share;\n  if not found then q:=null;else\n   if not coalesce((private.office_diritti_commessa_visibile(azienda)->>'amounts')::boolean,false) or not coalesce((private.office_diritti_commessa_visibile(azienda)->>'payments')::boolean,false) or not coalesce((private.office_diritti_commessa_visibile(azienda)->>'costs')::boolean,false) then raise exception 'Permessi economici richiesti per duplicare la commessa' using errcode='42501';end if;\n   q:=to_jsonb(private.ordine_riga_reale(p_source_id));\n  end if;"}]$pairs$::jsonb),
  ('generale_unita_movimento_aggiungi(uuid,text,numeric,date,text)','23de2ab62bcc99f4c651236f59796434','9cac75ee957e6fbd2b27aaad76a6d2a8',$pairs$[{"old": "declare c numeric; iva numeric;", "new": "declare c numeric; iva numeric; azienda uuid;"}, {"old": "  perform public.generale_unita_puo_incassare(p_order_id);", "new": "  select company_id into azienda from public.orders where id=p_order_id;\n  if auth.uid() is null or azienda is null or public.utente_bloccato()\n     or public.user_can_access_company(azienda) is not true\n     or public.has_permission_for_company(auth.uid(),'can_edit_orders',azienda) is not true\n     or public.has_permission_for_company(auth.uid(),'can_view_order_amounts',azienda) is not true\n     or not (public.puo_incassare_fatture(azienda) or public.has_permission_for_company(auth.uid(),'can_view_prima_nota',azienda)) then\n    raise exception 'Non hai il permesso di registrare incassi e prima nota su questa unità.' using errcode='42501';\n  end if;"}, {"old": "  select coalesce(vat_rate,22) into iva from public.orders where id=p_order_id;", "new": "  select coalesce(o.vat_rate,22) into iva from private.ordine_riga_reale(p_order_id) o where o.id=p_order_id and exists(select 1 from public.orders visible_order where visible_order.id=o.id);\n  if not found then raise exception 'Commessa non accessibile' using errcode='42501';end if;"}]$pairs$::jsonb),
  ('set_order_trashed(uuid,uuid,boolean,boolean)','3d1f3d4efc2a9b80f1784b5cecc4335d','83bc0a205ad678d137824b780444d394',$pairs$[{"old": "  select * into o from public.orders where id=p_order_id and company_id=p_company_id for update;", "new": "  perform 1 from public.orders where id=p_order_id and company_id=p_company_id for update;\n  if found then o:=private.ordine_riga_reale(p_order_id);else o:=null;end if;"}, {"old": "    motivo := case\n      when coalesce((to_jsonb(o)->>'deposit_paid')::boolean,false) or coalesce((to_jsonb(o)->>'deposit_2_paid')::boolean,false)\n        or coalesce((to_jsonb(o)->>'balance_paid')::boolean,false) or coalesce((to_jsonb(o)->>'financing_paid')::boolean,false)\n        or exists(select 1 from public.order_installments where order_id=o.id and (is_paid or invoice_id is not null or documento_fiscale_id is not null))\n        then 'ci sono rate già incassate o fatturate (Economia → Piano pagamenti)'\n      when exists(select 1 from public.invoices where order_id=o.id)\n        or exists(select 1 from public.documenti_fiscali where ordine_id=o.id and deleted_at is null)\n        or exists(select 1 from public.fattura_ordine where ordine_id=o.id)\n        then 'ci sono fatture collegate (Fatturazione)'\n      when exists(select 1 from public.sal_records where order_id=o.id and coalesce(stato,'bozza')<>'bozza')\n        then 'ci sono SAL del cliente già emessi (SAL e verbali)'\n      when exists(select 1 from public.sal_subappaltatori where order_id=o.id)\n        then 'ci sono SAL dei subappaltatori (Subappaltatori → SAL)'\n      when exists(select 1 from public.contratti_subappalto where order_id=o.id)\n        then 'ci sono contratti di subappalto (Ditte e contratti)'\n      when exists(select 1 from public.company_costs where order_id=o.id)\n        or exists(select 1 from public.company_costs c where jsonb_typeof(c.allocations)='array'\n                   and c.allocations @> jsonb_build_array(jsonb_build_object('order_id', o.id::text)))\n        then 'ci sono costi registrati o ripartiti su questa commessa (Materiali e acquisti → Fatture e costi)'\n      when exists(select 1 from public.purchase_orders where order_id=o.id)\n        then 'ci sono ordini d''acquisto (Materiali e acquisti)'\n      when exists(select 1 from public.stock_units where reserved_order_id=o.id or delivered_to_order_id=o.id)\n        then 'ci sono materiali di magazzino impegnati o consegnati'\n      when exists(select 1 from public.order_items i where order_id=o.id and (\n          coalesce((to_jsonb(i)->>'is_paid')::boolean,false) or coalesce((to_jsonb(i)->>'deposit_paid')::boolean,false)\n          or coalesce((to_jsonb(i)->>'balance_paid')::boolean,false)))\n        then 'ci sono articoli già pagati'\n      when exists(select 1 from public.order_employees where order_id=o.id and (hours_worked>0 or total_cost>0))\n        then 'ci sono ore o costi del personale registrati'\n      when exists(select 1 from public.order_external_teams t where order_id=o.id and (total_cost>0 or coalesce((to_jsonb(t)->>'is_paid')::boolean,false)))\n        then 'ci sono costi o pagamenti delle ditte registrati'\n      when exists(select 1 from public.order_salespeople where order_id=o.id and is_paid)\n        then 'ci sono provvigioni già pagate'\n      when exists(select 1 from public.campo_rapportini where order_id=o.id and stato in ('inviato','approvato'))\n        then 'ci sono rapportini inviati o approvati'\n    end;\n", "new": "    motivo := case when private.commercial_order_has_history(p_order_id,p_company_id,p_trashed) then 'ci sono documenti o attività registrati' end;\n"}, {"old": "  elsif o.parent_contract_id is not null and exists", "new": "  elsif private.commercial_order_has_history(p_order_id,p_company_id,p_trashed) then\n    raise exception 'Ripristino non consentito.';\n  elsif o.parent_contract_id is not null and exists"}]$pairs$::jsonb),
  ('warehouse_register_uscita_v2(uuid,jsonb,jsonb,uuid,jsonb,text)','32bb9e8e751d567bc6529a484ceae257','1ccca7eb21178d529537d628a89a35c6',$pairs$[{"old": "    SELECT * INTO target_order FROM public.orders WHERE id=(p_destinatario->>'order_id')::uuid AND company_id=company AND deleted_at IS NULL;", "new": "    SELECT (jsonb_populate_record(NULL::public.orders,to_jsonb(visible_order))).* INTO target_order FROM public.orders_visibili visible_order WHERE visible_order.id=(p_destinatario->>'order_id')::uuid AND visible_order.company_id=company AND visible_order.deleted_at IS NULL;"}]$pairs$::jsonb),
  ('materiale_rientro_magazzino(uuid,numeric,uuid,numeric)','5b1c7daf6e524aa930d57e9911175808','9b27d7317461b29bc86259c3d69906a6',$pairs$[{"old": "  select * into o from public.orders where id = r.order_id;", "new": "  select (jsonb_populate_record(null::public.orders,to_jsonb(visible_order))).* into o from public.orders_visibili visible_order where visible_order.id=r.order_id;"}, {"old": "                            'costo_unitario', round(v_costo_uscita, 4));", "new": "                            'costo_unitario', case when coalesce((private.office_diritti_commessa_visibile(o.company_id)->>'costs')::boolean,false) then round(v_costo_uscita,4) else null end);"}]$pairs$::jsonb)
 ) reviewed(signature,expected_md5,new_md5,pairs) LOOP
  public_oid:=to_regprocedure('public.'||r.signature);
  IF public_oid IS NULL THEN RAISE EXCEPTION 'Reviewed mutator missing: %',r.signature;END IF;
  SELECT p.oid,p.prosrc INTO clone_oid,before FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='private' AND p.proname='commercial_rls_rpc_'||public_oid::text AND NOT p.prosecdef
   AND p.proargtypes=(SELECT proargtypes FROM pg_proc WHERE oid=public_oid);
  -- Only this routine has a second reviewed repair source. Match the exact
  -- raw/invoker pair and preserve comments/blank lines of each accepted body.
  IF r.signature='commessa_avvia(uuid)' THEN
   IF md5(before)='67f8ed225329b2fb153c54eac74fb0a4' THEN
    r.expected_md5:='67f8ed225329b2fb153c54eac74fb0a4';r.new_md5:='3c1b168cbba45081b1a70fcbb0d55f82';
   END IF;
   IF NOT EXISTS(SELECT 1 FROM pg_proc raw WHERE raw.pronamespace='private'::regnamespace
    AND raw.proname='commercial_raw_rpc_'||public_oid::text AND raw.prosecdef
    AND raw.proargtypes=(SELECT proargtypes FROM pg_proc WHERE oid=public_oid)
    AND md5(raw.prosrc)=r.expected_md5) THEN RAISE EXCEPTION 'Reviewed mutator raw pair changed: %',r.signature;END IF;
  END IF;
  IF clone_oid IS NULL OR md5(before) IS DISTINCT FROM r.expected_md5 THEN RAISE EXCEPTION 'Reviewed mutator source changed: %',r.signature;END IF;
  after:=before;
  FOR pair IN SELECT value FROM jsonb_array_elements(r.pairs) LOOP
   IF coalesce(pair->>'old','')='' OR cardinality(string_to_array(after,pair->>'old'))<>2 THEN RAISE EXCEPTION 'Reviewed mutator marker changed: %',r.signature;END IF;
   after:=replace(after,pair->>'old',pair->>'new');
  END LOOP;
  IF md5(after) IS DISTINCT FROM r.new_md5 THEN RAISE EXCEPTION 'Reviewed mutator output changed: %',r.signature;END IF;
  definition:=pg_get_functiondef(clone_oid);
  IF strpos(definition,before)=0 THEN RAISE EXCEPTION 'Reviewed mutator definition changed: %',r.signature;END IF;
  EXECUTE replace(definition,before,after);
 END LOOP;
END $mutators$;

-- Rebind four exact native internal call sites only. No public dispatcher,
-- invoker clone, calculator formula, table policy or EXECUTE grant changes.
DO $commission_internal_callbacks$
DECLARE public_calc record;public_refresh record;raw_calc record;raw_refresh record;
 caller record;link record;routine record;before_body text;after_body text;definition text;target_name text;normalized text;
 unchanged_before jsonb:='[]';changed_before jsonb:='[]';expected_columns text[];
 old_begin text:=E'\nBEGIN\n';
 new_begin text:=$before_authorization$
DECLARE v_native_role text;
BEGIN
  -- A BEFORE trigger runs before the row's WITH CHECK. Mirror native write
  -- authority before reading actual order values; JWT claims are not authority.
  v_native_role:=coalesce(nullif(nullif(current_setting('role',true),'none'),''),session_user::text);
  IF v_native_role='authenticated' THEN
    IF auth.uid() IS NULL OR NOT (
      coalesce(public.has_role(auth.uid(),'super_admin'::public.app_role),false)
      OR (coalesce(public.has_role(auth.uid(),'company_admin'::public.app_role),false)
          AND coalesce(public.get_order_company_id(NEW.order_id)=public.get_user_company_id(auth.uid()),false))) THEN
      RAISE EXCEPTION 'Operazione non consentita' USING ERRCODE='42501';
    END IF;
    IF public.commercial_ancestor_access(NULL::uuid,to_jsonb(NEW),CASE TG_OP WHEN 'INSERT' THEN 'create' ELSE 'edit' END) IS NOT TRUE THEN
      RAISE EXCEPTION 'Operazione non consentita' USING ERRCODE='42501';
    END IF;
  ELSIF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=v_native_role AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'Operazione non consentita' USING ERRCODE='42501';
  END IF;
$before_authorization$;
BEGIN
 SELECT * INTO public_calc FROM pg_proc WHERE oid=to_regprocedure('public.calculate_order_salesperson_commission(uuid,uuid,text,numeric)');
 SELECT * INTO public_refresh FROM pg_proc WHERE oid=to_regprocedure('public.refresh_order_salespeople_commissions(uuid)');
 FOR caller IN SELECT p.* FROM pg_proc p WHERE p.oid IN(public_calc.oid,public_refresh.oid) LOOP
  IF caller.prosecdef OR caller.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
   OR NOT has_function_privilege('authenticated',caller.oid,'EXECUTE') OR has_function_privilege('anon',caller.oid,'EXECUTE')
   OR NOT has_function_privilege('service_role',caller.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_COMMISSION_PUBLIC_BOUNDARY';END IF;
  normalized:=replace(replace(caller.prosrc,'public.commercial_guard_rpc_'||caller.oid,'public.commercial_guard_rpc_BIND'),'private.commercial_rls_rpc_'||caller.oid,'private.commercial_rls_rpc_BIND');
  IF md5(normalized)<>(CASE WHEN caller.oid=public_calc.oid THEN '9e25009c238e365ef9062a5414ae137f' ELSE 'cae3c1f98100bcc2e7e400b0aa28924b' END) THEN RAISE EXCEPTION 'EIC_COMMISSION_PUBLIC_SOURCE';END IF;
  unchanged_before:=unchanged_before||jsonb_build_array(to_jsonb(caller));
 END LOOP;
 IF public_calc.oid IS NULL OR public_refresh.oid IS NULL OR public_calc.prorettype<>'numeric'::regtype OR public_calc.proretset
 OR public_refresh.prorettype<>'void'::regtype OR public_refresh.proretset THEN RAISE EXCEPTION 'EIC_COMMISSION_PUBLIC_SHAPE';END IF;
 SELECT * INTO raw_calc FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||public_calc.oid AND proargtypes=public_calc.proargtypes;
 SELECT * INTO raw_refresh FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||public_refresh.oid AND proargtypes=public_refresh.proargtypes;
 FOR caller IN SELECT p.* FROM pg_proc p WHERE p.oid IN(raw_calc.oid,raw_refresh.oid) LOOP
  IF NOT caller.prosecdef OR caller.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
   OR caller.proowner<>public_calc.proowner OR caller.proowner<>public_refresh.proowner
   OR has_function_privilege('authenticated',caller.oid,'EXECUTE') OR has_function_privilege('anon',caller.oid,'EXECUTE') OR has_function_privilege('service_role',caller.oid,'EXECUTE')
   OR EXISTS(SELECT 1 FROM aclexplode(coalesce(caller.proacl,acldefault('f',caller.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee<>caller.proowner) THEN RAISE EXCEPTION 'EIC_COMMISSION_RAW_BOUNDARY';END IF;
 END LOOP;
 IF raw_calc.oid IS NULL OR raw_refresh.oid IS NULL OR md5(raw_calc.prosrc)<>'64972587c87a287d646dd86b2d0165cd'
 OR raw_calc.prorettype<>'numeric'::regtype OR raw_calc.proretset OR md5(raw_refresh.prosrc)<>'6fe594918b49b88e644f6d93d3a2ad7c'
 OR raw_refresh.prorettype<>'void'::regtype OR raw_refresh.proretset THEN RAISE EXCEPTION 'EIC_COMMISSION_RAW_SOURCE';END IF;
 unchanged_before:=unchanged_before||jsonb_build_array(to_jsonb(raw_calc));
 -- The public restricted implementations retain their complete existing source.
 FOR caller IN SELECT p.* FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND
  ((p.proname='commercial_rls_rpc_'||public_calc.oid AND p.proargtypes=public_calc.proargtypes)
  OR(p.proname='commercial_rls_rpc_'||public_refresh.oid AND p.proargtypes=public_refresh.proargtypes)) LOOP
  IF caller.prosecdef THEN RAISE EXCEPTION 'EIC_COMMISSION_INVOKER_BOUNDARY';END IF;
  unchanged_before:=unchanged_before||jsonb_build_array(to_jsonb(caller));
 END LOOP;
 FOR routine IN SELECT * FROM (VALUES
  ('public.set_order_salesperson_commission_amount()','c65b1f9f4f0a9c1c40e858eff482ff68','public.calculate_order_salesperson_commission(','calc','public.order_salespeople','trg_set_order_salesperson_commission_amount',23,ARRAY['order_id','salesperson_id','commission_type','commission_value']),
  ('public.refresh_order_salespeople_commissions_from_order()','714ece86c8bd3de639188402d846c032','public.refresh_order_salespeople_commissions(','refresh','public.orders','trg_refresh_order_salespeople_commissions_from_order',17,ARRAY['total_amount','vat_rate','deposit_amount','deposit_paid','deposit_2_amount','deposit_2_paid','balance_amount','balance_paid','financing_amount','financing_paid','financing_cost']),
  ('public.refresh_order_salespeople_commissions_from_installment()','05038e35b75dd5bda1464964c75df968','public.refresh_order_salespeople_commissions(','refresh','public.order_installments','trg_refresh_order_salespeople_commissions_from_installment',29,ARRAY['amount','is_paid','type']),
  ('@raw_refresh','6fe594918b49b88e644f6d93d3a2ad7c','public.calculate_order_salesperson_commission(','calc',NULL,NULL,0,NULL)
 ) r(signature,expected_md5,callsite,target,parent_table,trigger_name,trigger_type,columns) LOOP
  SELECT * INTO caller FROM pg_proc WHERE oid=CASE WHEN routine.signature='@raw_refresh' THEN raw_refresh.oid ELSE to_regprocedure(routine.signature)::oid END;
  IF NOT FOUND OR NOT caller.prosecdef OR caller.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
   OR caller.proowner<>raw_calc.proowner OR md5(caller.prosrc)<>routine.expected_md5
   OR has_function_privilege('authenticated',caller.oid,'EXECUTE') OR has_function_privilege('anon',caller.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_COMMISSION_CALLER_BOUNDARY %',routine.signature;END IF;
  IF routine.signature<>'@raw_refresh' THEN
   -- Existing triggers fire without EXECUTE checks; canonical owner-only and
   -- hosted owner+service ACLs are both valid, and neither is expanded here.
   IF caller.prorettype<>'trigger'::regtype OR caller.proretset
    OR EXISTS(SELECT 1 FROM aclexplode(coalesce(caller.proacl,acldefault('f',caller.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN(caller.proowner,'service_role'::regrole) AND NOT(a.grantee='postgres'::regrole AND EXISTS(SELECT 1 FROM pg_roles trusted WHERE trusted.oid=a.grantee AND(trusted.rolsuper OR trusted.rolbypassrls)))) THEN RAISE EXCEPTION 'EIC_COMMISSION_TRIGGER_ACL %',routine.signature;END IF;
   IF (SELECT count(*) FROM pg_trigger WHERE tgfoid=caller.oid)<>1 THEN RAISE EXCEPTION 'EIC_COMMISSION_TRIGGER_LINK %',routine.signature;END IF;
   SELECT * INTO link FROM pg_trigger WHERE tgfoid=caller.oid;
   SELECT array_agg(a.attname::text ORDER BY x.ordinality) INTO expected_columns FROM unnest(link.tgattr::smallint[])WITH ORDINALITY x(attnum,ordinality)JOIN pg_attribute a ON a.attrelid=link.tgrelid AND a.attnum=x.attnum;
   IF link.tgrelid<>to_regclass(routine.parent_table) OR link.tgname<>routine.trigger_name OR link.tgtype<>routine.trigger_type OR link.tgenabled<>'O'
    OR link.tgisinternal OR link.tgqual IS NOT NULL OR link.tgconstraint<>0 OR expected_columns IS DISTINCT FROM routine.columns
    OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=link.tgrelid AND relrowsecurity) THEN RAISE EXCEPTION 'EIC_COMMISSION_TRIGGER_LINK %',routine.signature;END IF;
  END IF;
  before_body:=caller.prosrc;
  IF cardinality(string_to_array(before_body,routine.callsite))<>2 THEN RAISE EXCEPTION 'EIC_COMMISSION_CALLSITE %',routine.signature;END IF;
  target_name:=CASE routine.target WHEN 'calc' THEN raw_calc.proname ELSE raw_refresh.proname END;
  after_body:=replace(before_body,routine.callsite,format('private.%I(',target_name));
  IF routine.signature='public.set_order_salesperson_commission_amount()' THEN
   IF cardinality(string_to_array(after_body,old_begin))<>2 THEN RAISE EXCEPTION 'EIC_COMMISSION_BEFORE_MARKER';END IF;
   after_body:=replace(after_body,old_begin,new_begin);
  END IF;
  IF replace(replace(after_body,new_begin,old_begin),format('private.%I(',target_name),routine.callsite)<>before_body THEN RAISE EXCEPTION 'EIC_COMMISSION_REWRITE %',routine.signature;END IF;
  definition:=pg_get_functiondef(caller.oid);
  IF cardinality(string_to_array(definition,before_body))<>2 THEN RAISE EXCEPTION 'EIC_COMMISSION_DEFINITION %',routine.signature;END IF;
  EXECUTE replace(definition,before_body,after_body);
  changed_before:=changed_before||jsonb_build_array(jsonb_build_object('before',to_jsonb(caller),'after_body',after_body));
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(unchanged_before) old WHERE NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=(old.value->>'oid')::oid AND to_jsonb(p)=old.value))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(changed_before) old WHERE NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=(old.value->'before'->>'oid')::oid AND p.prosrc=(old.value->>'after_body') AND(to_jsonb(p)-'prosrc')=((old.value->'before')-'prosrc'))) THEN RAISE EXCEPTION 'EIC_COMMISSION_PRESERVATION';END IF;
END $commission_internal_callbacks$;

-- The native AFTER audit trigger records already-authorized row changes. Bind
-- its eight exact ledger calls to the existing owner-only native implementation;
-- public ledger API, RLS, ledger calculation, ACLs and all caller headers stay intact.
-- Empty hosted branches can retain the original server-only ledger: the factory
-- intentionally skips functions without an authenticated grant. Validate that
-- exact native state too, without wrapping it or granting any new execution.
DO $commission_ledger_internal$
DECLARE api record;raw record;caller record;link record;clone record;columns text[];
 original text;replacement text;definition text;normalized text;preserved jsonb;native_only boolean;
BEGIN
 SELECT * INTO api FROM pg_proc WHERE oid=to_regprocedure('public.add_order_commission_ledger_entry(uuid,text,numeric,text,text,jsonb,date)');
 IF api.oid IS NULL OR api.prorettype<>'uuid'::regtype OR api.proretset
 OR api.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
 OR has_function_privilege('anon',api.oid,'EXECUTE')
 OR NOT has_function_privilege('service_role',api.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_PUBLIC_BOUNDARY';END IF;
 native_only:=api.prosecdef;
 IF native_only THEN
  IF md5(api.prosrc)<>'052dd59e8866572153675c8f11a20bb2'
  OR api.proconfig IS DISTINCT FROM ARRAY['search_path=public']::text[]
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=api.proowner AND(rolsuper OR rolbypassrls))
  OR has_function_privilege('authenticated',api.oid,'EXECUTE')
  OR EXISTS(SELECT 1 FROM aclexplode(coalesce(api.proacl,acldefault('f',api.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN(api.proowner,'service_role'::regrole))
  OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace IN('public'::regnamespace,'private'::regnamespace) AND proname IN('commercial_raw_rpc_'||api.oid,'commercial_rls_rpc_'||api.oid,'commercial_guard_rpc_'||api.oid))
  THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_NATIVE_BOUNDARY';END IF;
  raw:=api;
 ELSE
 IF NOT has_function_privilege('authenticated',api.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_PUBLIC_BOUNDARY';END IF;
 normalized:=replace(replace(api.prosrc,'public.commercial_guard_rpc_'||api.oid,'public.commercial_guard_rpc_BIND'),'private.commercial_rls_rpc_'||api.oid,'private.commercial_rls_rpc_BIND');
 IF md5(normalized)<>'a440879e6696b8ed1f881b13626a55c2' THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_PUBLIC_SOURCE';END IF;
 SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||api.oid AND proargtypes=api.proargtypes;
 IF raw.oid IS NULL OR NOT raw.prosecdef OR raw.proowner<>api.proowner OR raw.prorettype<>api.prorettype OR raw.proretset
 OR raw.prolang<>api.prolang OR md5(raw.prosrc)<>'052dd59e8866572153675c8f11a20bb2'
 OR has_function_privilege('authenticated',raw.oid,'EXECUTE') OR has_function_privilege('anon',raw.oid,'EXECUTE') OR has_function_privilege('service_role',raw.oid,'EXECUTE')
 OR EXISTS(SELECT 1 FROM aclexplode(coalesce(raw.proacl,acldefault('f',raw.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee<>raw.proowner) THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_RAW_BOUNDARY';END IF;
 SELECT * INTO clone FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_rls_rpc_'||api.oid AND proargtypes=api.proargtypes;
 IF clone.oid IS NULL OR clone.prosecdef THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_INVOKER_BOUNDARY';END IF;
 preserved:=jsonb_build_array(to_jsonb(api),to_jsonb(raw),to_jsonb(clone));
 END IF;
 SELECT * INTO caller FROM pg_proc WHERE oid=to_regprocedure('public.log_order_salesperson_commission_changes()');
 IF caller.oid IS NULL OR NOT caller.prosecdef OR caller.proowner<>raw.proowner OR caller.prolang<>raw.prolang
 OR caller.prorettype<>'trigger'::regtype OR caller.proretset OR md5(caller.prosrc)<>'79149707414df06ae4d882d5f93af493'
 OR has_function_privilege('authenticated',caller.oid,'EXECUTE') OR has_function_privilege('anon',caller.oid,'EXECUTE')
 OR EXISTS(SELECT 1 FROM aclexplode(coalesce(caller.proacl,acldefault('f',caller.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN(caller.proowner,'service_role'::regrole) AND NOT(a.grantee='postgres'::regrole AND EXISTS(SELECT 1 FROM pg_roles trusted WHERE trusted.oid=a.grantee AND(trusted.rolsuper OR trusted.rolbypassrls)))) THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_CALLER_BOUNDARY';END IF;
 IF (SELECT count(*)FROM pg_trigger WHERE tgfoid=caller.oid)<>1 THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_TRIGGER_LINK';END IF;
 SELECT * INTO link FROM pg_trigger WHERE tgfoid=caller.oid;
 SELECT array_agg(a.attname::text ORDER BY x.ordinality)INTO columns FROM unnest(link.tgattr::smallint[])WITH ORDINALITY x(attnum,ordinality)JOIN pg_attribute a ON a.attrelid=link.tgrelid AND a.attnum=x.attnum;
 IF link.tgrelid<>'public.order_salespeople'::regclass OR link.tgname<>'trg_log_order_salesperson_commission_changes' OR link.tgtype<>21 OR link.tgenabled<>'O'
 OR link.tgisinternal OR link.tgqual IS NOT NULL OR link.tgconstraint<>0
 OR columns IS DISTINCT FROM ARRAY['commission_type','commission_value','commission_amount','deduction_amount','is_paid','paid_date','payment_expected_date']
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=link.tgrelid AND relrowsecurity) THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_TRIGGER_LINK';END IF;
 original:=caller.prosrc;
 IF cardinality(string_to_array(original,'public.add_order_commission_ledger_entry('))<>9 THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_CALLSITES';END IF;
 -- The verified owner-only trigger already calls the verified server-only API.
 -- No catalog, grant, trigger, calculation or ledger mutation is needed.
 IF native_only THEN RETURN;END IF;
 replacement:=replace(original,'public.add_order_commission_ledger_entry(',format('private.%I(',raw.proname));
 IF replace(replacement,format('private.%I(',raw.proname),'public.add_order_commission_ledger_entry(')<>original THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_REWRITE';END IF;
 definition:=pg_get_functiondef(caller.oid);
 IF cardinality(string_to_array(definition,original))<>2 THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_DEFINITION';END IF;
 EXECUTE replace(definition,original,replacement);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(preserved) old WHERE NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=(old.value->>'oid')::oid AND to_jsonb(p)=old.value))
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=caller.oid AND p.prosrc=replacement AND(to_jsonb(p)-'prosrc')=(to_jsonb(caller)-'prosrc')) THEN RAISE EXCEPTION 'EIC_COMMISSION_LEDGER_PRESERVATION';END IF;
END $commission_ledger_internal$;

-- Two exact native callback bindings. No public dispatcher, invoker clone,
-- calculation/ledger implementation, native table policy or grant changes.
DO $installment_internal_callbacks$
DECLARE api record;raw record;caller record;binding record;link record;write_guard record;
 normalized text;before_body text;after_body text;definition text;native_role_guard text;
 columns text[];preserved jsonb:='[]';changed jsonb:='[]';raw_name text;native_only boolean;
BEGIN
 SELECT * INTO write_guard FROM pg_proc WHERE oid=to_regprocedure('private.office_write_allowed(text,text,jsonb,boolean)');
 IF write_guard.oid IS NULL OR NOT write_guard.prosecdef OR write_guard.prorettype<>'boolean'::regtype OR write_guard.proretset
 OR md5(write_guard.prosrc)<>'9c4c83d55f577df0d7590739365e9d6b'
 OR EXISTS(SELECT 1 FROM aclexplode(coalesce(write_guard.proacl,acldefault('f',write_guard.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee<>write_guard.proowner) THEN RAISE EXCEPTION 'EIC_INSTALLMENT_NATIVE_POLICY_GUARD';END IF;
 preserved:=preserved||jsonb_build_array(to_jsonb(write_guard));
 FOR binding IN SELECT * FROM (VALUES
 ('public.data_attesa_rata(text,date,uuid,uuid,timestamp with time zone,date,date,date,date,uuid,integer,numeric,text)','2d994af049eb63f9151f84af2763cbf8','cea0f92c7ff36ce29e28fb0760e3ea25','date','sql','public.rata_data_da_evento()','586e73b4e4eb3cfcdd558a927d44ab3d','trg_rata_data_da_evento',23,ARRAY['trigger_evento','trigger_status_id','trigger_numero','is_paid','expected_date','order_id'],'public.data_attesa_rata('),
 ('public.storna_incasso_atomico(uuid,uuid)','224afc3c5028e81af7a1c7e038c451df','0ecc475ac9f56c3b08ffb5529b254a2e','void','plpgsql','public.allinea_fattura_da_rata()','899bfc6604b7549fe73cbd02fc7822ab','trg_allinea_fattura_da_rata',17,ARRAY['is_paid','documento_fiscale_id'],'public.storna_incasso_atomico(')
 ) b(signature,wrapper_hash,raw_hash,result_shape,raw_language,caller_signature,caller_hash,trigger_name,trigger_type,trigger_columns,callsite) LOOP
  SELECT * INTO api FROM pg_proc WHERE oid=to_regprocedure(binding.signature);
  IF api.oid IS NULL OR api.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
   OR pg_get_function_result(api.oid)<>binding.result_shape OR api.proretset
   OR NOT has_function_privilege('service_role',api.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_INSTALLMENT_PUBLIC_BOUNDARY';END IF;
  native_only:=api.prosecdef;
  IF native_only THEN
   -- The historical server-only reversal is deliberately skipped by the RPC
   -- factory on empty hosted branches. Preserve that strictly narrower boundary.
   IF binding.signature<>'public.storna_incasso_atomico(uuid,uuid)'
    OR md5(api.prosrc)<>binding.raw_hash OR api.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=api.proowner AND(rolsuper OR rolbypassrls))
    OR has_function_privilege('authenticated',api.oid,'EXECUTE') OR has_function_privilege('anon',api.oid,'EXECUTE')
    OR EXISTS(SELECT 1 FROM aclexplode(coalesce(api.proacl,acldefault('f',api.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN(api.proowner,'service_role'::regrole))
    OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace IN('public'::regnamespace,'private'::regnamespace) AND proname IN('commercial_raw_rpc_'||api.oid,'commercial_rls_rpc_'||api.oid,'commercial_guard_rpc_'||api.oid))
    THEN RAISE EXCEPTION 'EIC_INSTALLMENT_NATIVE_BOUNDARY';END IF;
   raw:=api;
   preserved:=preserved||jsonb_build_array(to_jsonb(api));
  ELSE
  IF NOT has_function_privilege('authenticated',api.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_INSTALLMENT_PUBLIC_BOUNDARY';END IF;
  normalized:=replace(replace(api.prosrc,'public.commercial_guard_rpc_'||api.oid,'public.commercial_guard_rpc_BIND'),'private.commercial_rls_rpc_'||api.oid,'private.commercial_rls_rpc_BIND');
  IF md5(normalized)<>binding.wrapper_hash THEN RAISE EXCEPTION 'EIC_INSTALLMENT_PUBLIC_SOURCE';END IF;
  SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||api.oid AND proargtypes=api.proargtypes;
  IF raw.oid IS NULL OR NOT raw.prosecdef OR raw.proowner<>api.proowner OR raw.prolang<>(SELECT oid FROM pg_language WHERE lanname=binding.raw_language)
   OR pg_get_function_result(raw.oid)<>binding.result_shape OR raw.proretset
   OR (md5(raw.prosrc)<>binding.raw_hash AND NOT(binding.raw_language='sql' AND md5(raw.prosrc)='a42ceeb924570e7c530e4929a54fa562'))
   OR EXISTS(SELECT 1 FROM aclexplode(coalesce(raw.proacl,acldefault('f',raw.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee<>raw.proowner) THEN RAISE EXCEPTION 'EIC_INSTALLMENT_RAW_BOUNDARY';END IF;
  preserved:=preserved||jsonb_build_array(to_jsonb(api),to_jsonb(raw));
  END IF;
  SELECT * INTO caller FROM pg_proc WHERE oid=to_regprocedure(binding.caller_signature);
  IF caller.oid IS NULL OR NOT caller.prosecdef OR caller.proowner<>raw.proowner OR caller.proowner<>write_guard.proowner
   OR caller.prorettype<>'trigger'::regtype OR caller.proretset OR caller.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
   OR md5(caller.prosrc)<>binding.caller_hash OR has_function_privilege('authenticated',caller.oid,'EXECUTE') OR has_function_privilege('anon',caller.oid,'EXECUTE')
   OR EXISTS(SELECT 1 FROM aclexplode(coalesce(caller.proacl,acldefault('f',caller.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN(caller.proowner,'service_role'::regrole) AND NOT EXISTS(SELECT 1 FROM pg_roles trusted WHERE trusted.oid=a.grantee AND trusted.rolname='postgres' AND(trusted.rolsuper OR trusted.rolbypassrls))) THEN RAISE EXCEPTION 'EIC_INSTALLMENT_CALLER_BOUNDARY';END IF;
  IF (SELECT count(*)FROM pg_trigger WHERE tgfoid=caller.oid)<>1 THEN RAISE EXCEPTION 'EIC_INSTALLMENT_TRIGGER_LINK';END IF;
  SELECT * INTO link FROM pg_trigger WHERE tgfoid=caller.oid;
  SELECT array_agg(a.attname::text ORDER BY x.ordinality)INTO columns FROM unnest(link.tgattr::smallint[])WITH ORDINALITY x(attnum,ordinality)JOIN pg_attribute a ON a.attrelid=link.tgrelid AND a.attnum=x.attnum;
  IF link.tgrelid<>'public.order_installments'::regclass OR link.tgname<>binding.trigger_name OR link.tgtype<>binding.trigger_type OR link.tgenabled<>'O'
   OR link.tgisinternal OR link.tgqual IS NOT NULL OR link.tgconstraint<>0 OR columns IS DISTINCT FROM binding.trigger_columns
   OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=link.tgrelid AND relrowsecurity) THEN RAISE EXCEPTION 'EIC_INSTALLMENT_TRIGGER_LINK';END IF;
  before_body:=caller.prosrc;
  IF cardinality(string_to_array(before_body,binding.callsite))<>2 THEN RAISE EXCEPTION 'EIC_INSTALLMENT_CALLBACK_CALLSITE';END IF;
  IF native_only THEN preserved:=preserved||jsonb_build_array(to_jsonb(caller));CONTINUE;END IF;
  raw_name:=format('private.%I(',raw.proname);
  after_body:=replace(before_body,binding.callsite,raw_name);
  IF binding.raw_language='sql' THEN
   IF cardinality(string_to_array(after_body,E'  o record;'))<>2 OR cardinality(string_to_array(after_body,'  select c.id, c.created_at,'))<>2 THEN RAISE EXCEPTION 'EIC_INSTALLMENT_BEFORE_MARKER';END IF;
   after_body:=replace(after_body,'  o record;',E'  o record;\n  v_native_role text;');
   native_role_guard:=$early_write$
  -- Native BEFORE runs ahead of WITH CHECK. Validate both old USING and new
  -- WITH CHECK against the current real policies before reading/calculating.
  v_native_role:=coalesce(nullif(nullif(current_setting('role',true),'none'),''),session_user::text);
  if v_native_role='authenticated' then
    if auth.uid() is null or (TG_OP='UPDATE' and private.office_write_allowed('order_installments','UPDATE',to_jsonb(OLD),false) is not true)
       or private.office_write_allowed('order_installments',TG_OP,to_jsonb(NEW),true) is not true
       or public.commercial_ancestor_access(NULL::uuid,to_jsonb(NEW),case TG_OP when 'INSERT' then 'create' else 'edit' end) is not true then
      raise exception 'Operazione non consentita' using errcode='42501';
    end if;
  elsif not exists(select 1 from pg_roles where rolname=v_native_role and(rolsuper or rolbypassrls)) then
    raise exception 'Operazione non consentita' using errcode='42501';
  end if;
$early_write$;
   after_body:=replace(after_body,'  select c.id, c.created_at,',native_role_guard||'  select c.id, c.created_at,');
   IF replace(replace(replace(after_body,native_role_guard,''),E'  o record;\n  v_native_role text;','  o record;'),raw_name,binding.callsite)<>before_body THEN RAISE EXCEPTION 'EIC_INSTALLMENT_REWRITE';END IF;
  ELSIF replace(after_body,raw_name,binding.callsite)<>before_body THEN RAISE EXCEPTION 'EIC_INSTALLMENT_REWRITE';END IF;
  definition:=pg_get_functiondef(caller.oid);
  IF cardinality(string_to_array(definition,before_body))<>2 THEN RAISE EXCEPTION 'EIC_INSTALLMENT_DEFINITION';END IF;
  EXECUTE replace(definition,before_body,after_body);
  changed:=changed||jsonb_build_array(jsonb_build_object('before',to_jsonb(caller),'after_body',after_body));
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(preserved) old WHERE NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=(old.value->>'oid')::oid AND to_jsonb(p)=old.value))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(changed) old WHERE NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=(old.value->'before'->>'oid')::oid AND p.prosrc=(old.value->>'after_body') AND(to_jsonb(p)-'prosrc')=((old.value->'before')-'prosrc'))) THEN RAISE EXCEPTION 'EIC_INSTALLMENT_PRESERVATION';END IF;
END $installment_internal_callbacks$;

-- Internal evaluator-only source binding. Public wrappers and the private base
-- view remain unchanged; authenticated/anonymous cannot execute this caller.
DO $margin_evaluator$
DECLARE evaluator record;native_trigger record;projection_before jsonb;before_body text;after_body text;definition text;old_join text:='JOIN private.office_order_economics_base v ON';new_join text;
 base_relation record;public_reader record;native_reader record;binding record;
 base_sql text;bound_sql text;marker text;qualified_call text;normalized_wrapper text;
 binding_before jsonb:='[]'::jsonb;prior_path text:=current_setting('search_path');
BEGIN
 PERFORM set_config('search_path','',true);
 SELECT * INTO base_relation FROM pg_class WHERE oid=to_regclass('private.office_order_economics_base');
 IF NOT FOUND OR base_relation.relkind<>'v' OR base_relation.reloptions IS NOT NULL
 OR has_table_privilege('authenticated',base_relation.oid,'SELECT') OR has_table_privilege('anon',base_relation.oid,'SELECT')
 OR has_table_privilege('service_role',base_relation.oid,'SELECT') THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_BASE_ACL';END IF;
 base_sql:=pg_get_viewdef(base_relation.oid,true);
 IF md5(base_sql)<>'3c5d3ba63b9fc3e0ed2a2f6cb570c36a' OR right(rtrim(base_sql),1)<>';' THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_BASE_SOURCE';END IF;
 bound_sql:=left(rtrim(base_sql),length(rtrim(base_sql))-1);
 FOR binding IN SELECT * FROM (VALUES
  ('public.marginalita_costo_oda(uuid)','cb1da6bbc9ca6a60aed00b882040bf40','TABLE(order_id uuid, importo numeric)',1),
  ('public.oda_copertura_righe(uuid)','7f628eb687cc6ce8567a46580abf13d1','TABLE(order_item_id uuid, order_id uuid, coperta numeric, valore_oda numeric)',3)
 ) b(signature,raw_md5,result_shape,call_count) LOOP
  SELECT * INTO public_reader FROM pg_proc WHERE oid=to_regprocedure(binding.signature);
  IF NOT FOUND OR public_reader.prokind<>'f' OR public_reader.prosecdef OR public_reader.pronargs<>1
  OR public_reader.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
  OR public_reader.proargtypes<>'2950'::oidvector OR public_reader.proowner<>base_relation.relowner
  OR pg_get_function_result(public_reader.oid)<>binding.result_shape
  OR NOT has_function_privilege('authenticated',public_reader.oid,'EXECUTE') OR has_function_privilege('anon',public_reader.oid,'EXECUTE')
  OR NOT has_function_privilege('service_role',public_reader.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_PUBLIC_BOUNDARY %',binding.signature;END IF;
  normalized_wrapper:=replace(replace(public_reader.prosrc,'public.commercial_guard_rpc_'||public_reader.oid,'public.commercial_guard_rpc_BIND'),'private.commercial_rls_rpc_'||public_reader.oid,'private.commercial_rls_rpc_BIND');
  IF md5(normalized_wrapper)<>'736a36e4b5fd9d2ecc1ca2c17fec80b4' THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_PUBLIC_SOURCE %',binding.signature;END IF;
  SELECT * INTO native_reader FROM pg_proc WHERE pronamespace='private'::regnamespace
   AND proname='commercial_raw_rpc_'||public_reader.oid AND proargtypes=public_reader.proargtypes;
  IF NOT FOUND OR native_reader.prokind<>'f' OR NOT native_reader.prosecdef OR native_reader.proowner<>base_relation.relowner
  OR native_reader.prolang<>(SELECT oid FROM pg_language WHERE lanname='sql')
  -- The canonical marginality body differs from hosted only by two comments.
  OR (md5(native_reader.prosrc)<>binding.raw_md5 AND NOT (binding.signature='public.marginalita_costo_oda(uuid)' AND md5(native_reader.prosrc)='2b6300546eeb264fb73a2efc3e2af773'))
  OR pg_get_function_result(native_reader.oid)<>binding.result_shape
  OR has_function_privilege('authenticated',native_reader.oid,'EXECUTE') OR has_function_privilege('anon',native_reader.oid,'EXECUTE')
  OR has_function_privilege('service_role',native_reader.oid,'EXECUTE')
  OR EXISTS(SELECT 1 FROM aclexplode(coalesce(native_reader.proacl,acldefault('f',native_reader.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee<>native_reader.proowner) THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_RAW_BOUNDARY %',binding.signature;END IF;
  binding_before:=binding_before||jsonb_build_array(to_jsonb(public_reader),to_jsonb(native_reader));
  marker:='public.'||public_reader.proname||'(o.id)';
  IF cardinality(string_to_array(bound_sql,marker))<>binding.call_count+1 THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_CALLSITE %',binding.signature;END IF;
  qualified_call:=format('private.%I(o.id)',native_reader.proname);
  bound_sql:=replace(bound_sql,marker,qualified_call);
 END LOOP;

 SELECT * INTO evaluator FROM pg_proc WHERE oid=to_regprocedure('public.ordine_margine_valuta(uuid,text)');
 SELECT * INTO native_trigger FROM pg_proc WHERE oid=to_regprocedure('public.tg_ordine_margine()');
 IF evaluator.oid IS NULL OR NOT evaluator.prosecdef OR evaluator.prorettype<>'jsonb'::regtype OR evaluator.proretset
 OR evaluator.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql') OR evaluator.proowner<>base_relation.relowner
 OR md5(evaluator.prosrc)<>'068b1684e7c8ae1edcb61ddfcde0acab'
 OR has_function_privilege('authenticated',evaluator.oid,'EXECUTE') OR has_function_privilege('anon',evaluator.oid,'EXECUTE')
 OR NOT has_function_privilege('service_role',evaluator.oid,'EXECUTE')
 OR EXISTS(SELECT 1 FROM aclexplode(coalesce(evaluator.proacl,acldefault('f',evaluator.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN(evaluator.proowner,'service_role'::regrole) AND NOT(a.grantee='postgres'::regrole AND EXISTS(SELECT 1 FROM pg_roles trusted WHERE trusted.oid=a.grantee AND(trusted.rolsuper OR trusted.rolbypassrls)))) THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_EVALUATOR_BOUNDARY';END IF;
 IF native_trigger.oid IS NULL OR NOT native_trigger.prosecdef OR native_trigger.prorettype<>'trigger'::regtype
 OR native_trigger.proowner<>evaluator.proowner OR md5(native_trigger.prosrc)<>'cfbf0e1d9abdf29cb9c239e4784a5c8e'
 OR has_function_privilege('authenticated',native_trigger.oid,'EXECUTE') OR has_function_privilege('anon',native_trigger.oid,'EXECUTE')
 -- Native trigger firing accepts canonical owner-only and hosted owner+service ACLs.
 OR EXISTS(SELECT 1 FROM aclexplode(coalesce(native_trigger.proacl,acldefault('f',native_trigger.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN(native_trigger.proowner,'service_role'::regrole) AND NOT(a.grantee='postgres'::regrole AND EXISTS(SELECT 1 FROM pg_roles trusted WHERE trusted.oid=a.grantee AND(trusted.rolsuper OR trusted.rolbypassrls)))) THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_TRIGGER_BOUNDARY';END IF;
 SELECT to_jsonb(p) INTO projection_before FROM pg_proc p WHERE oid=to_regprocedure('private.office_order_economics_projection()');
 IF projection_before IS NULL THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_PROJECTION_MISSING';END IF;
 before_body:=evaluator.prosrc;
 IF cardinality(string_to_array(before_body,old_join))<>2 THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_EVALUATOR_CALLSITE';END IF;
 new_join:='JOIN ('||bound_sql||') v ON';
 after_body:=replace(before_body,old_join,new_join);
 IF replace(after_body,new_join,old_join)<>before_body THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_EVALUATOR_REWRITE';END IF;
 definition:=pg_get_functiondef(evaluator.oid);
 IF cardinality(string_to_array(definition,before_body))<>2 THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_EVALUATOR_DEFINITION';END IF;
 EXECUTE replace(definition,before_body,after_body);
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=evaluator.oid AND p.prosrc=after_body AND (to_jsonb(p)-'prosrc')=(to_jsonb(evaluator)-'prosrc'))
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=native_trigger.oid AND to_jsonb(p)=to_jsonb(native_trigger))
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=(projection_before->>'oid')::oid AND to_jsonb(p)=projection_before) THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_EVALUATOR_PRESERVATION';END IF;
 IF pg_get_viewdef(base_relation.oid,true)<>base_sql OR (SELECT to_jsonb(c) FROM pg_class c WHERE c.oid=base_relation.oid)<>to_jsonb(base_relation)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(binding_before) old WHERE NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=(old.value->>'oid')::oid AND to_jsonb(p)=old.value)) THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_DEPENDENCY_CHANGED';END IF;
 PERFORM set_config('search_path',prior_path,true);
END $margin_evaluator$;

-- Rebind only the existing masked projector; the shared native base view,
-- public readers and all ACLs remain unchanged. Mandatory real-order scope
-- intersects original office visibility before any masked row can be returned.
DO $projection_adapter$
DECLARE caller record;source record;definition text;body text;normal text;cost_name text;cover_name text;
 base_relation record;public_reader record;native_reader record;binding record;
 base_sql text;bound_sql text;marker text;qualified_call text;normalized_wrapper text;
 binding_before jsonb:='[]'::jsonb;prior_path text:=current_setting('search_path');
BEGIN
 SELECT * INTO caller FROM pg_proc WHERE oid=to_regprocedure('private.office_order_economics_projection()');
 IF NOT FOUND OR NOT caller.prosecdef OR caller.prolang<>(SELECT oid FROM pg_language WHERE lanname='sql')
 OR md5(caller.prosrc)<>'4b3082a941e741e5b9c5dbcb8272d979'
 OR caller.prorettype<>(SELECT reltype FROM pg_class WHERE oid='private.office_order_economics_base'::regclass) OR NOT caller.proretset
 OR NOT has_function_privilege('authenticated',caller.oid,'EXECUTE') OR has_function_privilege('anon',caller.oid,'EXECUTE')
 OR EXISTS(SELECT 1 FROM aclexplode(coalesce(caller.proacl,acldefault('f',caller.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN(caller.proowner,'authenticated'::regrole::oid,'service_role'::regrole::oid)) THEN RAISE EXCEPTION 'EIC_FINANCIAL_PROJECTION_CONTRACT';END IF;
 SELECT * INTO source FROM pg_proc WHERE oid=to_regprocedure('public.commercial_document_access(uuid,text,uuid,text)');
 IF NOT FOUND OR NOT source.prosecdef OR source.prorettype<>'boolean'::regtype OR md5(source.prosrc)<>'369d0c04ceee4c16e9d393a7ce694eb7' THEN RAISE EXCEPTION 'EIC_FINANCIAL_PROJECTION_SCOPE_HELPER';END IF;
 PERFORM set_config('search_path','',true);
 SELECT * INTO base_relation FROM pg_class WHERE oid=to_regclass('private.office_order_economics_base');
 IF NOT FOUND OR base_relation.relkind<>'v' OR base_relation.reloptions IS NOT NULL
 OR has_table_privilege('authenticated',base_relation.oid,'SELECT') OR has_table_privilege('anon',base_relation.oid,'SELECT')
 OR has_table_privilege('service_role',base_relation.oid,'SELECT') THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_BASE_ACL';END IF;
 base_sql:=pg_get_viewdef(base_relation.oid,true);
 IF md5(base_sql)<>'3c5d3ba63b9fc3e0ed2a2f6cb570c36a' OR right(rtrim(base_sql),1)<>';' THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_BASE_SOURCE';END IF;
 bound_sql:=left(rtrim(base_sql),length(rtrim(base_sql))-1);
 FOR binding IN SELECT * FROM (VALUES
  ('public.marginalita_costo_oda(uuid)','cb1da6bbc9ca6a60aed00b882040bf40','TABLE(order_id uuid, importo numeric)',1),
  ('public.oda_copertura_righe(uuid)','7f628eb687cc6ce8567a46580abf13d1','TABLE(order_item_id uuid, order_id uuid, coperta numeric, valore_oda numeric)',3)
 ) b(signature,raw_md5,result_shape,call_count) LOOP
  SELECT * INTO public_reader FROM pg_proc WHERE oid=to_regprocedure(binding.signature);
  IF NOT FOUND OR public_reader.prokind<>'f' OR public_reader.prosecdef OR public_reader.pronargs<>1
  OR public_reader.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
  OR public_reader.proargtypes<>'2950'::oidvector OR public_reader.proowner<>base_relation.relowner
  OR pg_get_function_result(public_reader.oid)<>binding.result_shape
  OR NOT has_function_privilege('authenticated',public_reader.oid,'EXECUTE') OR has_function_privilege('anon',public_reader.oid,'EXECUTE')
  OR NOT has_function_privilege('service_role',public_reader.oid,'EXECUTE') THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_PUBLIC_BOUNDARY %',binding.signature;END IF;
  normalized_wrapper:=replace(replace(public_reader.prosrc,'public.commercial_guard_rpc_'||public_reader.oid,'public.commercial_guard_rpc_BIND'),'private.commercial_rls_rpc_'||public_reader.oid,'private.commercial_rls_rpc_BIND');
  IF md5(normalized_wrapper)<>'736a36e4b5fd9d2ecc1ca2c17fec80b4' THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_PUBLIC_SOURCE %',binding.signature;END IF;
  SELECT * INTO native_reader FROM pg_proc WHERE pronamespace='private'::regnamespace
   AND proname='commercial_raw_rpc_'||public_reader.oid AND proargtypes=public_reader.proargtypes;
  IF NOT FOUND OR native_reader.prokind<>'f' OR NOT native_reader.prosecdef OR native_reader.proowner<>base_relation.relowner
  OR native_reader.prolang<>(SELECT oid FROM pg_language WHERE lanname='sql')
  -- The canonical marginality body differs from hosted only by two comments.
  OR (md5(native_reader.prosrc)<>binding.raw_md5 AND NOT (binding.signature='public.marginalita_costo_oda(uuid)' AND md5(native_reader.prosrc)='2b6300546eeb264fb73a2efc3e2af773'))
  OR pg_get_function_result(native_reader.oid)<>binding.result_shape
  OR has_function_privilege('authenticated',native_reader.oid,'EXECUTE') OR has_function_privilege('anon',native_reader.oid,'EXECUTE')
  OR has_function_privilege('service_role',native_reader.oid,'EXECUTE')
  OR EXISTS(SELECT 1 FROM aclexplode(coalesce(native_reader.proacl,acldefault('f',native_reader.proowner))) a WHERE a.privilege_type='EXECUTE' AND a.grantee<>native_reader.proowner) THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_RAW_BOUNDARY %',binding.signature;END IF;
  binding_before:=binding_before||jsonb_build_array(to_jsonb(public_reader),to_jsonb(native_reader));
  marker:='public.'||public_reader.proname||'(o.id)';
  IF cardinality(string_to_array(bound_sql,marker))<>binding.call_count+1 THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_CALLSITE %',binding.signature;END IF;
  qualified_call:=format('private.%I(o.id)',native_reader.proname);
  bound_sql:=replace(bound_sql,marker,qualified_call);
 END LOOP;

 IF caller.proowner<>base_relation.relowner THEN RAISE EXCEPTION 'EIC_FINANCIAL_PROJECTION_OWNER';END IF;
 SELECT format('private.commercial_raw_rpc_%s',oid) INTO cost_name FROM pg_proc WHERE oid=to_regprocedure('public.marginalita_costo_oda(uuid)');
 SELECT format('private.commercial_raw_rpc_%s',oid) INTO cover_name FROM pg_proc WHERE oid=to_regprocedure('public.oda_copertura_righe(uuid)');
 IF cardinality(string_to_array(caller.prosrc,'from private.office_order_economics_base b'))<>2 OR cardinality(string_to_array(caller.prosrc,'where private.office_visible_order(b.id)'))<>2 THEN RAISE EXCEPTION 'EIC_FINANCIAL_PROJECTION_MARKERS';END IF;
 body:=replace(replace(caller.prosrc,'from private.office_order_economics_base b','from ('||bound_sql||') b'),'where private.office_visible_order(b.id)','where private.office_visible_order(b.id) AND (public.commercial_document_access(b.company_id,''orders'',b.id,''view'') IS TRUE OR (coalesce(current_setting(''role'',true),''none'')=''service_role'' AND coalesce(auth.role(),'''')=''service_role''))');
 normal:=replace(replace(body,cost_name,'private.commercial_raw_rpc_COST_BIND'),cover_name,'private.commercial_raw_rpc_COVER_BIND');
 IF md5(normal)<>'5e527c85e52a7a15fa31bc8986ade943' THEN RAISE EXCEPTION 'EIC_FINANCIAL_PROJECTION_OUTPUT_DRIFT';END IF;
 definition:=pg_get_functiondef(caller.oid);
 IF cardinality(string_to_array(definition,caller.prosrc))<>2 THEN RAISE EXCEPTION 'EIC_FINANCIAL_PROJECTION_DEFINITION';END IF;
 EXECUTE replace(definition,caller.prosrc,body);
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=caller.oid AND (p.prosrc<>body OR p.prosecdef IS DISTINCT FROM caller.prosecdef OR p.proacl IS DISTINCT FROM caller.proacl OR p.proconfig IS DISTINCT FROM caller.proconfig OR p.proowner<>caller.proowner OR p.prorettype<>caller.prorettype OR p.proretset<>caller.proretset OR p.provolatile<>caller.provolatile OR p.proisstrict<>caller.proisstrict OR p.prolang<>caller.prolang)) THEN RAISE EXCEPTION 'EIC_FINANCIAL_PROJECTION_PRESERVATION';END IF;
 IF pg_get_viewdef(base_relation.oid,true)<>base_sql OR (SELECT to_jsonb(c) FROM pg_class c WHERE c.oid=base_relation.oid)<>to_jsonb(base_relation)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(binding_before) old WHERE NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=(old.value->>'oid')::oid AND to_jsonb(p)=old.value)) THEN RAISE EXCEPTION 'EIC_MARGIN_INTERNAL_DEPENDENCY_CHANGED';END IF;
 PERFORM set_config('search_path',prior_path,true);
END $projection_adapter$;

-- Only source-reviewed implementations are registered. Exact hashes bind
-- these decisions to this implementation and invalidate them on any change.
DO $verified_implementations$
DECLARE r record; entry_oid oid; inv record; approved_post_md5 text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
('calculate_order_salesperson_commission(uuid,uuid,text,numeric)','d13cabc1d0f5a5e32677d8cf93f1e6ff','Explicit exact-source adapter; see reviewed replacements'),
('commessa_avvia(uuid)','d16985b3c3b7d2b43b1d866cec89e85a','Explicit exact-source adapter; see reviewed replacements'),
('commessa_salva(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)','23c673516b678b8fce8300dd7017a4b1','Explicit exact-source adapter; see reviewed replacements'),
('contratto_importato_collega(uuid,text,text,text,date)','2931a24127b9f856cdfd2918b58fd7e3','Explicit exact-source adapter; see reviewed replacements'),
('duplica_lavoro_atomic(text,uuid,boolean,boolean,text,uuid)','15d705cb6c1593c7d41814e1c7b5f8b7','Explicit exact-source adapter; see reviewed replacements'),
('generale_unita_movimento_aggiungi(uuid,text,numeric,date,text)','9cac75ee957e6fbd2b27aaad76a6d2a8','Explicit exact-source adapter; see reviewed replacements'),
('set_order_trashed(uuid,uuid,boolean,boolean)','83bc0a205ad678d137824b780444d394','Explicit exact-source adapter; see reviewed replacements'),
('warehouse_register_uscita_v2(uuid,jsonb,jsonb,uuid,jsonb,text)','1ccca7eb21178d529537d628a89a35c6','Explicit exact-source adapter; see reviewed replacements'),
('materiale_rientro_magazzino(uuid,numeric,uuid,numeric)','9b27d7317461b29bc86259c3d69906a6','Explicit exact-source adapter; see reviewed replacements'),
('campo_acquisto_verifica(uuid,text,numeric,uuid,text)','09fe43b2c0dd769b2eb88ad0cfc697cd','Only orders.order_code is read. Financial amounts are existing purchase/cost data, not protected orders columns.'),
('chiudi_movimento_senza_fattura(uuid,text,text,text,text,text,uuid,uuid,uuid)','43d26de1e7134826bcfcd4d6e2b90c2d','orders appears only in SELECT 1 existence/tenant/deleted checks; other financial writes do not read orders amounts.'),
('commessa_aggiungi_voci(uuid,jsonb)','be794f5ebf185393a660c968b63a2033','Only company_id/order_code/assigned_to/destination_warehouse_id plus row existence are read; order row lock is native and preserved.'),
('commessa_crea_con_silvio(uuid)','59792976a4a44d1f2de727f1e81ffe41','Only order/customer IDs are returned for duplicate replay; orders financial columns occur solely in guarded dynamic mutations/input records.'),
('commessa_generale_crea(uuid,text,text,uuid,numeric,text)','d909fdf0c160d29223375b2595e904c1','orders INSERT/UPDATE only; financial literals and caller inputs are not reads of protected existing order values.'),
('commessa_prepara_forniture(uuid,jsonb,uuid)','289de2519e9777bca021a301aae42232','Only company and row visibility attributes are read under native order row lock. Prices come from explicit preparation inputs.'),
('converti_modulo_commessa_atomic(text,uuid,boolean,boolean,text,uuid[])','e90505808d05ad150c2b5a3ffd4ea801','orders reads only existing quote linkage; financial order fields are populated from authorized source-module input and mutation targets.'),
('crea_commessa_preventivo_atomic(uuid,jsonb,jsonb,jsonb,jsonb,integer)','a462163d3e751323e6ebabcd7718a3d6','orders reads quote linkage, order_code and deleted state only. Authorized quote values feed writes, not existing orders financial reads.'),
('create_order_atomic(jsonb,jsonb,jsonb,uuid,jsonb)','262b896f418788420a6f0ec2febf6c46','orders is only a target INSERT and an id/company/deleted existence check for idempotent creation replay. No existing protected order value is read.'),
('generale_applicativo_crea(uuid,uuid,jsonb)','8482efa2d5d0829fcf210daddf76aaf1','orders reads customer_id/client_name only, then inserts financial values from the authorized plan input.'),
('generale_figlia_prezza(uuid)','c56af299f35719895f1d901cb4873c3a','orders reads general-parent/company IDs and deletion only. total_amount is a mutation target; computed return is already guarded by native can_view_order_amounts.'),
('acquisti_materiali_da_ordinare(uuid)','0d8d9e96fa1585fbe68187206d194194','Reviewed invoker financial projection; acquisti_materiali_da_ordinare(uuid)'),
('cg_lavori_in_corso(uuid,integer)','9105d650d3804be4696d3d826dac69c3','Reviewed invoker financial projection; cg_lavori_in_corso(uuid,integer)'),
('cliente_rate_commesse(uuid)','c05a43fbf120a0c44747b8eeb32d4a44','Reviewed invoker financial projection; cliente_rate_commesse(uuid)'),
('commessa_generale_riepilogo(uuid)','956e301a15fdc7f1914d2fd2cd098b24','Reviewed invoker financial projection; commessa_generale_riepilogo(uuid)'),
('commesse_da_completare(uuid,uuid,integer)','8d4ea0cc9ab4faa7982545483e6b8336','Reviewed invoker financial projection; commesse_da_completare(uuid,uuid,integer)'),
('cruscotto_indicatori(uuid)','a8adf0e1ffa73117d6c5ba8751c094ca','Reviewed invoker financial projection; cruscotto_indicatori(uuid)'),
('cruscotto_trend_12m(uuid)','798bc08fcc4ccfc91c4b42fb58f2012f','Reviewed invoker financial projection; cruscotto_trend_12m(uuid)'),
('data_attesa_rata(text,date,uuid,uuid,timestamp with time zone,date,date,date,date,uuid,integer,numeric,text)','eaed9bd447c27f9c352907c89316441b','Reviewed invoker financial projection; data_attesa_rata(text,date,uuid,uuid,timestamp with time zone,date,date,date,date,uuid,integer,numeric,text)'),
('generale_unita_elenco(uuid)','65aad6f2bd283efdd507822a2528dedc','Reviewed invoker financial projection; generale_unita_elenco(uuid)'),
('get_company_order_stats()','1f120855d76efe2660526937a9c99ec0','Reviewed invoker financial projection; get_company_order_stats()'),
('get_cruscotto_stats(uuid,date,date)','46bbe1554de5042fa89fae2d3fe2af71','Reviewed invoker financial projection; get_cruscotto_stats(uuid,date,date)'),
('get_total_orders_value()','84b34365f38af40d3ce24ffa9b5ef607','Reviewed invoker financial projection; get_total_orders_value()'),
('silvio_detect_frodi_anomalie(uuid)','ebbc803009a38a54c03eecf3940a80c7','Reviewed invoker financial projection; silvio_detect_frodi_anomalie(uuid)'),
('silvio_universal_search(uuid,text,integer)','8dfbe56ece3214dca30dcbee49a066a1','Reviewed invoker financial projection; silvio_universal_search(uuid,text,integer)'),
('get_dashboard_kpis(uuid,timestamp with time zone,timestamp with time zone,uuid)','2465c3bf384d8a386eadd830947e0fa8','No raw public.orders FROM/JOIN; all order values already use security-invoker public.commesse_valore_pattuito; TEMP tables are session-local caches.')
 ) AS reviewed(signature,body_md5,reason) LOOP
  entry_oid:=to_regprocedure('public.'||r.signature);
  SELECT * INTO inv FROM pg_proc WHERE pronamespace='private'::regnamespace
   AND proname='commercial_rls_rpc_'||entry_oid
   AND proargtypes=(SELECT proargtypes FROM pg_proc WHERE oid=entry_oid);
  SELECT alternate.post_md5 INTO approved_post_md5
  FROM pg_temp.eic_commercial_financial_alternates alternate
  JOIN pg_temp.eic_commercial_financial_targets target USING(signature)
  WHERE alternate.signature='public.'||r.signature
   AND alternate.body_md5=target.body_md5 AND alternate.raw_md5=target.raw_md5;
  IF FOUND THEN r.body_md5:=approved_post_md5;END IF;
  IF inv.oid IS NULL OR inv.prosecdef OR md5(inv.prosrc)<>r.body_md5 THEN
   RAISE EXCEPTION 'EIC_FINANCIAL_VERIFIED_SOURCE_DRIFT %',r.signature;
  END IF;
  INSERT INTO private.commessa_importi_lettori_verificati(funzione,motivo,body_md5)
   VALUES('private.'||inv.proname,r.reason,r.body_md5)
   ON CONFLICT(funzione) DO UPDATE SET motivo=excluded.motivo,body_md5=excluded.body_md5,verificato_il=current_date;
 END LOOP;
END $verified_implementations$;
DO $postflight$
DECLARE t record; entry_oid oid; raw record; inv record;
BEGIN
 IF EXISTS(SELECT 1 FROM private.commessa_importi_lettori_scoperti) THEN
  RAISE EXCEPTION 'EIC_FINANCIAL_UNREVIEWED_READERS_REMAIN';
 END IF;
 FOR t IN SELECT * FROM pg_temp.eic_commercial_financial_targets LOOP
  entry_oid:=to_regprocedure(t.signature);
  SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace
   AND proname='commercial_raw_rpc_'||entry_oid AND proargtypes=(SELECT proargtypes FROM pg_proc WHERE oid=entry_oid);
  IF NOT FOUND OR NOT raw.prosecdef OR md5(raw.prosrc)<>t.raw_md5 THEN
   RAISE EXCEPTION 'EIC_FINANCIAL_RAW_CHANGED %',t.signature;
  END IF;
  SELECT * INTO inv FROM pg_proc WHERE pronamespace='private'::regnamespace
   AND proname='commercial_rls_rpc_'||entry_oid AND proargtypes=(SELECT proargtypes FROM pg_proc WHERE oid=entry_oid);
  IF NOT FOUND OR inv.prosecdef OR NOT has_function_privilege('authenticated',inv.oid,'EXECUTE')
   OR has_function_privilege('anon',inv.oid,'EXECUTE') THEN
   RAISE EXCEPTION 'EIC_FINANCIAL_INVOKER_PRIVILEGE_CHANGED %',t.signature;
  END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.commercial_resource_policies'::regclass
  AND tgname='zz_commessa_importi_guardia' AND tgenabled='O') THEN
  RAISE EXCEPTION 'EIC_FINANCIAL_ACTIVATION_GUARD_MISSING';
 END IF;
END $postflight$;
COMMENT ON VIEW private.commessa_importi_lettori_scoperti IS
 'Invoker financial-read activation guard. Source-reviewed false positives carry exact body digests; unreviewed or changed routines continue to block configuration. Canonical migration 20290807110000.';

COMMIT;
