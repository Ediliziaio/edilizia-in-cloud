-- Disposable canonical database only: real Auth, ownership/source RLS and
-- native reader/flag dispatchers. No provider, token or customer data. Rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af230000-0000-4000-a000-000000000001','Email permission laboratory','email-lab@example.test','active','comped','native'),
 ('af230000-0000-4000-a000-000000000002','Foreign email laboratory','email-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES
 ('af230000-0000-4000-a000-000000000010','email-office@example.test'),
 ('af230000-0000-4000-a000-000000000011','email-colleague@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000001','Synthetic','Email','email-office@example.test',false),
 ('af230000-0000-4000-a000-000000000011','af230000-0000-4000-a000-000000000001','Synthetic','Colleague','email-colleague@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES
 ('af230000-0000-4000-a000-000000000010','company_staff'),('af230000-0000-4000-a000-000000000011','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_marketing_email,only_assigned)
 VALUES('af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000001',false,true,true,false),
 ('af230000-0000-4000-a000-000000000011','af230000-0000-4000-a000-000000000001',false,true,true,false);
INSERT INTO private.commercial_access_serialization(company_id) VALUES
 ('af230000-0000-4000-a000-000000000001'),('af230000-0000-4000-a000-000000000002');
INSERT INTO public.email_oauth_connections(id,company_id,user_id,provider,email_address) VALUES
 ('af230000-0000-4000-a000-000000000020','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010','imap','email-office@example.test'),
 ('af230000-0000-4000-a000-000000000021','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000011','gmail','email-colleague@example.test');
INSERT INTO public.email_threads(id,company_id,user_id,subject_normalized) VALUES
 ('af230000-0000-4000-a000-000000000030','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010','Synthetic owned thread'),
 ('af230000-0000-4000-a000-000000000031','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000011','Synthetic private colleague');
INSERT INTO public.email_inbox(id,company_id,user_id,oauth_connection_id,thread_id,from_email,to_email,subject,raw_text,received_at,mailbox_folder,is_read,is_starred,is_archived,is_trashed) VALUES
 ('af230000-0000-4000-a000-000000000040','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000020','af230000-0000-4000-a000-000000000030','sender@example.test','email-office@example.test','Synthetic owned message','Private synthetic content','2026-01-01','inbox',false,false,false,false),
 ('af230000-0000-4000-a000-000000000041','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000011','af230000-0000-4000-a000-000000000021','af230000-0000-4000-a000-000000000031','sender@example.test','email-colleague@example.test','Synthetic colleague message','Other private synthetic content','2026-01-01','inbox',false,false,false,false);
INSERT INTO public.email_outbox(id,company_id,user_id,to_emails,subject,status) VALUES
 ('af230000-0000-4000-a000-000000000050','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010',ARRAY['recipient@example.test'],'Synthetic draft','draft');
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af230000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $inherited$
BEGIN
 IF public.authorization_email_read_context()<>'{}'::jsonb THEN RAISE EXCEPTION 'EIC_EMAIL_INHERITED_CONTEXT';END IF;
 IF(SELECT count(*) FROM public.email_inbox)<>1 OR(SELECT count(*) FROM public.email_threads)<>1
  OR(SELECT count(*) FROM public.email_outbox)<>1 THEN RAISE EXCEPTION 'EIC_EMAIL_NATIVE_OWNERSHIP';END IF;
 IF(SELECT count(*) FROM public.email_list_threads())<>1
  OR NOT EXISTS(SELECT 1 FROM public.email_folder_counts(NULL) WHERE folder_key='inbox' AND total=1)
  THEN RAISE EXCEPTION 'EIC_EMAIL_INHERITED_NATIVE_READER';END IF;
 IF NOT public.email_inbox_toggle_flag('af230000-0000-4000-a000-000000000040','starred',true)
  THEN RAISE EXCEPTION 'EIC_EMAIL_INHERITED_NATIVE_FLAG';END IF;
 IF public.email_imap_upsert_connection('email-office@example.test','imap.example.test',993,true,'email-office@example.test','smtp.example.test',465,true,NULL,'custom','af230000-0000-4000-a000-000000000020','af230000-0000-4000-a000-000000000001')
  IS DISTINCT FROM 'af230000-0000-4000-a000-000000000020'::uuid THEN RAISE EXCEPTION 'EIC_EMAIL_INHERITED_NATIVE_RECONNECT';END IF;
END $inherited$;
RESET ROLE;
SAVEPOINT visibility;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"email_operativa.2":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af230000-0000-4000-a000-000000000010' AND company_id='af230000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $read_denial$
BEGIN
 IF EXISTS(SELECT 1 FROM public.email_inbox) OR EXISTS(SELECT 1 FROM public.v_my_email_inbox)
  OR EXISTS(SELECT 1 FROM public.email_outbox) OR EXISTS(SELECT 1 FROM public.email_threads)
  OR EXISTS(SELECT 1 FROM public.email_list_threads()) OR EXISTS(SELECT 1 FROM public.email_folder_counts(NULL))
  THEN RAISE EXCEPTION 'EIC_EMAIL_NATIVE_READ_DENIAL_BYPASS';END IF;
END $read_denial$;
RESET ROLE;
ROLLBACK TO visibility;
RELEASE visibility;
SAVEPOINT flagging;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"email_operativa.3":{"decision":"deny","scope":"company"},"email_operativa.7":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af230000-0000-4000-a000-000000000010' AND company_id='af230000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $flag_denial$
DECLARE denied boolean:=false;
BEGIN
 IF(SELECT count(*) FROM public.email_list_threads())<>1
  OR EXISTS(SELECT 1 FROM public.email_list_threads(p_search_text=>'Synthetic')) THEN RAISE EXCEPTION 'EIC_EMAIL_SEARCH_NOT_INDEPENDENT';END IF;
 BEGIN PERFORM public.email_inbox_toggle_flag('af230000-0000-4000-a000-000000000040','starred',false);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_EMAIL_NATIVE_FLAG_DENIAL';END IF;
 denied:=false;BEGIN PERFORM public.email_mark_thread_read('af230000-0000-4000-a000-000000000030');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_EMAIL_NATIVE_THREAD_READ_DENIAL';END IF;
 denied:=false;BEGIN UPDATE public.email_inbox SET is_starred=false WHERE id='af230000-0000-4000-a000-000000000040';
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_EMAIL_RAW_FLAG_DENIAL';END IF;
END $flag_denial$;
RESET ROLE;
ROLLBACK TO flagging;
RELEASE flagging;
SAVEPOINT archiving;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"email_operativa.8":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af230000-0000-4000-a000-000000000010' AND company_id='af230000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $archive_denial$
DECLARE denied boolean:=false;
BEGIN
 PERFORM public.email_inbox_toggle_flag('af230000-0000-4000-a000-000000000040','starred',false);
 BEGIN UPDATE public.email_inbox SET is_archived=true WHERE id='af230000-0000-4000-a000-000000000040';
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_EMAIL_RAW_ARCHIVE_DENIAL';END IF;
 DELETE FROM public.email_inbox WHERE id='af230000-0000-4000-a000-000000000040';
 IF NOT EXISTS(SELECT 1 FROM public.email_inbox WHERE id='af230000-0000-4000-a000-000000000040') THEN RAISE EXCEPTION 'EIC_EMAIL_RAW_DELETE_DENIAL';END IF;
END $archive_denial$;
RESET ROLE;
ROLLBACK TO archiving;
RELEASE archiving;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"email_operativa.4":{"decision":"deny","scope":"company"},"email_operativa.5":{"decision":"deny","scope":"company"},"email_operativa.9":{"decision":"deny","scope":"company"},"email_caselle.3":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af230000-0000-4000-a000-000000000010' AND company_id='af230000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $draft_and_service$
DECLARE denied boolean:=false;
BEGIN
 BEGIN INSERT INTO public.email_outbox(company_id,user_id,to_emails,subject,status)
  VALUES('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010',ARRAY['recipient@example.test'],'Forbidden draft','draft');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_EMAIL_DRAFT_INSERT_DENIAL';END IF;
 UPDATE public.email_outbox SET subject='Forbidden edit' WHERE id='af230000-0000-4000-a000-000000000050';
 IF EXISTS(SELECT 1 FROM public.email_outbox WHERE subject='Forbidden edit') THEN RAISE EXCEPTION 'EIC_EMAIL_DRAFT_UPDATE_DENIAL';END IF;
 DELETE FROM public.email_oauth_connections WHERE id='af230000-0000-4000-a000-000000000020';
 IF NOT EXISTS(SELECT 1 FROM public.email_oauth_connections WHERE id='af230000-0000-4000-a000-000000000020') THEN RAISE EXCEPTION 'EIC_EMAIL_CONNECTION_DELETE_DENIAL';END IF;
 denied:=false;BEGIN PERFORM public.email_imap_upsert_connection('email-office@example.test','imap.example.test',993,true,'email-office@example.test','smtp.example.test',465,true,NULL,'custom','af230000-0000-4000-a000-000000000020','af230000-0000-4000-a000-000000000001');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_EMAIL_NATIVE_RECONNECT_DENIAL';END IF;
 IF has_function_privilege('authenticated','public.authorization_email_delivery_check(uuid,uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.authorization_email_service_check(uuid,uuid,text)','EXECUTE')
  OR has_function_privilege('anon','public.authorization_email_delivery_check(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'EIC_EMAIL_SERVICE_API_EXPOSED';END IF;
END $draft_and_service$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $provider_boundary$
BEGIN
 IF public.authorization_email_delivery_check('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000050')
  OR public.authorization_email_delivery_check('af230000-0000-4000-a000-000000000002','af230000-0000-4000-a000-000000000050')
  OR public.authorization_email_service_check('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010','email_operativa.9')
  THEN RAISE EXCEPTION 'EIC_EMAIL_PROVIDER_REVOCATION_BYPASS';END IF;
 -- Background import remains owned by the native service, not the UI's
 -- manual flags permission. It never grants another employee's mailbox.
 UPDATE public.email_inbox SET is_read=true WHERE id='af230000-0000-4000-a000-000000000040';
 IF NOT EXISTS(SELECT 1 FROM public.email_inbox WHERE id='af230000-0000-4000-a000-000000000040' AND is_read) THEN RAISE EXCEPTION 'EIC_EMAIL_NATIVE_SERVICE_BLOCKED';END IF;
END $provider_boundary$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
