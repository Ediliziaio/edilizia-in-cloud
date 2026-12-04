-- Canonical disposable full-history only. All synthetic rows roll back.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method)VALUES('fa170000-0000-4000-a000-000000000001','Synthetic imported projection','projection@example.test','active','comped');
INSERT INTO auth.users(id)VALUES('fa170000-0000-4000-a000-000000000010');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email)VALUES('fa170000-0000-4000-a000-000000000010','fa170000-0000-4000-a000-000000000001','Synthetic','Projection','projection-actor@example.test');
INSERT INTO public.user_roles(user_id,role)VALUES('fa170000-0000-4000-a000-000000000010','company_admin');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,due_date,total,subtotal,tax_amount,paid_amount,status,document_type,external_provider,payment_date)VALUES
 ('fa170000-0000-4000-a000-000000000030','fa170000-0000-4000-a000-000000000001','Synthetic customer','QA-FIC','2026-01-01','2026-01-31',1000,1000,0,0,'issued','invoice','fattureincloud',null),
 ('fa170000-0000-4000-a000-000000000031','fa170000-0000-4000-a000-000000000001','Synthetic customer','QA-XML','2026-01-01','2026-01-31',1000,1000,0,0,'issued','invoice','xml_import',null),
 ('fa170000-0000-4000-a000-000000000032','fa170000-0000-4000-a000-000000000001','Synthetic customer','QA-HISTORY','2026-01-01','2026-01-31',1000,1000,0,0,'paid','invoice','xml_import','2026-01-01');
INSERT INTO public.scadenze(id,company_id,tipo,direction,description,invoice_id,amount,paid_amount,status,due_date,rata_numero)VALUES
 ('fa170000-0000-4000-a000-000000000070','fa170000-0000-4000-a000-000000000001','incasso_cliente','entrata','Synthetic FIFO first','fa170000-0000-4000-a000-000000000030',300,0,'pagata','2026-01-31',1),
 ('fa170000-0000-4000-a000-000000000071','fa170000-0000-4000-a000-000000000001','incasso_cliente','entrata','Synthetic FIFO next','fa170000-0000-4000-a000-000000000030',700,0,'da_pagare','2026-02-28',2);
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL request.jwt.claim.sub='fa170000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"fa170000-0000-4000-a000-000000000010"}';SET LOCAL ROLE authenticated;
DO $contract$
DECLARE a jsonb;b jsonb;v record;l record;n integer;provider numeric;
BEGIN
 a:=public.registra_incasso_importato_idempotente('fa170000-0000-4000-a000-000000000001','fa170000-0000-4000-a000-000000000030','fa170000-0000-4000-a000-000000000040',300,'2026-01-03','bank_transfer');
 b:=public.registra_incasso_importato_idempotente('fa170000-0000-4000-a000-000000000001','fa170000-0000-4000-a000-000000000030','fa170000-0000-4000-a000-000000000040',300,'2026-01-03','bank_transfer');
 IF a->>'pagamento_id' IS DISTINCT FROM b->>'pagamento_id'OR(b->>'replayed')::boolean IS NOT TRUE THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_REPLAY';END IF;
 SELECT count(*)INTO n FROM public.invoice_payments WHERE invoice_id='fa170000-0000-4000-a000-000000000030';IF n<>1 THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_DUPLICATE';END IF;
 SELECT importo_pagato,stato,pagato_at::date,incasso_esterno_da_verificare INTO v FROM public.documenti_fiscali_elenco_con_importate WHERE id='fa170000-0000-4000-a000-000000000030';
 SELECT importo_pagato,stato,pagato_at::date,incasso_esterno_da_verificare INTO l FROM public.documenti_fiscali_elenco_operativo WHERE id='fa170000-0000-4000-a000-000000000030';
 IF v IS DISTINCT FROM l OR v.importo_pagato IS DISTINCT FROM 300::numeric OR v.stato<>'parzialmente_pagata'OR v.pagato_at IS DISTINCT FROM date'2026-01-03'OR v.incasso_esterno_da_verificare IS NOT TRUE THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_FIC_PROJECTION';END IF;
 SELECT paid_amount INTO provider FROM public.invoices WHERE id='fa170000-0000-4000-a000-000000000030';IF provider<>0 THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_PROVIDER_MUTATED';END IF;
 PERFORM public.registra_incasso_importato_idempotente('fa170000-0000-4000-a000-000000000001','fa170000-0000-4000-a000-000000000031','fa170000-0000-4000-a000-000000000041',300,'2026-01-03','bank_transfer');
 SELECT importo_pagato,incasso_esterno_da_verificare INTO v FROM public.documenti_fiscali_elenco_con_importate WHERE id='fa170000-0000-4000-a000-000000000031';
 IF v.importo_pagato IS DISTINCT FROM 300::numeric OR v.incasso_esterno_da_verificare IS TRUE THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_XML_MIRROR';END IF;
 SELECT importo_pagato,stato,pagato_at INTO v FROM public.documenti_fiscali_elenco_con_importate WHERE id='fa170000-0000-4000-a000-000000000032';
 IF v.importo_pagato<>0 OR v.stato<>'pagata'OR v.pagato_at IS NOT NULL THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_LEGACY_REOPENED';END IF;
END $contract$;
DO $deadlines$
DECLARE p numeric;r numeric;n integer;
BEGIN
 SELECT sum(paid_amount),sum(amount-paid_amount)INTO p,r FROM public.scadenze_incassi_canonici WHERE company_id='fa170000-0000-4000-a000-000000000001'AND invoice_id='fa170000-0000-4000-a000-000000000030';
 IF p IS DISTINCT FROM 300::numeric OR r IS DISTINCT FROM 700::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_DEADLINE_ALLOCATION';END IF;
 SELECT count(*),sum(amount-paid_amount)INTO n,r FROM public.scadenzario_fonti('fa170000-0000-4000-a000-000000000001')WHERE invoice_id='fa170000-0000-4000-a000-000000000030';
 IF n<>2 OR r IS DISTINCT FROM 700::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_DEADLINE_PUBLIC';END IF;
 SELECT sum(paid_amount)INTO p FROM public.scadenze WHERE company_id='fa170000-0000-4000-a000-000000000001'AND invoice_id='fa170000-0000-4000-a000-000000000030';
 IF p IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_DEADLINE_PHYSICAL_MUTATED';END IF;
END $deadlines$;
RESET ROLE;
SET LOCAL session_replication_role=replica;
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,total,subtotal,tax_amount,paid_amount,status,document_type,external_provider,credited_invoice_id)VALUES
 ('fa170000-0000-4000-a000-000000000034','fa170000-0000-4000-a000-000000000001','Synthetic customer','QA-PARTIAL-NC','2026-01-04',200,200,0,0,'issued','credit_note','xml_import','fa170000-0000-4000-a000-000000000030');
SET LOCAL session_replication_role=origin;SET LOCAL ROLE authenticated;
DO $partial_note$DECLARE a numeric;p numeric;r numeric;BEGIN
 SELECT sum(amount),sum(paid_amount),sum(greatest(0,amount-paid_amount))INTO a,p,r FROM public.scadenze_incassi_canonici WHERE invoice_id='fa170000-0000-4000-a000-000000000030';
 IF a IS DISTINCT FROM 800::numeric OR p IS DISTINCT FROM 300::numeric OR r IS DISTINCT FROM 500::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_PARTIAL_NC_RATE';END IF;
 SELECT sum(greatest(0,amount-paid_amount))INTO r FROM public.scadenzario_fonti('fa170000-0000-4000-a000-000000000001')WHERE invoice_id='fa170000-0000-4000-a000-000000000030';
 IF r IS DISTINCT FROM 500::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_PARTIAL_NC_PUBLIC';END IF;
 SELECT sum(amount),sum(paid_amount)INTO a,p FROM public.scadenze WHERE invoice_id='fa170000-0000-4000-a000-000000000030';
 IF a IS DISTINCT FROM 1000::numeric OR p IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_PARTIAL_NC_PHYSICAL';END IF;
END $partial_note$;
RESET ROLE;SET LOCAL session_replication_role=replica;
-- Incomplete raw800 happens to equal net800; this is not a proved allocation.
UPDATE public.scadenze SET amount=500 WHERE id='fa170000-0000-4000-a000-000000000071';
SET LOCAL session_replication_role=origin;SET LOCAL ROLE authenticated;
DO $incomplete_note$DECLARE n integer;a numeric;p numeric;r numeric;BEGIN
 SELECT count(*)INTO n FROM public.scadenze_incassi_canonici WHERE invoice_id='fa170000-0000-4000-a000-000000000030'AND piano_nc_da_verificare AND NOT credit_note_applied;
 IF n<>2 THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_INCOMPLETE_FLAG';END IF;
 SELECT count(*),sum(amount),sum(paid_amount),sum(greatest(0,amount-paid_amount))INTO n,a,p,r FROM public.scadenzario_fonti('fa170000-0000-4000-a000-000000000001')WHERE invoice_id='fa170000-0000-4000-a000-000000000030';
 IF n<>1 OR a IS DISTINCT FROM 800::numeric OR p IS DISTINCT FROM 300::numeric OR r IS DISTINCT FROM 500::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_INCOMPLETE_PUBLIC';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.scadenzario_fonti('fa170000-0000-4000-a000-000000000001')WHERE invoice_id='fa170000-0000-4000-a000-000000000030'AND auto_source='fonte_fattura_importata'AND due_date IS NULL)THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_INCOMPLETE_DATE';END IF;
 SELECT sum(amount),sum(paid_amount)INTO a,p FROM public.scadenze WHERE invoice_id='fa170000-0000-4000-a000-000000000030';
 IF a IS DISTINCT FROM 800::numeric OR p IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_INCOMPLETE_PHYSICAL';END IF;
END $incomplete_note$;
RESET ROLE;SET LOCAL session_replication_role=replica;
UPDATE public.scadenze SET amount=700 WHERE id='fa170000-0000-4000-a000-000000000071';
DELETE FROM public.invoices WHERE id='fa170000-0000-4000-a000-000000000034';
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,total,subtotal,tax_amount,paid_amount,status,document_type,external_provider,credited_invoice_id)VALUES
 ('fa170000-0000-4000-a000-000000000033','fa170000-0000-4000-a000-000000000001','Synthetic customer','QA-FULL-NC','2026-01-04',1000,1000,0,0,'issued','credit_note','xml_import','fa170000-0000-4000-a000-000000000030');
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
DO $full_note$DECLARE n integer;a numeric;p numeric;BEGIN
 SELECT count(*),sum(amount),sum(paid_amount)INTO n,a,p FROM public.scadenze_incassi_canonici WHERE invoice_id='fa170000-0000-4000-a000-000000000030'AND status='annullata';
 IF n<>2 OR a IS DISTINCT FROM 1000::numeric OR p IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_NC_DEADLINE';END IF;
 SELECT count(*),sum(amount)INTO n,p FROM public.invoice_payments WHERE invoice_id='fa170000-0000-4000-a000-000000000030';
 IF n<>1 OR p IS DISTINCT FROM 300::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_NC_FAKE_REFUND';END IF;
 SELECT sum(paid_amount)INTO p FROM public.scadenze WHERE invoice_id='fa170000-0000-4000-a000-000000000030';
 IF p IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_NC_PHYSICAL_MUTATED';END IF;
END $full_note$;
RESET ROLE;
ROLLBACK;
