-- Confirmation is a mutation. Existing child SELECT policies use actions1/2;
-- denying confirmation or financial readonly must not remove those readers.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_email_confirmation_read_granted(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();snapshot jsonb;
BEGIN
 IF actor IS NULL OR NOT private.authorization_email_settings_eligible(_company,actor,'company')THEN RETURN false;END IF;
 IF coalesce((_context->_company::text->'email_operativa.10'->>'granted')::boolean,false)THEN RETURN true;END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF snapshot->'companies'->_company::text->'policy'->'actions'->'email_operativa.10'->>'decision'IS DISTINCT FROM 'allow'THEN RETURN false;END IF;
 -- Only this finite source reader evaluates a read capability. The registry,
 -- real snapshot and every confirmation/mutation keep read_only_blocked=true.
 snapshot:=jsonb_set(snapshot,ARRAY['actions','email_operativa.10','read_only_blocked'],'false'::jsonb);
 RETURN public.authorization_allowed(snapshot,'email_operativa.10',_company,false,true,true,actor);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_confirmation_read_granted(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_confirmation_read_granted(jsonb,uuid) TO authenticated;
DO $reader$
DECLARE native record;body text;
BEGIN
 SELECT oid,prosrc,proacl,prosecdef,pg_get_functiondef(oid)definition INTO native FROM pg_proc WHERE oid='public.authorization_email_confirmation_visible(uuid,uuid,text,uuid)'::regprocedure;
 IF md5(native.prosrc)<>'f15987b23b0009007b0b9346fcbc2429' THEN RAISE EXCEPTION 'Confirmation source reader drift' USING ERRCODE='55000';END IF;
 body:=replace(native.prosrc,E'\n OR NOT public.authorization_email_overlay(context,_company,''email_operativa.10'')','');
 body:=replace(body,E'positive:=coalesce((context->_company::text->''email_operativa.10''->>''granted'')::boolean,false)\n AND public.authorization_email_confirmation_granted(context,_company);','positive:=public.authorization_email_confirmation_read_granted(context,_company);');
 IF body=native.prosrc THEN RAISE EXCEPTION 'Confirmation reader anchor absent' USING ERRCODE='55000';END IF;
 EXECUTE replace(native.definition,native.prosrc,body);
 IF(SELECT proacl FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.proacl OR(SELECT prosecdef FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.prosecdef THEN RAISE EXCEPTION 'Confirmation source ACL changed' USING ERRCODE='55000';END IF;
END $reader$;
COMMIT;
