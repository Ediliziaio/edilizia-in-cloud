-- Independent local-only ACL checks. No records written; always rollback.
BEGIN;
SET LOCAL statement_timeout='15s';
DO $access$
DECLARE signature text:='public.operations_approval_finish(uuid,uuid,uuid,boolean,jsonb)';denied boolean:=false;zero uuid:='00000000-0000-0000-0000-000000000000';
BEGIN
 IF has_function_privilege('authenticated',signature,'EXECUTE') OR has_function_privilege('anon',signature,'EXECUTE') THEN RAISE EXCEPTION 'Finish exposed to interactive/anonymous role';END IF;
 IF NOT has_function_privilege('service_role',signature,'EXECUTE') THEN RAISE EXCEPTION 'Platform worker execute missing';END IF;
 PERFORM set_config('request.jwt.claims','{"role":"authenticated"}',true);PERFORM set_config('request.jwt.claim.role','authenticated',true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN
  PERFORM public.operations_approval_finish(zero,zero,zero,true,'{}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Authenticated caller reached finish';END IF;
 EXECUTE 'RESET ROLE';
 -- Even a SQL service role may not finish with a non-platform JWT context.
 PERFORM set_config('request.jwt.claims','{"role":"authenticated"}',true);PERFORM set_config('request.jwt.claim.role','',true);
 EXECUTE 'SET LOCAL ROLE service_role';denied:=false;
 BEGIN
  PERFORM public.operations_approval_finish(zero,zero,zero,true,'{}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Non-platform JWT reached finish';END IF;
 RAISE NOTICE 'PASS finish ACL, authenticated invocation denied, non-platform JWT denied';
END $access$;
ROLLBACK;
