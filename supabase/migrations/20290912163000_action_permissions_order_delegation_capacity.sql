-- Reviewed order capacities for the actual administration/delegation API.
-- Metadata only: these actions remain unready pending their full contracts.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_orders_validate_saved_policy()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;action text;positive boolean:=false;changed boolean:=TG_OP='INSERT';
BEGIN
 FOREACH action IN ARRAY ARRAY['can_view_orders.3','can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1'] LOOP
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
 -- AFTER row execution observes the complete candidate, including coarse
 -- permission changes from the same API call. Refusal rolls the write back.
 snapshot:=private.authorization_orders_snapshot(NEW.company_id,NEW.user_id);
 IF NOT private.authorization_order_allowed(snapshot,NEW.company_id,'can_view_orders.1') THEN
  RAISE EXCEPTION 'Per modificare, chiudere, cambiare cliente, assegnare o cestinare una commessa devi consentirne la consultazione.' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_validate_saved_policy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_orders_validate_saved_policy AFTER INSERT OR UPDATE ON public.staff_permissions
 FOR EACH ROW EXECUTE FUNCTION private.authorization_orders_validate_saved_policy();

CREATE FUNCTION private.authorization_orders_delegation_facts(_company uuid,_scope text,_capability text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();domain boolean;legacy boolean;snapshot jsonb;
BEGIN
 IF _capability<>ALL(ARRAY['read','create','edit','specific','trash']) THEN
  RETURN '{"domain_allowed":false,"legacy_allowed":false}'::jsonb;END IF;
 domain:=CASE WHEN _capability='read' THEN private.authorization_sedi_grant_eligible(_company,actor,_scope)
  ELSE private.authorization_sedi_write_eligible(_company,actor,_scope) END;
 IF domain AND _capability IN('edit','specific','trash') THEN
  snapshot:=private.authorization_orders_snapshot(_company,actor);
  domain:=private.authorization_order_allowed(snapshot,_company,'can_view_orders.1');
 END IF;
 legacy:=CASE _capability
  WHEN 'read' THEN public.has_permission_for_company(actor,'can_view_orders',_company)
  WHEN 'trash' THEN public.has_permission_for_company(actor,'can_delete_orders',_company)
  WHEN 'specific' THEN domain AND private.authorization_order_allowed(snapshot,_company,'can_view_orders.3')
  ELSE public.has_permission_for_company(actor,'can_edit_orders',_company) END;
 RETURN jsonb_build_object('domain_allowed',coalesce(domain,false),'legacy_allowed',coalesce(legacy,false));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_delegation_facts(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_orders_read_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_orders_delegation_facts(_company,_scope,'read') $fn$;
CREATE FUNCTION private.authorization_orders_create_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_orders_delegation_facts(_company,_scope,'create') $fn$;
CREATE FUNCTION private.authorization_orders_edit_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_orders_delegation_facts(_company,_scope,'edit') $fn$;
CREATE FUNCTION private.authorization_orders_specific_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_orders_delegation_facts(_company,_scope,'specific') $fn$;
CREATE FUNCTION private.authorization_orders_trash_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_orders_delegation_facts(_company,_scope,'trash') $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_read_capacity(uuid,text),private.authorization_orders_create_capacity(uuid,text),
 private.authorization_orders_edit_capacity(uuid,text),private.authorization_orders_specific_capacity(uuid,text),
 private.authorization_orders_trash_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,
 delegable=true,delegation_check='private.authorization_orders_read_capacity(uuid,text)'::regprocedure WHERE action_id='can_view_orders.1';
UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_sedi_write_eligible(uuid,uuid,text)'::regprocedure,delegable=true,
 delegation_check=CASE action_id
  WHEN 'can_view_orders.2' THEN 'private.authorization_orders_create_capacity(uuid,text)'::regprocedure
  WHEN 'can_view_orders.3' THEN 'private.authorization_orders_edit_capacity(uuid,text)'::regprocedure
  WHEN 'can_delete_orders.1' THEN 'private.authorization_orders_trash_capacity(uuid,text)'::regprocedure
  ELSE 'private.authorization_orders_specific_capacity(uuid,text)'::regprocedure END
 WHERE action_id IN('can_view_orders.2','can_view_orders.3','can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1');
COMMIT;
