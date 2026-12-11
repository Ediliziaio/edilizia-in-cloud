BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode) VALUES
('ac980000-0000-4000-a000-000000000001','Synthetic utilities','utilities@example.invalid','active','comped','native');
INSERT INTO public.fatture_ricevute(id,company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,imponibile_totale)
VALUES('ac980000-0000-4000-a000-000000000010','ac980000-0000-4000-a000-000000000001','Synthetic supplier','IT00000000000','TEST-1',current_date,100);
INSERT INTO public.orders(id,company_id,description) VALUES('ac980000-0000-4000-a000-000000000020','ac980000-0000-4000-a000-000000000001','Synthetic order');
INSERT INTO public.utenze(id,company_id,tipo,codice,codice_chiave) VALUES('ac980000-0000-4000-a000-000000000030','ac980000-0000-4000-a000-000000000001','luce','IT001E02621800','IT001E02621800');
INSERT INTO public.utenze_destinazioni(company_id,utenza_id,destinazione_tipo,order_id,valido_dal) VALUES('ac980000-0000-4000-a000-000000000001','ac980000-0000-4000-a000-000000000030','commessa','ac980000-0000-4000-a000-000000000020',current_date-30);
INSERT INTO public.company_costs(id,company_id,name,amount,due_date) VALUES('ac980000-0000-4000-a000-000000000040','ac980000-0000-4000-a000-000000000001','Synthetic electricity',100,current_date);
INSERT INTO public.fatture_ricevute(id,company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,imponibile_totale,company_cost_id)
VALUES('ac980000-0000-4000-a000-000000000011','ac980000-0000-4000-a000-000000000001','Synthetic supplier','IT00000000000','TEST-2',current_date,100,'ac980000-0000-4000-a000-000000000040');
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb; BEGIN
 r:=public.bolletta_registra('ac980000-0000-4000-a000-000000000010','{"utenze":[{"codice":"IT001E02621799","tipo_utenza":"luce","importo":100}]}');
 IF r->'costo'->>'esito'<>'da_collegare' THEN RAISE EXCEPTION 'Unexpected recognition result: %',r; END IF;
 r:=public.bolletta_registra('ac980000-0000-4000-a000-000000000010','{"utenze":[]}');
 IF r->>'gia_letta'<>'true' THEN RAISE EXCEPTION 'Retry duplicated recognition'; END IF;
 r:=public.bolletta_registra('ac980000-0000-4000-a000-000000000011','{"utenze":[{"codice":"IT001E02621800","tipo_utenza":"luce","importo":100}]}');
 IF r->'costo'->>'esito'<>'proposta' THEN RAISE EXCEPTION 'Automatic switch off ignored: %',r; END IF;
 IF (SELECT order_id FROM public.company_costs WHERE id='ac980000-0000-4000-a000-000000000040') IS NOT NULL THEN RAISE EXCEPTION 'Proposal modified cost'; END IF;
END $test$;
RESET ROLE;
-- A new invoice with the switch enabled applies the cost via the same server chain.
SET LOCAL session_replication_role=replica;
INSERT INTO public.company_governance_settings(company_id,collegamento_automatico) VALUES('ac980000-0000-4000-a000-000000000001',true);
INSERT INTO public.company_costs(id,company_id,name,amount,due_date) VALUES('ac980000-0000-4000-a000-000000000041','ac980000-0000-4000-a000-000000000001','Synthetic second electricity',100,current_date);
INSERT INTO public.fatture_ricevute(id,company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,imponibile_totale,company_cost_id)
VALUES('ac980000-0000-4000-a000-000000000012','ac980000-0000-4000-a000-000000000001','Synthetic supplier','IT00000000000','TEST-3',current_date,100,'ac980000-0000-4000-a000-000000000041');
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb; BEGIN
 r:=public.bolletta_registra('ac980000-0000-4000-a000-000000000012','{"utenze":[{"codice":"IT001E02621800","tipo_utenza":"luce","importo":100}]}');
 IF r->'costo'->>'esito'<>'applicato' THEN RAISE EXCEPTION 'Automatic switch on ignored: %',r; END IF;
 IF (SELECT order_id FROM public.company_costs WHERE id='ac980000-0000-4000-a000-000000000041') IS DISTINCT FROM 'ac980000-0000-4000-a000-000000000020'::uuid THEN RAISE EXCEPTION 'Cost not assigned'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.acquisti_collegamenti WHERE da_id='ac980000-0000-4000-a000-000000000012' AND esito='automatico') THEN RAISE EXCEPTION 'Audit link missing'; END IF;
END $test$;
RESET ROLE;
-- Even corrupt cross-tenant destination data must not be assigned by the server adapter.
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode) VALUES
('ac980000-0000-4000-a000-000000000002','Foreign synthetic','foreign-utilities@example.invalid','active','comped','native');
INSERT INTO public.orders(id,company_id,description) VALUES('ac980000-0000-4000-a000-000000000021','ac980000-0000-4000-a000-000000000002','Foreign order');
UPDATE public.utenze_destinazioni SET order_id='ac980000-0000-4000-a000-000000000021' WHERE utenza_id='ac980000-0000-4000-a000-000000000030';
INSERT INTO public.fatture_ricevute(id,company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,imponibile_totale,company_cost_id)
VALUES('ac980000-0000-4000-a000-000000000013','ac980000-0000-4000-a000-000000000001','Synthetic supplier','IT00000000000','TEST-4',current_date,100,'ac980000-0000-4000-a000-000000000040');
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 BEGIN
  PERFORM public.bolletta_registra('ac980000-0000-4000-a000-000000000013','{"utenze":[{"codice":"IT001E02621800","tipo_utenza":"luce","importo":100}]}');
  RAISE EXCEPTION 'Foreign destination accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.bollette WHERE fattura_ricevuta_id='ac980000-0000-4000-a000-000000000013') THEN RAISE EXCEPTION 'Failed registration was not atomic'; END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN
  PERFORM public.bolletta_registra('ac980000-0000-4000-a000-000000000010','{}');
  RAISE EXCEPTION 'Interactive caller entered server registration';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.bolletta_registra(uuid,jsonb)','EXECUTE')
 OR has_function_privilege('anon','public.bolletta_registra(uuid,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','private.bolletta_applica_costo_server(uuid,text)','EXECUTE')
 OR has_function_privilege('service_role','private.bolletta_applica_costo_server(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Server adapter exposed'; END IF;
END $test$;
ROLLBACK;
