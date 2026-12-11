-- Real RLS and INSERT/UPDATE RETURNING on invented data; all changes roll back.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL track_functions='all';
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.marketing_contacts'::regclass AND polname='commercial_child_scope'
   AND md5(pg_get_expr(polqual,polrelid))='3daec3e2f4d6115407701c850f4e66a2'
   AND md5(pg_get_expr(polwithcheck,polrelid))='a5b5597687fca16e1af90bf4abaa0936') THEN
  RAISE EXCEPTION 'Installed contact policy differs from the optimized policy under test';
 END IF;
END $test$;
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode) VALUES
('ac990000-0000-4000-a000-000000000001','Contact policy test','contact-policy@example.invalid','active','comped','native'),
('ac990000-0000-4000-a000-000000000002','Foreign contact test','foreign-policy@example.invalid','active','comped','native');
INSERT INTO auth.users(id,email) VALUES
('ac990000-0000-4000-a000-000000000010','admin-policy@example.invalid'),
('ac990000-0000-4000-a000-000000000011','staff-policy@example.invalid'),
('ac990000-0000-4000-a000-000000000012','foreign-admin-policy@example.invalid');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email) SELECT id,
 CASE WHEN id='ac990000-0000-4000-a000-000000000012' THEN 'ac990000-0000-4000-a000-000000000002'::uuid ELSE 'ac990000-0000-4000-a000-000000000001'::uuid END,
 'Synthetic','Actor',email FROM auth.users WHERE id::text LIKE 'ac990000-%';
INSERT INTO public.user_roles(user_id,role) VALUES
('ac990000-0000-4000-a000-000000000010','company_admin'),
('ac990000-0000-4000-a000-000000000011','company_staff'),
('ac990000-0000-4000-a000-000000000012','company_admin');
INSERT INTO public.marketing_pipelines(id,company_id,name) VALUES
('ac990000-0000-4000-a000-000000000020','ac990000-0000-4000-a000-000000000001','Private synthetic pipeline');
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode) VALUES
('ac990000-0000-4000-a000-000000000001','pipeline','ac990000-0000-4000-a000-000000000020','admin');
INSERT INTO public.marketing_contacts(id,company_id,first_name,commercial_pipeline_id) VALUES
('ac990000-0000-4000-a000-000000000031','ac990000-0000-4000-a000-000000000001','Visible one',NULL),
('ac990000-0000-4000-a000-000000000032','ac990000-0000-4000-a000-000000000001','Visible two',NULL),
('ac990000-0000-4000-a000-000000000033','ac990000-0000-4000-a000-000000000001','Private contact','ac990000-0000-4000-a000-000000000020'),
('ac990000-0000-4000-a000-000000000034','ac990000-0000-4000-a000-000000000002','Foreign contact',NULL),
('ac990000-0000-4000-a000-000000000035','ac990000-0000-4000-a000-000000000001','Missing resource','ac990000-0000-4000-a000-000000000099');
SET LOCAL session_replication_role=origin;
DO $test$
DECLARE phase text;actor uuid;baseline jsonb:='{}';optimized jsonb:='{}';actual jsonb;n uuid;before_calls bigint;after_calls bigint;visible_count bigint;
BEGIN
 FOREACH phase IN ARRAY ARRAY['baseline','optimized'] LOOP
  IF phase='baseline' THEN
   ALTER POLICY commercial_child_scope ON public.marketing_contacts USING(public.commercial_row_access(company_id,to_jsonb(marketing_contacts.*)));
  ELSE
   ALTER POLICY commercial_child_scope ON public.marketing_contacts USING(CASE WHEN commercial_pipeline_id IS NULL AND commercial_calendar_id IS NULL AND commercial_opportunity_id IS NULL
    THEN company_id IN(SELECT private.commercial_contact_member_companies()) ELSE public.commercial_row_access(company_id,to_jsonb(marketing_contacts.*)) END);
  END IF;
  FOREACH actor IN ARRAY ARRAY['ac990000-0000-4000-a000-000000000010'::uuid,'ac990000-0000-4000-a000-000000000011','ac990000-0000-4000-a000-000000000012'] LOOP
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
   PERFORM set_config('request.jwt.claim.sub',actor::text,true);
   PERFORM set_config('request.jwt.claim.role','authenticated',true);
   PERFORM set_config('request.headers','{"x-company-id":"ac990000-0000-4000-a000-000000000001"}',true);
   SET LOCAL ROLE authenticated;
   SELECT coalesce(jsonb_agg(id ORDER BY id),'[]') INTO actual FROM public.marketing_contacts WHERE id::text LIKE 'ac990000-%';
   RESET ROLE;
   IF phase='baseline' THEN baseline:=baseline||jsonb_build_object(actor,actual);ELSE optimized:=optimized||jsonb_build_object(actor,actual);END IF;
  END LOOP;
 END LOOP;
 IF baseline<>optimized THEN RAISE EXCEPTION 'Contact RLS changed across roles: % -> %',baseline,optimized;END IF;
 IF NOT(optimized->'ac990000-0000-4000-a000-000000000010' ? 'ac990000-0000-4000-a000-000000000031')
 OR optimized->'ac990000-0000-4000-a000-000000000010' ? 'ac990000-0000-4000-a000-000000000034' THEN RAISE EXCEPTION 'Tenant boundary or positive contact access failed';END IF;
 PERFORM set_config('request.jwt.claims','{"sub":"ac990000-0000-4000-a000-000000000010","role":"authenticated"}',true);
 PERFORM set_config('request.jwt.claim.sub','ac990000-0000-4000-a000-000000000010',true);
 SET LOCAL ROLE authenticated;
 INSERT INTO public.marketing_contacts(id,company_id,first_name) VALUES('ac990000-0000-4000-a000-000000000040','ac990000-0000-4000-a000-000000000001','Synthetic insert') RETURNING id INTO n;
 IF n IS NULL THEN RAISE EXCEPTION 'INSERT RETURNING lost the visible row';END IF;
 UPDATE public.marketing_contacts SET first_name='Synthetic update' WHERE id=n RETURNING id INTO n;
 IF n IS NULL THEN RAISE EXCEPTION 'UPDATE RETURNING lost the visible row';END IF;
 BEGIN
  INSERT INTO public.marketing_contacts(company_id,first_name)VALUES('ac990000-0000-4000-a000-000000000002','Foreign denied');
  RAISE EXCEPTION 'Foreign contact insertion allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 RESET ROLE;
 SELECT coalesce(sum(calls),0) INTO before_calls FROM pg_stat_xact_user_functions WHERE funcid='private.commercial_contact_member_companies()'::regprocedure;
 SET LOCAL ROLE authenticated;
 SELECT count(*) INTO visible_count FROM public.marketing_contacts WHERE company_id='ac990000-0000-4000-a000-000000000001'
  AND commercial_pipeline_id IS NULL AND commercial_calendar_id IS NULL AND commercial_opportunity_id IS NULL;
 RESET ROLE;
 SELECT coalesce(sum(calls),0) INTO after_calls FROM pg_stat_xact_user_functions WHERE funcid='private.commercial_contact_member_companies()'::regprocedure;
 IF visible_count<>3 OR after_calls-before_calls<>1 THEN RAISE EXCEPTION 'Contact count did not evaluate membership exactly once';END IF;
 IF has_function_privilege('anon','private.commercial_contact_member_companies()','EXECUTE') OR has_function_privilege('service_role','private.commercial_contact_member_companies()','EXECUTE') THEN RAISE EXCEPTION 'Unexpected helper privilege';END IF;
END $test$;
-- Future resource-bearing columns must not silently bypass resource controls.
SAVEPOINT schema_drift;
ALTER TABLE public.marketing_contacts ADD COLUMN metadata jsonb;
DO $test$ BEGIN
 BEGIN
  PERFORM private.commercial_contact_member_companies();
  RAISE EXCEPTION 'New scope-bearing column accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
ROLLBACK TO schema_drift;
ROLLBACK;
