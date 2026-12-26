-- Disposable canonical database only: finite native-owned delivery receipts.
-- No provider data; synthetic records, transaction rollback.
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
INSERT INTO auth.users(id,email)VALUES('af230000-0000-4000-a000-000000000012','receipt-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES('af230000-0000-4000-a000-000000000012','af230000-0000-4000-a000-000000000001','Synthetic','Administrator','receipt-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af230000-0000-4000-a000-000000000012','company_admin');
INSERT INTO public.email_outbox(id,company_id,user_id,to_emails,subject,status)VALUES('af230000-0000-4000-a000-000000000051','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000011',ARRAY['private@example.test'],'Private coworker source','sent');
INSERT INTO public.email_delivery_log(company_id,sent_at,recipient,subject,status,commercial_source_outbox_id,metadata)VALUES
 ('af230000-0000-4000-a000-000000000001','2026-01-02','recipient@example.test','Native owned outcome','delivered','af230000-0000-4000-a000-000000000050','{}'),
 ('af230000-0000-4000-a000-000000000001','2026-01-03','private@example.test','Private coworker outcome','sent','af230000-0000-4000-a000-000000000051','{}');
UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id='af230000-0000-4000-a000-000000000010';
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check='private.authorization_email_receipt_capacity(uuid,text)'::regprocedure WHERE action_id='email_caselle.6';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af230000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010',
 (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af230000-0000-4000-a000-000000000010'AND company_id='af230000-0000-4000-a000-000000000001'),
 '{}','{"email_caselle.6":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $finite_receipt$
BEGIN
 IF(SELECT count(*)FROM public.authorization_email_delivery_history('af230000-0000-4000-a000-000000000001'))<>1
 OR NOT EXISTS(SELECT 1 FROM public.authorization_email_delivery_history('af230000-0000-4000-a000-000000000001')WHERE oggetto='Native owned outcome')
 THEN RAISE EXCEPTION 'EIC_RECEIPT_NATIVE_OWNERSHIP';END IF;
 IF EXISTS(SELECT 1 FROM public.email_delivery_log WHERE subject IN('Native owned outcome','Private coworker outcome'))THEN
 RAISE EXCEPTION 'EIC_RECEIPT_RAW_LOG_EXPANSION';END IF;
END $finite_receipt$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,email_caselle.6,decision}','"deny"')WHERE user_id='af230000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $deny_receipt$
BEGIN
 IF EXISTS(SELECT 1 FROM public.authorization_email_delivery_history('af230000-0000-4000-a000-000000000001'))THEN RAISE EXCEPTION 'EIC_RECEIPT_REVOCATION';END IF;
END $deny_receipt$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
