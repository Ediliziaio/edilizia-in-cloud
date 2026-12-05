-- Disposable canonical database only. Positive grants use real save, Auth,
-- native ownership/source, both reader routes, vector search and private RPCs.
-- Synthetic rows only, no provider/token calls, complete rollback.
BEGIN;
SET LOCAL search_path=public,extensions;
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
-- A queueable native draft must persist its owned sender connection; the UI
-- selects it before queueing. A connection-less draft is editable, never sendable.
INSERT INTO public.email_outbox(id,company_id,user_id,oauth_connection_id,to_emails,subject,status) VALUES
 ('af230000-0000-4000-a000-000000000050','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000020',ARRAY['recipient@example.test'],'Synthetic draft','draft');
INSERT INTO auth.users(id,email) VALUES('af230000-0000-4000-a000-000000000012','email-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af230000-0000-4000-a000-000000000012','af230000-0000-4000-a000-000000000001','Synthetic','Administrator','email-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af230000-0000-4000-a000-000000000012','company_admin');
UPDATE public.staff_permissions SET can_view_marketing_email=false
 WHERE user_id='af230000-0000-4000-a000-000000000010';
UPDATE public.email_inbox SET is_personale=false,embedding=array_fill(1::real,ARRAY[1536])::vector
 WHERE id IN('af230000-0000-4000-a000-000000000040','af230000-0000-4000-a000-000000000041');
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_email_personal_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check=('private.authorization_'||replace(action_id,'.','_')||'_capacity(uuid,text)')::regprocedure
 WHERE action_id IN('email_operativa.1','email_operativa.2','email_operativa.3','email_operativa.4','email_operativa.5',
 'email_operativa.6','email_operativa.7','email_operativa.8','email_operativa.9','email_caselle.1','email_caselle.2','email_caselle.3');
-- This fixture also exercises the new .11 native privacy fence without marking
-- that whole multi-command action as ready for real users.
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='email_operativa.11';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af230000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $grant$
DECLARE changes jsonb;
BEGIN
 SELECT jsonb_object_agg(a,jsonb_build_object('decision','allow','scope','company')) INTO changes
 FROM unnest(ARRAY['email_operativa.1','email_operativa.2','email_operativa.3','email_operativa.4','email_operativa.5',
 'email_operativa.6','email_operativa.7','email_operativa.8','email_operativa.9','email_caselle.1','email_caselle.2','email_caselle.3'])a;
 PERFORM public.authorization_save_user('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010',
  (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af230000-0000-4000-a000-000000000010'
   AND company_id='af230000-0000-4000-a000-000000000001'),'{}',changes);
END $grant$;
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $positive$
BEGIN
 IF(SELECT can_view_marketing_email FROM public.staff_permissions WHERE user_id=auth.uid()
   AND company_id='af230000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'EIC_EMAIL_GRANT_CHANGED_LEGACY';END IF;
 IF(SELECT count(*) FROM public.email_inbox)<>1 OR(SELECT count(*) FROM public.email_list_threads())<>1
  OR(SELECT count(*) FROM public.email_list_threads(p_search_text=>'Synthetic'))<>1
  OR(SELECT count(*) FROM public.email_structured_search(NULL,NULL,NULL,NULL,50))<>1
  OR(SELECT count(*) FROM public.email_semantic_search(array_fill(1::real,ARRAY[1536])::vector,20))<>1
  THEN RAISE EXCEPTION 'EIC_EMAIL_POSITIVE_OWNED_READER';END IF;
 UPDATE public.email_outbox SET subject='Granted draft',in_reply_to_id='af230000-0000-4000-a000-000000000040'
  WHERE id='af230000-0000-4000-a000-000000000050';
 UPDATE public.email_outbox SET status='queued' WHERE id='af230000-0000-4000-a000-000000000050';
 IF NOT EXISTS(SELECT 1 FROM public.email_outbox WHERE subject='Granted draft' AND status='queued')
  THEN RAISE EXCEPTION 'EIC_EMAIL_POSITIVE_DRAFT_REPLY';END IF;
 IF NOT public.email_inbox_toggle_flag('af230000-0000-4000-a000-000000000040','starred',true)
  THEN RAISE EXCEPTION 'EIC_EMAIL_POSITIVE_FLAG';END IF;
 PERFORM public.email_mark_thread_read('af230000-0000-4000-a000-000000000030');
 IF NOT public.email_inbox_toggle_flag('af230000-0000-4000-a000-000000000040','archived',true)
  THEN RAISE EXCEPTION 'EIC_EMAIL_POSITIVE_ARCHIVE';END IF;
 IF(SELECT count(*) FROM public.email_oauth_connections)<>1 THEN RAISE EXCEPTION 'EIC_EMAIL_POSITIVE_CONNECTION_PRIVACY';END IF;
 IF public.email_imap_upsert_connection('email-office@example.test','imap.example.test',993,true,'email-office@example.test','smtp.example.test',465,true,NULL,'custom','af230000-0000-4000-a000-000000000020','af230000-0000-4000-a000-000000000001')
  IS DISTINCT FROM 'af230000-0000-4000-a000-000000000020'::uuid THEN RAISE EXCEPTION 'EIC_EMAIL_POSITIVE_NATIVE_RECONNECT';END IF;
END $positive$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,email_operativa.11}',
 '{"decision":"allow","scope":"company"}'::jsonb) WHERE user_id='af230000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $private_command$
DECLARE denied boolean:=false;
BEGIN
 PERFORM public.reclassify_email_manuale('af230000-0000-4000-a000-000000000040','altro',NULL,NULL);
 BEGIN PERFORM public.reclassify_email_manuale('af230000-0000-4000-a000-000000000041','altro',NULL,NULL);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_EMAIL_COMPANY_GRANT_PRIVATE_RPC';END IF;
END $private_command$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $service_positive$
BEGIN
 IF NOT public.authorization_email_delivery_check('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000050')
  OR NOT public.authorization_email_service_check('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010','email_operativa.9')
  THEN RAISE EXCEPTION 'EIC_EMAIL_POSITIVE_NATIVE_DELIVERY_SYNC';END IF;
END $service_positive$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
