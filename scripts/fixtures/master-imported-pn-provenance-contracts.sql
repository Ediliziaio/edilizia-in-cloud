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

RESET ROLE;SET LOCAL session_replication_role=replica;
-- Historical payment predates24: intentionally no INSERT provenance record.
UPDATE public.invoices SET paid_amount=100 WHERE id='ae110000-0000-4000-a000-000000000020';
INSERT INTO public.invoice_payments(id,company_id,invoice_id,amount,payment_date,payment_method,created_by)VALUES
 ('ae110000-0000-4000-a000-000000000300','ae110000-0000-4000-a000-000000000001','ae110000-0000-4000-a000-000000000020',100,'2026-01-03','cash','ae110000-0000-4000-a000-000000000010');
INSERT INTO public.prima_nota_entries(id,company_id,invoice_id,direction,description,amount,entry_date,is_auto,created_by)VALUES
 ('ae110000-0000-4000-a000-000000000301','ae110000-0000-4000-a000-000000000001','ae110000-0000-4000-a000-000000000021','entrata','Synthetic ambiguous manual500',500,'2026-01-03',false,'ae110000-0000-4000-a000-000000000010');
SET LOCAL session_replication_role=origin;SET LOCAL ROLE authenticated;
DO $contracts$DECLARE c constant uuid:='ae110000-0000-4000-a000-000000000001';r jsonb;
BEGIN
 -- BEFORE fires, AFTER INSERT does not: this cannot create a fresh capability.
 INSERT INTO public.invoice_payments(id,company_id,invoice_id,amount,payment_date,payment_method,created_by)VALUES
 ('ae110000-0000-4000-a000-000000000300',c,'ae110000-0000-4000-a000-000000000020',100,'2026-01-03','cash',auth.uid())ON CONFLICT(id)DO NOTHING;
 r:=private.incasso_importato_ricevuta(c,'ae110000-0000-4000-a000-000000000020','ae110000-0000-4000-a000-000000000400',jsonb_build_object('importo',100,'data','2026-01-03','metodo','cash'),'ae110000-0000-4000-a000-000000000300');
 IF r->>'esito'IS DISTINCT FROM'registrato'THEN RAISE EXCEPTION'EIC_MASTER_PN_HISTORY_RECEIPT';END IF;
 BEGIN
  PERFORM public.registra_incasso_importato_idempotente(c,'ae110000-0000-4000-a000-000000000021','ae110000-0000-4000-a000-000000000401',500,'2026-01-03','cash');
  RAISE EXCEPTION'EIC_MASTER_PN_AMBIGUITY_ALLOWED';
 EXCEPTION WHEN SQLSTATE 'PT409'THEN IF SQLERRM IS DISTINCT FROM'Possibile pagamento già presente: verifica la prima nota'THEN RAISE;END IF;END;
 BEGIN PERFORM *FROM private.incassi_prima_nota_origini;RAISE EXCEPTION'EIC_MASTER_PN_ORIGIN_RAW_LEAK';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $contracts$;
RESET ROLE;
DO $post$DECLARE c constant uuid:='ae110000-0000-4000-a000-000000000001';BEGIN
 IF(SELECT count(*)FROM private.incassi_prima_nota_origini WHERE pagamento_id='ae110000-0000-4000-a000-000000000300'AND fase='before')<>1
 OR EXISTS(SELECT 1 FROM private.incassi_prima_nota_origini WHERE pagamento_id='ae110000-0000-4000-a000-000000000300'AND fase='insert')
 OR EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE invoice_id='ae110000-0000-4000-a000-000000000020')
 OR(SELECT count(*)FROM public.invoice_payments WHERE company_id=c)<>1
 OR(SELECT amount FROM public.prima_nota_entries WHERE id='ae110000-0000-4000-a000-000000000301')IS DISTINCT FROM 500::numeric
 OR(SELECT invoice_payment_id FROM public.prima_nota_entries WHERE id='ae110000-0000-4000-a000-000000000301')IS NOT NULL
 OR(SELECT is_auto FROM public.prima_nota_entries WHERE id='ae110000-0000-4000-a000-000000000301')IS NOT FALSE
 OR EXISTS(SELECT 1 FROM private.incassi_importati_richieste WHERE company_id=c AND chiave='ae110000-0000-4000-a000-000000000401')THEN RAISE EXCEPTION'EIC_MASTER_PN_PROVENANCE_POSTCONDITION';END IF;
END $post$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
