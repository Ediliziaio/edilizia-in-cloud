-- Disposable full-history replay ONLY. All records are invented and rolled back.
-- Replica mode is used only for seeding. Commands run the complete original HR
-- RLS, employee/account synchronization and read-only trigger chain.
BEGIN;
DO $test$ BEGIN IF EXISTS (SELECT 1 FROM private.authorization_actions WHERE binding_ready) THEN RAISE EXCEPTION 'Premature activation'; END IF; END $test$; UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'trasversale.2.%';
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='40s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af170000-0000-4000-a000-000000000001','HR site laboratory','hr-sites@example.test','active','comped','native');
INSERT INTO auth.users(id,email)
 SELECT ('af170000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'hr-sites-'||n||'@example.test' FROM generate_series(10,13)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT id,'af170000-0000-4000-a000-000000000001','Synthetic','Actor',email,false FROM auth.users WHERE id::text LIKE 'af170000-%';
UPDATE public.profiles SET last_name='Person' WHERE id='af170000-0000-4000-a000-000000000012';
INSERT INTO public.user_roles(user_id,role)
 SELECT id,CASE WHEN id='af170000-0000-4000-a000-000000000010' THEN 'company_admin'::public.app_role
 WHEN id='af170000-0000-4000-a000-000000000011' THEN 'company_staff'::public.app_role ELSE 'employee'::public.app_role END
 FROM public.profiles WHERE id::text LIKE 'af170000-%';
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_persone,can_edit_persone)
 VALUES('af170000-0000-4000-a000-000000000011','af170000-0000-4000-a000-000000000001',false,true,true,true);
INSERT INTO public.hr_sedi(id,company_id,nome,lat,lng,raggio_mt)
 VALUES('af170000-0000-4000-a000-000000000020','af170000-0000-4000-a000-000000000001','Original HR site',41,12,200),
 ('af170000-0000-4000-a000-000000000021','af170000-0000-4000-a000-000000000001','Other HR site',42,13,200);
INSERT INTO public.hr_profili(id,company_id,user_id,nome,cognome,attivo)
 VALUES('af170000-0000-4000-a000-000000000030','af170000-0000-4000-a000-000000000001','af170000-0000-4000-a000-000000000012','Synthetic','Person',true);
INSERT INTO public.employees(id,company_id,user_id,first_name,last_name,is_active)
 VALUES('af170000-0000-4000-a000-000000000040','af170000-0000-4000-a000-000000000001','af170000-0000-4000-a000-000000000012','Synthetic','Person',true);
SET LOCAL session_replication_role=origin;

DO $chain$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'trasversale.2.%' AND binding_ready)<>7 THEN
  RAISE EXCEPTION 'HR site contract is not ready in the actual migration';
 END IF;
 IF EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid IN('public.hr_sedi'::regclass,'public.hr_profili'::regclass) AND NOT tgisinternal AND tgenabled NOT IN('O','A'))
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.hr_profili'::regclass AND NOT tgisinternal)<8 THEN
  RAISE EXCEPTION 'EIC_AUTH_HR_SITES_NATIVE_CHAIN_MISSING';
 END IF;
END $chain$;
CREATE TEMP TABLE hr_site_account_baseline AS
 SELECT 'profile' AS kind,to_jsonb(p)-'updated_at' AS value FROM public.profiles p WHERE p.id='af170000-0000-4000-a000-000000000012'
 UNION ALL SELECT 'role',to_jsonb(r) FROM public.user_roles r WHERE r.user_id='af170000-0000-4000-a000-000000000012';
GRANT SELECT ON hr_site_account_baseline TO authenticated;
SET LOCAL request.headers='{"x-azienda-scheda":"af170000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af170000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"af170000-0000-4000-a000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $inherited$
BEGIN
 IF NOT public.has_permission_for_company(auth.uid(),'can_edit_persone','af170000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_NATIVE_RIGHT'; END IF;
 PERFORM public.authorization_hr_site_command('af170000-0000-4000-a000-000000000001','aggiorna','af170000-0000-4000-a000-000000000020','{"nome":"Preserved native edit"}');
 IF public.authorization_hr_site_assign('af170000-0000-4000-a000-000000000001','af170000-0000-4000-a000-000000000020',
  '[{"id":"af170000-0000-4000-a000-000000000030","previous_sede_id":null}]')->>'changed' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_NATIVE_ASSIGN'; END IF;
END $inherited$;
RESET ROLE;
-- A native field account without any HR profile can still select a clock site
-- and measure its position. Consulting configuration is an independent action.
SET LOCAL request.jwt.claim.sub='af170000-0000-4000-a000-000000000013';
SET LOCAL request.jwt.claims='{"sub":"af170000-0000-4000-a000-000000000013","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $clock$
DECLARE result jsonb;
BEGIN
 result:=public.authorization_hr_site_references('af170000-0000-4000-a000-000000000001','clock');
 IF jsonb_array_length(result->'rows')<>2 OR (SELECT count(*) FROM jsonb_object_keys(result->'rows'->0))<>3 THEN
  RAISE EXCEPTION 'EIC_AUTH_HR_SITES_NATIVE_CLOCK_REFERENCES'; END IF;
 result:=public.authorization_hr_site_position('af170000-0000-4000-a000-000000000001',41,12);
 IF result->>'in_sede' IS DISTINCT FROM 'true' OR (SELECT count(*) FROM jsonb_object_keys(result->'sede'))<>2 THEN
  RAISE EXCEPTION 'EIC_AUTH_HR_SITES_NATIVE_CLOCK_HINT'; END IF;
END $clock$;
RESET ROLE;
SET LOCAL request.jwt.claim.sub='af170000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"af170000-0000-4000-a000-000000000011","role":"authenticated"}';
UPDATE public.staff_permissions SET can_view_persone=false,can_edit_persone=false,
 action_permissions='{"version":1,"actions":{"trasversale.2.1":{"decision":"deny","scope":"company"},"trasversale.2.3":{"decision":"allow","scope":"company"},"trasversale.2.2":{"decision":"deny","scope":"company"},"trasversale.2.6":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af170000-0000-4000-a000-000000000011';
SET LOCAL ROLE authenticated;
DO $isolated$
DECLARE result jsonb;
BEGIN
 IF public.has_permission_for_company(auth.uid(),'can_edit_persone','af170000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_BROAD_GRANT'; END IF;
 IF EXISTS(SELECT 1 FROM public.hr_sedi) THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_CONFIGURATION_LEAK'; END IF;
 IF jsonb_array_length(public.authorization_hr_site_references('af170000-0000-4000-a000-000000000001','hr')->'rows')<>2 THEN
  RAISE EXCEPTION 'EIC_AUTH_HR_SITES_OPERATIONAL_NAMES_BLOCKED'; END IF;
 result:=public.authorization_hr_site_edit_context('af170000-0000-4000-a000-000000000001','af170000-0000-4000-a000-000000000020');
 IF result->>'details' IS DISTINCT FROM 'true' OR result->>'gps' IS DISTINCT FROM 'false'
  OR result->'site' ? 'lat' OR result->'site' ? 'raggio_mt' THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_EDIT_PROJECTION'; END IF;
 PERFORM public.authorization_hr_site_command('af170000-0000-4000-a000-000000000001','aggiorna','af170000-0000-4000-a000-000000000020','{"nome":"Independent site edit"}');
 BEGIN
  PERFORM public.authorization_hr_site_command('af170000-0000-4000-a000-000000000001','aggiorna','af170000-0000-4000-a000-000000000020','{"lat":43,"lng":14}');
  RAISE EXCEPTION 'EIC_AUTH_HR_SITES_GPS_DENY_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.authorization_hr_site_assign('af170000-0000-4000-a000-000000000001','af170000-0000-4000-a000-000000000021',
  '[{"id":"af170000-0000-4000-a000-000000000030","previous_sede_id":"af170000-0000-4000-a000-000000000020"}]')->>'changed' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_ISOLATED_ASSIGN'; END IF;
 IF EXISTS(SELECT 1 FROM public.hr_profili WHERE id='af170000-0000-4000-a000-000000000030') THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_PRIVATE_PERSONNEL_LEAK'; END IF;
 result:=public.authorization_hr_site_people('af170000-0000-4000-a000-000000000001');
 IF jsonb_array_length(result->'people')<>1 OR (SELECT count(*) FROM jsonb_object_keys(result->'people'->0))<>6 THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_PEOPLE_PROJECTION'; END IF;
END $isolated$;
RESET ROLE;
DO $final$
BEGIN
 IF (SELECT sede_id FROM public.hr_profili WHERE id='af170000-0000-4000-a000-000000000030')<>'af170000-0000-4000-a000-000000000021'::uuid
 OR (SELECT lat FROM public.hr_sedi WHERE id='af170000-0000-4000-a000-000000000020')<>41 THEN RAISE EXCEPTION 'EIC_AUTH_HR_SITES_WRONG_MUTATION'; END IF;
 IF (SELECT jsonb_agg(jsonb_build_object('kind',kind,'value',value) ORDER BY kind,value::text) FROM hr_site_account_baseline)
 IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_object('kind',c.kind,'value',c.value) ORDER BY c.kind,c.value::text) FROM (
   SELECT 'profile' AS kind,to_jsonb(p)-'updated_at' AS value FROM public.profiles p WHERE p.id='af170000-0000-4000-a000-000000000012'
   UNION ALL SELECT 'role',to_jsonb(r) FROM public.user_roles r WHERE r.user_id='af170000-0000-4000-a000-000000000012') c)
 OR EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af170000-0000-4000-a000-000000000012') THEN
  RAISE EXCEPTION 'EIC_AUTH_HR_SITES_ACCOUNT_SIDE_EFFECT';
 END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_hr_sites_frames) OR EXISTS(SELECT 1 FROM private.authorization_hr_sites_imports) THEN
  RAISE EXCEPTION 'EIC_AUTH_HR_SITES_RECEIPT_LEAK';
 END IF;
END $final$;
ROLLBACK;
