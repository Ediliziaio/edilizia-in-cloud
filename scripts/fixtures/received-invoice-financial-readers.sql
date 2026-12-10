-- Disposable canonical full-history ONLY. No replacement helper, grant, policy
-- bypass or live rows. Replica mode seeds invented rows; tested reads use origin.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method)VALUES
 ('fa130000-0000-4000-a000-000000000001','Synthetic commercial saldi','saldi-commercial@example.test','active','comped'),
 ('fa130000-0000-4000-a000-000000000002','Synthetic normal saldi','saldi-normal@example.test','active','comped');
INSERT INTO auth.users(id)SELECT('fa130000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(10,12)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email)SELECT id,
 CASE WHEN id='fa130000-0000-4000-a000-000000000011'THEN'fa130000-0000-4000-a000-000000000002'::uuid ELSE'fa130000-0000-4000-a000-000000000001'::uuid END,
 'Synthetic','Saldi',id||'@example.test'FROM auth.users WHERE id::text LIKE'fa130000-%';
INSERT INTO public.user_roles(user_id,role)VALUES
 ('fa130000-0000-4000-a000-000000000010','company_admin'),
 ('fa130000-0000-4000-a000-000000000011','company_staff'),
 ('fa130000-0000-4000-a000-000000000012','company_staff'),
 ('fa130000-0000-4000-a000-000000000012','salesperson');
INSERT INTO public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_billing,can_view_costs,can_manage_purchasing,can_manage_suppliers,can_view_orders,can_view_order_amounts,can_view_order_payment_status)
 SELECT id,company_id,true,true,false,false,false,true,true,true FROM public.profiles WHERE id IN('fa130000-0000-4000-a000-000000000011','fa130000-0000-4000-a000-000000000012');
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled)VALUES
 ('fa130000-0000-4000-a000-000000000001','crm_advanced_access',true),
 ('fa130000-0000-4000-a000-000000000001','crm_private_calendars',true);
INSERT INTO private.commercial_access_serialization(company_id)VALUES('fa130000-0000-4000-a000-000000000001'),('fa130000-0000-4000-a000-000000000002');
INSERT INTO public.marketing_pipelines(id,company_id,name,position)VALUES('fa130000-0000-4000-a000-000000000020','fa130000-0000-4000-a000-000000000001','Legacy visible saldi',0);
INSERT INTO public.orders(id,company_id,description,total_amount,order_type,valorizzazione,commercial_pipeline_id,assigned_to)VALUES('fa130000-0000-4000-a000-000000000030','fa130000-0000-4000-a000-000000000001','Visible synthetic saldi',1000,'appaltatore_lavoro','a_misura','fa130000-0000-4000-a000-000000000020','fa130000-0000-4000-a000-000000000012');
INSERT INTO public.company_costs(id,company_id,order_id,name,amount,cost_type,due_date,is_paid,paid_date)VALUES
 ('fa130000-0000-4000-a000-000000000040','fa130000-0000-4000-a000-000000000001','fa130000-0000-4000-a000-000000000030','Synthetic marked commercial',1000,'variable','2026-12-01',true,'2026-12-01'),
 ('fa130000-0000-4000-a000-000000000041','fa130000-0000-4000-a000-000000000002',null,'Synthetic marked normal',1000,'variable','2026-12-01',true,'2026-12-01');
INSERT INTO public.fatture_ricevute(id,company_id,company_cost_id,cedente_ragione_sociale,data_fattura,numero_fattura,totale_documento,netto_a_pagare,pagata_il,stato,tipo_documento)VALUES
 ('fa130000-0000-4000-a000-000000000050','fa130000-0000-4000-a000-000000000001','fa130000-0000-4000-a000-000000000040','Synthetic only','2026-12-01','QA-SALDI-C',1000,1000,'2026-12-01','contabilizzata','TD01'),
 ('fa130000-0000-4000-a000-000000000051','fa130000-0000-4000-a000-000000000002','fa130000-0000-4000-a000-000000000041','Synthetic only','2026-12-01','QA-SALDI-N',1000,1000,'2026-12-01','contabilizzata','TD01');
INSERT INTO public.rate_fornitori(id,company_id,company_cost_id,fattura_ricevuta_id,numero,origine,importo,stato,pagata_il,scadenza)VALUES
 ('fa130000-0000-4000-a000-000000000060','fa130000-0000-4000-a000-000000000001','fa130000-0000-4000-a000-000000000040','fa130000-0000-4000-a000-000000000050',1,'fattura',1000,'pagata','2026-12-01','2026-12-01'),
 ('fa130000-0000-4000-a000-000000000061','fa130000-0000-4000-a000-000000000002','fa130000-0000-4000-a000-000000000041','fa130000-0000-4000-a000-000000000051',1,'fattura',1000,'pagata','2026-12-01','2026-12-01');
-- Real evidence is deliberately invisible to billing-only actors, but must
-- still count in the minimal authorized balance DTO.
INSERT INTO public.prima_nota_entries(company_id,cost_id,direction,description,amount,entry_date)VALUES
 ('fa130000-0000-4000-a000-000000000001','fa130000-0000-4000-a000-000000000040','uscita','Synthetic evidence only',300,'2026-12-01'),
 ('fa130000-0000-4000-a000-000000000002','fa130000-0000-4000-a000-000000000041','uscita','Synthetic evidence only',300,'2026-12-01');
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"fa130000-0000-4000-a000-000000000010"}';
SET LOCAL request.jwt.claim.sub='fa130000-0000-4000-a000-000000000010';SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated;
-- Actual activation command creates a protected pipeline; the source pipeline
-- retains native legacy visibility. This forces the real restricted dispatcher.
DO $activate$DECLARE result jsonb;BEGIN
 result:=public.commercial_create_pipeline('fa130000-0000-4000-a000-000000000001','Protected saldi synthetic','[{"name":"New","auto_status":"open"}]','{"mode":"admin","grants":[],"protect_values":true}');
 IF result->>'id' IS NULL THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_ACTIVATION_MISSING';END IF;
END $activate$;
DO $cost_contract$DECLARE d jsonb;BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_costs WHERE id='fa130000-0000-4000-a000-000000000040')THEN RAISE EXCEPTION'EIC_ARCORE_ADMIN_COST_SOURCE_DENIED';END IF;
 IF public.puo_vedere_costi(auth.uid(),'fa130000-0000-4000-a000-000000000001')IS NOT TRUE THEN RAISE EXCEPTION'EIC_ARCORE_ADMIN_COST_MODULE_DENIED';END IF;
 d:=public.dettaglio_pagamento_costo('fa130000-0000-4000-a000-000000000040');
 IF (d->>'pagato')::numeric IS DISTINCT FROM 300::numeric OR (d->>'residuo')::numeric IS DISTINCT FROM 700::numeric THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_COST_DETAIL_VALUE';END IF;
END $cost_contract$;RESET ROLE;
-- Normal billing reader, explicitly WITHOUT Costi. No helper is mocked.
SET LOCAL request.jwt.claim.sub='fa130000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"fa130000-0000-4000-a000-000000000011"}';SET LOCAL ROLE authenticated;
DO $normal$DECLARE p numeric;r numeric;BEGIN
 IF NOT public.puo_vedere_documenti_fornitore()OR public.has_permission(auth.uid(),'can_view_costs')THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_NORMAL_PRECONDITION';END IF;
 SELECT pagato,residuo INTO p,r FROM public.fatture_ricevute_saldi('fa130000-0000-4000-a000-000000000002',2026)WHERE id='fa130000-0000-4000-a000-000000000051';
 IF p IS DISTINCT FROM 300::numeric OR r IS DISTINCT FROM 700::numeric THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_NORMAL_VALUE';END IF;
 BEGIN PERFORM * FROM public.fatture_ricevute_saldi('fa130000-0000-4000-a000-000000000001',2026);RAISE EXCEPTION'EIC_ARCORE_SALDI_FOREIGN_LEAK';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.dettaglio_pagamento_costo('fa130000-0000-4000-a000-000000000041');RAISE EXCEPTION'EIC_ARCORE_SALDI_COSTS_LEAK';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $normal$;RESET ROLE;
-- The following checks are a read-only request. Its native transaction-local
-- permission memo must not leak into the later, separate upgraded request.
SAVEPOINT received_reader_prior_request;
SET LOCAL request.jwt.claim.sub='fa130000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"fa130000-0000-4000-a000-000000000012"}';SET LOCAL ROLE authenticated;
DO $commercial$DECLARE p numeric;r numeric;BEGIN
 IF NOT public.puo_vedere_documenti_fornitore()THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_COMMERCIAL_MODULE_DENIED';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.fatture_ricevute WHERE id='fa130000-0000-4000-a000-000000000050')THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_COMMERCIAL_SOURCE_DENIED';END IF;
 IF NOT private.commercial_rpc_restricted('fa130000-0000-4000-a000-000000000001',ARRAY['fa130000-0000-4000-a000-000000000001'::uuid])THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_RESTRICTED_NOT_EXERCISED';END IF;
 BEGIN SELECT pagato,residuo INTO p,r FROM public.fatture_ricevute_saldi('fa130000-0000-4000-a000-000000000001',2026)WHERE id='fa130000-0000-4000-a000-000000000050';
 EXCEPTION WHEN insufficient_privilege THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_COMMERCIAL_READ_DENIED';END;
 IF p IS DISTINCT FROM 300::numeric OR r IS DISTINCT FROM 700::numeric THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_COMMERCIAL_VALUE';END IF;
 BEGIN PERFORM public.dettaglio_pagamento_costo('fa130000-0000-4000-a000-000000000040');RAISE EXCEPTION'EIC_ARCORE_SALDI_COMMERCIAL_COSTS_LEAK';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 -- 20290823151000: i rami ristretti invoker chiamano l'aiuto interno, quindi authenticated lo esegue;
 -- resta fuori dall'API (schema private non esposto) e chiuso ad anon.
 IF has_function_privilege('anon','private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)','EXECUTE')THEN RAISE EXCEPTION'EIC_ARCORE_SALDI_RAW_LEAK';END IF;
END $commercial$;RESET ROLE;
ROLLBACK TO SAVEPOINT received_reader_prior_request;
RELEASE SAVEPOINT received_reader_prior_request;
-- Upgrade only this invented actor in this rollback fixture to exercise the
-- legitimate restricted Costi path, never grant raw functions or mock RLS.
SET LOCAL session_replication_role=replica;
UPDATE public.staff_permissions SET can_view_costs=true WHERE user_id='fa130000-0000-4000-a000-000000000012';
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claim.sub='fa130000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"fa130000-0000-4000-a000-000000000012"}';
SET LOCAL ROLE authenticated;
DO $restricted_cost$DECLARE d jsonb;BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_costs WHERE id='fa130000-0000-4000-a000-000000000040')THEN RAISE EXCEPTION'EIC_ARCORE_RESTRICTED_COST_SOURCE_DENIED';END IF;
 IF public.puo_vedere_costi(auth.uid(),'fa130000-0000-4000-a000-000000000001')IS NOT TRUE THEN RAISE EXCEPTION'EIC_ARCORE_RESTRICTED_COST_MODULE_DENIED';END IF;
 IF NOT private.commercial_rpc_restricted('fa130000-0000-4000-a000-000000000001',ARRAY['fa130000-0000-4000-a000-000000000001'::uuid])THEN RAISE EXCEPTION'EIC_ARCORE_COST_NOT_RESTRICTED';END IF;
 d:=public.dettaglio_pagamento_costo('fa130000-0000-4000-a000-000000000040');
 IF(d->>'pagato')::numeric IS DISTINCT FROM 300::numeric OR(d->>'residuo')::numeric IS DISTINCT FROM 700::numeric THEN RAISE EXCEPTION'EIC_ARCORE_RESTRICTED_COST_VALUE';END IF;
 -- An empty bank quote set is still a valid readable result, not a 42501.
 PERFORM *FROM public.fornitore_quote_per_scadenze('fa130000-0000-4000-a000-000000000001');
END $restricted_cost$;RESET ROLE;
ROLLBACK;
