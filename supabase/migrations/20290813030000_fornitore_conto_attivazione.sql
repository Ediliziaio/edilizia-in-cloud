-- Defaults follow the company's accounting mode; existing invoices are untouched.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE p pg_proc;old_meta jsonb;new_meta jsonb;b text;
BEGIN
 SELECT *INTO STRICT p FROM pg_proc WHERE oid='private.ricevuta_conto_generale_fornitore()'::regprocedure;
 IF NOT p.prosecdef OR p.prorettype<>'trigger'::regtype OR p.provolatile<>'v'OR p.proparallel<>'u'OR p.proleakproof OR p.proisstrict OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=p.proowner AND(rolsuper OR rolbypassrls))
  OR EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE a.grantor<>p.proowner OR a.is_grantable OR a.privilege_type<>'EXECUTE'OR NOT(a.grantee=p.proowner OR(r.rolname='postgres'AND(r.rolsuper OR r.rolbypassrls))))THEN RAISE EXCEPTION 'EIC_SUPPLIER_COA_CONTRACT activation attributes';END IF;
 IF md5(p.prosrc)='f41fef0c5fa06174f792ad9e2470dd32'THEN RETURN;END IF;
 IF md5(p.prosrc)<>'5f00eb7c3c15b33b7791b06c60d72246'OR NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]THEN RAISE EXCEPTION 'EIC_SUPPLIER_COA_CONTRACT activation source';END IF;
 old_meta:=to_jsonb(p)-'prosrc';
 b:=replace(p.prosrc,E'BEGIN\n',E'BEGIN\n IF NOT EXISTS(SELECT 1 FROM public.companies WHERE id=NEW.company_id AND contabilita_generale_attiva)THEN RETURN NEW;END IF;\n');
 IF md5(b)<>'f41fef0c5fa06174f792ad9e2470dd32'THEN RAISE EXCEPTION 'EIC_SUPPLIER_COA_CONTRACT activation patch';END IF;
 EXECUTE replace(pg_get_functiondef(p.oid),p.prosrc,b);
 SELECT to_jsonb(q)-'prosrc'INTO new_meta FROM pg_proc q WHERE q.oid=p.oid;
 IF old_meta IS DISTINCT FROM new_meta THEN RAISE EXCEPTION 'EIC_SUPPLIER_COA_CONTRACT activation metadata';END IF;
END $patch$;
COMMIT;
