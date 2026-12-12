-- Scoped fiscal actions. No coarse permission, source command or fiscal state
-- is rewritten. Readiness is deliberately left to the verified rollout.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_billing_allowed(_snapshot jsonb,_company uuid,_action text,_legacy boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=(_snapshot->>'user_id')::uuid;eligible boolean;
BEGIN
 IF _action<>ALL(ARRAY['can_view_billing.1','can_view_billing.2','can_view_billing.3','can_view_billing.4','can_view_billing.5','can_view_billing.6','can_view_billing.7','can_view_billing.8','can_view_billing.9']) THEN RETURN false;END IF;
 eligible:=coalesce(_legacy,false) OR CASE WHEN _action IN('can_view_billing.1','can_view_billing.9')
  THEN private.authorization_sedi_grant_eligible(_company,actor,'company') ELSE private.authorization_sedi_write_eligible(_company,actor,'company') END;
 RETURN public.authorization_allowed(_snapshot,_action,_company,coalesce(_legacy,false),eligible,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_allowed(jsonb,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_billing_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;c record;action text;result jsonb:='{}';decisions jsonb;native boolean;allowed boolean;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}')) r
  WHERE s.user_id=actor AND r.key LIKE 'can_view_billing.%' AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(actor,NULL);
 FOR c IN SELECT key,value FROM jsonb_each(snapshot->'companies') LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_each(coalesce(c.value->'policy'->'actions','{}')) r WHERE r.key LIKE 'can_view_billing.%' AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN CONTINUE;END IF;
  decisions:='{}';
  FOREACH action IN ARRAY ARRAY['can_view_billing.1','can_view_billing.2','can_view_billing.3','can_view_billing.4','can_view_billing.5','can_view_billing.6','can_view_billing.7','can_view_billing.8','can_view_billing.9'] LOOP
   native:=coalesce(public.has_permission_for_company(actor,'can_view_billing',c.key::uuid),false)
    OR CASE WHEN action IN('can_view_billing.1','can_view_billing.9') THEN public.user_can_read_accountant_company(c.key::uuid) ELSE public.user_can_write_accountant_company(c.key::uuid) END;
   allowed:=private.authorization_billing_allowed(snapshot,c.key::uuid,action,native);
   decisions:=decisions||jsonb_build_object(action,jsonb_build_object('allowed',allowed,
    'granted',allowed AND c.value->'policy'->'actions'->action->>'decision'='allow',
    'overridden',coalesce(c.value->'policy'->'actions'->action->>'decision'<>'inherit',false)));
  END LOOP;
  result:=result||jsonb_build_object(c.key,decisions);
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_context() TO authenticated,service_role;
-- Existing independent source reads remain valid after a generic billing deny.
-- Source selectors run as the caller, including orders_visibili and its RLS.
CREATE FUNCTION public.authorization_billing_other_read(_company uuid,_tipo text,_order uuid,_document uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT public.user_can_read_accountant_company(_company)
 OR _company=ANY(public.aziende_con_uno_dei_permessi(ARRAY['can_view_tesoreria','can_view_scadenzario','can_view_prima_nota','can_view_cruscotto','can_view_controllo_gestione','can_view_financial_reports']))
 OR(_tipo='ddt' AND _company=ANY(public.aziende_con_uno_dei_permessi(ARRAY['can_view_warehouse','can_view_orders'])))
 OR(_company=ANY(public.aziende_con_permesso('can_view_order_amounts')) AND(EXISTS(SELECT 1 FROM public.orders_visibili o WHERE o.id=_order)
  OR EXISTS(SELECT 1 FROM public.fattura_ordine fo JOIN public.orders_visibili o ON o.id=fo.ordine_id WHERE fo.fattura_id=_document)))
$fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_other_read(uuid,text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_other_read(uuid,text,uuid,uuid) TO authenticated,service_role;
CREATE POLICY authorization_billing_read ON public.documenti_fiscali AS RESTRICTIVE FOR SELECT TO authenticated
 USING(CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'allowed')::boolean,true)
  THEN true ELSE public.authorization_billing_other_read(company_id,tipo,ordine_id,id) END);
CREATE POLICY authorization_billing_positive_read ON public.documenti_fiscali FOR SELECT TO authenticated
 USING(CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'granted')::boolean,false)
  THEN company_id=(SELECT public.get_my_company_id()) AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view') ELSE false END);
CREATE POLICY authorization_billing_imported_read ON public.invoices AS RESTRICTIVE FOR SELECT TO authenticated
 USING(CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'allowed')::boolean,true)
  THEN true ELSE client_id=(SELECT auth.uid())
   OR EXISTS(SELECT 1 FROM public.orders_visibili o WHERE o.id=invoices.order_id AND o.customer_id=(SELECT auth.uid()))
   OR public.authorization_billing_other_read(company_id,'fattura',order_id,id) END);
CREATE POLICY authorization_billing_imported_positive_read ON public.invoices FOR SELECT TO authenticated
 USING(CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'granted')::boolean,false)
  THEN company_id=(SELECT public.get_my_company_id()) AND public.commercial_ancestor_access(company_id,to_jsonb(invoices),'view') ELSE false END);
-- Nullable overlay: NULL preserves the exact existing endpoint decision.
-- Actual row visibility is always required when an override is present.
CREATE FUNCTION public.authorization_billing_document_check(_company uuid,_document uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE context jsonb:=public.authorization_billing_context();d record;decision jsonb;
BEGIN
 IF _action<>ALL(ARRAY['can_view_billing.1','can_view_billing.5','can_view_billing.6','can_view_billing.9']) THEN RETURN false;END IF;
 IF NOT(context?_company::text) THEN RETURN NULL;END IF;
 decision:=context->_company::text->_action;
 IF coalesce((decision->>'overridden')::boolean,false) IS FALSE
  AND coalesce((context->_company::text->'can_view_billing.1'->>'overridden')::boolean,false) IS FALSE THEN RETURN NULL;END IF;
 SELECT tipo,stato INTO d FROM public.documenti_fiscali WHERE id=_document AND company_id=_company AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN false;END IF;
 -- A regular status refresh is source consultation, not recovery of a claim.
 IF _action='can_view_billing.6' AND d.stato<>'in_invio' THEN RETURN true;END IF;
 -- Export was natively permitted to every reader, including payment/accountant
 -- views. An inherited export must not become a general billing requirement.
 IF _action='can_view_billing.9' AND coalesce((decision->>'overridden')::boolean,false) IS FALSE THEN RETURN true;END IF;
 IF _action IN('can_view_billing.5','can_view_billing.6') AND(context->_company::text->'can_view_billing.1'->>'allowed')::boolean IS NOT TRUE THEN RETURN false;END IF;
 RETURN(decision->>'allowed')::boolean IS TRUE;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_document_check(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_document_check(uuid,uuid,text) TO authenticated;
COMMIT;
