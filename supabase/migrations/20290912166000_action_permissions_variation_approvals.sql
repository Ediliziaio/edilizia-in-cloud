-- Preserve the variation workflow and its native order-edit prerequisite.
-- Saving a signed copy and recording acceptance are separate commands.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_variation_allowed(_actor uuid,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE native boolean;editable boolean;policy jsonb;snapshot jsonb;domain boolean;
BEGIN
 IF _actor IS NULL OR _action<>ALL(ARRAY['can_approve_variations.1','can_approve_variations.2']) THEN RETURN false;END IF;
 editable:=public.has_permission_for_company(_actor,'can_edit_orders',_company);
 -- Historically the copy upload requires editing, not approval authority.
 native:=editable AND(_action='can_approve_variations.1'
  OR public.has_permission_for_company(_actor,'can_approve_variations',_company));
 SELECT s.action_permissions INTO policy FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company;
 IF policy IS NULL OR (coalesce(policy->'actions'->_action->>'decision','inherit')='inherit'
  AND policy->'actions'->'can_view_orders.1'->>'decision' IS DISTINCT FROM 'deny') THEN RETURN coalesce(native,false);END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 domain:=editable AND private.authorization_order_allowed(snapshot,_company,'can_view_orders.1');
 RETURN public.authorization_allowed(snapshot,_action,_company,native,domain,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_variation_allowed(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_variation_permissions(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();
BEGIN
 RETURN jsonb_build_object('evidence',private.authorization_variation_allowed(actor,_company,'can_approve_variations.1'),
  'approve',private.authorization_variation_allowed(actor,_company,'can_approve_variations.2'));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_variation_permissions(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_variation_permissions(uuid) TO authenticated,service_role;

DO $workflow$
DECLARE item record;changed text;
 approval text:='public.has_permission_for_company(p_actor,''can_approve_variations'',o.company_id)';
 evidence text:=$anchor$ ELSIF p_action='evidence' THEN$anchor$;
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO item FROM pg_proc p
 WHERE p.oid='public.variation_workflow_commit(text,uuid,uuid,uuid,integer,jsonb)'::regprocedure
  AND NOT p.prosecdef;
 IF md5(item.prosrc) IS DISTINCT FROM 'df63805ae70565201c07f9227ce1e904'
  OR(length(item.prosrc)-length(replace(item.prosrc,approval,'')))/length(approval)<>2
  OR(length(item.prosrc)-length(replace(item.prosrc,evidence,'')))/length(evidence)<>1 THEN
  RAISE EXCEPTION 'Sorgente della transazione varianti cambiata.';END IF;
 changed:=replace(item.prosrc,approval,'private.authorization_variation_allowed(p_actor,o.company_id,''can_approve_variations.2'')');
 changed:=replace(changed,evidence,evidence||$check$
  IF NOT private.authorization_variation_allowed(p_actor,o.company_id,'can_approve_variations.1') THEN
   RAISE EXCEPTION 'Non hai il permesso di registrare copie firmate' USING ERRCODE='42501';END IF;
$check$);
 EXECUTE replace(item.definition,item.prosrc,changed);
END $workflow$;
-- The native entrypoint is invoker and service-only. Its internal predicate
-- must be executable by that same role, never by a user supplying an actor.
GRANT EXECUTE ON FUNCTION private.authorization_variation_allowed(uuid,uuid,text) TO service_role;

CREATE FUNCTION private.authorization_variation_grant_eligible(_company uuid,_target uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT private.authorization_sedi_grant_eligible(_company,_target,_scope)
$fn$;
REVOKE ALL ON FUNCTION private.authorization_variation_grant_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_variation_evidence_delegate(_company uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope=ANY(ARRAY['legacy','company']) AND private.authorization_variation_allowed(
  private.authorization_request_actor(),_company,'can_approve_variations.1')
$fn$;
CREATE FUNCTION private.authorization_variation_approval_delegate(_company uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope=ANY(ARRAY['legacy','company']) AND private.authorization_variation_allowed(
  private.authorization_request_actor(),_company,'can_approve_variations.2')
$fn$;
REVOKE ALL ON FUNCTION private.authorization_variation_evidence_delegate(uuid,text),
 private.authorization_variation_approval_delegate(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_variation_grant_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check=CASE WHEN action_id='can_approve_variations.1' THEN
  'private.authorization_variation_evidence_delegate(uuid,text)'::regprocedure ELSE
  'private.authorization_variation_approval_delegate(uuid,text)'::regprocedure END
 WHERE action_id IN('can_approve_variations.1','can_approve_variations.2');

CREATE OR REPLACE FUNCTION private.authorization_order_related_validate_policy()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE action text;positive boolean:=false;variation boolean:=false;changed boolean:=TG_OP='INSERT';snapshot jsonb;
BEGIN
 FOREACH action IN ARRAY ARRAY['can_view_order_payment_status.1','can_approve_variations.1','can_approve_variations.2'] LOOP
  IF NEW.action_permissions->'actions'->action->>'decision'='allow' THEN
   positive:=true;variation:=variation OR action<>'can_view_order_payment_status.1';
   IF TG_OP='UPDATE' AND NEW.action_permissions->'actions'->action IS DISTINCT FROM OLD.action_permissions->'actions'->action THEN changed:=true;END IF;
  END IF;
 END LOOP;
 IF NOT positive THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
  changed:=changed OR NEW.action_permissions->'actions'->'can_view_orders.1' IS DISTINCT FROM OLD.action_permissions->'actions'->'can_view_orders.1'
   OR NEW.can_view_orders IS DISTINCT FROM OLD.can_view_orders OR NEW.can_edit_orders IS DISTINCT FROM OLD.can_edit_orders
   OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.user_id IS DISTINCT FROM OLD.user_id;
 END IF;
 IF NOT changed THEN RETURN NEW;END IF;
 snapshot:=private.authorization_build_snapshot(NEW.user_id,NEW.company_id);
 IF NOT private.authorization_order_allowed(snapshot,NEW.company_id,'can_view_orders.1') THEN
  RAISE EXCEPTION 'Per consultare lo stato incassi o gestire approvazioni devi consentire la consultazione della commessa.' USING ERRCODE='22023';END IF;
 -- AFTER row execution sees the actual candidate, including a native edit
 -- grant added in the same API call. Unchanged historical policies pass above.
 IF variation AND public.has_permission_for_company(NEW.user_id,'can_edit_orders',NEW.company_id) IS NOT TRUE THEN
  RAISE EXCEPTION 'Le copie firmate e le approvazioni varianti richiedono anche il permesso nativo di modifica commesse.' USING ERRCODE='22023';END IF;
 RETURN NEW;
END $fn$;
COMMIT;
