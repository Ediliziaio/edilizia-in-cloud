-- Disposable canonical database only: real SMS RLS, commands and service checks.
-- Synthetic source rows; no provider call; every write is rolled back.
BEGIN;
SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)VALUES
 ('af230000-0000-4000-8000-000000000001','SMS permission laboratory','sms-lab@example.test','active','comped','native'),
 ('af230000-0000-4000-8000-000000000002','Foreign SMS laboratory','sms-foreign@example.test','active','comped','native');
INSERT INTO auth.users(id,email)VALUES('af230000-0000-4000-8000-000000000010','sms-office@example.test'),('af230000-0000-4000-8000-000000000011','sms-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES
 ('af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000001','Synthetic','Office','sms-office@example.test',false),
 ('af230000-0000-4000-8000-000000000011','af230000-0000-4000-8000-000000000001','Synthetic','Administrator','sms-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af230000-0000-4000-8000-000000000010','company_staff'),('af230000-0000-4000-8000-000000000011','company_admin');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_sms_marketing,can_view_marketing,can_view_billing,only_assigned)VALUES('af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000001',false,true,false,false,false,false);
INSERT INTO private.commercial_access_serialization(company_id)VALUES('af230000-0000-4000-8000-000000000001'),('af230000-0000-4000-8000-000000000002');
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled)VALUES('af230000-0000-4000-8000-000000000001','crm_advanced_access',true);
INSERT INTO public.marketing_contacts(id,company_id,first_name,email,phone)VALUES('af230000-0000-4000-8000-000000000050','af230000-0000-4000-8000-000000000001','SMS source','sms-source@example.test','+393331234567');
INSERT INTO public.sms_logs(company_id,contact_id,direction,from_number,to_number,body,status)VALUES('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000050','inbound','+393331234567','+39021234567','Native SMS conversation','received');
INSERT INTO public.sms_campaigns(id,company_id,nome,messaggio,mittente)VALUES('af230000-0000-4000-8000-000000000020','af230000-0000-4000-8000-000000000001','Synthetic native SMS','Body {{nome}}','Company');
INSERT INTO public.sms_contacts(id,company_id,telefono,nome,consenso_marketing)VALUES('af230000-0000-4000-8000-000000000030','af230000-0000-4000-8000-000000000001','+393331234567','Synthetic',true);
INSERT INTO public.sms_log(company_id,campagna_id,contatto_id,telefono,messaggio,stato,provider_message_id,provider_response)VALUES('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000020','af230000-0000-4000-8000-000000000030','+393331234567','Body','inviato','synthetic-provider','{"private_provider_token":"hidden"}');
INSERT INTO public.sms_messages(id,company_id,direction,status,to_number,from_number,body,created_by)VALUES('af230000-0000-4000-8000-000000000040','af230000-0000-4000-8000-000000000001','outbound','queued','+393331234567','Company','Persisted body','af230000-0000-4000-8000-000000000010');
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,delegation_check=('private.authorization_sms_'||right(action_id,1)||'_capacity(uuid,text)')::regprocedure WHERE action_id IN('can_view_sms_marketing.1','can_view_sms_marketing.2','can_view_sms_marketing.3');
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af230000-0000-4000-8000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-8000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-8000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000010',(SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af230000-0000-4000-8000-000000000010'AND company_id='af230000-0000-4000-8000-000000000001'),'{}','{"can_view_sms_marketing.1":{"decision":"allow","scope":"company"},"can_view_sms_marketing.2":{"decision":"allow","scope":"company"},"can_view_sms_marketing.3":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-8000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-8000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $positive$DECLARE receipt jsonb;BEGIN
 INSERT INTO public.sms_campaigns(company_id,nome,messaggio,mittente)VALUES('af230000-0000-4000-8000-000000000001','Prepared through native RLS','Body','Company');
 IF NOT EXISTS(SELECT 1 FROM public.conversazione_timeline('contatto','af230000-0000-4000-8000-000000000050')WHERE canale='sms')THEN RAISE EXCEPTION'EIC_SMS_NATIVE_CONVERSATION_SOURCE';END IF;
 IF(SELECT count(*)FROM public.authorization_sms_campaign_receipts('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000020'))<>1 THEN RAISE EXCEPTION'EIC_SMS_RESULT_SOURCE';END IF;
 SELECT to_jsonb(r)INTO receipt FROM public.authorization_sms_campaign_receipts('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000020')r;
 IF receipt?'provider_response'OR receipt?'costo'THEN RAISE EXCEPTION'EIC_SMS_PRIVATE_PROVIDER_EXPANDED';END IF;
 IF EXISTS(SELECT 1 FROM public.sms_log)THEN RAISE EXCEPTION'EIC_SMS_NATIVE_AREA_BYPASSED';END IF;
 IF(SELECT count(*)FROM public.authorization_sms_message_receipts('af230000-0000-4000-8000-000000000001'))<>1 THEN RAISE EXCEPTION'EIC_SMS_MANUAL_SOURCE';END IF;
END $positive$;
RESET ROLE;
DO $service$BEGIN
 IF(public.authorization_sms_send_check('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000020')->>'allowed')IS DISTINCT FROM'true'THEN RAISE EXCEPTION'EIC_SMS_SEND_GRANT';END IF;
 IF NOT public.authorization_sms_message_check('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000040','+393331234567','Persisted body')THEN RAISE EXCEPTION'EIC_SMS_PERSISTED_MESSAGE';END IF;
 IF public.authorization_sms_message_check('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000040','+393331234567','Changed body')THEN RAISE EXCEPTION'EIC_SMS_MESSAGE_BODY_CHANGED';END IF;
 UPDATE public.sms_campaigns SET stato='in_corso'WHERE id='af230000-0000-4000-8000-000000000020';
 IF NOT public.authorization_sms_recipient_check('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000020','af230000-0000-4000-8000-000000000030','+393331234567','Body {{nome}}','Company')THEN RAISE EXCEPTION'EIC_SMS_REAL_RECIPIENT';END IF;
 UPDATE public.sms_contacts SET opt_out=true WHERE id='af230000-0000-4000-8000-000000000030';
 IF public.authorization_sms_recipient_check('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000020','af230000-0000-4000-8000-000000000030','+393331234567','Body {{nome}}','Company')THEN RAISE EXCEPTION'EIC_SMS_CONSENT_REVOKED';END IF;
END $service$;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(jsonb_set(action_permissions,'{actions,can_view_sms_marketing.2,decision}','"deny"'),'{actions,can_view_sms_marketing.3,decision}','"deny"')WHERE user_id='af230000-0000-4000-8000-000000000010';
DO $revoked$BEGIN
 IF(public.authorization_sms_send_check('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000020',true)->>'allowed')::boolean THEN RAISE EXCEPTION'EIC_SMS_PERMISSION_REVOKED';END IF;
END $revoked$;
SET LOCAL ROLE authenticated;
DO $api$BEGIN
 IF EXISTS(SELECT 1 FROM public.conversazione_timeline('contatto','af230000-0000-4000-8000-000000000050')WHERE canale='sms')THEN RAISE EXCEPTION'EIC_SMS_RAW_CONVERSATION_BYPASS';END IF;
 IF EXISTS(SELECT 1 FROM public.conversazioni_cerca('af230000-0000-4000-8000-000000000001','Native SMS conversation'))THEN RAISE EXCEPTION'EIC_SMS_RAW_SEARCH_BYPASS';END IF;
 BEGIN
 PERFORM public.authorization_sms_send_check('af230000-0000-4000-8000-000000000001','af230000-0000-4000-8000-000000000010','af230000-0000-4000-8000-000000000020');RAISE EXCEPTION'EIC_SMS_SERVICE_RPC_PUBLIC';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $api$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
