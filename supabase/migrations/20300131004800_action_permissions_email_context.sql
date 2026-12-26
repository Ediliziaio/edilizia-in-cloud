-- Personal ownership and commercial source policies stay authoritative.
-- A hierarchy grant never substitutes for mailbox ownership.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_email_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;company record;action record;decisions jsonb;allowed boolean;result jsonb:='{}';
BEGIN
 IF _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=_actor AND(_company IS NULL OR s.company_id=_company)
  AND(r.key LIKE 'email_operativa.%' OR r.key LIKE 'email_caselle.%' OR r.key LIKE 'email_documenti.%')
  AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 FOR company IN SELECT s.company_id::text AS key,snapshot->'companies'->s.company_id::text AS value FROM public.staff_permissions s
  WHERE s.user_id=_actor AND s.company_id IS NOT NULL AND(_company IS NULL OR s.company_id=_company) LOOP
  decisions:='{}';
  FOR action IN SELECT action_id FROM private.authorization_actions
   WHERE action_id LIKE 'email_operativa.%' OR action_id LIKE 'email_caselle.%' OR action_id LIKE 'email_documenti.%' LOOP
   -- This is an overlay on an already authorized native row/command. Its
   -- ownership/source predicate is retained outside this boolean decision.
   allowed:=public.authorization_allowed(snapshot,action.action_id,company.key::uuid,true,true,true,_actor);
   decisions:=decisions||jsonb_build_object(action.action_id,jsonb_build_object('allowed',allowed,
    'granted',allowed AND company.value->'policy'->'actions'->action.action_id->>'decision'='allow'));
  END LOOP;
  result:=result||jsonb_build_object(company.key,decisions);
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_context(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_email_read_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_context(private.authorization_request_actor(),NULL); $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_read_context() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_email_read_context() TO authenticated,service_role;

CREATE FUNCTION public.authorization_email_overlay(_context jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'allowed')::boolean,true); $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_overlay(jsonb,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_email_overlay(jsonb,uuid,text) TO authenticated,service_role;

-- Service-side overlays are usable only AFTER each edge's original verified
-- actor, mailbox ownership, tenant and document/source authorization.
CREATE FUNCTION public.authorization_email_service_check(_company uuid,_actor uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF _actor IS NULL OR _company IS NULL OR NOT EXISTS(SELECT 1 FROM private.authorization_actions
  WHERE action_id=_action AND(action_id LIKE 'email_operativa.%' OR action_id LIKE 'email_caselle.%' OR action_id LIKE 'email_documenti.%')) THEN RETURN false;END IF;
 RETURN public.authorization_email_overlay(private.authorization_email_context(_actor,_company),_company,_action);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_service_check(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_service_check(uuid,uuid,text) TO service_role;

CREATE FUNCTION public.authorization_email_delivery_check(_company uuid,_outbox uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry public.email_outbox;context jsonb;
BEGIN
 SELECT * INTO entry FROM public.email_outbox WHERE id=_outbox AND company_id=_company;
 IF NOT FOUND THEN RETURN false;END IF;
 -- System-origin delivery keeps its native route and commercial checks.
 IF entry.user_id IS NULL THEN RETURN true;END IF;
 context:=private.authorization_email_context(entry.user_id,_company);
 RETURN public.authorization_email_overlay(context,_company,'email_operativa.5')
  AND(entry.in_reply_to_id IS NULL OR public.authorization_email_overlay(context,_company,'email_operativa.6'));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_delivery_check(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_delivery_check(uuid,uuid) TO service_role;

-- Existing permissive ownership/membership and restrictive source policies
-- remain in force. Inherited users build no authorization snapshot.
DO $policies$
DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['email_inbox','email_outbox','email_threads'] LOOP
  EXECUTE format('CREATE POLICY authorization_email_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.1'')
    AND public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.2''))',relation);
 END LOOP;
 FOREACH relation IN ARRAY ARRAY['email_labels','email_folders'] LOOP
  EXECUTE format('CREATE POLICY authorization_email_filing_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated
   WITH CHECK(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.7''))',relation);
  EXECUTE format('CREATE POLICY authorization_email_filing_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated
   USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.7''))
   WITH CHECK(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.7''))',relation);
  EXECUTE format('CREATE POLICY authorization_email_filing_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated
   USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.7''))',relation);
 END LOOP;
END $policies$;
CREATE POLICY authorization_email_connections_read ON public.email_oauth_connections AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_caselle.1'));
CREATE POLICY authorization_email_connections_insert ON public.email_oauth_connections AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_caselle.2'));
CREATE POLICY authorization_email_connections_update ON public.email_oauth_connections AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_caselle.3'))
 WITH CHECK(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_caselle.3'));
CREATE POLICY authorization_email_connections_delete ON public.email_oauth_connections AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_caselle.3'));
CREATE POLICY authorization_email_drafts_insert ON public.email_outbox AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.4')
  AND(status='draft' OR public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.5'))
  AND(in_reply_to_id IS NULL OR public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.6')));
CREATE POLICY authorization_email_drafts_update ON public.email_outbox AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.4'))
 WITH CHECK(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.4')
  AND(status='draft' OR public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.5'))
  AND(in_reply_to_id IS NULL OR public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.6')));
CREATE POLICY authorization_email_drafts_delete ON public.email_outbox AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.8'));
-- Tokens, storage, delivery and native RPC fences are verified separately.
-- No binding is activated by this migration.
COMMIT;
