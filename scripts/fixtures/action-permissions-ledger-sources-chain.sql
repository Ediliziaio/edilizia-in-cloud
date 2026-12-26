-- Disposable canonical database only: caller RLS and real source readers.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af230000-0000-4000-a000-000000000001','Ledger source laboratory','ledger-source@example.test','active','comped','native'),
 ('af230000-0000-4000-a000-000000000002','Foreign ledger source laboratory','ledger-source-foreign@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af230000-0000-4000-a000-000000000010','ledger-source-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000001','Synthetic','Sources','ledger-source-office@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af230000-0000-4000-a000-000000000010','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,
 can_view_prima_nota,can_manage_payments,can_view_billing,can_view_order_amounts,can_view_costs,can_view_employees,only_assigned,action_permissions)
 VALUES('af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000001',false,true,false,true,true,true,true,false,false,
 '{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"allow","scope":"company"}}}');
INSERT INTO private.commercial_access_serialization(company_id) VALUES('af230000-0000-4000-a000-000000000001'),('af230000-0000-4000-a000-000000000002');
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled) VALUES('af230000-0000-4000-a000-000000000001','crm_advanced_access',true);
INSERT INTO public.marketing_pipelines(id,company_id,name,position) VALUES('af230000-0000-4000-a000-000000000080','af230000-0000-4000-a000-000000000001','Protected credit source',0);
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode) VALUES('af230000-0000-4000-a000-000000000001','pipeline','af230000-0000-4000-a000-000000000080','admin');
INSERT INTO public.orders(id,company_id,description,order_code,total_amount,commercial_pipeline_id)
 VALUES('af230000-0000-4000-a000-000000000081','af230000-0000-4000-a000-000000000001','Private credit source','PRIVATE-CREDIT',100,'af230000-0000-4000-a000-000000000080');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
 VALUES('af230000-0000-4000-a000-000000000020','af230000-0000-4000-a000-000000000001','Synthetic invoice','SOURCE-XML','2026-01-01','invoice','issued',100,0,100,20,'xml_import','af230000-0000-4000-a000-000000000010');
INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,data_emissione,totale_documento,totale_da_pagare,importo_pagato,cliente_snapshot)
 VALUES('af230000-0000-4000-a000-000000000030','af230000-0000-4000-a000-000000000001','fattura','emessa','PN-SOURCE',1,2026,'2026-01-01',100,100,20,'{"ragione_sociale":"Native source"}');
INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,data_emissione,totale_documento,totale_da_pagare,documento_correlato_id,cliente_snapshot)
 VALUES('af230000-0000-4000-a000-000000000031','af230000-0000-4000-a000-000000000001','nota_credito','emessa','PN-CREDIT',1,2026,'2026-01-02',-30,-30,'af230000-0000-4000-a000-000000000030','{"ragione_sociale":"Native source"}');
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_prima_nota.1';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af230000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $read_sources$
DECLARE c constant uuid:='af230000-0000-4000-a000-000000000001';n integer;amount numeric;
BEGIN
 SELECT count(*),sum(residuo) INTO n,amount FROM public.authorization_ledger_open_documents(c,'entrata');
 IF n<>2 OR amount<>130 THEN RAISE EXCEPTION 'Independent PN invoice source differs: %, %',n,amount;END IF;
 PERFORM * FROM public.authorization_ledger_open_documents(c,'uscita');
 PERFORM * FROM public.authorization_ledger_employees(c,2026,1);
 -- 20290823151000 (main) concede di proposito EXECUTE ad authenticated agli aiuti dello schema
 -- private che i rami ristretti chiamano: PostgREST non espone private. Resta vietato ad anon.
 IF has_function_privilege('anon','private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'PN selector exposed the private balance calculator';END IF;
 IF has_function_privilege('authenticated','public.documento_stornato_totale(uuid)','EXECUTE')
  OR has_function_privilege('authenticated','private.authorization_ledger_credit_native(uuid)','EXECUTE')
  OR has_function_privilege('authenticated','private.authorization_ledger_credit_sources_native(uuid,uuid)','EXECUTE')
  OR pg_has_role('authenticated','eic_ledger_source_executor','MEMBER') THEN
  RAISE EXCEPTION 'PN selector exposed owner-only native credit dependencies';END IF;
END $read_sources$;
RESET ROLE;
-- Preserve exact native credit arithmetic and reject the entire balance when
-- a credit's actual commercial source or tenant is unavailable.
SET LOCAL session_replication_role=replica;
UPDATE public.documenti_fiscali SET ordine_id='af230000-0000-4000-a000-000000000081' WHERE id='af230000-0000-4000-a000-000000000031';
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
DO $hidden_credit$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM * FROM public.authorization_ledger_open_documents('af230000-0000-4000-a000-000000000001','entrata');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'PN selector returned a partial hidden-credit balance';END IF;
END $hidden_credit$;
RESET ROLE;
SET LOCAL session_replication_role=replica;
UPDATE public.documenti_fiscali SET ordine_id=NULL,company_id='af230000-0000-4000-a000-000000000002' WHERE id='af230000-0000-4000-a000-000000000031';
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
DO $foreign_credit$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM public.authorization_ledger_document_credit('af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000030');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'PN selector accepted a foreign credit source';END IF;
END $foreign_credit$;
RESET ROLE;
SET LOCAL session_replication_role=replica;
UPDATE public.documenti_fiscali SET company_id='af230000-0000-4000-a000-000000000001' WHERE id='af230000-0000-4000-a000-000000000031';
SET LOCAL session_replication_role=origin;
UPDATE public.staff_permissions SET can_view_billing=false,can_view_costs=false,can_manage_payments=false
 WHERE user_id='af230000-0000-4000-a000-000000000010' AND company_id='af230000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
-- The native fiscal policy caches aziende_con_permesso for one transaction
-- (one HTTP request). This fixture changes rights inside the same transaction;
-- first compare the still-cached native source, then model the next request by
-- clearing only this synthetic actor's three changed permission cache entries.
DO $cached_native_source$
BEGIN
 IF EXISTS(
  SELECT id FROM public.authorization_ledger_open_documents('af230000-0000-4000-a000-000000000001','entrata')
  EXCEPT (SELECT id FROM public.invoices WHERE company_id='af230000-0000-4000-a000-000000000001'
   UNION SELECT id FROM public.documenti_fiscali WHERE company_id='af230000-0000-4000-a000-000000000001')
 ) THEN RAISE EXCEPTION 'PN selector widened its native invoice sources';END IF;
END $cached_native_source$;
DO $next_source_request$
DECLARE permission text;
BEGIN
 FOREACH permission IN ARRAY ARRAY['can_view_billing','can_view_costs','can_manage_payments'] LOOP
  PERFORM set_config('permessi.a'||replace(auth.uid()::text,'-','')||'_'||permission,'',true);
 END LOOP;
END $next_source_request$;
DO $no_source_grant$
BEGIN
 IF EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE company_id='af230000-0000-4000-a000-000000000001')
  OR EXISTS(SELECT 1 FROM public.invoices WHERE company_id='af230000-0000-4000-a000-000000000001') THEN
  RAISE EXCEPTION 'Synthetic invoice source rights were not revoked in the next request';END IF;
 IF EXISTS(SELECT 1 FROM public.authorization_ledger_open_documents('af230000-0000-4000-a000-000000000001','entrata')) THEN
  RAISE EXCEPTION 'PN consultation granted invoice source access';END IF;
END $no_source_grant$;
RESET ROLE;
UPDATE public.staff_permissions SET can_view_prima_nota=true,action_permissions='{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af230000-0000-4000-a000-000000000010' AND company_id='af230000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $denied_sources$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM * FROM public.prima_nota_documenti_aperti('af230000-0000-4000-a000-000000000001','entrata');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Original PN reader ignored consultation denial';END IF;
 denied:=false;
 BEGIN PERFORM * FROM public.authorization_ledger_employees('af230000-0000-4000-a000-000000000001',2026,1);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Payroll selector ignored consultation denial';END IF;
END $denied_sources$;
RESET ROLE;
ROLLBACK;
