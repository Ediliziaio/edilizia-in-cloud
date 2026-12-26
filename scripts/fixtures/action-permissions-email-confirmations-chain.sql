-- Disposable canonical database only: finite source-owned AI confirmations.
-- No provider data; synthetic records, transaction rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af250000-0000-4000-a000-000000000001','Email permission laboratory','email-lab@example.test','active','comped','native'),
 ('af250000-0000-4000-a000-000000000002','Foreign email laboratory','email-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES
 ('af250000-0000-4000-a000-000000000010','email-office@example.test'),
 ('af250000-0000-4000-a000-000000000011','email-colleague@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af250000-0000-4000-a000-000000000010','af250000-0000-4000-a000-000000000001','Synthetic','Email','email-office@example.test',false),
 ('af250000-0000-4000-a000-000000000011','af250000-0000-4000-a000-000000000001','Synthetic','Colleague','email-colleague@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES
 ('af250000-0000-4000-a000-000000000010','company_staff'),('af250000-0000-4000-a000-000000000011','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_marketing_email,only_assigned)
 VALUES('af250000-0000-4000-a000-000000000010','af250000-0000-4000-a000-000000000001',false,true,true,false),
 ('af250000-0000-4000-a000-000000000011','af250000-0000-4000-a000-000000000001',false,true,true,false);
INSERT INTO private.commercial_access_serialization(company_id) VALUES
 ('af250000-0000-4000-a000-000000000001'),('af250000-0000-4000-a000-000000000002');
INSERT INTO public.email_oauth_connections(id,company_id,user_id,provider,email_address) VALUES
 ('af250000-0000-4000-a000-000000000020','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000010','imap','email-office@example.test'),
 ('af250000-0000-4000-a000-000000000021','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000011','gmail','email-colleague@example.test');
INSERT INTO public.email_threads(id,company_id,user_id,subject_normalized) VALUES
 ('af250000-0000-4000-a000-000000000030','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000010','Synthetic owned thread'),
 ('af250000-0000-4000-a000-000000000031','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000011','Synthetic private colleague');
INSERT INTO public.email_inbox(id,company_id,user_id,oauth_connection_id,thread_id,from_email,to_email,subject,raw_text,received_at,mailbox_folder,is_read,is_starred,is_archived,is_trashed) VALUES
 ('af250000-0000-4000-a000-000000000040','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000010','af250000-0000-4000-a000-000000000020','af250000-0000-4000-a000-000000000030','sender@example.test','email-office@example.test','Synthetic owned message','Private synthetic content','2026-01-01','inbox',false,false,false,false),
 ('af250000-0000-4000-a000-000000000041','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000011','af250000-0000-4000-a000-000000000021','af250000-0000-4000-a000-000000000031','sender@example.test','email-colleague@example.test','Synthetic colleague message','Other private synthetic content','2026-01-01','inbox',false,false,false,false);
INSERT INTO auth.users(id,email)VALUES('af250000-0000-4000-a000-000000000012','confirmation-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES('af250000-0000-4000-a000-000000000012','af250000-0000-4000-a000-000000000001','Synthetic','Administrator','confirmation-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af250000-0000-4000-a000-000000000012','company_admin');
INSERT INTO public.email_documento_estratto(id,company_id,email_id,tipo,campi,stato)VALUES
 ('af250000-0000-4000-a000-000000000060','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000040','fattura','{}','da_confermare'),
 ('af250000-0000-4000-a000-000000000061','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000041','fattura','{}','da_confermare');
UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id='af250000-0000-4000-a000-000000000010';
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check='private.authorization_email_confirmation_capacity(uuid,text)'::regprocedure WHERE action_id='email_operativa.10';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af250000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af250000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af250000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000010',
 (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af250000-0000-4000-a000-000000000010'AND company_id='af250000-0000-4000-a000-000000000001'),
 '{}','{"email_operativa.10":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af250000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af250000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $finite_confirmation$
BEGIN
 IF public.is_email_staff_interno() THEN RAISE EXCEPTION 'EIC_CONFIRMATION_WHITELIST_EXPANDED';END IF;
 IF(SELECT count(*)FROM public.authorization_email_confirmation_list('af250000-0000-4000-a000-000000000001','document'))<>1 THEN RAISE EXCEPTION 'EIC_CONFIRMATION_FINITE_OWNERSHIP';END IF;
 IF public.authorization_email_confirmation_item('document','af250000-0000-4000-a000-000000000061') IS NOT NULL THEN RAISE EXCEPTION 'EIC_CONFIRMATION_COWORKER_PRIVATE';END IF;
 IF EXISTS(SELECT 1 FROM public.email_documento_estratto WHERE id IN('af250000-0000-4000-a000-000000000060','af250000-0000-4000-a000-000000000061'))THEN RAISE EXCEPTION 'EIC_CONFIRMATION_NATIVE_RLS_EXPANDED';END IF;
 PERFORM public.authorization_email_confirmation_status('document','af250000-0000-4000-a000-000000000060','confermato');
 IF public.authorization_email_confirmation_item('document','af250000-0000-4000-a000-000000000060')->>'stato'<>'confermato' THEN RAISE EXCEPTION 'EIC_CONFIRMATION_FINITE_STATUS';END IF;
 BEGIN
  PERFORM public.authorization_email_confirmation_status('document','af250000-0000-4000-a000-000000000061','confermato');
  RAISE EXCEPTION 'EIC_CONFIRMATION_PRIVATE_COMMAND';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $finite_confirmation$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,email_operativa.10,decision}','"deny"')WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $revocation$ BEGIN
 IF EXISTS(SELECT 1 FROM public.authorization_email_confirmation_list('af250000-0000-4000-a000-000000000001','document'))THEN RAISE EXCEPTION 'EIC_CONFIRMATION_REVOCATION';END IF;
END $revocation$;
RESET ROLE;
-- Reading is independent of the confirmation mutation. These are native
-- whitelist/RLS cases, followed by the new owned-source readonly grant.
SET LOCAL session_replication_role=replica;
UPDATE public.user_roles SET role='worker'WHERE user_id='af250000-0000-4000-a000-000000000010';
UPDATE public.staff_permissions SET sola_lettura=true,action_permissions='{"version":1,"actions":{}}'WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
DO $native_readonly_inherit$DECLARE denied boolean:=false;BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.email_documento_estratto WHERE id='af250000-0000-4000-a000-000000000060')
 OR public.authorization_email_confirmation_item('document','af250000-0000-4000-a000-000000000060')IS NULL THEN RAISE EXCEPTION 'EIC_CONFIRMATION_READONLY_NATIVE_READER';END IF;
 BEGIN PERFORM public.authorization_email_confirmation_status('document','af250000-0000-4000-a000-000000000060','confermato');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_CONFIRMATION_READONLY_NATIVE_WRITE';END IF;
END $native_readonly_inherit$;
RESET ROLE;
UPDATE public.staff_permissions SET sola_lettura=false,action_permissions='{"version":1,"actions":{"email_operativa.10":{"decision":"deny","scope":"company"}}}'WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $native_deny10_reading$DECLARE denied boolean:=false;BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.email_documento_estratto WHERE id='af250000-0000-4000-a000-000000000060')
 OR public.authorization_email_confirmation_item('document','af250000-0000-4000-a000-000000000060')IS NULL THEN RAISE EXCEPTION 'EIC_CONFIRMATION_DENY_WRITE_LOST_NATIVE_READER';END IF;
 BEGIN PERFORM public.authorization_email_confirmation_status('document','af250000-0000-4000-a000-000000000060','confermato');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_CONFIRMATION_DENY10_WRITE';END IF;
END $native_deny10_reading$;
RESET ROLE;
SET LOCAL session_replication_role=replica;
UPDATE public.user_roles SET role='company_staff'WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claim.sub='af250000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af250000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000010',
 (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af250000-0000-4000-a000-000000000010'AND company_id='af250000-0000-4000-a000-000000000001'),
 '{}','{"email_operativa.10":{"decision":"allow","scope":"company"}}');
RESET ROLE;
UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claim.sub='af250000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af250000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $positive_readonly_reader$DECLARE denied boolean:=false;BEGIN
 IF public.authorization_email_confirmation_item('document','af250000-0000-4000-a000-000000000060')IS NULL
 OR public.authorization_email_confirmation_item('document','af250000-0000-4000-a000-000000000061')IS NOT NULL THEN RAISE EXCEPTION 'EIC_CONFIRMATION_READONLY_OWN_SOURCE';END IF;
 IF public.authorization_allowed(public.authorization_snapshot(),'email_operativa.10','af250000-0000-4000-a000-000000000001',false,true,true,auth.uid())THEN RAISE EXCEPTION 'EIC_CONFIRMATION_READONLY_MUTATION_GRANT';END IF;
 BEGIN PERFORM public.authorization_email_confirmation_status('document','af250000-0000-4000-a000-000000000060','confermato');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_CONFIRMATION_READONLY_POSITIVE_WRITE';END IF;
END $positive_readonly_reader$;
RESET ROLE;
DO $immutable_readonly_contract$BEGIN
 IF NOT(SELECT read_only_blocked FROM private.authorization_actions WHERE action_id='email_operativa.10')THEN RAISE EXCEPTION 'EIC_CONFIRMATION_MUTATION_CONTRACT_CHANGED';END IF;
END $immutable_readonly_contract$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
