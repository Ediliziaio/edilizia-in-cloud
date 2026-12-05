-- Disposable canonical database only: finite own-mail bulk archive and undo.
-- No provider data; synthetic records, transaction rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af280000-0000-4000-a000-000000000001','Email permission laboratory','email-lab@example.test','active','comped','native'),
 ('af280000-0000-4000-a000-000000000002','Foreign email laboratory','email-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES
 ('af280000-0000-4000-a000-000000000010','email-office@example.test'),
 ('af280000-0000-4000-a000-000000000011','email-colleague@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af280000-0000-4000-a000-000000000010','af280000-0000-4000-a000-000000000001','Synthetic','Email','email-office@example.test',false),
 ('af280000-0000-4000-a000-000000000011','af280000-0000-4000-a000-000000000001','Synthetic','Colleague','email-colleague@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES
 ('af280000-0000-4000-a000-000000000010','company_staff'),('af280000-0000-4000-a000-000000000011','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_marketing_email,only_assigned)
 VALUES('af280000-0000-4000-a000-000000000010','af280000-0000-4000-a000-000000000001',false,true,true,false),
 ('af280000-0000-4000-a000-000000000011','af280000-0000-4000-a000-000000000001',false,true,true,false);
INSERT INTO private.commercial_access_serialization(company_id) VALUES
 ('af280000-0000-4000-a000-000000000001'),('af280000-0000-4000-a000-000000000002');
INSERT INTO public.email_oauth_connections(id,company_id,user_id,provider,email_address) VALUES
 ('af280000-0000-4000-a000-000000000020','af280000-0000-4000-a000-000000000001','af280000-0000-4000-a000-000000000010','imap','email-office@example.test'),
 ('af280000-0000-4000-a000-000000000021','af280000-0000-4000-a000-000000000001','af280000-0000-4000-a000-000000000011','gmail','email-colleague@example.test');
INSERT INTO public.email_threads(id,company_id,user_id,subject_normalized) VALUES
 ('af280000-0000-4000-a000-000000000030','af280000-0000-4000-a000-000000000001','af280000-0000-4000-a000-000000000010','Synthetic owned thread'),
 ('af280000-0000-4000-a000-000000000031','af280000-0000-4000-a000-000000000001','af280000-0000-4000-a000-000000000011','Synthetic private colleague');
INSERT INTO public.email_inbox(id,company_id,user_id,oauth_connection_id,thread_id,from_email,to_email,subject,raw_text,received_at,mailbox_folder,is_read,is_starred,is_archived,is_trashed) VALUES
 ('af280000-0000-4000-a000-000000000040','af280000-0000-4000-a000-000000000001','af280000-0000-4000-a000-000000000010','af280000-0000-4000-a000-000000000020','af280000-0000-4000-a000-000000000030','sender@example.test','email-office@example.test','Synthetic owned message','Private synthetic content','2026-01-01','inbox',false,false,false,false),
 ('af280000-0000-4000-a000-000000000041','af280000-0000-4000-a000-000000000001','af280000-0000-4000-a000-000000000011','af280000-0000-4000-a000-000000000021','af280000-0000-4000-a000-000000000031','sender@example.test','email-colleague@example.test','Synthetic colleague message','Other private synthetic content','2026-01-01','inbox',false,false,false,false);
INSERT INTO auth.users(id,email)VALUES('af280000-0000-4000-a000-000000000012','confirmation-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES('af280000-0000-4000-a000-000000000012','af280000-0000-4000-a000-000000000001','Synthetic','Administrator','confirmation-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af280000-0000-4000-a000-000000000012','company_admin');
UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id='af280000-0000-4000-a000-000000000010';
UPDATE public.email_inbox SET is_read=false,is_archived=false,is_trashed=false,is_personale=false,is_pec=false,categoria='fattura'WHERE company_id='af280000-0000-4000-a000-000000000001';
INSERT INTO public.email_inbox(id,company_id,user_id,oauth_connection_id,thread_id,from_email,to_email,subject,raw_text,received_at,mailbox_folder,is_read,is_starred,is_archived,is_trashed,is_personale,is_pec,categoria)VALUES
 ('af280000-0000-4000-a000-000000000042','af280000-0000-4000-a000-000000000001','af280000-0000-4000-a000-000000000010','af280000-0000-4000-a000-000000000020','af280000-0000-4000-a000-000000000030','pec@example.test','email-office@example.test','Synthetic PEC','Synthetic PEC','2026-01-02','inbox',false,false,false,false,false,true,'fattura');
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_email_personal_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check='private.authorization_email_operativa_8_capacity(uuid,text)'::regprocedure WHERE action_id='email_operativa.8';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af280000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af280000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af280000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af280000-0000-4000-a000-000000000001','af280000-0000-4000-a000-000000000010',
 (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af280000-0000-4000-a000-000000000010'AND company_id='af280000-0000-4000-a000-000000000001'),
 '{}','{"email_operativa.8":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af280000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af280000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $finite_cleanup$DECLARE result jsonb;action_id uuid;BEGIN
 IF public.is_email_staff_interno() THEN RAISE EXCEPTION 'EIC_CLEANUP_WHITELIST_EXPANDED';END IF;
 IF(SELECT n FROM public.authorization_email_cleanup_overview('af280000-0000-4000-a000-000000000001')WHERE categoria='fattura')IS DISTINCT FROM 1::bigint THEN RAISE EXCEPTION 'EIC_CLEANUP_SOURCE_OWNERSHIP';END IF;
 result:=public.authorization_email_cleanup_archive('af280000-0000-4000-a000-000000000001','fattura');
 IF(result->>'count')::int<>1 THEN RAISE EXCEPTION 'EIC_CLEANUP_ARCHIVE_COUNT';END IF;
 action_id:=(result->>'azione_id')::uuid;
 IF NOT(SELECT is_archived FROM public.email_inbox WHERE id='af280000-0000-4000-a000-000000000040')
 OR(SELECT is_archived FROM public.email_inbox WHERE id='af280000-0000-4000-a000-000000000042') THEN RAISE EXCEPTION 'EIC_CLEANUP_PEC_OR_SOURCE';END IF;
 BEGIN
  IF EXISTS(SELECT 1 FROM public.bonifica_azioni WHERE bonifica_azioni.id=action_id)THEN RAISE EXCEPTION 'EIC_CLEANUP_HISTORY_EXPANDED';END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 result:=public.authorization_email_cleanup_undo('af280000-0000-4000-a000-000000000001',action_id);
 IF(result->>'count')::int<>1 OR result?'ids'THEN RAISE EXCEPTION 'EIC_CLEANUP_UNDO';END IF;
 result:=public.authorization_email_cleanup_undo('af280000-0000-4000-a000-000000000001',action_id);
 IF(result->>'count')::int<>0 OR result->>'gia_annullata'<>'true'THEN RAISE EXCEPTION 'EIC_CLEANUP_IDEMPOTENCY';END IF;
END $finite_cleanup$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,email_operativa.8,decision}','"deny"')WHERE user_id='af280000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $denied_cleanup$DECLARE denied boolean:=false;BEGIN
 BEGIN PERFORM public.authorization_email_cleanup_archive('af280000-0000-4000-a000-000000000001','fattura');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_CLEANUP_REVOCATION';END IF;
END $denied_cleanup$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
