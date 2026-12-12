-- Personal IMAP connection commands keep their native encryption, ownership,
-- tenant resolution and payload. Background OAuth refresh is not a manual edit.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_email_connection_guard(_company uuid,_existing uuid,_address text,_provider text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();target uuid;target_company uuid:=_company;action text;context jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL THEN RAISE EXCEPTION 'Email actor unavailable' USING ERRCODE='42501';END IF;
 IF _existing IS NOT NULL THEN
  SELECT id,company_id INTO target,target_company FROM public.email_oauth_connections WHERE id=_existing AND user_id=actor;
  IF target IS NULL OR NOT public.user_can_access_company(target_company) THEN
   RAISE EXCEPTION 'Email connection unavailable' USING ERRCODE='42501';END IF;
 ELSE
  SELECT id INTO target FROM public.email_oauth_connections WHERE company_id=_company AND user_id=actor
   AND provider=_provider AND lower(email_address)=lower(_address) LIMIT 1;
 END IF;
 action:=CASE WHEN target IS NULL THEN 'email_caselle.2' ELSE 'email_caselle.3' END;
 context:=private.authorization_email_write_context(target_company);
 IF NOT public.authorization_email_overlay(context,target_company,'email_caselle.1')
  OR NOT public.authorization_email_overlay(context,target_company,action) THEN
  RAISE EXCEPTION 'Email connection operation denied' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_connection_guard(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
-- Only the existing native owner command may call this internal guard.

DO $native$
DECLARE native record;body text;
BEGIN
 SELECT p.oid,p.prosrc,p.prosecdef,p.proacl,pg_get_functiondef(p.oid) AS definition INTO native FROM pg_proc p
 WHERE oid=to_regprocedure('public.email_imap_upsert_connection(text,text,integer,boolean,text,text,integer,boolean,text,text,uuid,uuid)');
 IF native.oid IS NULL OR NOT native.prosecdef OR md5(native.prosrc)<>'9bfd80ca1c06291df04acf0e7eab9a72' THEN
  RAISE EXCEPTION 'Native personal mailbox command drift (%)',md5(native.prosrc) USING ERRCODE='55000';END IF;
 IF length(native.prosrc)-length(replace(native.prosrc,'  IF p_password IS NOT NULL AND length(p_password) > 0 THEN',''))
  <>length('  IF p_password IS NOT NULL AND length(p_password) > 0 THEN') THEN
  RAISE EXCEPTION 'Native mailbox authorization anchor changed' USING ERRCODE='55000';END IF;
 body:=replace(native.prosrc,'  IF p_password IS NOT NULL AND length(p_password) > 0 THEN',
  '  PERFORM private.authorization_email_connection_guard(v_company_id,p_existing_id,p_email_address,''imap'');'
  ||chr(10)||'  IF p_password IS NOT NULL AND length(p_password) > 0 THEN');
 EXECUTE replace(native.definition,native.prosrc,body);
 IF(SELECT proacl FROM pg_proc WHERE oid=native.oid) IS DISTINCT FROM native.proacl
  OR NOT(SELECT prosecdef FROM pg_proc WHERE oid=native.oid) THEN RAISE EXCEPTION 'Native mailbox privileges changed' USING ERRCODE='55000';END IF;
END $native$;
COMMIT;
