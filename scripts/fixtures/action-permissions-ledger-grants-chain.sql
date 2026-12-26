-- Canonical full-history only: actual save/delegation APIs, no helper stubs.
-- Synthetic company, identities and all resulting audits are rolled back.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af270000-0000-4000-a000-000000000001','PN grant laboratory','pn-grant@example.test','active','comped','native');
INSERT INTO auth.users(id,email) SELECT('af270000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'pn-grant-'||n||'@example.test' FROM generate_series(10,12)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT('af270000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af270000-0000-4000-a000-000000000001','Synthetic','Grant '||n,'pn-grant-'||n||'@example.test',false FROM generate_series(10,12)n;
INSERT INTO public.user_roles(user_id,role) VALUES('af270000-0000-4000-a000-000000000010','company_admin'),('af270000-0000-4000-a000-000000000011','company_staff'),('af270000-0000-4000-a000-000000000012','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_prima_nota,only_assigned) VALUES
 ('af270000-0000-4000-a000-000000000011','af270000-0000-4000-a000-000000000001',false,true,true,false),
 ('af270000-0000-4000-a000-000000000012','af270000-0000-4000-a000-000000000001',false,true,false,false);
INSERT INTO public.hr_profili(id,company_id,user_id,nome,cognome,attivo)
 VALUES('af270000-0000-4000-a000-000000000021','af270000-0000-4000-a000-000000000001','af270000-0000-4000-a000-000000000011','Synthetic','Manager',true);
INSERT INTO public.hr_profili(id,company_id,user_id,nome,cognome,attivo,responsabile_id)
 VALUES('af270000-0000-4000-a000-000000000022','af270000-0000-4000-a000-000000000001','af270000-0000-4000-a000-000000000012','Synthetic','Child',true,'af270000-0000-4000-a000-000000000021');
UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_prima_nota.%';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af270000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af270000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af270000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $grant_delegation$
BEGIN
 PERFORM public.authorization_save_delegation('af270000-0000-4000-a000-000000000001','af270000-0000-4000-a000-000000000011',0,
 ARRAY['can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.3','can_view_prima_nota.4','can_view_prima_nota.5'],NULL,true,'company','direct','{}'::uuid[]);
END $grant_delegation$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af270000-0000-4000-a000-000000000011',true),set_config('request.jwt.claims','{"sub":"af270000-0000-4000-a000-000000000011","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $legacy_capacity$
DECLARE c constant uuid:='af270000-0000-4000-a000-000000000001';u constant uuid:='af270000-0000-4000-a000-000000000012';r jsonb;id text;denied boolean;
BEGIN
 r:=public.authorization_save_user(c,u,0,'{}','{"can_view_prima_nota.1":{"decision":"allow","scope":"company"},"can_view_prima_nota.2":{"decision":"allow","scope":"company"},"can_view_prima_nota.3":{"decision":"allow","scope":"company"}}');
 IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'Native legacy PN delegation failed';END IF;
 FOREACH id IN ARRAY ARRAY['can_view_prima_nota.4','can_view_prima_nota.5'] LOOP
  denied:=false;BEGIN PERFORM public.authorization_save_user(c,u,(r->>'revision')::bigint,'{}',jsonb_build_object(id,'{"decision":"allow","scope":"company"}'::jsonb));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'Legacy PN staff delegated native administrator-only action';END IF;
 END LOOP;
END $legacy_capacity$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af270000-0000-4000-a000-000000000010',true),set_config('request.jwt.claims','{"sub":"af270000-0000-4000-a000-000000000010","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $administrator_grants$
DECLARE c constant uuid:='af270000-0000-4000-a000-000000000001';u constant uuid:='af270000-0000-4000-a000-000000000011';changes jsonb;r jsonb;
BEGIN
 SELECT jsonb_object_agg('can_view_prima_nota.'||n,jsonb_build_object('decision','allow','scope','company')) INTO changes FROM generate_series(1,5)n;
 r:=public.authorization_save_user(c,u,0,'{"can_view_prima_nota":false}',changes);
 IF r->>'changed'<>'true' OR public.authorization_save_user(c,u,(r->>'revision')::bigint,'{}',changes)->>'changed'<>'false' THEN RAISE EXCEPTION 'Native five-action save/no-op failed';END IF;
END $administrator_grants$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af270000-0000-4000-a000-000000000011',true),set_config('request.jwt.claims','{"sub":"af270000-0000-4000-a000-000000000011","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $positive_capacity$
DECLARE c constant uuid:='af270000-0000-4000-a000-000000000001';u constant uuid:='af270000-0000-4000-a000-000000000012';changes jsonb;r jsonb;denied boolean:=false;
BEGIN
 SELECT jsonb_object_agg('can_view_prima_nota.'||n,jsonb_build_object('decision','allow','scope','company')) INTO changes FROM generate_series(1,5)n;
 r:=public.authorization_save_user(c,u,1,'{}',changes);
 IF r->>'changed'<>'true' OR r->'permissions'->'can_view_prima_nota'<>'false'::jsonb THEN RAISE EXCEPTION 'Positive PN delegation changed legacy flags or failed';END IF;
 BEGIN PERFORM public.authorization_save_user(c,u,(r->>'revision')::bigint,'{}','{"can_view_prima_nota.5":{"decision":"inherit","scope":"legacy"}}');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Delegate restored legacy scope';END IF;
END $positive_capacity$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af270000-0000-4000-a000-000000000010',true),set_config('request.jwt.claims','{"sub":"af270000-0000-4000-a000-000000000010","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $legacy_scope_administrator$
DECLARE changes jsonb;r jsonb;
BEGIN
 SELECT jsonb_object_agg('can_view_prima_nota.'||n,jsonb_build_object('decision','allow','scope','legacy')) INTO changes FROM generate_series(1,5)n;
 r:=public.authorization_save_user('af270000-0000-4000-a000-000000000001','af270000-0000-4000-a000-000000000012',2,'{}',changes);
 IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'Administrator cannot save legacy-scoped PN actions';END IF;
END $legacy_scope_administrator$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
