-- Disposable canonical database only: document grant, native collections source,
-- finite receipt projection and service-owned proof. Synthetic transaction rollback.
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
INSERT INTO auth.users(id,email) VALUES('af230000-0000-4000-a000-000000000012','document-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af230000-0000-4000-a000-000000000012','af230000-0000-4000-a000-000000000001','Synthetic','Administrator','document-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af230000-0000-4000-a000-000000000012','company_admin');
UPDATE public.staff_permissions SET can_view_marketing_email=false,can_view_billing=false,can_view_scadenzario=true
 WHERE user_id='af230000-0000-4000-a000-000000000010';
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
 VALUES('af230000-0000-4000-a000-000000000060','af230000-0000-4000-a000-000000000001','Synthetic document','EMAIL-SOURCE','2026-01-01','invoice','issued',100,0,100,0,'xml_import','af230000-0000-4000-a000-000000000010');
INSERT INTO public.scadenze(id,company_id,invoice_id,tipo,amount,paid_amount,status,due_date,description)
 VALUES('af230000-0000-4000-a000-000000000061','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000060','incasso_cliente',100,0,'da_pagare','2026-01-10','Synthetic collection source');
INSERT INTO public.email_delivery_log(company_id,sent_at,recipient,subject,status,template_type,metadata)
 VALUES('af230000-0000-4000-a000-000000000001','2026-01-02','recipient@example.test','Synthetic document receipt','sent','invoice_send',jsonb_build_object('invoice_id','af230000-0000-4000-a000-000000000060','allegati',jsonb_build_array('invoice.pdf')));
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_email_document_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check=CASE action_id WHEN 'email_documenti.1'THEN 'private.authorization_email_document_prepare_capacity(uuid,text)'::regprocedure
 WHEN 'email_documenti.2'THEN 'private.authorization_email_document_send_capacity(uuid,text)'::regprocedure
 ELSE 'private.authorization_email_document_read_capacity(uuid,text)'::regprocedure END
 WHERE action_id IN('email_documenti.1','email_documenti.2','email_documenti.3');
SET LOCAL session_replication_role=origin;
CREATE TEMP TABLE document_email_source_proof(allowed boolean);
GRANT SELECT,INSERT ON document_email_source_proof TO authenticated;
GRANT SELECT ON document_email_source_proof TO service_role;
SET LOCAL request.headers='{"x-azienda-scheda":"af230000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000010',
 (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af230000-0000-4000-a000-000000000010'
  AND company_id='af230000-0000-4000-a000-000000000001'),'{}',
 '{"email_documenti.1":{"decision":"allow","scope":"company"},"email_documenti.2":{"decision":"allow","scope":"company"},"email_documenti.3":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $native_source$
DECLARE c constant uuid:='af230000-0000-4000-a000-000000000001';d constant uuid:='af230000-0000-4000-a000-000000000060';
BEGIN
 IF NOT public.authorization_email_document_visible(c,'invoice',d) THEN RAISE EXCEPTION 'EIC_DOCUMENT_NATIVE_COLLECTION_SOURCE';END IF;
 INSERT INTO document_email_source_proof VALUES(true);
 IF(SELECT count(*)FROM public.authorization_document_email_history('invoice',d))<>1
  OR(SELECT count(*)FROM public.authorization_document_email_latest(ARRAY['invoice'],ARRAY[d]))<>1
  THEN RAISE EXCEPTION 'EIC_DOCUMENT_FINITE_RECEIPT_POSITIVE';END IF;
 IF EXISTS(SELECT 1 FROM public.email_delivery_log WHERE subject='Synthetic document receipt') THEN
  RAISE EXCEPTION 'EIC_DOCUMENT_RAW_LOG_GRANTED';END IF;
 IF has_function_privilege('authenticated','public.authorization_email_document_check(uuid,uuid,text,uuid,text,boolean)','EXECUTE')
  THEN RAISE EXCEPTION 'EIC_DOCUMENT_SERVICE_PROOF_EXPOSED';END IF;
END $native_source$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $service_proof$
DECLARE c constant uuid:='af230000-0000-4000-a000-000000000001';d constant uuid:='af230000-0000-4000-a000-000000000060';u constant uuid:='af230000-0000-4000-a000-000000000010';
BEGIN
 IF public.authorization_email_document_check(c,u,'invoice',d,'email_documenti.2')
  OR NOT public.authorization_email_document_check(c,u,'invoice',d,'email_documenti.2',(SELECT allowed FROM document_email_source_proof))
  OR public.authorization_email_document_check('af230000-0000-4000-a000-000000000002',u,'invoice',d,'email_documenti.2',true)
  THEN RAISE EXCEPTION 'EIC_DOCUMENT_SERVICE_BOUND_SOURCE';END IF;
END $service_proof$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,email_documenti.3,decision}','"deny"')
 WHERE user_id='af230000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $revoked_receipt$
BEGIN
 IF EXISTS(SELECT 1 FROM public.authorization_document_email_history('invoice','af230000-0000-4000-a000-000000000060')) THEN
  RAISE EXCEPTION 'EIC_DOCUMENT_RECEIPT_REVOKED';END IF;
END $revoked_receipt$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
