-- Actual save/delegation adapters and prospective target consultation.
-- No binding is activated here.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_billing_validate_saved_policy()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE action text;positive boolean:=false;changed boolean:=TG_OP='INSERT';snapshot jsonb;native_read boolean;eligible boolean;
BEGIN
 FOREACH action IN ARRAY ARRAY['can_view_billing.2','can_view_billing.3','can_view_billing.4','can_view_billing.5','can_view_billing.6','can_view_billing.7','can_view_billing.8'] LOOP
  IF NEW.action_permissions->'actions'->action->>'decision'='allow' THEN
   positive:=true;
   IF TG_OP='UPDATE' AND NEW.action_permissions->'actions'->action IS DISTINCT FROM OLD.action_permissions->'actions'->action THEN changed:=true;END IF;
  END IF;
 END LOOP;
 IF NOT positive THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
  changed:=changed OR NEW.action_permissions->'actions'->'can_view_billing.1' IS DISTINCT FROM OLD.action_permissions->'actions'->'can_view_billing.1'
   OR NEW.can_view_billing IS DISTINCT FROM OLD.can_view_billing OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.user_id IS DISTINCT FROM OLD.user_id;
 END IF;
 IF NOT changed THEN RETURN NEW;END IF;
 snapshot:=private.authorization_build_snapshot(NEW.user_id,NEW.company_id);
 native_read:=coalesce(public.has_permission_for_company(NEW.user_id,'can_view_billing',NEW.company_id),false)
  OR EXISTS(SELECT 1 FROM public.accountant_company_access a JOIN public.accountant_firm_members m ON m.firm_id=a.firm_id
   WHERE a.company_id=NEW.company_id AND a.status='active' AND m.user_id=NEW.user_id AND m.status='active');
 eligible:=native_read OR private.authorization_sedi_grant_eligible(NEW.company_id,NEW.user_id,'company');
 IF public.authorization_allowed(snapshot,'can_view_billing.1',NEW.company_id,native_read,eligible,true) IS NOT TRUE THEN
  RAISE EXCEPTION 'Completa la consultazione delle fatture prima di salvare queste autorizzazioni.' USING ERRCODE='22023';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_validate_saved_policy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_billing_validate_saved_policy AFTER INSERT OR UPDATE ON public.staff_permissions FOR EACH ROW EXECUTE FUNCTION private.authorization_billing_validate_saved_policy();
CREATE FUNCTION private.authorization_billing_delegation_facts(_company uuid,_scope text,_action text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();domain boolean:=false;legacy boolean:=false;snapshot jsonb;native_read boolean;
BEGIN
 IF _action<>ALL(ARRAY['can_view_billing.1','can_view_billing.2','can_view_billing.3','can_view_billing.4','can_view_billing.5','can_view_billing.6','can_view_billing.7','can_view_billing.8','can_view_billing.9'])
  OR _scope IS DISTINCT FROM 'company' THEN RETURN '{"domain_allowed":false,"legacy_allowed":false}'::jsonb;END IF;
 native_read:=coalesce(public.has_permission_for_company(actor,'can_view_billing',_company),false) OR public.user_can_read_accountant_company(_company);
 domain:=CASE WHEN _action IN('can_view_billing.1','can_view_billing.9') THEN private.authorization_sedi_grant_eligible(_company,actor,_scope)
  ELSE private.authorization_sedi_write_eligible(_company,actor,_scope) END;
 IF domain AND _action NOT IN('can_view_billing.1','can_view_billing.9') THEN
  snapshot:=private.authorization_build_snapshot(actor,_company);
  domain:=private.authorization_billing_allowed(snapshot,_company,'can_view_billing.1',native_read);
 END IF;
 legacy:=CASE WHEN _action='can_view_billing.1' THEN native_read
  WHEN _action='can_view_billing.9' THEN native_read OR _company=ANY(public.aziende_con_uno_dei_permessi(ARRAY['can_view_prima_nota','can_view_tesoreria','can_view_scadenzario','can_view_cruscotto','can_view_controllo_gestione','can_view_financial_reports','can_manage_payments']))
  ELSE coalesce(public.has_permission_for_company(actor,'can_view_billing',_company),false) OR public.user_can_write_accountant_company(_company) END;
 RETURN jsonb_build_object('domain_allowed',coalesce(domain,false),'legacy_allowed',coalesce(legacy,false));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_delegation_facts(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
DO $capacities$
DECLARE n integer;name text;action text;
BEGIN
 FOR n IN 1..9 LOOP
  name:='authorization_billing_'||n::text||'_capacity';action:='can_view_billing.'||n::text;
  EXECUTE format('CREATE FUNCTION private.%I(_company uuid,_scope text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='''' AS %L',
   name,format('SELECT private.authorization_billing_delegation_facts(_company,_scope,%L)',action));
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(uuid,text) FROM PUBLIC,anon,authenticated,service_role',name);
  UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],
   grant_check=CASE WHEN n IN(1,9) THEN 'private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure ELSE 'private.authorization_sedi_write_eligible(uuid,uuid,text)'::regprocedure END,
   delegable=true,delegation_check=to_regprocedure('private.'||name||'(uuid,text)') WHERE action_id=action;
 END LOOP;
END $capacities$;
COMMIT;
