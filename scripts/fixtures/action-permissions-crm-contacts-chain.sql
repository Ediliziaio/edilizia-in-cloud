-- Disposable canonical database only: real CRM contact RLS, guard trigger,
-- commands, import gates and the real configuration API. Full rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)VALUES
 ('af320000-0000-4000-a000-000000000001','CRM permission laboratory','crm-lab@example.test','active','comped','native'),
 ('af320000-0000-4000-a000-000000000002','Foreign CRM laboratory','crm-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email)VALUES('af320000-0000-4000-a000-000000000010','crm-admin@example.test'),('af320000-0000-4000-a000-000000000011','crm-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES
 ('af320000-0000-4000-a000-000000000010','af320000-0000-4000-a000-000000000001','Synthetic','Administrator','crm-admin@example.test',false),
 ('af320000-0000-4000-a000-000000000011','af320000-0000-4000-a000-000000000001','Synthetic','Office','crm-office@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af320000-0000-4000-a000-000000000010','company_admin'),('af320000-0000-4000-a000-000000000011','company_staff');
-- Native writer: the overlay may only narrow it.
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_marketing,can_edit_marketing,can_view_marketing_contacts,can_edit_marketing_contacts,only_assigned)
 VALUES('af320000-0000-4000-a000-000000000011','af320000-0000-4000-a000-000000000001',false,true,true,true,true,true,false);
INSERT INTO private.commercial_access_serialization(company_id)VALUES('af320000-0000-4000-a000-000000000001'),('af320000-0000-4000-a000-000000000002');
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled)VALUES('af320000-0000-4000-a000-000000000001','crm_advanced_access',true);
INSERT INTO public.marketing_contacts(id,company_id,assigned_to,first_name,email)VALUES
 ('af320000-0000-4000-a000-000000000050','af320000-0000-4000-a000-000000000001','af320000-0000-4000-a000-000000000011','Owned source','crm-owned@example.test'),
 ('af320000-0000-4000-a000-000000000051','af320000-0000-4000-a000-000000000002',NULL,'Foreign source','crm-foreign@example.test');
UPDATE private.authorization_actions SET binding_ready=true
 WHERE action_id IN('can_view_marketing_contacts.1','can_view_marketing_contacts.2','can_view_marketing_contacts.3','can_view_marketing_contacts.4','can_view_marketing_contacts.5','can_view_marketing_contacts.7');
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af320000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af320000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af320000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $real_save$
DECLARE r jsonb;
BEGIN
 r:=public.authorization_save_user('af320000-0000-4000-a000-000000000001','af320000-0000-4000-a000-000000000011',0,'{}',
  '{"can_view_marketing_contacts.1":{"decision":"allow","scope":"company"},
    "can_view_marketing_contacts.2":{"decision":"allow","scope":"company"},
    "can_view_marketing_contacts.3":{"decision":"allow","scope":"company"},
    "can_view_marketing_contacts.5":{"decision":"deny","scope":"company"},
    "can_view_marketing_contacts.7":{"decision":"allow","scope":"company"}}');
 IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'EIC_CRM_SAVE';END IF;
END $real_save$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af320000-0000-4000-a000-000000000011',true),set_config('request.jwt.claims','{"sub":"af320000-0000-4000-a000-000000000011","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $positive$
DECLARE c constant uuid:='af320000-0000-4000-a000-000000000001';created uuid;refused boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.marketing_contacts WHERE id='af320000-0000-4000-a000-000000000050')THEN RAISE EXCEPTION 'EIC_CRM_READ';END IF;
 IF EXISTS(SELECT 1 FROM public.marketing_contacts WHERE id='af320000-0000-4000-a000-000000000051')THEN RAISE EXCEPTION 'EIC_CRM_FOREIGN_READ';END IF;
 INSERT INTO public.marketing_contacts(company_id,first_name,email)VALUES(c,'Created through native RLS','crm-created@example.test')RETURNING id INTO created;
 UPDATE public.marketing_contacts SET first_name='Modified' WHERE id='af320000-0000-4000-a000-000000000050';
 IF NOT FOUND THEN RAISE EXCEPTION 'EIC_CRM_MODIFY';END IF;
 -- Import5 denied: every import gate closes, while single create stays open.
 IF public.authorization_crm_import_check(c) THEN RAISE EXCEPTION 'EIC_CRM_IMPORT_CHECK';END IF;
 IF public.puo_gestire_importazione(c,'contatti') OR public.puo_gestire_importazione(c,'opportunita') THEN RAISE EXCEPTION 'EIC_CRM_IMPORT_GATE';END IF;
 refused:=false;BEGIN INSERT INTO public.importazioni_registro(company_id,oggetto)VALUES(c,'contatti');EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'EIC_CRM_IMPORT_REGISTER';END IF;
 IF public.authorization_crm_contacts_delete(c,ARRAY[created])<>1 THEN RAISE EXCEPTION 'EIC_CRM_DELETE';END IF;
END $positive$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,can_view_marketing_contacts.3,decision}','"deny"')
 WHERE user_id='af320000-0000-4000-a000-000000000011' AND company_id='af320000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $revoked$DECLARE refused boolean:=false;BEGIN
 BEGIN UPDATE public.marketing_contacts SET first_name='Bypass' WHERE id='af320000-0000-4000-a000-000000000050';
 EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'EIC_CRM_NATIVE_WRITER_AFTER_DENY';END IF;
END $revoked$;
RESET ROLE;
-- The scheduled-import job rechecks its creator: the deny pauses it.
DO $scheduled$BEGIN
 PERFORM set_config('request.jwt.claim.sub','af320000-0000-4000-a000-000000000011',true);
 PERFORM set_config('request.jwt.claims','{"sub":"af320000-0000-4000-a000-000000000011","role":"authenticated"}',true);
 IF public.puo_gestire_importazione('af320000-0000-4000-a000-000000000001','contatti') THEN RAISE EXCEPTION 'EIC_CRM_SCHEDULED_IMPORT';END IF;
END $scheduled$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
