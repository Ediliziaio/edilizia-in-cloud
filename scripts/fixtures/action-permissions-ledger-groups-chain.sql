-- Canonical disposable full-history only. Invented data and full rollback.
-- Every tested operation uses original source helpers, RLS and callbacks.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode) VALUES
 ('af240000-0000-4000-a000-000000000001','PN group laboratory','pn-group@example.test','active','comped','native'),
 ('af240000-0000-4000-a000-000000000002','Foreign PN laboratory','pn-group-foreign@example.test','active','comped','native'),
 ('af240000-0000-4000-a000-000000000003','Private PN laboratory','pn-group-private@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af240000-0000-4000-a000-000000000010','pn-group-office@example.test'),('af240000-0000-4000-a000-000000000013','pn-private-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af240000-0000-4000-a000-000000000010','af240000-0000-4000-a000-000000000001','Synthetic','Financial','pn-group-office@example.test',false),
 ('af240000-0000-4000-a000-000000000013','af240000-0000-4000-a000-000000000003','Synthetic','Private','pn-private-office@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af240000-0000-4000-a000-000000000010','company_staff'),('af240000-0000-4000-a000-000000000013','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,
 can_view_prima_nota,can_manage_payments,can_view_billing,can_view_costs,can_view_order_amounts,can_view_orders,can_edit_orders,
 can_view_tesoreria,can_reconcile_bank_transactions,only_assigned,action_permissions)
 SELECT p.id,p.company_id,false,true,p.company_id='af240000-0000-4000-a000-000000000001',true,true,true,true,true,true,true,true,false,
 '{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"allow","scope":"company"},"can_view_prima_nota.2":{"decision":"allow","scope":"company"},"can_view_prima_nota.3":{"decision":"deny","scope":"company"},"can_view_prima_nota.4":{"decision":"allow","scope":"company"},"can_view_prima_nota.5":{"decision":"deny","scope":"company"}}}'::jsonb
 FROM public.profiles p WHERE p.id IN('af240000-0000-4000-a000-000000000010','af240000-0000-4000-a000-000000000013');
INSERT INTO private.commercial_access_serialization(company_id) VALUES('af240000-0000-4000-a000-000000000001'),('af240000-0000-4000-a000-000000000002'),('af240000-0000-4000-a000-000000000003');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
 VALUES('af240000-0000-4000-a000-000000000020','af240000-0000-4000-a000-000000000001','Synthetic XML','GROUP-XML','2026-01-01','invoice','issued',1000,0,1000,0,'xml_import','af240000-0000-4000-a000-000000000010');
INSERT INTO public.company_costs(id,company_id,name,amount,vat_rate,cost_type,due_date,is_paid)
 VALUES('af240000-0000-4000-a000-000000000021','af240000-0000-4000-a000-000000000001','Synthetic cost',25,0,'variable','2026-01-03',false);
INSERT INTO public.company_costs(id,company_id,name,amount,vat_rate,cost_type,due_date,is_paid)
 SELECT('af240000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af240000-0000-4000-a000-000000000001','Native bank difference '||n,25,0,'variable','2026-01-03',true FROM generate_series(24,26)n;
INSERT INTO public.scadenze(id,company_id,cost_id,tipo,amount,paid_amount,status,due_date,description)
 VALUES('af240000-0000-4000-a000-000000000022','af240000-0000-4000-a000-000000000001','af240000-0000-4000-a000-000000000021','pagamento_fornitore',25,0,'da_pagare','2026-01-03','Synthetic cost deadline');
INSERT INTO public.rate_fornitori(id,company_id,company_cost_id,numero,origine,importo,stato,scadenza)
 VALUES('af240000-0000-4000-a000-000000000023','af240000-0000-4000-a000-000000000001','af240000-0000-4000-a000-000000000021',1,'costo',25,'da_pagare','2026-01-03');
INSERT INTO public.bank_connections(id,company_id,institution_id,institution_name,status)
 VALUES('af240000-0000-4000-a000-000000000030','af240000-0000-4000-a000-000000000001','synthetic','Synthetic bank','linked');
INSERT INTO public.bank_accounts(id,company_id,connection_id,external_account_id)
 VALUES('af240000-0000-4000-a000-000000000031','af240000-0000-4000-a000-000000000001','af240000-0000-4000-a000-000000000030','synthetic-pn-bank');
INSERT INTO public.bank_transactions(id,company_id,account_id,external_transaction_id,amount,transaction_type,status,booking_date)
 SELECT('af240000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af240000-0000-4000-a000-000000000001','af240000-0000-4000-a000-000000000031','pn-bank-'||n,25,CASE WHEN n>=42 THEN 'debit' ELSE 'credit' END,'booked','2026-01-03' FROM generate_series(40,44)n;
INSERT INTO public.prima_nota_gruppi(id,company_id,direction,descrizione,importo,entry_date,created_by)
 SELECT('af240000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af240000-0000-4000-a000-000000000001',CASE WHEN n>=52 THEN 'uscita' ELSE 'entrata' END,'Native bank group '||n,CASE WHEN n IN(51,54) THEN 30 ELSE 25 END,'2026-01-03','af240000-0000-4000-a000-000000000010' FROM generate_series(50,54)n;
INSERT INTO public.prima_nota_entries(id,company_id,gruppo_id,direction,description,amount,entry_date,bank_transaction_id,is_auto,created_by,created_at)
 SELECT('af240000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af240000-0000-4000-a000-000000000001',('af240000-0000-4000-a000-'||lpad((n-10)::text,12,'0'))::uuid,'entrata','Native bank proof',25,'2026-01-03',('af240000-0000-4000-a000-'||lpad((n-20)::text,12,'0'))::uuid,false,'af240000-0000-4000-a000-000000000010','2026-01-03T11:00:00Z' FROM generate_series(60,61)n;
INSERT INTO public.prima_nota_entries(id,company_id,gruppo_id,direction,description,amount,entry_date,is_auto,auto_source,created_at)
 VALUES('af240000-0000-4000-a000-000000000062','af240000-0000-4000-a000-000000000001','af240000-0000-4000-a000-000000000051','entrata','Other native source',5,'2026-01-03',true,'synthetic_other_source','2026-01-03T10:00:00Z');
INSERT INTO public.prima_nota_entries(id,company_id,gruppo_id,direction,description,amount,entry_date,bank_transaction_id,cost_id,is_auto,auto_source,created_by,created_at)
 SELECT('af240000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af240000-0000-4000-a000-000000000001',('af240000-0000-4000-a000-'||lpad((n-11)::text,12,'0'))::uuid,'uscita','Native bank difference',25,'2026-01-03',('af240000-0000-4000-a000-'||lpad((n-21)::text,12,'0'))::uuid,('af240000-0000-4000-a000-'||lpad((n-39)::text,12,'0'))::uuid,true,'company_cost_payment','af240000-0000-4000-a000-000000000010','2026-01-03T11:00:00Z' FROM generate_series(63,65)n;
INSERT INTO public.prima_nota_entries(id,company_id,gruppo_id,direction,description,amount,entry_date,is_auto,auto_source,created_at)
 VALUES('af240000-0000-4000-a000-000000000066','af240000-0000-4000-a000-000000000001','af240000-0000-4000-a000-000000000054','uscita','Late native source refusal',5,'2026-01-03',true,'synthetic_other_source','2026-01-03T10:00:00Z');
INSERT INTO public.bank_reconciliations(id,company_id,transaction_id,prima_nota_id,matched_amount,ripartita,payment_source)
 SELECT('af240000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af240000-0000-4000-a000-000000000001',('af240000-0000-4000-a000-'||lpad((n-5)::text,12,'0'))::uuid,('af240000-0000-4000-a000-'||lpad((n+15)::text,12,'0'))::uuid,25,true,'{"tipo":"prova"}'::jsonb FROM generate_series(45,46)n;
INSERT INTO public.bank_reconciliations(id,company_id,transaction_id,prima_nota_id,matched_amount,ripartita,payment_source)
 SELECT('af240000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af240000-0000-4000-a000-000000000001',('af240000-0000-4000-a000-'||lpad((n-5)::text,12,'0'))::uuid,('af240000-0000-4000-a000-'||lpad((n+16)::text,12,'0'))::uuid,25,true,'{"tipo":"prova"}'::jsonb FROM generate_series(47,49)n;
INSERT INTO private.bank_adjustment_payments(prima_nota_id,company_id,cost_id,transaction_id,created_by)
 SELECT id,company_id,cost_id,bank_transaction_id,'af240000-0000-4000-a000-000000000010' FROM public.prima_nota_entries WHERE id IN('af240000-0000-4000-a000-000000000063','af240000-0000-4000-a000-000000000064','af240000-0000-4000-a000-000000000065');
-- The third company activates real source privacy without changing the bank
-- company's legacy classification or manipulating any authorization GUC.
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled) VALUES('af240000-0000-4000-a000-000000000003','crm_advanced_access',true);
INSERT INTO public.marketing_pipelines(id,company_id,name,position) VALUES('af240000-0000-4000-a000-000000000080','af240000-0000-4000-a000-000000000003','Protected PN source',0);
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode) VALUES('af240000-0000-4000-a000-000000000003','pipeline','af240000-0000-4000-a000-000000000080','admin');
INSERT INTO public.orders(id,company_id,description,order_code,total_amount,commercial_pipeline_id)
 VALUES('af240000-0000-4000-a000-000000000081','af240000-0000-4000-a000-000000000003','Protected source','PRIVATE-PN',100,'af240000-0000-4000-a000-000000000080');
INSERT INTO public.prima_nota_gruppi(id,company_id,direction,descrizione,importo,entry_date)
 SELECT('af240000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af240000-0000-4000-a000-000000000003','entrata','Mixed PN source',25,'2026-01-03' FROM generate_series(70,71)n;
INSERT INTO public.prima_nota_entries(company_id,gruppo_id,direction,description,amount,entry_date,order_id)
 VALUES('af240000-0000-4000-a000-000000000003','af240000-0000-4000-a000-000000000070','entrata','Visible quota',10,'2026-01-03',NULL),
 ('af240000-0000-4000-a000-000000000003','af240000-0000-4000-a000-000000000070','entrata','Private quota',15,'2026-01-03','af240000-0000-4000-a000-000000000081'),
 ('af240000-0000-4000-a000-000000000003','af240000-0000-4000-a000-000000000071','entrata','Own quota',10,'2026-01-03',NULL),
 ('af240000-0000-4000-a000-000000000002','af240000-0000-4000-a000-000000000071','entrata','Foreign quota',15,'2026-01-03',NULL);
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.4');
SET LOCAL session_replication_role=origin;
SELECT set_config('request.headers',jsonb_build_object('x-azienda-scheda','af240000-0000-4000-a000-000000000001')::text,true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claim.sub','af240000-0000-4000-a000-000000000010',true),set_config('request.jwt.claims','{"sub":"af240000-0000-4000-a000-000000000010","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $real_callbacks$
DECLARE reversed_count integer;denied boolean:=false;
BEGIN
 -- Observe effects in a later statement: an uncorrelated EXISTS in the same
 -- expression can be evaluated as an InitPlan before the volatile command.
 reversed_count:=public.authorization_ledger_reverse_group('af240000-0000-4000-a000-000000000050','Native bank reversal');
 IF reversed_count<>1 THEN RAISE EXCEPTION 'Native bank group reversal count differs: %',reversed_count;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE id='af240000-0000-4000-a000-000000000045' AND unmatched_at IS NOT NULL) THEN RAISE EXCEPTION 'Native bank group callback failed';END IF;
 BEGIN PERFORM public.authorization_ledger_reverse_group('af240000-0000-4000-a000-000000000051','Late native refusal');
 EXCEPTION WHEN SQLSTATE 'P0001' THEN denied:=true;END;
 IF NOT denied OR NOT EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE id='af240000-0000-4000-a000-000000000046' AND unmatched_at IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id='af240000-0000-4000-a000-000000000061' AND bank_transaction_id IS NOT NULL)
  OR NOT EXISTS(SELECT 1 FROM public.prima_nota_gruppi WHERE id='af240000-0000-4000-a000-000000000051' AND annullato_il IS NULL) THEN RAISE EXCEPTION 'Native bank callback was not rolled back';END IF;
END $real_callbacks$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $real_bank_difference$
DECLARE reversed_count integer;denied boolean:=false;
BEGIN
 reversed_count:=public.authorization_ledger_reverse_group('af240000-0000-4000-a000-000000000052','Actual difference callback');
 IF reversed_count<>1 THEN RAISE EXCEPTION 'Actual bank difference reversal count differs: %',reversed_count;END IF;
 IF EXISTS(SELECT 1 FROM public.company_costs WHERE id='af240000-0000-4000-a000-000000000024' AND is_paid)
  OR NOT EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE id='af240000-0000-4000-a000-000000000047' AND unmatched_at IS NOT NULL) THEN RAISE EXCEPTION 'Actual bank difference callback failed';END IF;
 BEGIN PERFORM public.authorization_ledger_reverse_group('af240000-0000-4000-a000-000000000054','Late actual difference refusal');EXCEPTION WHEN SQLSTATE 'P0001' THEN denied:=true;END;
 IF NOT denied OR NOT EXISTS(SELECT 1 FROM public.company_costs WHERE id='af240000-0000-4000-a000-000000000026' AND is_paid)
  OR NOT EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE id='af240000-0000-4000-a000-000000000049' AND unmatched_at IS NULL)
  OR(SELECT count(*) FROM public.prima_nota_entries WHERE cost_id='af240000-0000-4000-a000-000000000026')<>1 THEN RAISE EXCEPTION 'Actual bank difference/cost rollback incomplete';END IF;
END $real_bank_difference$;
RESET ROLE;
DO $difference_private_state$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.bank_adjustment_payments WHERE prima_nota_id='af240000-0000-4000-a000-000000000063' AND reversed_at IS NOT NULL)
  OR NOT EXISTS(SELECT 1 FROM private.bank_adjustment_payments WHERE prima_nota_id='af240000-0000-4000-a000-000000000065' AND reversed_at IS NULL) THEN RAISE EXCEPTION 'Actual adjustment state did not commit/roll back with its source';END IF;
END $difference_private_state$;
UPDATE public.staff_permissions SET can_manage_payments=false,can_view_costs=false WHERE user_id='af240000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $difference_source_denied$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM public.authorization_ledger_reverse_group('af240000-0000-4000-a000-000000000053','Native cost authority denied');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'PN4 borrowed native cost/payment authority';END IF;
END $difference_source_denied$;
RESET ROLE;
DO $difference_denial_unchanged$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE id='af240000-0000-4000-a000-000000000048' AND unmatched_at IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id='af240000-0000-4000-a000-000000000064')
  OR NOT EXISTS(SELECT 1 FROM private.bank_adjustment_payments WHERE prima_nota_id='af240000-0000-4000-a000-000000000064' AND reversed_at IS NULL) THEN RAISE EXCEPTION 'Denied bank difference changed native source state';END IF;
END $difference_denial_unchanged$;
UPDATE public.staff_permissions SET can_manage_payments=true,can_view_costs=true WHERE user_id='af240000-0000-4000-a000-000000000010';
UPDATE public.staff_permissions SET can_view_prima_nota=false WHERE user_id='af240000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $positive_financial_sources$
DECLARE c constant uuid:='af240000-0000-4000-a000-000000000001';r jsonb;g uuid;
BEGIN
 r:=public.authorization_ledger_split(c,'{"direction":"entrata","data":"2026-01-03","importo":125,"descrizione":"Native invoice split","account_label":"cassa"}',
 '[{"tipo":"invoice","id":"af240000-0000-4000-a000-000000000020","importo":125}]','af240000-0000-4000-a000-000000000090');g:=(r->>'gruppo_id')::uuid;
 IF(SELECT paid_amount FROM public.invoices WHERE id='af240000-0000-4000-a000-000000000020')<>125 THEN RAISE EXCEPTION 'Native invoice group callback missing';END IF;
 PERFORM public.authorization_ledger_reverse_group(g,'Native invoice reversal');
 IF(SELECT paid_amount FROM public.invoices WHERE id='af240000-0000-4000-a000-000000000020')<>0 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE invoice_id='af240000-0000-4000-a000-000000000020') THEN RAISE EXCEPTION 'Native invoice group callback not reversed';END IF;
 r:=public.authorization_ledger_split(c,'{"direction":"uscita","data":"2026-01-03","importo":25,"descrizione":"Native cost split","account_label":"cassa"}',
 '[{"tipo":"costo","id":"af240000-0000-4000-a000-000000000021","importo":25}]','af240000-0000-4000-a000-000000000091');g:=(r->>'gruppo_id')::uuid;
 PERFORM public.authorization_ledger_reverse_group(g,'Native cost reversal');
 IF EXISTS(SELECT 1 FROM public.company_costs WHERE id='af240000-0000-4000-a000-000000000021' AND is_paid)
  OR NOT EXISTS(SELECT 1 FROM public.scadenze WHERE id='af240000-0000-4000-a000-000000000022' AND paid_amount=0 AND status='da_pagare')
  OR NOT EXISTS(SELECT 1 FROM public.rate_fornitori WHERE id='af240000-0000-4000-a000-000000000023' AND stato='da_pagare') THEN RAISE EXCEPTION 'Native cost group callback not reversed';END IF;
END $positive_financial_sources$;
RESET ROLE;
SELECT set_config('request.headers',jsonb_build_object('x-azienda-scheda','af240000-0000-4000-a000-000000000003')::text,true),set_config('request.jwt.claim.sub','af240000-0000-4000-a000-000000000013',true),set_config('request.jwt.claims','{"sub":"af240000-0000-4000-a000-000000000013","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $all_native_sources$
DECLARE g uuid;denied boolean;
BEGIN
 IF(SELECT count(*) FROM public.prima_nota_entries WHERE gruppo_id='af240000-0000-4000-a000-000000000070')<>1 THEN RAISE EXCEPTION 'Native private-row precondition failed';END IF;
 FOREACH g IN ARRAY ARRAY['af240000-0000-4000-a000-000000000070'::uuid,'af240000-0000-4000-a000-000000000071'::uuid] LOOP
  IF EXISTS(SELECT 1 FROM public.prima_nota_gruppi WHERE id=g) THEN RAISE EXCEPTION 'Positive header leaked a hidden native source';END IF;
  denied:=false;BEGIN PERFORM public.authorization_ledger_reverse_group(g,'Partial forbidden');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'Native mixed-source group reversed';END IF;
 END LOOP;
END $all_native_sources$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
