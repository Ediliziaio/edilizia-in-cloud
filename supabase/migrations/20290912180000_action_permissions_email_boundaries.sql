-- Additional restrictions only. No native mailbox/document permission, ACL,
-- source predicate or automatic token-refresh command is replaced.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION public.authorization_email_connection_check(_company uuid,_actor uuid,_provider text,_address text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb;existing boolean;
BEGIN
 IF _actor IS NULL OR _company IS NULL OR _provider NOT IN('gmail','outlook','imap') THEN RETURN false;END IF;
 context:=private.authorization_email_context(_actor,_company);
 IF NOT public.authorization_email_overlay(context,_company,'email_caselle.1') THEN RETURN false;END IF;
 IF _address IS NULL THEN
  -- The address is known only after consent. Start may reconnect an existing
  -- account; the callback and atomic writer decide again using the real address.
  RETURN public.authorization_email_overlay(context,_company,'email_caselle.2')
   OR public.authorization_email_overlay(context,_company,'email_caselle.3');
 END IF;
 SELECT EXISTS(SELECT 1 FROM public.email_oauth_connections WHERE company_id=_company
  AND user_id=_actor AND provider=_provider AND lower(email_address)=lower(_address)) INTO existing;
 RETURN public.authorization_email_overlay(context,_company,
  CASE WHEN existing THEN 'email_caselle.3' ELSE 'email_caselle.2' END);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_connection_check(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_connection_check(uuid,uuid,text,text) TO service_role;

-- The original service-only upsert is also used for automatic refresh. Keep
-- it unchanged and give the manual callback its own atomic command.
CREATE FUNCTION public.authorization_email_oauth_connect(p_company_id uuid,p_user_id uuid,p_provider text,
 p_email_address text,p_access_token text,p_refresh_token text,p_expires_at timestamptz,p_scopes text[])
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF p_company_id IS NULL OR p_user_id IS NULL THEN RAISE EXCEPTION 'Email actor unavailable' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||p_company_id::text,0));
 PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=p_user_id ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=p_user_id AND company_id=p_company_id FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=p_user_id AND company_id=p_company_id FOR SHARE;
 IF NOT public.authorization_email_connection_check(p_company_id,p_user_id,p_provider,p_email_address) THEN
  RAISE EXCEPTION 'Email connection operation denied' USING ERRCODE='42501';END IF;
 RETURN public.email_oauth_upsert_connection(p_company_id,p_user_id,p_provider,p_email_address,
  p_access_token,p_refresh_token,p_expires_at,p_scopes);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_oauth_connect(uuid,uuid,text,text,text,text,timestamptz,text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_oauth_connect(uuid,uuid,text,text,text,text,timestamptz,text[]) TO service_role;

-- ODA/RDO are sent through the personal outbox. The verified persisted
-- procurement context, never a request flag, selects the document overlay.
CREATE OR REPLACE FUNCTION public.authorization_email_delivery_check(_company uuid,_outbox uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry public.email_outbox;context jsonb;
BEGIN
 SELECT * INTO entry FROM public.email_outbox WHERE id=_outbox AND company_id=_company;
 IF NOT FOUND THEN RETURN false;END IF;
 IF entry.user_id IS NULL THEN RETURN true;END IF;
 context:=private.authorization_email_context(entry.user_id,_company);
 RETURN public.authorization_email_overlay(context,_company,'email_operativa.5')
  AND(entry.in_reply_to_id IS NULL OR public.authorization_email_overlay(context,_company,'email_operativa.6'))
  AND(entry.procurement_context IS NULL OR(
   public.authorization_email_overlay(context,_company,'email_documenti.1')
   AND public.authorization_email_overlay(context,_company,'email_documenti.2')));
END $fn$;

CREATE FUNCTION private.authorization_document_email_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();context jsonb;
BEGIN
 IF current_user=pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid=TG_RELID))
  OR current_user='service_role' OR actor IS NULL THEN RETURN NEW;END IF;
 IF NEW.procurement_context IS NULL AND(TG_OP='INSERT' OR OLD.procurement_context IS NULL) THEN RETURN NEW;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=actor AND s.company_id=NEW.company_id AND r.key LIKE 'email_documenti.%'
  AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN NEW;END IF;
 context:=private.authorization_email_write_context(NEW.company_id);
 IF NOT public.authorization_email_overlay(context,NEW.company_id,'email_documenti.1')
  OR((NEW.status IS DISTINCT FROM 'draft' OR NEW.procurement_context IS NULL)
   AND NOT public.authorization_email_overlay(context,NEW.company_id,'email_documenti.2')) THEN
  RAISE EXCEPTION 'Document email operation denied' USING ERRCODE='42501';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_document_email_row() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_document_email_row() TO authenticated,service_role;
CREATE TRIGGER zz_authorization_document_email_row BEFORE INSERT OR UPDATE ON public.email_outbox
 FOR EACH ROW EXECUTE FUNCTION private.authorization_document_email_row();

DO $policies$
DECLARE entry record;command text;predicate text;
BEGIN
 FOR entry IN SELECT * FROM(VALUES
  ('company_email_preferences','email_caselle.4'),('company_email_domains','email_caselle.5'),
  ('email_regole','email_operativa.11'),('mittenti_noti','email_operativa.11'),
  ('sequenze','email_operativa.11'),('sequenze_esecuzioni','email_operativa.11'),('sequenze_invii','email_operativa.11'),
  ('notifiche_preferenze','email_operativa.11'),
  ('email_documento_estratto','email_operativa.10'),('email_ddt_carico','email_operativa.10'),
  ('email_scadenza_bozza','email_operativa.10'),('email_opportunita_bozza','email_operativa.10'),
  ('email_evento_bozza','email_operativa.10'),('email_collegamenti','email_operativa.7')
 )t(relation,action) LOOP
  IF to_regclass('public.'||entry.relation) IS NULL THEN RAISE EXCEPTION 'Email dependency missing: %',entry.relation USING ERRCODE='55000';END IF;
  predicate:=format('public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,%L)',entry.action);
  IF entry.action='email_operativa.10' THEN
   predicate:=predicate||' AND public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.1'') AND public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.2'')';
  END IF;
  FOREACH command IN ARRAY ARRAY['INSERT','UPDATE','DELETE'] LOOP
   EXECUTE format('CREATE POLICY authorization_email_action_%s ON public.%I AS RESTRICTIVE FOR %s TO authenticated %s %s',
    lower(command),entry.relation,command,
    CASE WHEN command<>'INSERT' THEN 'USING('||predicate||')' ELSE '' END,
    CASE WHEN command<>'DELETE' THEN 'WITH CHECK('||predicate||')' ELSE '' END);
  END LOOP;
 END LOOP;
 -- Read children narrow their existing tenant/ownership policy. The native
 -- source and module checks still apply to extracted documents and loads.
 FOR entry IN SELECT * FROM(VALUES
  ('email_documento_estratto','email_operativa.2'),('email_ddt_carico','email_operativa.2'),
  ('email_scadenza_bozza','email_operativa.2'),('email_opportunita_bozza','email_operativa.2'),
  ('email_evento_bozza','email_operativa.2'),('email_collegamenti','email_operativa.2'),
  ('email_delivery_log','email_caselle.6'),('email_logs','email_caselle.6'),
  ('deliverability_metriche','email_caselle.6'),('email_regole','email_operativa.11'),('digest_log','email_operativa.11')
 )t(relation,action) LOOP
  EXECUTE format('CREATE POLICY authorization_email_action_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,%L)
    AND(%L<>''email_operativa.2'' OR public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.1'')))',entry.relation,entry.action,entry.action);
 END LOOP;
END $policies$;

-- Resolve attachment/label visibility through the parent instead of
-- trusting a client-supplied path. Existing native ownership still applies.
CREATE POLICY authorization_email_attachment_read ON public.email_attachments AS RESTRICTIVE FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.email_inbox i WHERE i.id=email_attachments.inbox_id)
  OR EXISTS(SELECT 1 FROM public.email_outbox o WHERE o.id=email_attachments.outbox_id));
CREATE POLICY authorization_email_label_read ON public.email_inbox_labels AS RESTRICTIVE FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.email_inbox i WHERE i.id=email_inbox_labels.inbox_id));
DO $children$
DECLARE command text;predicate text;relation text;
BEGIN
 predicate:='EXISTS(SELECT 1 FROM public.email_inbox i WHERE i.id=email_inbox_labels.inbox_id
  AND public.authorization_email_overlay((SELECT public.authorization_email_read_context()),i.company_id,''email_operativa.7''))';
 FOREACH command IN ARRAY ARRAY['INSERT','UPDATE','DELETE'] LOOP
  EXECUTE format('CREATE POLICY authorization_email_label_%s ON public.email_inbox_labels AS RESTRICTIVE FOR %s TO authenticated %s %s',
   lower(command),command,CASE WHEN command<>'INSERT' THEN 'USING('||predicate||')' ELSE '' END,
   CASE WHEN command<>'DELETE' THEN 'WITH CHECK('||predicate||')' ELSE '' END);
  EXECUTE format('CREATE POLICY authorization_email_attachment_%s ON public.email_attachments AS RESTRICTIVE FOR %s TO authenticated %s %s',
   lower(command),command,
   CASE WHEN command<>'INSERT' THEN 'USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'||quote_literal(CASE WHEN command='DELETE' THEN 'email_operativa.8' ELSE 'email_operativa.4' END)||'))' ELSE '' END,
   CASE WHEN command<>'DELETE' THEN 'WITH CHECK(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.4''))' ELSE '' END);
 END LOOP;
 FOREACH relation IN ARRAY ARRAY['email_labels','email_folders'] LOOP
  EXECUTE format('CREATE POLICY authorization_email_folder_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,''email_operativa.1''))',relation);
 END LOOP;
END $children$;

CREATE POLICY authorization_digest_email_parent_read ON public.digest_log AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.1')
  AND public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_operativa.2'));

CREATE POLICY authorization_document_email_event_read ON public.procurement_document_events AS RESTRICTIVE FOR SELECT TO authenticated
 USING(kind<>'email' OR public.authorization_email_overlay((SELECT public.authorization_email_read_context()),company_id,'email_documenti.3'));

CREATE FUNCTION public.authorization_email_storage_overlay(_path text,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();context jsonb;company uuid;referenced boolean:=false;
BEGIN
 IF actor IS NULL THEN RETURN true;END IF;
 -- Most users have no action rules; preserve their exact native Storage policy
 -- and avoid scanning the inbox/outbox for each signed URL or upload.
 context:=private.authorization_email_context(actor,NULL);
 IF context='{}'::jsonb THEN RETURN true;END IF;
 IF _action NOT IN('read','write','delete') THEN RETURN false;END IF;
 FOR company IN SELECT DISTINCT e.company_id FROM(
  SELECT i.company_id FROM public.email_inbox i
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(i.attachments)='array' THEN i.attachments ELSE '[]'::jsonb END)a
   WHERE (i.user_id=actor OR(i.user_id IS NULL AND public.is_email_staff_interno() AND i.company_id=public.get_my_company_id()))
    AND a->>'storage_path'=_path
  UNION ALL
  SELECT o.company_id FROM public.email_outbox o
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.attachments)='array' THEN o.attachments ELSE '[]'::jsonb END)a
   WHERE o.user_id=actor AND a->>'storage_path'=_path
 )e LOOP
  referenced:=true;
  IF NOT public.authorization_email_overlay(context,company,
   CASE _action WHEN 'read' THEN 'email_operativa.2' WHEN 'delete' THEN 'email_operativa.8' ELSE 'email_operativa.4' END)
   OR(_action='read' AND NOT public.authorization_email_overlay(context,company,'email_operativa.1')) THEN RETURN false;END IF;
 END LOOP;
 IF referenced THEN RETURN true;END IF;
 -- Unpersisted uploads use /actor/uuid/file, not a company folder. An explicit
 -- denial in any active company must not be bypassed with an unattached upload.
 FOR company IN SELECT key::uuid FROM jsonb_each(context) LOOP
  IF NOT public.authorization_email_overlay(context,company,CASE _action WHEN 'read' THEN 'email_operativa.2'
   WHEN 'delete' THEN 'email_operativa.8' ELSE 'email_operativa.4' END)
   OR(_action='read' AND NOT public.authorization_email_overlay(context,company,'email_operativa.1')) THEN RETURN false;END IF;
 END LOOP;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_storage_overlay(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_storage_overlay(text,text) TO authenticated,service_role;
CREATE POLICY authorization_email_storage_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING(bucket_id<>'email-attachments' OR public.authorization_email_storage_overlay(name,'read'));
CREATE POLICY authorization_email_storage_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(bucket_id<>'email-attachments' OR public.authorization_email_storage_overlay(name,'write'));
CREATE POLICY authorization_email_storage_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(bucket_id<>'email-attachments' OR public.authorization_email_storage_overlay(name,'write'))
 WITH CHECK(bucket_id<>'email-attachments' OR public.authorization_email_storage_overlay(name,'write'));
CREATE POLICY authorization_email_storage_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(bucket_id<>'email-attachments' OR public.authorization_email_storage_overlay(name,'delete'));
COMMIT;
