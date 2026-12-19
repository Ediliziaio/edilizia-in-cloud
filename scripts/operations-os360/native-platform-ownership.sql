-- Local runtime foundation repair only: trusted platform roles own their own vendor objects.
-- Restores vendor schema USAGE only; no business-table grant or policy changes.
-- Not an application migration.
BEGIN;
ALTER SCHEMA auth OWNER TO supabase_auth_admin;
-- Recreating the vendor Storage schema loses the standard schema-level USAGE.
-- These grants expose names only; native table grants and RLS still govern every object.
GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role;
DO $ownership$
DECLARE r record;
BEGIN
 FOR r IN SELECT c.oid,c.relkind,n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='auth'AND c.relkind IN('r','p','S','v','m') LOOP
 EXECUTE format('ALTER %s %I.%I OWNER TO supabase_auth_admin',CASE r.relkind WHEN'S' THEN'SEQUENCE'WHEN'v'THEN'VIEW'WHEN'm'THEN'MATERIALIZED VIEW'ELSE'TABLE'END,r.nspname,r.relname);
 END LOOP;
 FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='auth'AND p.prokind='f' LOOP
 EXECUTE 'ALTER FUNCTION '||r.oid::regprocedure||' OWNER TO supabase_auth_admin';
 END LOOP;
 FOR r IN SELECT t.oid,n.nspname,t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='auth'AND t.typtype='e' LOOP
 EXECUTE format('ALTER TYPE %I.%I OWNER TO supabase_auth_admin',r.nspname,r.typname);
 END LOOP;
END $ownership$;
COMMIT;
