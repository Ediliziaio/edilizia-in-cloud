-- A zero-argument STABLE check is evaluated once per statement, not per employee.
-- Preserve the owner view, column order, masking expressions, ACL and security barrier.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path='';
DO $patch$
DECLARE
  v_definition text;
  v_before record;
  v_after record;
  v_old constant text := 'AND NOT public.utente_bloccato()';
  v_new constant text := 'AND NOT (SELECT public.utente_bloccato())';
BEGIN
  SELECT relowner,relacl,reloptions INTO STRICT v_before
    FROM pg_catalog.pg_class WHERE oid='public.employees_visibili'::regclass;
  IF NOT coalesce(v_before.reloptions @> ARRAY['security_barrier=true'],false) THEN
    RAISE EXCEPTION 'employees_visibili security barrier changed; review required';
  END IF;
  IF (SELECT provolatile FROM pg_catalog.pg_proc WHERE oid='public.utente_bloccato()'::regprocedure) <> 's' THEN
    RAISE EXCEPTION 'utente_bloccato must remain STABLE';
  END IF;
  v_definition := pg_catalog.pg_get_viewdef('public.employees_visibili'::regclass,true);
  IF strpos(v_definition,v_old)=0 THEN
    IF strpos(v_definition,'AND NOT ( SELECT public.utente_bloccato() AS utente_bloccato);')>0 THEN
      RETURN;
    END IF;
    RAISE EXCEPTION 'Employee blocking predicate changed; review required';
  END IF;
  IF (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old)<>1 THEN
    RAISE EXCEPTION 'Unexpected number of employee blocking predicates';
  END IF;
  v_definition := replace(v_definition,v_old,v_new);
  EXECUTE 'CREATE OR REPLACE VIEW public.employees_visibili WITH ('
    ||array_to_string(v_before.reloptions,',')||') AS '||v_definition;
  SELECT relowner,relacl,reloptions INTO STRICT v_after
    FROM pg_catalog.pg_class WHERE oid='public.employees_visibili'::regclass;
  IF v_after IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'Employee view privileges or options changed';
  END IF;
END
$patch$;
