-- Real configuration API in the disposable canonical database. Full rollback.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af260000-0000-4000-a000-000000000001','PN policy laboratory','pn-policy@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af260000-0000-4000-a000-000000000010','pn-policy-admin@example.test'),('af260000-0000-4000-a000-000000000011','pn-policy-staff@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af260000-0000-4000-a000-000000000010','af260000-0000-4000-a000-000000000001','Synthetic','Administrator','pn-policy-admin@example.test',false),
 ('af260000-0000-4000-a000-000000000011','af260000-0000-4000-a000-000000000001','Synthetic','Staff','pn-policy-staff@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af260000-0000-4000-a000-000000000010','company_admin'),('af260000-0000-4000-a000-000000000011','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_prima_nota,only_assigned)
 VALUES('af260000-0000-4000-a000-000000000011','af260000-0000-4000-a000-000000000001',false,true,false,false);
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure WHERE action_id LIKE 'can_view_prima_nota.%';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af260000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af260000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af260000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $reject_unusable$
DECLARE refused boolean:=false;
BEGIN
 BEGIN PERFORM public.authorization_save_user('af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000011',0,'{}',
  '{"can_view_prima_nota.2":{"decision":"allow","scope":"company"}}');
 EXCEPTION WHEN invalid_parameter_value THEN refused:=true;END;
 IF NOT refused OR EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af260000-0000-4000-a000-000000000011' AND action_permissions_revision<>0) THEN
  RAISE EXCEPTION 'EIC_PN_POLICY_DEPENDENCY_REJECT';END IF;
END $reject_unusable$;
SAVEPOINT complete_candidate;
DO $read_and_create$
DECLARE result jsonb;
BEGIN
 result:=public.authorization_save_user('af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000011',0,'{}',
  '{"can_view_prima_nota.1":{"decision":"allow","scope":"company"},"can_view_prima_nota.2":{"decision":"allow","scope":"company"}}');
 IF result->>'changed'<>'true' OR NOT EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af260000-0000-4000-a000-000000000011' AND NOT can_view_prima_nota) THEN
  RAISE EXCEPTION 'EIC_PN_POLICY_ATOMIC_READ_GRANT';END IF;
END $read_and_create$;
ROLLBACK TO complete_candidate;
DO $coarse_candidate$
DECLARE result jsonb;
BEGIN
 result:=public.authorization_save_user('af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000011',0,'{"can_view_prima_nota":true}',
  '{"can_view_prima_nota.2":{"decision":"allow","scope":"company"}}');
 IF result->>'changed'<>'true' THEN RAISE EXCEPTION 'EIC_PN_POLICY_COARSE_CANDIDATE';END IF;
END $coarse_candidate$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
