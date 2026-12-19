BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method) VALUES
('ba990000-0000-4000-a000-000000000001','Report QA','report@example.invalid','active','comped');
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode) VALUES
('ba990000-0000-4000-a000-000000000001','report','ba990000-0000-4000-a000-000000000002','admin');
INSERT INTO public.aedix_service_clients(id,company_id,product_line_id,contact_id,cliente_nome) VALUES
('ba990000-0000-4000-a000-000000000003','ba990000-0000-4000-a000-000000000001','ba990000-0000-4000-a000-000000000004','ba990000-0000-4000-a000-000000000005','Synthetic report');
INSERT INTO public.mkt_metriche_giorno(service_client_id,giorno,stato_cliente,semaforo,lead_grezzi_giorno) VALUES
('ba990000-0000-4000-a000-000000000003','2040-01-17','attivo','V',7);
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb;BEGIN
 -- L'azienda con regole commerciali resta ristretta; il lavoro di piattaforma senza azienda no (20291217160200).
 IF NOT private.commercial_rpc_restricted('ba990000-0000-4000-a000-000000000001','{}') THEN RAISE EXCEPTION 'Missing restricted report fixture';END IF;
 IF private.commercial_rpc_restricted(NULL,'{}') THEN RAISE EXCEPTION 'Platform work without company still restricted';END IF;
 r:=public.mkt_rapporto_mattino('2040-01-17');
 IF r->>'giorno'<>'2040-01-17' OR jsonb_array_length(r->'clienti')<>1 OR r->'clienti'->0->>'cliente_nome'<>'Synthetic report' OR (r->'ieri'->>'lead')::int<>7 THEN RAISE EXCEPTION 'Server report changed or empty';END IF;
END $test$;
SET LOCAL request.jwt.claims='{"role":"authenticated"}';
DO $test$ BEGIN
 BEGIN PERFORM private.mkt_rapporto_mattino_server('2040-01-17');RAISE EXCEPTION 'Wrong JWT accepted by server adapter';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.mkt_rapporto_mattino('2040-01-17');RAISE EXCEPTION 'Wrong JWT accepted by public report';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM private.mkt_rapporto_mattino_server('2040-01-17');RAISE EXCEPTION 'Interactive SQL role entered adapter';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.mkt_rapporto_mattino('2040-01-17');RAISE EXCEPTION 'Interactive SQL role entered server branch';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','private.mkt_rapporto_mattino_server(date)','EXECUTE') OR has_function_privilege('anon','private.mkt_rapporto_mattino_server(date)','EXECUTE') THEN RAISE EXCEPTION 'Server report adapter exposed';END IF;
 IF (SELECT prosecdef FROM pg_proc WHERE oid='public.mkt_rapporto_mattino(date)'::regprocedure) THEN RAISE EXCEPTION 'Interactive invoker changed';END IF;
END $test$;
ROLLBACK;
