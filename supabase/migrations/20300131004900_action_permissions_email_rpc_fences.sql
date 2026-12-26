-- Retain native mailbox/source predicates in both factory readers.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Ingresso: le due forme dello smistamento (ramo ristretto o corpo ufficiale) e gli OID.
CREATE OR REPLACE FUNCTION private.authorization_native_dispatch_shape(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(
  regexp_replace(_source,'private\.commercial_raw_rpc_([0-9]+)\(','private.commercial_rls_rpc_\1(','g'),
  '(commercial_(guard|rls)_rpc_)[0-9]+','\1OID','g')
$function$;
-- Corpo: le chiamate senza prefisso di schema (public.x( / private.x( / x( sono la stessa forma).
CREATE OR REPLACE FUNCTION private.authorization_native_unqualified(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(_source,'(public|private)\.([a-z_][a-z0-9_]*)\(','\2(','g')
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_dispatch_shape(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
CREATE VIEW private.authorization_email_inbox WITH(security_invoker=true,security_barrier=true) AS
 SELECT * FROM public.email_inbox WHERE
 public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.1')
 AND public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.2');
CREATE VIEW private.authorization_email_outbox WITH(security_invoker=true,security_barrier=true) AS
 SELECT * FROM public.email_outbox WHERE
 public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.1')
 AND public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.2');
REVOKE ALL ON private.authorization_email_inbox,private.authorization_email_outbox FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.authorization_email_inbox,private.authorization_email_outbox TO authenticated,service_role;

DO $readers$
DECLARE target record;entry regprocedure;kind text;native record;body text;definition text;acl aclitem[];
BEGIN
 FOR target IN SELECT * FROM(VALUES
 ('public.email_folder_counts(uuid[])','f7e647252588b8b39052aa243f2ac046'),
 ('public.email_list_threads(text,uuid,text,text,text,text,text,boolean,boolean,boolean,timestamptz,timestamptz,integer,integer)','1e7c87ac726069594765b83f5b4ed2d6')) t(signature,hash) LOOP
  entry:=to_regprocedure(target.signature);
  IF entry IS NULL THEN RAISE EXCEPTION 'Native email reader missing' USING ERRCODE='55000';END IF;
  FOREACH kind IN ARRAY ARRAY['commercial_raw_rpc_','commercial_rls_rpc_'] LOOP
   SELECT p.oid,p.prosrc,p.prosecdef,p.proacl,pg_get_functiondef(p.oid) AS definition INTO native
   FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND p.proname=kind||entry::oid::text;
   IF native.oid IS NULL OR native.prosecdef IS DISTINCT FROM(kind='commercial_raw_rpc_') OR md5(native.prosrc)<>target.hash THEN
    RAISE EXCEPTION 'Native email reader drift: % (%)',target.signature,md5(native.prosrc) USING ERRCODE='55000';END IF;
   body:=replace(replace(native.prosrc,'public.email_inbox','private.authorization_email_inbox'),'public.email_outbox','private.authorization_email_outbox');
   IF target.signature LIKE 'public.email_list_threads%' THEN
    body:=replace(body,'WHERE i.user_id = auth.uid()',$search$WHERE i.user_id = auth.uid()
     AND ((nullif(btrim(p_search_text),'') IS NULL AND nullif(btrim(p_from),'') IS NULL
      AND nullif(btrim(p_to),'') IS NULL AND nullif(btrim(p_subject),'') IS NULL AND p_category IS NULL
      AND NOT coalesce(p_has_attachment,false) AND NOT coalesce(p_has_star,false) AND NOT coalesce(p_is_unread,false)
      AND p_before IS NULL AND p_after IS NULL)
      OR public.authorization_email_overlay((SELECT public.authorization_email_read_context()),i.company_id,'email_operativa.3'))$search$);
   END IF;
   IF body=native.prosrc THEN RAISE EXCEPTION 'Native email reader patch absent' USING ERRCODE='55000';END IF;
   EXECUTE replace(native.definition,native.prosrc,body);
   IF(SELECT proacl FROM pg_proc WHERE oid=native.oid) IS DISTINCT FROM native.proacl THEN RAISE EXCEPTION 'Email reader ACL changed' USING ERRCODE='55000';END IF;
  END LOOP;
 END LOOP;
END $readers$;

CREATE FUNCTION public.authorization_email_message_guard(_id uuid,_kind text,_action text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();company uuid;context jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=actor AND r.key LIKE 'email_operativa.%' AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN;END IF;
 IF _kind='message' THEN SELECT company_id INTO company FROM public.email_inbox WHERE id=_id;
 ELSIF _kind='thread' THEN SELECT company_id INTO company FROM public.email_threads WHERE id=_id;
 ELSE RAISE EXCEPTION 'Unknown email resource' USING ERRCODE='22023';END IF;
 IF company IS NULL THEN RAISE EXCEPTION 'Email resource unavailable' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=actor AND company_id=company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=actor AND company_id=company FOR SHARE;
 context:=private.authorization_email_context(actor,company);
 IF _action<>ALL(ARRAY['email_operativa.7','email_operativa.8'])
  OR NOT public.authorization_email_overlay(context,company,'email_operativa.1')
  OR NOT public.authorization_email_overlay(context,company,'email_operativa.2')
  OR NOT public.authorization_email_overlay(context,company,_action) THEN
  RAISE EXCEPTION 'Email operation denied' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_message_guard(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_message_guard(uuid,text,text) TO authenticated,service_role;
-- Public invoker dispatchers keep their exact native branches. Normalize only
-- the factory's generated decimal OID suffix before checking their source.
DO $fences$
DECLARE target record;native record;normalized text;body text;
BEGIN
 FOR target IN SELECT * FROM(VALUES
 ('public.email_inbox_toggle_flag(uuid,text,boolean)','fa5d65b7ef04d05e7d54d2870ff043bc',
  $guard$PERFORM public.authorization_email_message_guard($1,'message',CASE WHEN $2 IN('archived','trashed') THEN 'email_operativa.8' ELSE 'email_operativa.7' END);$guard$),
 ('public.email_mark_thread_read(uuid)','2458df6c486bc1875d2e19493be4b9a5',
  $guard$PERFORM public.authorization_email_message_guard($1,'thread','email_operativa.7');$guard$)) t(signature,hash,prefix) LOOP
  SELECT p.oid,p.prosrc,p.prosecdef,p.proacl,pg_get_functiondef(p.oid) AS definition INTO native
  FROM pg_proc p WHERE oid=to_regprocedure(target.signature);
  -- Dopo 20290823151000 l'ingresso può mandare i ristretti al corpo ufficiale: stessa forma rivista.
  normalized:=private.authorization_native_dispatch_shape(native.prosrc);
  IF native.oid IS NULL OR native.prosecdef OR md5(normalized)<>target.hash OR strpos(upper(native.prosrc),'BEGIN')>3 THEN
   RAISE EXCEPTION 'Native email dispatcher drift: % (%)',target.signature,md5(normalized) USING ERRCODE='55000';END IF;
  body:=regexp_replace(native.prosrc,'BEGIN','BEGIN '||target.prefix,'i');
  EXECUTE replace(native.definition,native.prosrc,body);
  IF(SELECT proacl FROM pg_proc WHERE oid=native.oid) IS DISTINCT FROM native.proacl OR(SELECT prosecdef FROM pg_proc WHERE oid=native.oid) THEN
   RAISE EXCEPTION 'Native email dispatcher privileges changed' USING ERRCODE='55000';END IF;
 END LOOP;
END $fences$;

CREATE FUNCTION private.authorization_email_message_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE before_row jsonb;after_row jsonb;
BEGIN
 IF current_user=pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid=TG_RELID))
  OR current_user='service_role' THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 -- A fresh actor check, not an is_auto/client flag, authorizes native writers.
 IF TG_OP='DELETE' THEN
  PERFORM public.authorization_email_message_guard(OLD.id,'message','email_operativa.8');RETURN OLD;
 END IF;
 IF(NEW.id,NEW.company_id,NEW.user_id,NEW.oauth_connection_id)
  IS DISTINCT FROM(OLD.id,OLD.company_id,OLD.user_id,OLD.oauth_connection_id) THEN
  RAISE EXCEPTION 'Email identity cannot change' USING ERRCODE='42501';END IF;
 before_row:=to_jsonb(OLD);after_row:=to_jsonb(NEW);
 IF(before_row-ARRAY['updated_at','is_archived','is_trashed','mailbox_folder'])
  IS DISTINCT FROM(after_row-ARRAY['updated_at','is_archived','is_trashed','mailbox_folder']) THEN
  PERFORM public.authorization_email_message_guard(OLD.id,'message','email_operativa.7');
 END IF;
 IF(before_row->'is_archived',before_row->'is_trashed',before_row->'mailbox_folder')
  IS DISTINCT FROM(after_row->'is_archived',after_row->'is_trashed',after_row->'mailbox_folder') THEN
  PERFORM public.authorization_email_message_guard(OLD.id,'message','email_operativa.8');
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_message_row() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_email_message_row() TO authenticated,service_role;
CREATE TRIGGER authorization_email_message_row BEFORE UPDATE OR DELETE ON public.email_inbox
 FOR EACH ROW EXECUTE FUNCTION private.authorization_email_message_row();
CREATE POLICY authorization_email_message_delete ON public.email_inbox AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.8'));

-- Serialize a personal draft/queue mutation with permission revocation, then
-- decide again after the lock. RLS still owns mailbox/source authorization.
-- Provider status updates and automatic document mail retain their native
-- service/owner route; client-supplied status or JSON cannot select that route.
CREATE FUNCTION private.authorization_email_write_context(_company uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();
BEGIN
 IF actor IS NULL OR _company IS NULL THEN RAISE EXCEPTION 'Email actor unavailable' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=actor AND company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=actor AND company_id=_company FOR SHARE;
 RETURN private.authorization_email_context(actor,_company);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_write_context(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_email_write_context(uuid) TO authenticated,service_role;
CREATE FUNCTION private.authorization_email_outbox_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();company uuid;context jsonb;actions text[];action text;
BEGIN
 IF current_user=pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid=TG_RELID))
  OR current_user='service_role' THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 IF TG_OP='UPDATE' AND(NEW.id,NEW.company_id,NEW.user_id) IS DISTINCT FROM(OLD.id,OLD.company_id,OLD.user_id) THEN
  RAISE EXCEPTION 'Email draft identity cannot change' USING ERRCODE='42501';END IF;
 IF TG_OP='DELETE' THEN company:=OLD.company_id;actions:=ARRAY['email_operativa.8'];
 ELSE
  company:=NEW.company_id;actions:=ARRAY['email_operativa.4'];
  IF NEW.status IS DISTINCT FROM 'draft' THEN actions:=actions||'email_operativa.5'::text;END IF;
  IF NEW.in_reply_to_id IS NOT NULL THEN actions:=actions||'email_operativa.6'::text;END IF;
 END IF;
 -- No new snapshot or lock for inherited users, including personal replies
 -- initiated by the document composer outside the mailbox route.
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=actor AND s.company_id=company AND r.key LIKE 'email_operativa.%'
   AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
 END IF;
 context:=private.authorization_email_write_context(company);
 FOREACH action IN ARRAY actions LOOP
  IF NOT public.authorization_email_overlay(context,company,action) THEN
   RAISE EXCEPTION 'Email draft operation denied' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_outbox_row() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_email_outbox_row() TO authenticated,service_role;
CREATE TRIGGER authorization_email_outbox_row BEFORE INSERT OR UPDATE OR DELETE ON public.email_outbox
 FOR EACH ROW EXECUTE FUNCTION private.authorization_email_outbox_row();
COMMIT;
