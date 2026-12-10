-- LOCAL CANDIDATE. Append as the new isolated PostgREST pre-request hook.
-- Does not replace policies, table grants, or a previously configured hook.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $existing_hook$
DECLARE configured text;
BEGIN
 SELECT split_part(setting,'=',2) INTO configured FROM pg_db_role_setting s
 CROSS JOIN LATERAL unnest(s.setconfig)setting
 WHERE s.setrole IN(0,(SELECT oid FROM pg_roles WHERE rolname='authenticator'))
 AND s.setdatabase IN(0,(SELECT oid FROM pg_database WHERE datname=current_database()))
 AND setting LIKE'pgrst.db_pre_request=%'LIMIT 1;
 IF nullif(configured,'')IS NOT NULL AND configured<>'public.os360_request_guard' THEN
 RAISE EXCEPTION 'Existing pre-request hook requires explicit chaining' USING ERRCODE='55000';END IF;
END $existing_hook$;
CREATE OR REPLACE FUNCTION private.os360_request_guard()RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE claims jsonb:=auth.jwt(); sql_role text:=current_setting('role',true); uid uuid:=auth.uid(); sid uuid;headers jsonb;company_header text;company uuid;
BEGIN
 -- PostgREST verifies the token signature and selects the SQL role before this hook.
 -- An editable user_metadata value is never an authority input.
 IF sql_role='anon' AND coalesce(claims->>'role','anon')='anon' THEN RETURN;END IF;
 IF sql_role='service_role' AND claims->>'role'='service_role' THEN RETURN;END IF;
 IF sql_role<>'authenticated' OR claims->>'role'IS DISTINCT FROM'authenticated' OR uid IS NULL THEN
 RAISE EXCEPTION 'Sessione non autorizzata' USING ERRCODE='42501';END IF;
 BEGIN sid:=nullif(claims->>'session_id','')::uuid;EXCEPTION WHEN invalid_text_representation THEN sid:=NULL;END;
 IF sid IS NULL OR NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
 WHERE s.id=sid AND s.user_id=uid AND(s.not_after IS NULL OR s.not_after>now())AND(u.banned_until IS NULL OR u.banned_until<=now()))
 OR coalesce(public.utente_bloccato(),true) THEN
 RAISE EXCEPTION 'Sessione scaduta, bloccata o revocata' USING ERRCODE='42501';END IF;
 BEGIN headers:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;EXCEPTION WHEN invalid_text_representation THEN
 RAISE EXCEPTION 'Contesto richiesta non valido' USING ERRCODE='42501';END;
 IF headers?'x-azienda-scheda' THEN
 company_header:=headers->>'x-azienda-scheda';
 IF company_header IS NULL OR company_header!~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
 RAISE EXCEPTION 'Azienda richiesta non valida' USING ERRCODE='42501';END IF;
 company:=company_header::uuid;
 IF public.get_effective_company_id()IS DISTINCT FROM company OR NOT coalesce(public.user_can_access_company(company),false) THEN
 RAISE EXCEPTION 'Azienda richiesta non autorizzata' USING ERRCODE='42501';END IF;
 END IF;
END $$;
REVOKE ALL ON FUNCTION private.os360_request_guard()FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.os360_request_guard()TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.os360_request_guard()RETURNS void
LANGUAGE SQL SECURITY INVOKER BEGIN ATOMIC SELECT private.os360_request_guard();END;
REVOKE ALL ON FUNCTION public.os360_request_guard()FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.os360_request_guard()TO anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
