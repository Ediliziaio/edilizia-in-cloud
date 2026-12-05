-- Canonical disposable full-history only. All synthetic rows roll back.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method)VALUES('fa150000-0000-4000-a000-000000000001','Synthetic imported projection','projection@example.test','active','comped');
INSERT INTO auth.users(id)VALUES('fa150000-0000-4000-a000-000000000010');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email)VALUES('fa150000-0000-4000-a000-000000000010','fa150000-0000-4000-a000-000000000001','Synthetic','Projection','projection-actor@example.test');
INSERT INTO public.user_roles(user_id,role)VALUES('fa150000-0000-4000-a000-000000000010','company_admin');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,due_date,total,subtotal,tax_amount,paid_amount,status,document_type,external_provider,payment_date)VALUES
 ('fa150000-0000-4000-a000-000000000030','fa150000-0000-4000-a000-000000000001','Synthetic customer','QA-FIC','2026-01-01','2026-01-31',1000,1000,0,0,'issued','invoice','fattureincloud',null),
 ('fa150000-0000-4000-a000-000000000031','fa150000-0000-4000-a000-000000000001','Synthetic customer','QA-XML','2026-01-01','2026-01-31',1000,1000,0,0,'issued','invoice','xml_import',null),
 ('fa150000-0000-4000-a000-000000000032','fa150000-0000-4000-a000-000000000001','Synthetic customer','QA-HISTORY','2026-01-01','2026-01-31',1000,1000,0,0,'paid','invoice','xml_import','2026-01-01');
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL request.jwt.claim.sub='fa150000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"fa150000-0000-4000-a000-000000000010"}';SET LOCAL ROLE authenticated;
DO $contract$
DECLARE a jsonb;b jsonb;v record;l record;n integer;provider numeric;
BEGIN
 a:=public.registra_incasso_importato_idempotente('fa150000-0000-4000-a000-000000000001','fa150000-0000-4000-a000-000000000030','fa150000-0000-4000-a000-000000000040',300,'2026-01-03','bank_transfer');
 b:=public.registra_incasso_importato_idempotente('fa150000-0000-4000-a000-000000000001','fa150000-0000-4000-a000-000000000030','fa150000-0000-4000-a000-000000000040',300,'2026-01-03','bank_transfer');
 IF a->>'pagamento_id' IS DISTINCT FROM b->>'pagamento_id'OR(b->>'replayed')::boolean IS NOT TRUE THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_REPLAY';END IF;
 SELECT count(*)INTO n FROM public.invoice_payments WHERE invoice_id='fa150000-0000-4000-a000-000000000030';IF n<>1 THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_DUPLICATE';END IF;
 SELECT importo_pagato,stato,pagato_at::date,incasso_esterno_da_verificare INTO v FROM public.documenti_fiscali_elenco_con_importate WHERE id='fa150000-0000-4000-a000-000000000030';
 SELECT importo_pagato,stato,pagato_at::date,incasso_esterno_da_verificare INTO l FROM public.documenti_fiscali_elenco_operativo WHERE id='fa150000-0000-4000-a000-000000000030';
 IF v IS DISTINCT FROM l OR v.importo_pagato IS DISTINCT FROM 300::numeric OR v.stato<>'parzialmente_pagata'OR v.pagato_at IS DISTINCT FROM date'2026-01-03'OR v.incasso_esterno_da_verificare IS NOT TRUE THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_FIC_PROJECTION';END IF;
 SELECT paid_amount INTO provider FROM public.invoices WHERE id='fa150000-0000-4000-a000-000000000030';IF provider<>0 THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_PROVIDER_MUTATED';END IF;
 PERFORM public.registra_incasso_importato_idempotente('fa150000-0000-4000-a000-000000000001','fa150000-0000-4000-a000-000000000031','fa150000-0000-4000-a000-000000000041',300,'2026-01-03','bank_transfer');
 SELECT importo_pagato,incasso_esterno_da_verificare INTO v FROM public.documenti_fiscali_elenco_con_importate WHERE id='fa150000-0000-4000-a000-000000000031';
 IF v.importo_pagato IS DISTINCT FROM 300::numeric OR v.incasso_esterno_da_verificare IS TRUE THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_XML_MIRROR';END IF;
 SELECT importo_pagato,stato,pagato_at INTO v FROM public.documenti_fiscali_elenco_con_importate WHERE id='fa150000-0000-4000-a000-000000000032';
 IF v.importo_pagato<>0 OR v.stato<>'pagata'OR v.pagato_at IS NOT NULL THEN RAISE EXCEPTION'EIC_ARCORE_IMPORTATE_LEGACY_REOPENED';END IF;
END $contract$;
RESET ROLE;
ROLLBACK;
