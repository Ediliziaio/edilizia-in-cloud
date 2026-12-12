-- Separate sales prices, contract values and authorized totals. A broad
-- legacy money reader needs all three; partial grants use typed projections.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_order_money_rights(_company uuid,_native jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;snapshot jsonb;domain boolean;legacy boolean;
 prices boolean;contract_values boolean;totals boolean;
BEGIN
 IF actor IS NULL OR coalesce(auth.role(),'')='service_role' THEN RETURN _native;END IF;
 SELECT s.action_permissions INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company
 AND EXISTS(SELECT 1 FROM jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE r.key=ANY(ARRAY['can_view_order_amounts.1','can_view_order_amounts.2','can_view_order_amounts.3'])
   AND r.value->>'decision' IS DISTINCT FROM 'inherit');
 IF policy IS NULL THEN RETURN _native;END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 legacy:=coalesce((_native->>'amounts')::boolean,false);
 domain:=private.authorization_order_allowed(snapshot,_company,'can_view_orders.1')
  AND(legacy OR private.authorization_sedi_grant_eligible(_company,actor,'company'));
 prices:=public.authorization_allowed(snapshot,'can_view_order_amounts.1',_company,legacy,domain,true);
 contract_values:=public.authorization_allowed(snapshot,'can_view_order_amounts.2',_company,legacy,domain,true);
 totals:=public.authorization_allowed(snapshot,'can_view_order_amounts.3',_company,legacy,domain,true);
 -- No OR fallback: full native readers contain all three kinds of data.
 RETURN coalesce(_native,'{}')||jsonb_build_object('amounts',prices AND contract_values AND totals,
  'sale_prices',prices,'contract_amounts',contract_values,'authorized_totals',totals);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_money_rights(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $rights$
DECLARE item record;changed text;
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO item FROM pg_proc p
 WHERE p.oid='private.office_company_rights_calcolo(uuid)'::regprocedure AND p.prosecdef;
 IF md5(item.prosrc) IS DISTINCT FROM '9b6de322b5334aa31a9e0dd2406e3e7f' THEN
  RAISE EXCEPTION 'Sorgente dei diritti economici azienda cambiata.';END IF;
 changed:=replace(item.definition,'FUNCTION private.office_company_rights_calcolo(',
  'FUNCTION private.authorization_order_money_rights_native(');
 IF changed=item.definition THEN RAISE EXCEPTION 'Firma dei diritti economici azienda cambiata.';END IF;
 EXECUTE changed;
 EXECUTE replace(item.definition,item.prosrc,
  'SELECT private.authorization_order_money_rights(p_company,private.authorization_order_money_rights_native(p_company))');
END $rights$;
REVOKE ALL ON FUNCTION private.authorization_order_money_rights_native(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_order_money_allowed(_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE rights jsonb;key text;
BEGIN
 key:=CASE _action WHEN 'can_view_order_amounts.1' THEN 'sale_prices'
  WHEN 'can_view_order_amounts.2' THEN 'contract_amounts' WHEN 'can_view_order_amounts.3' THEN 'authorized_totals' END;
 IF key IS NULL THEN RETURN false;END IF;
 rights:=private.office_company_rights(_company);
 RETURN coalesce((rights->>key)::boolean,(rights->>'amounts')::boolean,false);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_money_allowed(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- Boolean projection only, no supplied actor/native authority; existing
-- invoker views need to call this inside their unchanged native row scope.
GRANT EXECUTE ON FUNCTION private.authorization_order_money_allowed(uuid,text) TO authenticated,service_role;

CREATE FUNCTION private.authorization_order_money_has_rules(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=private.authorization_request_actor() AND s.company_id=_company
   AND r.key=ANY(ARRAY['can_view_order_amounts.1','can_view_order_amounts.2','can_view_order_amounts.3'])
   AND r.value->>'decision' IS DISTINCT FROM 'inherit')
$fn$;
REVOKE ALL ON FUNCTION private.authorization_order_money_has_rules(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_order_money_has_rules(uuid) TO authenticated,service_role;

DO $protected_values$
DECLARE source text:=pg_get_viewdef('private.ordine_valori_protetti'::regclass,true);changed text;field text;anchor text;right_name text;
BEGIN
 changed:=source;
 FOREACH field IN ARRAY ARRAY['total_amount','deposit_amount','balance_amount','deposit_2_amount','financing_amount',
  'payment_type','vat_rate','tetto_importo','vat_breakdown','payment_terms'] LOOP
  anchor:=format('WHEN COALESCE((d.r ->> ''amounts''::text)::boolean, false) THEN o.%I',field);
  IF(length(source)-length(replace(source,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'Proiezione importi della commessa cambiata (%).',field;END IF;
  right_name:=CASE WHEN field=ANY(ARRAY['deposit_amount','balance_amount','deposit_2_amount','financing_amount'])
   THEN 'authorized_totals' ELSE 'contract_amounts' END;
  changed:=replace(changed,anchor,format('WHEN COALESCE((d.r ->> %L::text)::boolean,(d.r ->> ''amounts''::text)::boolean,false) THEN o.%I',right_name,field));
 END LOOP;
 -- Only finite CASE predicates change. Existing column order/types,
 -- underlying owner view, grants and operational row predicates stay intact.
 EXECUTE 'CREATE OR REPLACE VIEW private.ordine_valori_protetti AS '||changed;
END $protected_values$;

CREATE FUNCTION private.authorization_order_money_validate_policy()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE action text;positive boolean:=false;changed boolean:=TG_OP='INSERT';snapshot jsonb;
BEGIN
 FOREACH action IN ARRAY ARRAY['can_view_order_amounts.1','can_view_order_amounts.2','can_view_order_amounts.3'] LOOP
  IF NEW.action_permissions->'actions'->action->>'decision'='allow' THEN
   positive:=true;
   IF TG_OP='UPDATE' AND NEW.action_permissions->'actions'->action IS DISTINCT FROM OLD.action_permissions->'actions'->action THEN changed:=true;END IF;
  END IF;
 END LOOP;
 IF NOT positive THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
  changed:=changed OR NEW.action_permissions->'actions'->'can_view_orders.1' IS DISTINCT FROM OLD.action_permissions->'actions'->'can_view_orders.1'
   OR NEW.can_view_orders IS DISTINCT FROM OLD.can_view_orders
   OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.user_id IS DISTINCT FROM OLD.user_id;
 END IF;
 IF NOT changed THEN RETURN NEW;END IF;
 snapshot:=private.authorization_build_snapshot(NEW.user_id,NEW.company_id);
 IF NOT private.authorization_order_allowed(snapshot,NEW.company_id,'can_view_orders.1') THEN
  RAISE EXCEPTION 'Per consultare prezzi, importi contrattuali o totali devi consentire la consultazione della commessa.' USING ERRCODE='22023';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_money_validate_policy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_order_money_validate_policy AFTER INSERT OR UPDATE ON public.staff_permissions
 FOR EACH ROW EXECUTE FUNCTION private.authorization_order_money_validate_policy();

CREATE FUNCTION private.authorization_order_prices_delegate(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT jsonb_build_object('domain_allowed',allowed,'legacy_allowed',allowed) FROM(SELECT _scope=ANY(ARRAY['legacy','company']) AND private.authorization_order_money_allowed(_company,'can_view_order_amounts.1') AS allowed) c $fn$;
CREATE FUNCTION private.authorization_order_contract_values_delegate(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT jsonb_build_object('domain_allowed',allowed,'legacy_allowed',allowed) FROM(SELECT _scope=ANY(ARRAY['legacy','company']) AND private.authorization_order_money_allowed(_company,'can_view_order_amounts.2') AS allowed) c $fn$;
CREATE FUNCTION private.authorization_order_totals_delegate(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT jsonb_build_object('domain_allowed',allowed,'legacy_allowed',allowed) FROM(SELECT _scope=ANY(ARRAY['legacy','company']) AND private.authorization_order_money_allowed(_company,'can_view_order_amounts.3') AS allowed) c $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_prices_delegate(uuid,text),
 private.authorization_order_contract_values_delegate(uuid,text),private.authorization_order_totals_delegate(uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check=CASE action_id WHEN 'can_view_order_amounts.1' THEN 'private.authorization_order_prices_delegate(uuid,text)'::regprocedure
  WHEN 'can_view_order_amounts.2' THEN 'private.authorization_order_contract_values_delegate(uuid,text)'::regprocedure
  ELSE 'private.authorization_order_totals_delegate(uuid,text)'::regprocedure END
 WHERE action_id IN('can_view_order_amounts.1','can_view_order_amounts.2','can_view_order_amounts.3');
COMMIT;
