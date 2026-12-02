BEGIN;
-- Created with Supabase CLI, then sequenced after the verified canonical history.
-- Repair only restricted invoker implementations; legacy raw implementations,
-- public dispatch wrappers, role grants and the financial activation guard stay intact.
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
-- Two reviewed source histories differ only in an employee display-name fallback.
-- Accept paired exact bodies; never accept the older pre-authorization intermediate.
DO $reviewed_campo_history$
DECLARE entry_oid oid:=to_regprocedure('public.campo_acquisto_verifica(uuid,text,numeric,uuid,text)');
BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='private'::regnamespace
  AND proname='commercial_rls_rpc_'||entry_oid AND md5(prosrc)='947bec147f1a4fea7aea9c17e96ede41' AND NOT prosecdef)
 AND EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='private'::regnamespace
  AND proname='commercial_raw_rpc_'||entry_oid AND md5(prosrc)='947bec147f1a4fea7aea9c17e96ede41' AND prosecdef) THEN
  UPDATE pg_temp.eic_commercial_financial_targets SET body_md5='947bec147f1a4fea7aea9c17e96ede41',raw_md5='947bec147f1a4fea7aea9c17e96ede41'
  WHERE signature='public.campo_acquisto_verifica(uuid,text,numeric,uuid,text)';
 END IF;
END $reviewed_campo_history$;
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
DECLARE r record; step jsonb; public_oid oid; clone_oid oid; raw_oid oid;
 original text; revised text; definition text; arguments text; occurrences integer;
 wrapper_hash text; raw_hash text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('acquisti_materiali_da_ordinare(uuid)', '6253da8b7b6597d11915eeef86665fea', '6253da8b7b6597d11915eeef86665fea', '0d8d9e96fa1585fbe68187206d194194', '[{"old": "join public.orders o on o.id = v.order_id", "new": "join public.orders_visibili o on o.id = v.order_id", "count": 1}]'::jsonb),
  ('cg_lavori_in_corso(uuid,integer)', 'e3c29f24b0774b9b4e1f0612693d385b', '9e14fb81d7cbf4297db2aff7ab7c8f23', '9105d650d3804be4696d3d826dac69c3', '[{"old": "from orders o\n", "new": "from public.orders_visibili o\n", "count": 1}]'::jsonb),
  ('cliente_rate_commesse(uuid)', '4ef0428bd2c7d7e050b679e6ee375ad8', '4ef0428bd2c7d7e050b679e6ee375ad8', 'c05a43fbf120a0c44747b8eeb32d4a44', '[{"old": "from public.orders o\n", "new": "from public.orders_visibili o\n", "count": 2}]'::jsonb),
  ('commessa_generale_riepilogo(uuid)', '06a0cccaf1abe5af5f7f66b14ba3343e', '06a0cccaf1abe5af5f7f66b14ba3343e', '956e301a15fdc7f1914d2fd2cd098b24', '[{"old": "from public.orders o\n", "new": "from public.orders_visibili o\n", "count": 2}, {"old": "from public.orders gg where", "new": "from public.orders_visibili gg where", "count": 2}]'::jsonb),
  ('commesse_da_completare(uuid,uuid,integer)', '3b50ca5aabd9f9721cd70034523c2002', '3b50ca5aabd9f9721cd70034523c2002', '8d4ea0cc9ab4faa7982545483e6b8336', '[{"old": "from public.orders o\n", "new": "from public.orders_visibili o\n", "count": 1}]'::jsonb),
  ('cruscotto_indicatori(uuid)', '3b61a9418061bd2f8fddc15b320a5b89', '3b1b32ceb75fb7bee1aa376a468059db', 'a8adf0e1ffa73117d6c5ba8751c094ca', '[{"old": "from orders o\n", "new": "from public.orders_visibili o\n", "count": 1}]'::jsonb),
  ('cruscotto_trend_12m(uuid)', 'f187cd4025c99996ed22533b5f834305', 'f187cd4025c99996ed22533b5f834305', '798bc08fcc4ccfc91c4b42fb58f2012f', '[{"old": "from public.orders o, bounds b", "new": "from public.orders_visibili o, bounds b", "count": 1}]'::jsonb),
  ('data_attesa_rata(text,date,uuid,uuid,timestamp with time zone,date,date,date,date,uuid,integer,numeric,text)', 'cea0f92c7ff36ce29e28fb0760e3ea25', 'cea0f92c7ff36ce29e28fb0760e3ea25', 'eaed9bd447c27f9c352907c89316441b', '[{"old": "FROM public.orders o WHERE o.id = p_order_id", "new": "FROM public.orders_visibili o WHERE o.id = p_order_id", "count": 2}]'::jsonb),
  ('generale_unita_elenco(uuid)', 'a1e56f13059a49d93f03bee74c6d945d', 'a1e56f13059a49d93f03bee74c6d945d', '65aad6f2bd283efdd507822a2528dedc', '[{"old": "from public.orders o\n", "new": "from public.orders_visibili o\n", "count": 1}]'::jsonb),
  ('get_company_order_stats()', '9b54a0451c1d030a9bbc69c9cab2ca74', '9b54a0451c1d030a9bbc69c9cab2ca74', '1f120855d76efe2660526937a9c99ec0', '[{"old": "FROM public.orders o\n", "new": "FROM public.orders_visibili o\n", "count": 1}]'::jsonb),
  ('get_cruscotto_stats(uuid,date,date)', '532c03ba54317e4f2e0c561ab197ad98', '532c03ba54317e4f2e0c561ab197ad98', '46bbe1554de5042fa89fae2d3fe2af71', '[{"old": "FROM orders\n", "new": "FROM public.orders_visibili\n", "count": 8}, {"old": "FROM orders o\n", "new": "FROM public.orders_visibili o\n", "count": 1}, {"old": "JOIN orders o ON", "new": "JOIN public.orders_visibili o ON", "count": 1}]'::jsonb),
  ('get_total_orders_value()', '74b3c241fa3017438d0bd710f5589b2c', '74b3c241fa3017438d0bd710f5589b2c', '84b34365f38af40d3ce24ffa9b5ef607', '[{"old": "FROM public.orders o;", "new": "FROM public.orders_visibili o;", "count": 1}]'::jsonb),
  ('silvio_detect_frodi_anomalie(uuid)', '8a12cbc0fd791201797f0cf6ac8eb908', '8a12cbc0fd791201797f0cf6ac8eb908', 'ebbc803009a38a54c03eecf3940a80c7', '[{"old": "FROM public.orders\n", "new": "FROM public.orders_visibili\n", "count": 2}]'::jsonb),
  ('silvio_universal_search(uuid,text,integer)', '04d6b9dfa2a97d412c9055e4b771e370', '04d6b9dfa2a97d412c9055e4b771e370', '8dfbe56ece3214dca30dcbee49a066a1', '[{"old": "FROM public.orders\n", "new": "FROM public.orders_visibili\n", "count": 1}]'::jsonb)
 ) AS approved(signature,expected_clone_md5,expected_raw_md5,replacement_md5,steps) LOOP
  public_oid:=to_regprocedure('public.'||r.signature);
  IF public_oid IS NULL THEN RAISE EXCEPTION 'Missing approved reader %',r.signature;END IF;
  SELECT oidvectortypes(p.proargtypes),md5(p.prosrc) INTO arguments,wrapper_hash FROM pg_proc p WHERE p.oid=public_oid;
  clone_oid:=to_regprocedure(format('private.commercial_rls_rpc_%s(%s)',public_oid,arguments));
  raw_oid:=to_regprocedure(format('private.commercial_raw_rpc_%s(%s)',public_oid,arguments));
  IF clone_oid IS NULL OR raw_oid IS NULL THEN RAISE EXCEPTION 'Reader boundary missing for %',r.signature;END IF;
  IF (SELECT p.prosecdef FROM pg_proc p WHERE p.oid=clone_oid) THEN RAISE EXCEPTION 'Reader clone must remain invoker: %',r.signature;END IF;
  SELECT p.prosrc INTO original FROM pg_proc p WHERE p.oid=clone_oid;
  SELECT md5(p.prosrc) INTO raw_hash FROM pg_proc p WHERE p.oid=raw_oid;
  IF md5(original)<>r.expected_clone_md5 OR raw_hash<>r.expected_raw_md5 THEN RAISE EXCEPTION 'Unreviewed reader body drift: %',r.signature;END IF;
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

-- Only source-reviewed implementations are registered. Exact hashes bind
-- these decisions to this implementation and invalidate them on any change.
DO $verified_implementations$
DECLARE r record; entry_oid oid; inv record;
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
  IF r.signature='campo_acquisto_verifica(uuid,text,numeric,uuid,text)' AND md5(inv.prosrc)='947bec147f1a4fea7aea9c17e96ede41' THEN r.body_md5:='947bec147f1a4fea7aea9c17e96ede41';END IF;
  IF NOT FOUND OR inv.prosecdef OR md5(inv.prosrc)<>r.body_md5 THEN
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
 'Invoker financial-read activation guard. Source-reviewed false positives carry exact body digests; unreviewed or changed routines continue to block configuration. Canonical migration 20290806110000.';

COMMIT;
