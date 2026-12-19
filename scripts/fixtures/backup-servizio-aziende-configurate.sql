BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method) VALUES
('ba980000-0000-4000-a000-000000000001','Backup QA','backup@example.invalid','active','comped'),
('ba980000-0000-4000-a000-000000000002','Foreign backup QA','foreign-backup@example.invalid','active','comped');
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode) VALUES
('ba980000-0000-4000-a000-000000000001','report','ba980000-0000-4000-a000-000000000003','admin');
INSERT INTO auth.users(id) VALUES('ba980000-0000-4000-a000-000000000004');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email) VALUES
('ba980000-0000-4000-a000-000000000004','ba980000-0000-4000-a000-000000000001','Backup','QA','backup@example.invalid');
INSERT INTO public.orders(id,company_id,description) VALUES
('ba980000-0000-4000-a000-000000000011','ba980000-0000-4000-a000-000000000001','Backup order'),
('ba980000-0000-4000-a000-000000000012','ba980000-0000-4000-a000-000000000002','Foreign order');
INSERT INTO public.order_attachments(id,order_id,file_name,file_url,file_type,file_size,uploaded_by) VALUES
('ba980000-0000-4000-a000-000000000021','ba980000-0000-4000-a000-000000000011','Synthetic','synthetic','text/plain',0,'ba980000-0000-4000-a000-000000000004'),
('ba980000-0000-4000-a000-000000000022','ba980000-0000-4000-a000-000000000012','Foreign','foreign','text/plain',0,'ba980000-0000-4000-a000-000000000004');
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb;n bigint;BEGIN
 IF NOT private.commercial_rpc_restricted('ba980000-0000-4000-a000-000000000001','{}') THEN RAISE EXCEPTION 'Fixture does not reproduce restricted tenant';END IF;
 SELECT righe INTO n FROM public.admin_tabelle_con_dati('ba980000-0000-4000-a000-000000000001') WHERE tabella='order_attachments';
 IF n IS DISTINCT FROM 1::bigint THEN RAISE EXCEPTION 'Incorrect child count: %',n;END IF;
 r:=public.admin_esporta_blocco('ba980000-0000-4000-a000-000000000001','order_attachments',NULL,1);
 IF (r->>'n')::int<>1 OR r->'righe'->0->>'id'<>'ba980000-0000-4000-a000-000000000021' THEN RAISE EXCEPTION 'Foreign child exported or own child missing';END IF;
 r:=public.admin_esporta_blocco('ba980000-0000-4000-a000-000000000001','order_attachments',r->>'ultimo',1);
 IF (r->>'n')::int<>0 OR r->>'finito'<>'true' THEN RAISE EXCEPTION 'Pagination boundary violated';END IF;
 BEGIN PERFORM public.admin_esporta_blocco('ba980000-0000-4000-a000-000000000001','pg_authid',NULL,1);RAISE EXCEPTION 'Catalog exclusion bypassed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='Catalog exclusion bypassed' THEN RAISE;END IF;END;
 BEGIN PERFORM public.admin_esporta_blocco('ba980000-0000-4000-a000-000000000001','orders',NULL,20001);RAISE EXCEPTION 'Unbounded block accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='Unbounded block accepted' THEN RAISE;END IF;END;
END $test$;
-- Service SQL role alone is insufficient without the service JWT.
SET LOCAL request.jwt.claims='{"role":"authenticated"}';
DO $test$ BEGIN
 BEGIN PERFORM public.admin_tabelle_con_dati('ba980000-0000-4000-a000-000000000001');RAISE EXCEPTION 'Non-service JWT accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM private.backup_blocco_server('ba980000-0000-4000-a000-000000000001','orders',NULL,1);RAISE EXCEPTION 'Adapter accepted non-service JWT';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
-- A forged service JWT cannot promote an interactive SQL role.
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM public.admin_tabelle_con_dati('ba980000-0000-4000-a000-000000000001');RAISE EXCEPTION 'Interactive caller entered server branch';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM private.backup_tabelle_server('ba980000-0000-4000-a000-000000000001');RAISE EXCEPTION 'Interactive caller entered adapter';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','private.backup_tabelle_server(uuid)','EXECUTE')
 OR has_function_privilege('anon','private.backup_tabelle_server(uuid)','EXECUTE')
 OR has_function_privilege('authenticated','private.backup_blocco_server(uuid,text,text,integer)','EXECUTE')
 OR has_function_privilege('anon','private.backup_blocco_server(uuid,text,text,integer)','EXECUTE') THEN RAISE EXCEPTION 'Backup adapter exposed';END IF;
 IF (SELECT prosecdef FROM pg_proc WHERE oid='public.admin_tabelle_con_dati(uuid)'::regprocedure)
 OR (SELECT prosecdef FROM pg_proc WHERE oid='public.admin_esporta_blocco(uuid,text,text,integer)'::regprocedure) THEN RAISE EXCEPTION 'Interactive invoker boundary changed';END IF;
END $test$;
ROLLBACK;
