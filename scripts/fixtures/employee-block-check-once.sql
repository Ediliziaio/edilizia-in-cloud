-- Offline reconstruction only. Verify per-statement blocking with reused plans.
BEGIN;
SET LOCAL track_functions='all';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method) VALUES
 ('af100000-0000-4000-a000-000000000001','Employee guard QA','guard@example.test','active','comped'),
 ('af100000-0000-4000-a000-000000000009','Foreign employee QA','foreign@example.test','active','comped');
INSERT INTO auth.users(id) VALUES('af100000-0000-4000-a000-000000000002');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email) VALUES
 ('af100000-0000-4000-a000-000000000002','af100000-0000-4000-a000-000000000001','Guard','QA','reader@example.test');
INSERT INTO public.user_roles(user_id,role) VALUES('af100000-0000-4000-a000-000000000002','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_employees,can_view_persone,can_view_costs)
 VALUES('af100000-0000-4000-a000-000000000002','af100000-0000-4000-a000-000000000001',true,true,true,false);
INSERT INTO public.employees(id,company_id,first_name,last_name,gross_salary,net_salary,costo_orario)
 SELECT ('af110000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid,
   CASE WHEN i=101 THEN 'af100000-0000-4000-a000-000000000009'::uuid ELSE 'af100000-0000-4000-a000-000000000001'::uuid END,
   'Synthetic','Employee',2800,2100,35 FROM generate_series(1,101)i;
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"af100000-0000-4000-a000-000000000002"}';
SET LOCAL request.jwt.claim.sub='af100000-0000-4000-a000-000000000002';
SET LOCAL request.jwt.claim.role='authenticated';
SELECT set_config('qa.employee_guard_calls',coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid='public.utente_bloccato()'::regprocedure),0)::text,true);
SET LOCAL ROLE authenticated;
PREPARE qa_employee_projection AS SELECT count(*) n,count(gross_salary)+count(net_salary)+count(costo_orario) exposed_amounts FROM public.employees_visibili;
DO $test$ DECLARE r record; BEGIN
 EXECUTE 'EXECUTE qa_employee_projection' INTO r;
 IF r.n<>100 OR r.exposed_amounts<>0 THEN RAISE EXCEPTION 'Employee scope or salary masking changed';END IF;
END $test$;
RESET ROLE;
DO $test$ DECLARE n bigint; BEGIN
 SELECT calls-current_setting('qa.employee_guard_calls')::bigint INTO n FROM pg_stat_xact_user_functions WHERE funcid='public.utente_bloccato()'::regprocedure;
 -- Includes the fixed permission-resolution checks; still below the 100 visible rows.
 IF n IS NULL OR n>64 THEN RAISE EXCEPTION 'Employee blocking check repeated per row: %',n;END IF;
END $test$;
UPDATE public.profiles SET is_blocked=true WHERE id='af100000-0000-4000-a000-000000000002';
SET LOCAL ROLE authenticated;
DO $test$ DECLARE r record; BEGIN
 EXECUTE 'EXECUTE qa_employee_projection' INTO r;
 IF r.n<>0 THEN RAISE EXCEPTION 'Prepared employee projection retained blocked access';END IF;
END $test$;
RESET ROLE;
UPDATE public.profiles SET is_blocked=false WHERE id='af100000-0000-4000-a000-000000000002';
SET LOCAL ROLE authenticated;
DO $test$ DECLARE r record; BEGIN
 EXECUTE 'EXECUTE qa_employee_projection' INTO r;
 IF r.n<>100 OR r.exposed_amounts<>0 THEN RAISE EXCEPTION 'Prepared employee projection did not restore masked access';END IF;
END $test$;
RESET ROLE;
SET LOCAL request.jwt.claims='{"role":"authenticated"}';
SET LOCAL request.jwt.claim.sub='';
SET LOCAL ROLE authenticated;
DO $test$ DECLARE r record; BEGIN
 EXECUTE 'EXECUTE qa_employee_projection' INTO r;
 IF r.n<>0 THEN RAISE EXCEPTION 'Missing user identity retained employee access';END IF;
END $test$;
RESET ROLE;
DEALLOCATE qa_employee_projection;
ROLLBACK;
