-- Disposable canonical database only: four real WhatsApp boundaries, no provider.
BEGIN;
SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)VALUES
 ('af240000-0000-4000-8000-000000000001','WhatsApp permission laboratory','wa-lab@example.test','active','comped','native'),
 ('af240000-0000-4000-8000-000000000002','Foreign WhatsApp laboratory','wa-foreign@example.test','active','comped','native');
INSERT INTO auth.users(id,email)VALUES('af240000-0000-4000-8000-000000000010','wa-office@example.test'),('af240000-0000-4000-8000-000000000011','wa-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES
 ('af240000-0000-4000-8000-000000000010','af240000-0000-4000-8000-000000000001','Synthetic','Office','wa-office@example.test',false),
 ('af240000-0000-4000-8000-000000000011','af240000-0000-4000-8000-000000000001','Synthetic','Administrator','wa-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af240000-0000-4000-8000-000000000010','company_staff'),('af240000-0000-4000-8000-000000000011','company_admin');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_marketing_whatsapp,can_view_marketing,can_view_marketing_contacts,only_assigned)VALUES('af240000-0000-4000-8000-000000000010','af240000-0000-4000-8000-000000000001',false,true,false,false,false,false);
INSERT INTO private.commercial_access_serialization(company_id)VALUES('af240000-0000-4000-8000-000000000001'),('af240000-0000-4000-8000-000000000002');
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled)VALUES('af240000-0000-4000-8000-000000000001','crm_advanced_access',true);
INSERT INTO public.ai_whatsapp_numbers(id,company_id,numero,phone_number_id,waba_id,access_token_encrypted,stato,webhook_verified)VALUES('af240000-0000-4000-8000-000000000020','af240000-0000-4000-8000-000000000001','+39021234567','synthetic-phone','synthetic-waba','opaque-synthetic-token','active',true);
INSERT INTO public.whatsapp_messages(id,company_id,wa_number_id,wa_message_id,direction,from_phone,to_phone,message_type,content_text,media_storage_path)VALUES('af240000-0000-4000-8000-000000000030','af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000020','wamid.synthetic-permission-fixture','inbound','+393331234567','+39021234567','text','Native WhatsApp permission body','af240000-0000-4000-8000-000000000001/native.jpg');
INSERT INTO public.company_openwa_access(company_id,enabled)VALUES('af240000-0000-4000-8000-000000000001',true);
INSERT INTO public.company_openwa_sessions(id,company_id,provider_session_id)VALUES('af240000-0000-4000-8000-000000000040','af240000-0000-4000-8000-000000000001','synthetic-session');
INSERT INTO public.marketing_contacts(id,company_id,first_name,email,phone,marketing_consent)VALUES('af240000-0000-4000-8000-000000000050','af240000-0000-4000-8000-000000000001','Native WA source','wa-source@example.test','+393331234567',true);
INSERT INTO public.whatsapp_operations(id,company_id,operation_key,kind,fingerprint,owner,context)VALUES('af240000-0000-4000-8000-000000000060','af240000-0000-4000-8000-000000000001','synthetic-send','send',repeat('a',64),'af240000-0000-4000-8000-000000000070','{"wa_number_id":"af240000-0000-4000-8000-000000000020"}');
INSERT INTO public.ddt_ricezione(company_id,numero_ddt,created_by,ddt_file_bucket,ddt_file_url)VALUES('af240000-0000-4000-8000-000000000001','Synthetic acquired DDT','af240000-0000-4000-8000-000000000010','whatsapp-media','af240000-0000-4000-8000-000000000001/native.jpg');
INSERT INTO storage.objects(bucket_id,name)VALUES('whatsapp-media','af240000-0000-4000-8000-000000000001/native.jpg'),('whatsapp-media','af240000-0000-4000-8000-000000000001/other.jpg');
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,delegation_check=('private.authorization_whatsapp_'||right(action_id,1)||'_capacity(uuid,text)')::regprocedure WHERE action_id IN('can_view_marketing_whatsapp.1','can_view_marketing_whatsapp.2','can_view_marketing_whatsapp.3','can_view_marketing_whatsapp.4');
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af240000-0000-4000-8000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af240000-0000-4000-8000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"af240000-0000-4000-8000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000010',(SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af240000-0000-4000-8000-000000000010'AND company_id='af240000-0000-4000-8000-000000000001'),'{}','{"can_view_marketing_whatsapp.1":{"decision":"allow","scope":"company"},"can_view_marketing_whatsapp.2":{"decision":"allow","scope":"company"},"can_view_marketing_whatsapp.3":{"decision":"allow","scope":"company"},"can_view_marketing_whatsapp.4":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af240000-0000-4000-8000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af240000-0000-4000-8000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $positive$DECLARE rows jsonb;BEGIN
 rows:=public.authorization_whatsapp_messages('af240000-0000-4000-8000-000000000001');
 IF NOT rows@>'[{"id":"af240000-0000-4000-8000-000000000030","content_text":"Native WhatsApp permission body"}]'THEN RAISE EXCEPTION'EIC_WHATSAPP_FINITE_SOURCE';END IF;
 IF rows->0?'media_storage_path'OR rows->0?'metadata'THEN RAISE EXCEPTION'EIC_WHATSAPP_PRIVATE_PROJECTION';END IF;
 IF EXISTS(SELECT 1 FROM public.whatsapp_messages)THEN RAISE EXCEPTION'EIC_WHATSAPP_NATIVE_AREA_BYPASSED';END IF;
 IF public.authorization_whatsapp_messages('af240000-0000-4000-8000-000000000002')<>'[]'THEN RAISE EXCEPTION'EIC_WHATSAPP_FOREIGN_TENANT';END IF;
 IF public.puo_gestire_whatsapp('af240000-0000-4000-8000-000000000001')THEN RAISE EXCEPTION'EIC_WHATSAPP_META_ADMIN_EXPANDED';END IF;
 IF(public.authorization_whatsapp_self_check('af240000-0000-4000-8000-000000000001',2)->>'allowed')IS DISTINCT FROM'true'THEN RAISE EXCEPTION'EIC_WHATSAPP_VERIFIED_SELF';END IF;
 IF public.authorization_whatsapp_media_source('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000030')IS DISTINCT FROM'af240000-0000-4000-8000-000000000001/native.jpg'THEN RAISE EXCEPTION'EIC_WHATSAPP_PERSISTED_MEDIA';END IF;
 BEGIN PERFORM access_token_encrypted FROM public.ai_whatsapp_numbers;RAISE EXCEPTION'EIC_WHATSAPP_PROVIDER_SECRET';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.authorization_whatsapp_action_check('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000010',2);RAISE EXCEPTION'EIC_WHATSAPP_SERVICE_RPC_PUBLIC';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $positive$;
RESET ROLE;
DO $service$DECLARE job jsonb;BEGIN
 IF NOT public.authorization_whatsapp_meta_attempt('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000010','af240000-0000-4000-8000-000000000060','af240000-0000-4000-8000-000000000070','af240000-0000-4000-8000-000000000020','synthetic-phone','393331234567')THEN RAISE EXCEPTION'EIC_WHATSAPP_ACTUAL_OPERATION';END IF;
 IF public.authorization_whatsapp_meta_attempt('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000010','af240000-0000-4000-8000-000000000060','af240000-0000-4000-8000-000000000070','af240000-0000-4000-8000-000000000020','synthetic-phone','393339999999')THEN RAISE EXCEPTION'EIC_WHATSAPP_OPERATION_RECIPIENT_CHANGED';END IF;
 job:=public.company_openwa_enqueue_job('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000040','af240000-0000-4000-8000-000000000050','af240000-0000-4000-8000-000000000010','synthetic-queue','synthetic-hash','marketing','Native queue body','08:00','20:00','Europe/Rome',NULL,NULL,NULL,NULL);
 IF NOT public.commercial_openwa_cancel_job('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000010',(job->>'id')::uuid)THEN RAISE EXCEPTION'EIC_WHATSAPP_NATIVE_CANCEL';END IF;
END $service$;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,can_view_marketing_whatsapp.1,decision}','"deny"')WHERE user_id='af240000-0000-4000-8000-000000000010';
SET LOCAL ROLE authenticated;
DO $independent$BEGIN
 IF public.authorization_whatsapp_messages('af240000-0000-4000-8000-000000000001')<>'[]'THEN RAISE EXCEPTION'EIC_WHATSAPP_DENY_READ';END IF;
 IF(SELECT count(*)FROM storage.objects WHERE bucket_id='whatsapp-media'AND name IN('af240000-0000-4000-8000-000000000001/native.jpg','af240000-0000-4000-8000-000000000001/other.jpg'))<>1 THEN RAISE EXCEPTION'EIC_WHATSAPP_DDT_RLS_REGRESSION';END IF;
 IF(public.authorization_whatsapp_window('af240000-0000-4000-8000-000000000001','+393331234567','af240000-0000-4000-8000-000000000020')->>'open')IS DISTINCT FROM'true'THEN RAISE EXCEPTION'EIC_WHATSAPP_SEND_WINDOW_REGRESSION';END IF;
END $independent$;
RESET ROLE;
UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id='af240000-0000-4000-8000-000000000010';
DO $readonly$DECLARE n integer;BEGIN FOR n IN 2..4 LOOP
 IF(public.authorization_whatsapp_action_check('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000010',n,true)->>'allowed')IS DISTINCT FROM'true'THEN RAISE EXCEPTION'EIC_WHATSAPP_READONLY_SOURCE';END IF;
 IF(public.authorization_whatsapp_action_check('af240000-0000-4000-8000-000000000001','af240000-0000-4000-8000-000000000010',n,false)->>'allowed')::boolean THEN RAISE EXCEPTION'EIC_WHATSAPP_READONLY_MUTATION';END IF;
END LOOP;END $readonly$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
