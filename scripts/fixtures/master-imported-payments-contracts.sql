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
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae110000-0000-4000-a000-000000000010"}';
SET LOCAL request.jwt.claim.sub='ae110000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.method='POST';
SET LOCAL request.path='/rpc/registra_incasso_importato_idempotente';
SET LOCAL ROLE authenticated;
DO $payments$
DECLARE
 c constant uuid:='ae110000-0000-4000-a000-000000000001';
 giorno constant date:='2026-01-03';
 i uuid; chiave uuid; seconda uuid; payment uuid; risposta jsonb; replay jsonb; importo numeric; n integer;
BEGIN
 IF current_user<>'authenticated' OR auth.uid() IS DISTINCT FROM 'ae110000-0000-4000-a000-000000000010'::uuid
   OR current_setting('session_replication_role')<>'origin' THEN RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_INVALID_CONTEXT';END IF;
 FOR n IN 20..21 LOOP
   i:=('ae110000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid;
   chiave:=('ae110000-0000-4000-a000-'||lpad((n+50)::text,12,'0'))::uuid;
   seconda:=('ae110000-0000-4000-a000-'||lpad((n+60)::text,12,'0'))::uuid;
   risposta:=public.registra_incasso_importato_idempotente(c,i,chiave,300,giorno,'cash');
   payment:=(risposta->>'pagamento_id')::uuid;
   IF risposta->>'esito'<>'registrato' OR payment IS NULL OR (risposta->>'replayed')::boolean IS DISTINCT FROM false THEN
     RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_FIRST_RESPONSE %',risposta;END IF;
   replay:=public.registra_incasso_importato_idempotente(c,i,chiave,300,giorno,'cash');
   IF replay->>'pagamento_id'<>payment::text OR (replay->>'replayed')::boolean IS DISTINCT FROM true THEN
     RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_REPLAY %',replay;END IF;
   IF (SELECT count(*) FROM public.invoice_payments WHERE company_id=c AND invoice_id=i)<>1
     OR (SELECT sum(amount) FROM public.invoice_payments WHERE company_id=c AND invoice_id=i)<>300
     OR (SELECT count(*) FROM public.prima_nota_entries WHERE company_id=c AND invoice_payment_id=payment)<>1
     OR (SELECT sum(amount) FROM public.prima_nota_entries WHERE company_id=c AND invoice_payment_id=payment AND direction='entrata')<>300 THEN
     RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_DUPLICATED_OR_MISSING_LEDGER invoice=%',i;END IF;
   BEGIN
     PERFORM public.registra_incasso_importato_idempotente(c,i,chiave,301,giorno,'cash');
     RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_REQUEST_REBOUND';
   EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;END;
   -- The external provider can still report paid_amount=0 until synchronization.
   -- Local payment evidence already consumes300, so the remaining700 must also
   -- constrain a DIFFERENT request; a row lock alone cannot fix stale metadata.
   BEGIN
     PERFORM public.registra_incasso_importato_idempotente(c,i,seconda,800,giorno,'cash');
     RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_OVERPAYMENT_ALLOWED invoice=%',i;
   EXCEPTION WHEN check_violation THEN NULL;END;
   IF (SELECT count(*) FROM public.invoice_payments WHERE company_id=c AND invoice_id=i)<>1 THEN
     RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_FAILED_REQUEST_PARTIAL_EFFECT';END IF;
   risposta:=public.registra_incasso_importato_idempotente(c,i,seconda,200,giorno,'cash');
   IF risposta->>'esito'<>'registrato' THEN RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_SECOND_RESPONSE';END IF;
   IF (SELECT sum(amount) FROM public.invoice_payments WHERE company_id=c AND invoice_id=i)<>500
     OR (SELECT sum(amount) FROM public.prima_nota_entries WHERE company_id=c AND invoice_id=i AND auto_source='invoice_payment' AND direction='entrata')<>500 THEN
     RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_PARTIAL_PAYMENT_LEDGER';END IF;
   -- XML has a native incremental balance; for FIC its external balance is
   -- intentionally not rewritten here, and the previous overpayment check
   -- proves that the actual local partial payment is nevertheless respected.
   IF n=20 AND (SELECT total-paid_amount FROM public.invoices WHERE id=i)<>500 THEN
     RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_XML_RESIDUAL';END IF;
 END LOOP;
 -- Test the real application cancellation RPC, not a bypassing DELETE.
 PERFORM set_config('request.path','/rpc/annulla_pagamento_importata',true);
 i:='ae110000-0000-4000-a000-000000000020';
 chiave:='ae110000-0000-4000-a000-000000000070';
 SELECT id INTO STRICT payment FROM public.invoice_payments WHERE company_id=c AND invoice_id=i AND amount=300;
 PERFORM public.annulla_pagamento_importata(payment);
 IF EXISTS(SELECT 1 FROM public.invoice_payments WHERE id=payment)
   OR EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE company_id=c AND invoice_payment_id=payment)
   OR (SELECT paid_amount FROM public.invoices WHERE id=i)<>200 THEN
   RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_CANCEL_NOT_ALIGNED';END IF;
 BEGIN
   PERFORM public.registra_incasso_importato_idempotente(c,i,chiave,300,giorno,'cash');
   RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_CANCELLED_REQUEST_RECREATED';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;END;
 -- An uncertain operation found absent is sealed before a delayed retry.
 chiave:='ae110000-0000-4000-a000-000000000090';
 PERFORM set_config('request.path','/rpc/recupera_incasso_importato_pendente',true);
 IF public.recupera_incasso_importato_pendente(c,i,chiave)<>'non_registrato' THEN
   RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_EMPTY_RECOVERY';END IF;
 BEGIN
   PERFORM public.registra_incasso_importato_idempotente(c,i,chiave,100,giorno,'cash');
   RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_SEALED_REQUEST_RECREATED';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;END;
 -- Both company spoofing and invoice spoofing must fail with no financial
 -- or receipt side effects. These exceptions do not hide unrelated SQL bugs.
 BEGIN
   PERFORM public.registra_incasso_importato_idempotente('ae110000-0000-4000-a000-000000000002',
     'ae110000-0000-4000-a000-000000000022','ae110000-0000-4000-a000-000000000091',100,giorno,'cash');
   RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_FOREIGN_COMPANY_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
   PERFORM public.registra_incasso_importato_idempotente(c,'ae110000-0000-4000-a000-000000000022',
     'ae110000-0000-4000-a000-000000000092',100,giorno,'cash');
   RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_FOREIGN_INVOICE_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 RAISE NOTICE 'EIC_MASTER_IMPORTED_PAYMENTS_COMMANDS_PASS';
END $payments$;
RESET ROLE;
DO $postconditions$
BEGIN
 IF (SELECT count(*) FROM public.invoice_payments WHERE company_id='ae110000-0000-4000-a000-000000000001')<>3
   OR (SELECT sum(amount) FROM public.invoice_payments WHERE company_id='ae110000-0000-4000-a000-000000000001')<>700
   OR (SELECT count(*) FROM public.prima_nota_entries WHERE company_id='ae110000-0000-4000-a000-000000000001' AND auto_source='invoice_payment')<>3 THEN
   RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_FINAL_COUNT';END IF;
 IF EXISTS(SELECT 1 FROM public.invoice_payments WHERE company_id='ae110000-0000-4000-a000-000000000002')
   OR EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE company_id='ae110000-0000-4000-a000-000000000002')
   OR (SELECT paid_amount FROM public.invoices WHERE id='ae110000-0000-4000-a000-000000000022')<>0
   OR EXISTS(SELECT 1 FROM private.incassi_importati_richieste WHERE chiave IN(
     'ae110000-0000-4000-a000-000000000091','ae110000-0000-4000-a000-000000000092')) THEN
   RAISE EXCEPTION 'EIC_MASTER_PAYMENTS_FOREIGN_SIDE_EFFECT';END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
 RAISE NOTICE 'EIC_MASTER_IMPORTED_PAYMENTS_FULL_HISTORY_PASS';
END $postconditions$;
ROLLBACK;
