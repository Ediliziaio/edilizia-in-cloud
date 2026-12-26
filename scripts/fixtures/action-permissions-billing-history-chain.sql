-- Disposable canonical database: all original RLS, triggers, source/business
-- routines and real configuration APIs. No helper substitution; full rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af340000-0000-4000-a000-000000000001','Billing receipt history laboratory','billing-history-lab@example.test','active','comped','native'),
 ('af340000-0000-4000-a000-000000000002','Foreign billing laboratory','billing-history-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) SELECT('af340000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'billing-history-'||n||'@example.test' FROM generate_series(10,12)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT('af340000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af340000-0000-4000-a000-000000000001','Synthetic','Billing '||n,'billing-history-'||n||'@example.test',false FROM generate_series(10,12)n;
INSERT INTO public.user_roles(user_id,role) VALUES('af340000-0000-4000-a000-000000000010','company_admin'),('af340000-0000-4000-a000-000000000011','company_staff'),('af340000-0000-4000-a000-000000000012','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_billing,can_view_prima_nota,can_manage_payments,only_assigned)
 VALUES('af340000-0000-4000-a000-000000000011','af340000-0000-4000-a000-000000000001',false,true,false,false,false,false),
 ('af340000-0000-4000-a000-000000000012','af340000-0000-4000-a000-000000000001',false,true,false,false,false,false);
INSERT INTO public.hr_profili(id,company_id,user_id,nome,cognome,attivo)
 VALUES('af340000-0000-4000-a000-000000000021','af340000-0000-4000-a000-000000000001','af340000-0000-4000-a000-000000000011','Synthetic','Manager',true);
INSERT INTO public.hr_profili(id,company_id,user_id,nome,cognome,attivo,responsabile_id)
 VALUES('af340000-0000-4000-a000-000000000022','af340000-0000-4000-a000-000000000001','af340000-0000-4000-a000-000000000012','Synthetic','Child',true,'af340000-0000-4000-a000-000000000021');
INSERT INTO private.commercial_access_serialization(company_id) VALUES('af340000-0000-4000-a000-000000000001'),('af340000-0000-4000-a000-000000000002');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
 VALUES('af340000-0000-4000-a000-000000000030','af340000-0000-4000-a000-000000000001','Synthetic imported invoice','BILLING-XML','2026-01-01','invoice','issued',100,22,122,0,'xml_import','af340000-0000-4000-a000-000000000011');
-- invoice_lines inherits its tenant from the real invoice FK; no company_id column.
INSERT INTO public.invoice_lines(id,invoice_id,description,quantity,unit_price,tax_rate,line_net,line_tax,line_gross)
 VALUES('af340000-0000-4000-a000-000000000031','af340000-0000-4000-a000-000000000030','Synthetic imported service',1,100,22,100,22,122);
UPDATE public.staff_permissions SET can_view_tesoreria=false,can_view_scadenzario=false,can_view_cruscotto=false,can_view_controllo_gestione=false,can_view_financial_reports=false,can_view_order_amounts=false WHERE company_id='af340000-0000-4000-a000-000000000001';
INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,data_emissione,totale_documento,totale_da_pagare,importo_pagato)
 VALUES('af340000-0000-4000-a000-000000000040','af340000-0000-4000-a000-000000000001','fattura','emessa','HISTORY-1',1,2026,'2026-01-01',122,122,10);
INSERT INTO public.movimenti_cassa_native(id,company_id,documento_id,tipo,data_movimento,importo,metodo)
 VALUES('af340000-0000-4000-a000-000000000041','af340000-0000-4000-a000-000000000001','af340000-0000-4000-a000-000000000040','incasso','2026-01-02',10,'contanti');
INSERT INTO public.invoice_payments(id,company_id,invoice_id,payment_date,amount,payment_method,created_by)
 VALUES('af340000-0000-4000-a000-000000000042','af340000-0000-4000-a000-000000000001','af340000-0000-4000-a000-000000000030','2026-01-02',12,'cash','af340000-0000-4000-a000-000000000011');
UPDATE private.authorization_actions SET binding_ready=true WHERE action_id='can_view_billing.1';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af340000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af340000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af340000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af340000-0000-4000-a000-000000000001','af340000-0000-4000-a000-000000000011',0,'{}','{"can_view_billing.1":{"decision":"allow","scope":"company"}}');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af340000-0000-4000-a000-000000000011',true),set_config('request.jwt.claims','{"sub":"af340000-0000-4000-a000-000000000011","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $positive_read_only$
DECLARE c constant uuid:='af340000-0000-4000-a000-000000000001';n integer;amount numeric;
BEGIN
 IF public.puo_incassare_fatture(c) THEN RAISE EXCEPTION 'Billing consultation changed the money writer gate';END IF;
 SELECT count(*),sum(importo) INTO n,amount FROM public.authorization_billing_receipt_history(c,'fiscal','af340000-0000-4000-a000-000000000040');
 IF n<>1 OR amount<>10 THEN RAISE EXCEPTION 'Positive Billing1 fiscal receipt history unavailable';END IF;
 SELECT count(*),sum(importo) INTO n,amount FROM public.authorization_billing_receipt_history(c,'invoice','af340000-0000-4000-a000-000000000030');
 IF n<>1 OR amount<>12 THEN RAISE EXCEPTION 'Positive Billing1 imported receipt history unavailable';END IF;
 IF EXISTS(SELECT 1 FROM public.movimenti_cassa_native WHERE id='af340000-0000-4000-a000-000000000041')
  OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE id='af340000-0000-4000-a000-000000000042') THEN RAISE EXCEPTION 'Finite history widened raw receipt tables';END IF;
END $positive_read_only$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af340000-0000-4000-a000-000000000010',true),set_config('request.jwt.claims','{"sub":"af340000-0000-4000-a000-000000000010","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
SELECT public.authorization_save_user('af340000-0000-4000-a000-000000000001','af340000-0000-4000-a000-000000000011',1,'{"can_view_billing":true}','{"can_view_billing.1":{"decision":"deny","scope":"company"}}');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af340000-0000-4000-a000-000000000011',true),set_config('request.jwt.claims','{"sub":"af340000-0000-4000-a000-000000000011","role":"authenticated"}',true);
-- Clear only this synthetic actor's per-request native permission cache after
-- emulating its next request, never a production/session configuration.
DO $clear_cache$DECLARE key text;BEGIN FOREACH key IN ARRAY ARRAY['can_view_billing','can_manage_payments','can_view_prima_nota','can_view_tesoreria','can_view_scadenzario'] LOOP PERFORM set_config('permessi.aaf34000000004000a000000000000011_'||key,'',true);END LOOP;END $clear_cache$;
SET LOCAL ROLE authenticated;
DO $deny_original_readers$
DECLARE refused boolean:=false;
BEGIN
 BEGIN PERFORM * FROM public.incassi_fattura('af340000-0000-4000-a000-000000000040');EXCEPTION WHEN insufficient_privilege OR no_data_found THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'Original fiscal receipt RPC bypassed deny Billing1';END IF;
 refused:=false;BEGIN PERFORM * FROM public.pagamenti_fattura_importata('af340000-0000-4000-a000-000000000030');EXCEPTION WHEN insufficient_privilege OR no_data_found THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'Original imported receipt RPC bypassed deny Billing1';END IF;
END $deny_original_readers$;
RESET ROLE;
SET LOCAL session_replication_role=replica;
UPDATE public.staff_permissions SET can_view_billing=false,can_manage_payments=true WHERE user_id='af340000-0000-4000-a000-000000000011';
SET LOCAL session_replication_role=origin;
DO $clear_cache$DECLARE key text;BEGIN FOREACH key IN ARRAY ARRAY['can_view_billing','can_manage_payments'] LOOP PERFORM set_config('permessi.aaf34000000004000a000000000000011_'||key,'',true);END LOOP;END $clear_cache$;
SET LOCAL ROLE authenticated;
DO $independent_native_authority$
BEGIN
 IF EXISTS(SELECT 1 FROM public.invoices WHERE id='af340000-0000-4000-a000-000000000030') THEN RAISE EXCEPTION 'History reader granted a generic imported header';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.incassi_fattura('af340000-0000-4000-a000-000000000040')WHERE id='af340000-0000-4000-a000-000000000041')
  OR NOT EXISTS(SELECT 1 FROM public.pagamenti_fattura_importata('af340000-0000-4000-a000-000000000030')WHERE id='af340000-0000-4000-a000-000000000042') THEN RAISE EXCEPTION 'Billing denial revoked native independent receipt authority';END IF;
 IF has_function_privilege('authenticated','private.authorization_billing_fiscal_history_native(uuid)','EXECUTE')
  OR has_function_privilege('authenticated','private.authorization_billing_imported_history_native(uuid)','EXECUTE')
  OR pg_has_role('authenticated','eic_billing_history_executor','MEMBER')THEN RAISE EXCEPTION 'History native reader exposed';END IF;
END $independent_native_authority$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
