-- ONLY canonical disposable full-history reconstruction, never production.
-- Identity/document seed is invented and rolled back. All tested payment,
-- cancellation and recovery commands execute as authenticated with origin
-- triggers and the actual permission helpers/policies. No mocks or new grants.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method) VALUES
 ('ae110000-0000-4000-a000-000000000001','Imported payments laboratory','imported-payments@example.test','active','comped'),
 ('ae110000-0000-4000-a000-000000000002','Foreign payments laboratory','foreign-payments@example.test','active','comped');
INSERT INTO auth.users(id) VALUES
 ('ae110000-0000-4000-a000-000000000010'),('ae110000-0000-4000-a000-000000000011');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email) VALUES
 ('ae110000-0000-4000-a000-000000000010','ae110000-0000-4000-a000-000000000001','Synthetic','Payments','payments-admin@example.test'),
 ('ae110000-0000-4000-a000-000000000011','ae110000-0000-4000-a000-000000000002','Foreign','Payments','payments-foreign@example.test');
INSERT INTO public.user_roles(user_id,role) VALUES
 ('ae110000-0000-4000-a000-000000000010','company_admin'),
 ('ae110000-0000-4000-a000-000000000011','company_admin');
INSERT INTO private.commercial_access_serialization(company_id) VALUES
 ('ae110000-0000-4000-a000-000000000001'),('ae110000-0000-4000-a000-000000000002');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,
 document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by) VALUES
 ('ae110000-0000-4000-a000-000000000020','ae110000-0000-4000-a000-000000000001','Synthetic XML client','SYN-XML-1','2026-01-01',
  'invoice','issued',1000,0,1000,0,'xml_import','ae110000-0000-4000-a000-000000000010'),
 ('ae110000-0000-4000-a000-000000000021','ae110000-0000-4000-a000-000000000001','Synthetic provider client','SYN-FIC-1','2026-01-01',
  'invoice','issued',1000,0,1000,0,'fattureincloud','ae110000-0000-4000-a000-000000000010'),
 ('ae110000-0000-4000-a000-000000000022','ae110000-0000-4000-a000-000000000002','Foreign client','FOREIGN-1','2026-01-01',
  'invoice','issued',9999,0,9999,0,'xml_import','ae110000-0000-4000-a000-000000000011');
INSERT INTO public.bank_connections(id,company_id,institution_id,institution_name,status) VALUES
 ('ae110000-0000-4000-a000-000000000030','ae110000-0000-4000-a000-000000000001','synthetic','Synthetic bank','linked');
INSERT INTO public.bank_accounts(id,company_id,connection_id,external_account_id) VALUES
 ('ae110000-0000-4000-a000-000000000031','ae110000-0000-4000-a000-000000000001','ae110000-0000-4000-a000-000000000030','synthetic-bank');
INSERT INTO public.bank_transactions(id,company_id,account_id,external_transaction_id,amount,transaction_type,status,booking_date)
 SELECT ('ae110000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'ae110000-0000-4000-a000-000000000001',
 'ae110000-0000-4000-a000-000000000031','synthetic-'||n,CASE WHEN n IN(100,103) THEN 800 WHEN n IN(101,104) THEN 200 ELSE 300 END,'credit','booked','2026-01-03'
 FROM generate_series(100,105)n;
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae110000-0000-4000-a000-000000000010"}';
SET LOCAL request.jwt.claim.sub='ae110000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.method='POST';
SET LOCAL request.path='/rpc/registra_incasso_importato_idempotente';
SET LOCAL ROLE authenticated;
DO $bank$
DECLARE c constant uuid:='ae110000-0000-4000-a000-000000000001'; i uuid; tx uuid; rec uuid;bank_tx uuid;
 r jsonb; n integer; before_pn numeric; budget numeric; before_invoice jsonb;
 before_payments jsonb;before_entries jsonb;before_reconciliations jsonb;
BEGIN
 FOR n IN 20..21 LOOP
  i:=('ae110000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid;
  PERFORM public.registra_incasso_importato_idempotente(c,i,('ae110000-0000-4000-a000-'||lpad((n+200)::text,12,'0'))::uuid,300,'2026-01-03','cash');
  -- The expected failure is specifically an800 allocation against700 left.
  -- Native XML validation can reject before the newer shared-ledger trigger.
  SELECT totale_da_pagare-importo_pagato INTO STRICT budget FROM public.documenti_fiscali_elenco_con_importate WHERE id=i AND company_id=c AND origine='importata';
  IF budget IS DISTINCT FROM 700::numeric THEN RAISE EXCEPTION 'EIC_MASTER_BANK_OVERPAY_PRECONDITION';END IF;
  SELECT to_jsonb(f)INTO before_invoice FROM public.invoices f WHERE f.id=i;
  SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.id),'[]'::jsonb)INTO before_payments FROM public.invoice_payments p WHERE p.company_id=c;
  SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.id),'[]'::jsonb)INTO before_entries FROM public.prima_nota_entries p WHERE p.company_id=c;
  SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.id),'[]'::jsonb)INTO before_reconciliations FROM public.bank_reconciliations p WHERE p.company_id=c;
  tx:=('ae110000-0000-4000-a000-'||lpad((100+(n-20)*3)::text,12,'0'))::uuid;
  BEGIN
   PERFORM public.tesoreria_conferma_alternativa(c,tx,jsonb_build_array(jsonb_build_object('tipo','invoice','id',i,'importo',800)),NULL);
   RAISE EXCEPTION 'EIC_MASTER_BANK_OVERPAY_ALLOWED';
  EXCEPTION
   WHEN SQLSTATE '22023' THEN
    IF n<>20 OR SQLERRM IS DISTINCT FROM format('Sulla fattura n. SYN-XML-1 restano %s €: non puoi abbinarne 800.',700.00::numeric)THEN RAISE;END IF;
   WHEN check_violation THEN
    IF n<>21 OR SQLERRM IS DISTINCT FROM 'Importo superiore al residuo: aggiorna la fattura.'THEN RAISE;END IF;
  END;
  IF (SELECT totale_da_pagare-importo_pagato FROM public.documenti_fiscali_elenco_con_importate WHERE id=i AND company_id=c AND origine='importata')IS DISTINCT FROM 700::numeric
    OR (SELECT to_jsonb(f)FROM public.invoices f WHERE f.id=i)IS DISTINCT FROM before_invoice
    OR (SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.id),'[]'::jsonb)FROM public.invoice_payments p WHERE p.company_id=c)IS DISTINCT FROM before_payments
    OR (SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.id),'[]'::jsonb)FROM public.prima_nota_entries p WHERE p.company_id=c)IS DISTINCT FROM before_entries
    OR (SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.id),'[]'::jsonb)FROM public.bank_reconciliations p WHERE p.company_id=c)IS DISTINCT FROM before_reconciliations THEN
   RAISE EXCEPTION 'EIC_MASTER_BANK_OVERPAY_CHANGED_BUDGET_OR_ROWS';END IF;
  IF EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE transaction_id=tx)
    OR (SELECT sum(amount) FROM public.invoice_payments WHERE invoice_id=i)<>300
    OR (SELECT sum(amount) FROM public.prima_nota_entries WHERE invoice_id=i AND auto_source='invoice_payment')<>300 THEN
   RAISE EXCEPTION 'EIC_MASTER_BANK_OVERPAY_PARTIAL_EFFECT';END IF;
  tx:=('ae110000-0000-4000-a000-'||lpad((101+(n-20)*3)::text,12,'0'))::uuid;
  BEGIN
    r:=public.tesoreria_conferma_alternativa(c,tx,jsonb_build_array(jsonb_build_object('tipo','invoice','id',i,'importo',200)),NULL);
    RAISE EXCEPTION 'EIC_MASTER_BANK_UNATTESTED_ACCEPTED';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Apri il movimento in Tesoreria%' THEN RAISE; END IF;
  END;
  IF EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE transaction_id=tx) THEN
    RAISE EXCEPTION 'EIC_MASTER_BANK_UNATTESTED_PARTIAL_EFFECT';
  END IF;
  r:=public.tes_conferma_verificata(c,tx,jsonb_build_array(jsonb_build_object('tipo','invoice','id',i,'importo',200)),NULL, 'contabile','LAB-2026','Riga 2 fattura sintetica',200);
  SELECT id INTO STRICT rec FROM public.bank_reconciliations WHERE transaction_id=tx AND invoice_id=i AND unmatched_at IS NULL;
  bank_tx:=tx;
  PERFORM public.registra_incasso_importato_idempotente(c,i,('ae110000-0000-4000-a000-'||lpad((n+210)::text,12,'0'))::uuid,500,'2026-01-03','cash');
  -- The native bridge may represent the bank200 as bank_alignment linked
  -- by transaction, not invoice_payment linked by invoice. Count each PN row
  -- once (OR, not UNION ALL), including its direction; never add a proof or
  -- a transfer merely to make the total match.
  IF (SELECT sum(amount) FROM public.invoice_payments WHERE invoice_id=i)IS DISTINCT FROM 1000::numeric
    OR (SELECT array_agg(amount ORDER BY amount)FROM public.invoice_payments WHERE invoice_id=i)IS DISTINCT FROM array[200,300,500]::numeric[]
    OR (SELECT count(*)FROM public.invoice_payments WHERE invoice_id=i)<>3
    OR (SELECT sum(CASE WHEN direction='entrata'THEN amount ELSE-amount END)FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx))IS DISTINCT FROM 1000::numeric
    OR (SELECT array_agg(amount ORDER BY amount)FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx))IS DISTINCT FROM array[200,300,500]::numeric[]
    OR (SELECT count(*)FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx))<>3
    OR EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx)AND(direction<>'entrata'OR auto_source IS NULL OR auto_source NOT IN('invoice_payment','bank_alignment')))THEN
   RAISE EXCEPTION 'EIC_MASTER_BANK_MIXED_LEDGER %',jsonb_build_object('case',n,'ip',(SELECT jsonb_build_array(count(*),sum(amount))FROM public.invoice_payments WHERE invoice_id=i),'pn',(SELECT jsonb_agg(x.row)FROM(SELECT jsonb_build_array(coalesce(auto_source,'null'),direction,invoice_id=i,bank_transaction_id=bank_tx,count(*),sum(amount))row FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx)GROUP BY auto_source,direction,invoice_id=i,bank_transaction_id=bank_tx ORDER BY auto_source,direction LIMIT 8)x));END IF;
  SELECT count(*) INTO before_pn FROM public.prima_nota_entries WHERE company_id=c;
  tx:=('ae110000-0000-4000-a000-'||lpad((102+(n-20)*3)::text,12,'0'))::uuid;
  PERFORM public.tesoreria_conferma_alternativa(c,tx,jsonb_build_array(jsonb_build_object('tipo','prova_fattura','id',i,'importo',300)),NULL);
  IF (SELECT sum(amount) FROM public.invoice_payments WHERE invoice_id=i)<>1000
    OR (SELECT count(*) FROM public.prima_nota_entries WHERE company_id=c)<>before_pn THEN
   RAISE EXCEPTION 'EIC_MASTER_BANK_PROOF_DUPLICATED_PAYMENT';END IF;
  PERFORM public.scollega_riga_ripartita(rec);
  PERFORM public.scollega_riga_ripartita(rec);
  IF (SELECT sum(amount) FROM public.invoice_payments WHERE invoice_id=i)IS DISTINCT FROM 800::numeric
    OR (SELECT array_agg(amount ORDER BY amount)FROM public.invoice_payments WHERE invoice_id=i)IS DISTINCT FROM array[300,500]::numeric[]
    OR (SELECT count(*)FROM public.invoice_payments WHERE invoice_id=i)<>2
    OR (SELECT sum(CASE WHEN direction='entrata'THEN amount ELSE-amount END)FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx))IS DISTINCT FROM 800::numeric
    OR (SELECT array_agg(amount ORDER BY amount)FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx))IS DISTINCT FROM array[300,500]::numeric[]
    OR (SELECT count(*)FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx))<>2 THEN
   RAISE EXCEPTION 'EIC_MASTER_BANK_UNMATCH_NOT_ALIGNED %',jsonb_build_object('case',n,'ip',(SELECT jsonb_build_array(count(*),sum(amount))FROM public.invoice_payments WHERE invoice_id=i),'pn',(SELECT jsonb_agg(x.row)FROM(SELECT jsonb_build_array(coalesce(auto_source,'null'),direction,invoice_id=i,bank_transaction_id=bank_tx,count(*),sum(amount))row FROM public.prima_nota_entries WHERE company_id=c AND(invoice_id=i OR bank_transaction_id=bank_tx)GROUP BY auto_source,direction,invoice_id=i,bank_transaction_id=bank_tx ORDER BY auto_source,direction LIMIT 8)x));END IF;
 END LOOP;
 RAISE NOTICE 'EIC_MASTER_BANK_IMPORTED_BUDGET_PASS';
END $bank$;
RESET ROLE;
DO $post$
BEGIN
 IF EXISTS(SELECT 1 FROM private.bank_imported_allocations WHERE company_id='ae110000-0000-4000-a000-000000000001' AND reversed_at IS NULL)
  OR (SELECT paid_amount FROM public.invoices WHERE id='ae110000-0000-4000-a000-000000000020')<>800
  OR (SELECT paid_amount FROM public.invoices WHERE id='ae110000-0000-4000-a000-000000000021')<>0
  OR (SELECT count(*) FROM public.bank_reconciliations WHERE company_id='ae110000-0000-4000-a000-000000000001' AND unmatched_at IS NULL AND payment_source->>'tipo'='prova')<>2 THEN
  RAISE EXCEPTION 'EIC_MASTER_BANK_REVERSED_OR_PROOF_POSTCONDITION';END IF;
END $post$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
