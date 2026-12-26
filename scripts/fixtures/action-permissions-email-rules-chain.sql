-- Disposable canonical database only: own-source email rules and sequences.
-- No provider data; synthetic records, transaction rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af260000-0000-4000-a000-000000000001','Email permission laboratory','email-lab@example.test','active','comped','native'),
 ('af260000-0000-4000-a000-000000000002','Foreign email laboratory','email-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES
 ('af260000-0000-4000-a000-000000000010','email-office@example.test'),
 ('af260000-0000-4000-a000-000000000011','email-colleague@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af260000-0000-4000-a000-000000000010','af260000-0000-4000-a000-000000000001','Synthetic','Email','email-office@example.test',false),
 ('af260000-0000-4000-a000-000000000011','af260000-0000-4000-a000-000000000001','Synthetic','Colleague','email-colleague@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES
 ('af260000-0000-4000-a000-000000000010','company_staff'),('af260000-0000-4000-a000-000000000011','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_marketing_email,only_assigned)
 VALUES('af260000-0000-4000-a000-000000000010','af260000-0000-4000-a000-000000000001',false,true,true,false),
 ('af260000-0000-4000-a000-000000000011','af260000-0000-4000-a000-000000000001',false,true,true,false);
INSERT INTO private.commercial_access_serialization(company_id) VALUES
 ('af260000-0000-4000-a000-000000000001'),('af260000-0000-4000-a000-000000000002');
INSERT INTO public.email_oauth_connections(id,company_id,user_id,provider,email_address) VALUES
 ('af260000-0000-4000-a000-000000000020','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000010','imap','email-office@example.test'),
 ('af260000-0000-4000-a000-000000000021','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000011','gmail','email-colleague@example.test');
INSERT INTO public.email_threads(id,company_id,user_id,subject_normalized) VALUES
 ('af260000-0000-4000-a000-000000000030','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000010','Synthetic owned thread'),
 ('af260000-0000-4000-a000-000000000031','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000011','Synthetic private colleague');
INSERT INTO public.email_inbox(id,company_id,user_id,oauth_connection_id,thread_id,from_email,to_email,subject,raw_text,received_at,mailbox_folder,is_read,is_starred,is_archived,is_trashed) VALUES
 ('af260000-0000-4000-a000-000000000040','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000010','af260000-0000-4000-a000-000000000020','af260000-0000-4000-a000-000000000030','sender@example.test','email-office@example.test','Synthetic owned message','Private synthetic content','2026-01-01','inbox',false,false,false,false),
 ('af260000-0000-4000-a000-000000000041','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000011','af260000-0000-4000-a000-000000000021','af260000-0000-4000-a000-000000000031','sender@example.test','email-colleague@example.test','Synthetic colleague message','Other private synthetic content','2026-01-01','inbox',false,false,false,false);
INSERT INTO auth.users(id,email)VALUES('af260000-0000-4000-a000-000000000012','confirmation-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES('af260000-0000-4000-a000-000000000012','af260000-0000-4000-a000-000000000001','Synthetic','Administrator','confirmation-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af260000-0000-4000-a000-000000000012','company_admin');
UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id='af260000-0000-4000-a000-000000000010';
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check='private.authorization_email_rules_capacity(uuid,text)'::regprocedure WHERE action_id='email_operativa.11';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af260000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af260000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af260000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000010',
 (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af260000-0000-4000-a000-000000000010'AND company_id='af260000-0000-4000-a000-000000000001'),
 '{}','{"email_operativa.11":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af260000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af260000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $finite_rules$
DECLARE s uuid;e jsonb;denied boolean:=false;
BEGIN
 IF public.is_email_staff_interno() THEN RAISE EXCEPTION 'EIC_RULES_WHITELIST_EXPANDED';END IF;
 INSERT INTO public.email_regole(company_id,nome,origine,stato,priorita,combinatore,condizioni,azioni)
 VALUES('af260000-0000-4000-a000-000000000001','Synthetic native rule','manuale','attiva',100,'AND','[]','[]');
 s:=(public.authorization_email_sequence_command('save',NULL,'{"nome":"Synthetic followup","tipo":"altro","step":[{"offset_giorni":0,"oggetto":"Synthetic subject","corpo_template":"Synthetic body"}]}')->>'id')::uuid;
 IF(SELECT count(*)FROM public.authorization_email_sequence_list('af260000-0000-4000-a000-000000000001','sequence'))<>1 THEN RAISE EXCEPTION 'EIC_RULES_FINITE_SEQUENCE';END IF;
 BEGIN PERFORM public.authorization_email_sequence_command('enroll',s,'{"destinatario":"recipient@example.test"}');
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='sequenza_non_attiva' THEN denied:=true;ELSE RAISE;END IF;END;
 IF NOT denied THEN RAISE EXCEPTION 'EIC_RULES_NATIVE_APPROVAL_SKIPPED';END IF;
 PERFORM public.authorization_email_sequence_command('approve',s,'{"attiva":true}');
 e:=public.authorization_email_sequence_command('enroll',s,'{"destinatario":"recipient@example.test"}');
 IF e->>'created_by'<>'af260000-0000-4000-a000-000000000010' OR e->>'oauth_connection_id'<>'af260000-0000-4000-a000-000000000020' THEN RAISE EXCEPTION 'EIC_RULES_NATIVE_SENDER';END IF;
 IF EXISTS(SELECT 1 FROM public.sequenze WHERE id=s)THEN RAISE EXCEPTION 'EIC_RULES_NATIVE_RLS_EXPANDED';END IF;
 PERFORM public.authorization_email_learning('af260000-0000-4000-a000-000000000001',30);
END $finite_rules$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $service_allowed$BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.sequenze_esecuzioni e WHERE e.company_id='af260000-0000-4000-a000-000000000001'
  AND public.authorization_email_sequence_execution_check(e.company_id,e.id,e.oauth_connection_id))THEN RAISE EXCEPTION 'EIC_RULES_SERVICE_DENIED';END IF;
END $service_allowed$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=action_permissions#-'{actions,email_operativa.11}'WHERE user_id='af260000-0000-4000-a000-000000000010';
SET LOCAL ROLE service_role;
DO $service_revoked$BEGIN
 IF EXISTS(SELECT 1 FROM public.sequenze_esecuzioni e WHERE e.company_id='af260000-0000-4000-a000-000000000001'
  AND public.authorization_email_sequence_execution_check(e.company_id,e.id,e.oauth_connection_id))THEN RAISE EXCEPTION 'EIC_RULES_SERVICE_REVOKED';END IF;
END $service_revoked$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
