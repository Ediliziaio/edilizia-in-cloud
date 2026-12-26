-- Ledger operations retain native invoker RLS and source-aware callbacks.
-- The new read grant does not grant invoice, banking or mutation authority.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Command-only executor: inherits ordinary authenticated ACL/RLS, cannot log in
-- or bypass RLS, and is never granted to authenticated or another client role.
CREATE ROLE eic_ledger_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_ledger_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_ledger_executor;
GRANT USAGE ON SCHEMA public,private TO eic_ledger_executor;
INSERT INTO private.authorization_actions(action_id,resource,label,area,legacy_view,mutation,read_only_blocked)
 VALUES('can_view_prima_nota.5','Prima Nota e Contabilità','Eliminare registrazione consentita',
 'Finanza e contabilità',NULL,true,true) ON CONFLICT(action_id) DO NOTHING;

CREATE FUNCTION private.authorization_ledger_allowed(_snapshot jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=(_snapshot->>'user_id')::uuid;native boolean;eligible boolean;
BEGIN
 IF _action<>ALL(ARRAY['can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.3','can_view_prima_nota.4','can_view_prima_nota.5']) THEN RETURN false;END IF;
 native:=CASE WHEN _action='can_view_prima_nota.1' THEN
  public.has_permission_for_company(actor,'can_view_prima_nota',_company) OR public.user_can_read_accountant_company(_company)
 WHEN _action IN('can_view_prima_nota.4','can_view_prima_nota.5') THEN
  public.e_amministratore_di(_company) OR public.has_role(actor,'super_admin'::public.app_role) OR public.user_can_write_accountant_company(_company)
 ELSE public.has_permission_for_company(actor,'can_view_prima_nota',_company) OR public.user_can_write_accountant_company(_company) END;
 eligible:=(native OR private.authorization_sedi_grant_eligible(_company,actor,'company'))
  AND(_action='can_view_prima_nota.1' OR NOT public.utente_sola_lettura(_company));
 RETURN public.authorization_allowed(_snapshot,_action,_company,native,eligible,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_ledger_allowed(jsonb,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.authorization_ledger_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;company record;action text;
 result jsonb:='{}';decisions jsonb;allowed boolean;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=actor AND r.key=ANY(ARRAY['can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.3','can_view_prima_nota.4','can_view_prima_nota.5'])
  AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(actor,NULL);
 FOR company IN SELECT key,value FROM jsonb_each(snapshot->'companies') LOOP
  decisions:='{}';
  FOREACH action IN ARRAY ARRAY['can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.3','can_view_prima_nota.4','can_view_prima_nota.5'] LOOP
   allowed:=private.authorization_ledger_allowed(snapshot,company.key::uuid,action);
   decisions:=decisions||jsonb_build_object(action,jsonb_build_object('allowed',allowed,
    'granted',allowed AND company.value->'policy'->'actions'->action->>'decision'='allow'));
  END LOOP;
  result:=result||jsonb_build_object(company.key,decisions);
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_ledger_context() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_context() TO authenticated,service_role;

CREATE FUNCTION public.authorization_ledger_overlay(_context jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT coalesce((_context->_company::text->_action->>'allowed')::boolean,true);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_ledger_overlay(jsonb,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_overlay(jsonb,uuid,text) TO authenticated,service_role;

CREATE POLICY authorization_ledger_read ON public.prima_nota_entries AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.1'));
CREATE POLICY authorization_ledger_insert ON public.prima_nota_entries AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.2'));
CREATE POLICY authorization_ledger_update ON public.prima_nota_entries AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.3'))
 WITH CHECK(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.3'));
CREATE POLICY authorization_ledger_delete ON public.prima_nota_entries AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.5'));
CREATE POLICY authorization_ledger_explicit_read ON public.prima_nota_entries FOR SELECT TO authenticated
 USING(company_id=(SELECT public.get_my_company_id())
  AND coalesce(((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.1'->>'granted')::boolean,false));

-- Positive manual writes still need row consultation and every original
-- restrictive source policy. No other financial table receives a grant.
CREATE POLICY authorization_ledger_explicit_insert ON public.prima_nota_entries FOR INSERT TO eic_ledger_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id())
  AND coalesce(((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.2'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_explicit_update ON public.prima_nota_entries FOR UPDATE TO eic_ledger_executor
 USING(company_id=(SELECT public.get_my_company_id())
  AND coalesce(((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.3'->>'granted')::boolean,false))
 WITH CHECK(company_id=(SELECT public.get_my_company_id())
  AND coalesce(((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.3'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_explicit_delete ON public.prima_nota_entries FOR DELETE TO eic_ledger_executor
 USING(company_id=(SELECT public.get_my_company_id())
  AND coalesce(((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.5'->>'granted')::boolean,false));

-- Original business bodies, writes, report readers and callback privileges
-- remain unchanged. Bindings stay unavailable until their complete paths,
-- source operations, storage and UI have been verified.
COMMIT;
