-- Disposable canonical database only: four marketing actions, real campaign,
-- result, template and scheduled-source paths. Synthetic data, full rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)VALUES
 ('af291000-0000-4000-a000-000000000001','Marketing permission laboratory','marketing-lab@example.test','active','comped','native'),
 ('af291000-0000-4000-a000-000000000002','Foreign marketing laboratory','marketing-foreign@example.test','active','comped','native');
INSERT INTO auth.users(id,email)VALUES
 ('af291000-0000-4000-a000-000000000010','marketing-office@example.test'),
 ('af291000-0000-4000-a000-000000000011','marketing-peer@example.test'),
 ('af291000-0000-4000-a000-000000000012','marketing-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES
 ('af291000-0000-4000-a000-000000000010','af291000-0000-4000-a000-000000000001','Synthetic','Office','marketing-office@example.test',false),
 ('af291000-0000-4000-a000-000000000011','af291000-0000-4000-a000-000000000001','Synthetic','Peer','marketing-peer@example.test',false),
 ('af291000-0000-4000-a000-000000000012','af291000-0000-4000-a000-000000000001','Synthetic','Administrator','marketing-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES
 ('af291000-0000-4000-a000-000000000010','company_staff'),('af291000-0000-4000-a000-000000000011','company_staff'),('af291000-0000-4000-a000-000000000012','company_admin');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_marketing_email,can_view_marketing,only_assigned)VALUES
 ('af291000-0000-4000-a000-000000000010','af291000-0000-4000-a000-000000000001',false,true,false,false,false),
 ('af291000-0000-4000-a000-000000000011','af291000-0000-4000-a000-000000000001',false,true,true,true,false);
INSERT INTO private.commercial_access_serialization(company_id)VALUES('af291000-0000-4000-a000-000000000001'),('af291000-0000-4000-a000-000000000002');
INSERT INTO public.email_oauth_connections(id,company_id,user_id,provider,email_address)VALUES
 ('af291000-0000-4000-a000-000000000040','af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000011','gmail','marketing-peer@example.test');
INSERT INTO public.marketing_contacts(id,company_id,first_name,email,unsubscribed,optout_email)VALUES
 ('af291000-0000-4000-a000-000000000030','af291000-0000-4000-a000-000000000001','Synthetic recipient','marketing-recipient@example.test',false,false),
 ('af291000-0000-4000-a000-000000000031','af291000-0000-4000-a000-000000000002','Foreign recipient','marketing-foreign@example.test',false,false);
INSERT INTO public.email_campaigns(id,company_id,name,subject,status,type,html_content,created_by)VALUES
 ('af291000-0000-4000-a000-000000000020','af291000-0000-4000-a000-000000000001','Native synthetic campaign','Subject','draft','broadcast','<p>Body</p>','af291000-0000-4000-a000-000000000010'),
 ('af291000-0000-4000-a000-000000000021','af291000-0000-4000-a000-000000000002','Foreign campaign','Private','draft','broadcast','<p>Foreign</p>','af291000-0000-4000-a000-000000000010');
INSERT INTO public.email_logs(company_id,campaign_id,contact_id,status,opened_at)VALUES
 ('af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000020','af291000-0000-4000-a000-000000000030','delivered',now()),
 ('af291000-0000-4000-a000-000000000002','af291000-0000-4000-a000-000000000021','af291000-0000-4000-a000-000000000031','delivered',now());
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check=('private.authorization_marketing_email_'||right(action_id,1)||'_capacity(uuid,text)')::regprocedure
 WHERE action_id IN('can_view_marketing_email.1','can_view_marketing_email.2','can_view_marketing_email.3','can_view_marketing_email.4');
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af291000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af291000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af291000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000010',
 (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af291000-0000-4000-a000-000000000010'AND company_id='af291000-0000-4000-a000-000000000001'),
 '{}','{"can_view_marketing_email.4":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af291000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af291000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $results$DECLARE n bigint;BEGIN
 IF EXISTS(SELECT 1 FROM public.email_campaigns)THEN RAISE EXCEPTION 'EIC_MARKETING_CAMPAIGN_BODY_EXPANDED';END IF;
 IF(SELECT count(*)FROM public.authorization_marketing_campaign_results('af291000-0000-4000-a000-000000000001'))<>1 THEN RAISE EXCEPTION 'EIC_MARKETING_RESULT_SOURCE';END IF;
 SELECT total INTO n FROM public.authorization_marketing_stats_summary('af291000-0000-4000-a000-000000000001');
 IF n<>1 THEN RAISE EXCEPTION 'EIC_MARKETING_REAL_STATISTICS';END IF;
 IF EXISTS(SELECT 1 FROM public.email_oauth_connections WHERE user_id='af291000-0000-4000-a000-000000000011')THEN RAISE EXCEPTION 'EIC_MARKETING_PRIVATE_MAILBOX_EXPANDED';END IF;
END $results$;
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af291000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"af291000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000010',
 (SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af291000-0000-4000-a000-000000000010'AND company_id='af291000-0000-4000-a000-000000000001'),
 '{}','{"can_view_marketing_email.2":{"decision":"allow","scope":"company"},"can_view_marketing_email.3":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af291000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af291000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $commands$DECLARE template jsonb;BEGIN
 UPDATE public.email_campaigns SET name='Edited through real RLS'WHERE id='af291000-0000-4000-a000-000000000020';
 IF NOT FOUND THEN RAISE EXCEPTION 'EIC_MARKETING_NEW_EDIT_NOT_USABLE';END IF;
 template:=public.authorization_marketing_template_command('af291000-0000-4000-a000-000000000001','create',NULL,'{"name":"Marketing synthetic template","subject":"Subject","html_content":"<p>Body</p>","type":"html"}');
 PERFORM public.authorization_marketing_template_command('af291000-0000-4000-a000-000000000001','delete',(template->>'id')::uuid);
 PERFORM public.authorization_marketing_campaign_schedule('af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000020',now()+interval'1 day');
END $commands$;
RESET ROLE;
DO $scheduled$DECLARE decision jsonb;BEGIN
 decision:=private.authorization_marketing_campaign_authority('af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000020',NULL);
 IF decision->>'allowed'<>'true'OR decision->>'actor_id'<>'af291000-0000-4000-a000-000000000010'THEN RAISE EXCEPTION 'EIC_MARKETING_BACKGROUND_PROVENANCE';END IF;
 IF NOT public.authorization_marketing_recipient_check('af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000020','af291000-0000-4000-a000-000000000030','marketing-recipient@example.test',NULL)THEN RAISE EXCEPTION 'EIC_MARKETING_REAL_RECIPIENT_PROOF';END IF;
END $scheduled$;
SET LOCAL ROLE authenticated;
DO $count$BEGIN
 IF public.authorization_marketing_campaign_recipient_count('af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000020')<>1 THEN RAISE EXCEPTION 'EIC_MARKETING_FINITE_RECIPIENT_COUNT';END IF;
END $count$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,can_view_marketing_email.3,decision}','"deny"')WHERE user_id='af291000-0000-4000-a000-000000000010';
DO $revoked$BEGIN
 IF(private.authorization_marketing_campaign_authority('af291000-0000-4000-a000-000000000001','af291000-0000-4000-a000-000000000020',NULL)->>'allowed')::boolean THEN RAISE EXCEPTION 'EIC_MARKETING_BACKGROUND_REVOCATION';END IF;
END $revoked$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
