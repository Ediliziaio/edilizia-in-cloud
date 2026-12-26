-- Disposable full-history replay only: invented records, original callbacks,
-- no network or cron, full rollback. Replica mode is limited to seed data.
BEGIN;
DO $test$ BEGIN IF EXISTS (SELECT 1 FROM private.authorization_actions WHERE binding_ready) THEN RAISE EXCEPTION 'Premature activation'; END IF; END $test$; UPDATE private.authorization_actions SET binding_ready=true WHERE (action_id LIKE 'trasversale.11.%' OR action_id='can_view_settings_orders.7');
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af180000-0000-4000-a000-000000000001','QR laboratory','qr-laboratory@example.test','active','comped','native');
INSERT INTO auth.users(id,email)
 VALUES('af180000-0000-4000-a000-000000000010','qr-owner@example.test'),('af180000-0000-4000-a000-000000000011','qr-staff@example.test'),('af180000-0000-4000-a000-000000000012','qr-previous-creator@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT id,'af180000-0000-4000-a000-000000000001','Synthetic','Actor',email,false FROM auth.users WHERE id IN('af180000-0000-4000-a000-000000000010','af180000-0000-4000-a000-000000000011');
INSERT INTO public.user_roles(user_id,role)
 VALUES('af180000-0000-4000-a000-000000000010','company_admin'),('af180000-0000-4000-a000-000000000011','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_settings_orders,can_edit_settings_orders)
 VALUES('af180000-0000-4000-a000-000000000011','af180000-0000-4000-a000-000000000001',false,true,true,true);
INSERT INTO public.company_qr_codes(id,company_id,name,qr_type,destination_url,public_token,created_by)
 VALUES('af180000-0000-4000-a000-000000000021','af180000-0000-4000-a000-000000000001','Previous creator QR','url','/received','synthetic-qr-previous-creator','af180000-0000-4000-a000-000000000012');
SET LOCAL session_replication_role=origin;
CREATE TEMP TABLE qr_account_baseline AS
 SELECT p.id,p.company_id,p.is_blocked,p.email,
 (SELECT jsonb_agg(r.role::text ORDER BY r.role::text) FROM public.user_roles r WHERE r.user_id=p.id) AS roles
 FROM public.profiles p WHERE p.id::text LIKE 'af180000-%';
-- Exercise the readiness actually installed by the candidate migration.
DO $$BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE binding_ready AND
  (action_id='can_view_settings_orders.7' OR action_id LIKE 'trasversale.11.%'))<>6 THEN
  RAISE EXCEPTION 'QR resource registration is incomplete';END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','af180000-0000-4000-a000-000000000011',true);
SET LOCAL ROLE authenticated;
-- Inherited direct UI path, with the original QR timestamp/rollup triggers.
INSERT INTO public.company_qr_codes(id,company_id,name,qr_type,destination_url,public_token,created_by)
 VALUES('af180000-0000-4000-a000-000000000020','af180000-0000-4000-a000-000000000001','Inherited QR','url','/received','synthetic-qr-history-public','af180000-0000-4000-a000-000000000011');
UPDATE public.company_qr_codes SET name='Inherited edit' WHERE id='af180000-0000-4000-a000-000000000020';
INSERT INTO public.company_qr_scan_logs(company_id,qr_code_id,scan_status)
 VALUES('af180000-0000-4000-a000-000000000001','af180000-0000-4000-a000-000000000020','opened');
RESET ROLE;
UPDATE public.staff_permissions SET can_view_settings_orders=false,can_edit_settings_orders=false,
 action_permissions='{"version":1,"actions":{"can_view_settings_orders.7":{"decision":"deny","scope":"company"},"trasversale.11.1":{"decision":"deny","scope":"company"},"trasversale.11.2":{"decision":"allow","scope":"company"},"trasversale.11.3":{"decision":"allow","scope":"company"},"trasversale.11.4":{"decision":"deny","scope":"company"},"trasversale.11.5":{"decision":"deny","scope":"company"}}}'::jsonb
 WHERE user_id='af180000-0000-4000-a000-000000000011' AND company_id='af180000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $chain$
DECLARE c constant uuid:='af180000-0000-4000-a000-000000000001';id constant uuid:='af180000-0000-4000-a000-000000000020';p jsonb;r jsonb;v text;denied boolean:=false;
BEGIN
 IF EXISTS(SELECT 1 FROM public.company_qr_codes WHERE company_id=c) THEN RAISE EXCEPTION 'Raw QR consultation denial was bypassed';END IF;
 p:=public.authorization_qr_list(c,NULL,500);
 IF (p->>'readable')::boolean OR NOT(p->>'editable')::boolean OR p->'rows'->0 ? 'scan_count' OR p->'rows'->0 ? 'public_token' THEN
  RAISE EXCEPTION 'Independent QR edit projection is too broad';END IF;
 SELECT value->>'version' INTO v FROM jsonb_array_elements(p->'rows') WHERE value->>'id'=id::text;
 r:=public.authorization_qr_command(c,id,'modifica','{"name":"Scoped edit"}'::jsonb,v);
 BEGIN PERFORM public.authorization_qr_command(c,id,'modifica','{"name":"Stale overwrite"}'::jsonb,v);
 EXCEPTION WHEN SQLSTATE 'PT409' THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Stale QR configuration was overwritten';END IF;
 r:=public.authorization_qr_command(c,NULL,'crea','{"name":"Isolated QR","destination_url":"/received","qr_type":"url","access_level":"public","status":"active"}'::jsonb,NULL);
 IF r->>'id' IS NULL THEN RAISE EXCEPTION 'Isolated QR create was not confirmed';END IF;
 denied:=false;
 BEGIN PERFORM public.authorization_qr_command(c,id,'archivia','{}'::jsonb,r->>'version');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Edit grant allowed QR archiving';END IF;
 r:=public.authorization_resolve_public_qr('synthetic-qr-history-public');
 IF r IS DISTINCT FROM '{"available":true,"name":"Scoped edit","destination_url":"/received"}'::jsonb THEN
  RAISE EXCEPTION 'Published QR was closed by a configuration denial';END IF;
END $chain$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"trasversale.11.1":{"decision":"deny","scope":"company"},"trasversale.11.3":{"decision":"deny","scope":"company"},"trasversale.11.4":{"decision":"allow","scope":"company"},"trasversale.11.5":{"decision":"deny","scope":"company"}}}'::jsonb
 WHERE user_id='af180000-0000-4000-a000-000000000011' AND company_id='af180000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $chain$
DECLARE c constant uuid:='af180000-0000-4000-a000-000000000001';p jsonb;entry jsonb;
BEGIN
 p:=public.authorization_qr_list(c,NULL,500);
 SELECT value INTO entry FROM jsonb_array_elements(p->'rows') WHERE value->>'id'='af180000-0000-4000-a000-000000000020';
 IF entry ? 'destination_url' OR entry ? 'scan_count' OR entry ? 'public_token' THEN RAISE EXCEPTION 'Archive-only QR projection leaks configuration';END IF;
 PERFORM public.authorization_qr_command(c,(entry->>'id')::uuid,'archivia','{}'::jsonb,entry->>'version');
 IF public.authorization_resolve_public_qr('synthetic-qr-history-public') IS DISTINCT FROM '{"available":false}'::jsonb THEN
  RAISE EXCEPTION 'Archived QR still resolves';END IF;
END $chain$;
RESET ROLE;
DELETE FROM auth.users WHERE id='af180000-0000-4000-a000-000000000012';
SELECT set_config('request.jwt.claim.sub','',true);
SET LOCAL ROLE anon;
DO $chain$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM 1 FROM public.company_qr_codes;
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Anonymous QR configuration enumeration remains open';END IF;
 IF public.authorization_resolve_public_qr('unknown-history-token') IS DISTINCT FROM '{"available":false}'::jsonb THEN
  RAISE EXCEPTION 'Unknown public QR exposes metadata';END IF;
END $chain$;
RESET ROLE;
DO $chain$
BEGIN
 IF (SELECT name FROM public.company_qr_codes WHERE id='af180000-0000-4000-a000-000000000020')<>'Scoped edit'
 OR (SELECT scan_count FROM public.company_qr_codes WHERE id='af180000-0000-4000-a000-000000000020')<>2 THEN
  RAISE EXCEPTION 'QR native configuration/counters did not persist correctly';END IF;
 IF (SELECT created_by FROM public.company_qr_codes WHERE id='af180000-0000-4000-a000-000000000021') IS NOT NULL THEN RAISE EXCEPTION 'Native Auth creator callback failed';END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_qr_frames) THEN RAISE EXCEPTION 'QR statement frame remained after callback';END IF;
 IF EXISTS(SELECT 1 FROM qr_account_baseline b JOIN public.profiles p ON p.id=b.id
  WHERE ROW(p.company_id,p.is_blocked,p.email) IS DISTINCT FROM ROW(b.company_id,b.is_blocked,b.email)
  OR b.roles IS DISTINCT FROM (SELECT jsonb_agg(r.role::text ORDER BY r.role::text) FROM public.user_roles r WHERE r.user_id=p.id)) THEN
  RAISE EXCEPTION 'QR operation changed an account, role or company';END IF;
 IF (SELECT count(*) FROM public.profiles WHERE id::text LIKE 'af180000-%')<>2 THEN
  RAISE EXCEPTION 'QR operation created an unrelated account';END IF;
END $chain$;
ROLLBACK;
