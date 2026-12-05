-- Disposable canonical database only: caller RLS and real source readers.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af230000-0000-4000-a000-000000000001','Ledger source laboratory','ledger-source@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af230000-0000-4000-a000-000000000010','ledger-source-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000001','Synthetic','Sources','ledger-source-office@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af230000-0000-4000-a000-000000000010','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,
 can_view_prima_nota,can_manage_payments,can_view_billing,can_view_order_amounts,can_view_costs,can_view_employees,only_assigned,action_permissions)
 VALUES('af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000001',false,true,false,true,true,true,true,false,false,
 '{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"allow","scope":"company"}}}');
INSERT INTO private.commercial_access_serialization(company_id) VALUES('af230000-0000-4000-a000-000000000001');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
 VALUES('af230000-0000-4000-a000-000000000020','af230000-0000-4000-a000-000000000001','Synthetic invoice','SOURCE-XML','2026-01-01','invoice','issued',100,0,100,20,'xml_import','af230000-0000-4000-a000-000000000010');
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
 IF n<>1 OR amount<>80 THEN RAISE EXCEPTION 'Independent PN invoice source differs: %, %',n,amount;END IF;
 PERFORM * FROM public.authorization_ledger_open_documents(c,'uscita');
 PERFORM * FROM public.authorization_ledger_employees(c,2026,1);
 IF has_function_privilege('authenticated','private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'PN selector exposed the private balance calculator';END IF;
END $read_sources$;
RESET ROLE;
UPDATE public.staff_permissions SET can_view_billing=false,can_view_costs=false,can_manage_payments=false
 WHERE user_id='af230000-0000-4000-a000-000000000010' AND company_id='af230000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $no_source_grant$
BEGIN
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
