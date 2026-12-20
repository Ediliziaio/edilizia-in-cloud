-- Disposable canonical database only: real payment commands, native bodies,
-- Prima nota callbacks and the real configuration API. Full rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)VALUES
 ('af310000-0000-4000-a000-000000000001','Payments permission laboratory','payments-lab@example.test','active','comped','native'),
 ('af310000-0000-4000-a000-000000000002','Foreign payments laboratory','payments-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email)VALUES('af310000-0000-4000-a000-000000000010','payments-admin@example.test'),('af310000-0000-4000-a000-000000000011','payments-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES
 ('af310000-0000-4000-a000-000000000010','af310000-0000-4000-a000-000000000001','Synthetic','Administrator','payments-admin@example.test',false),
 ('af310000-0000-4000-a000-000000000011','af310000-0000-4000-a000-000000000001','Synthetic','Office','payments-office@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af310000-0000-4000-a000-000000000010','company_admin'),('af310000-0000-4000-a000-000000000011','company_staff');
-- Native area flags stay off: only the saved action grants may open the commands.
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_billing,can_manage_payments,can_view_prima_nota,can_view_costs,can_view_tesoreria,can_view_scadenzario,only_assigned)
 VALUES('af310000-0000-4000-a000-000000000011','af310000-0000-4000-a000-000000000001',false,true,false,false,false,true,false,false,false);
INSERT INTO private.commercial_access_serialization(company_id)VALUES('af310000-0000-4000-a000-000000000001'),('af310000-0000-4000-a000-000000000002');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,total,paid_amount,external_provider)
 VALUES('af310000-0000-4000-a000-000000000030','af310000-0000-4000-a000-000000000001','Synthetic imported customer','PAYMENTS-XML','2026-01-01','invoice','issued',100,0,'xml_import');
INSERT INTO public.company_costs(id,company_id,name,amount,vat_rate,is_paid,due_date)
 VALUES('af310000-0000-4000-a000-000000000040','af310000-0000-4000-a000-000000000001','Synthetic VAT cost',100,22,false,'2026-01-31');
-- Costo sintetico da 122, con 22 già riconciliati direttamente su una rata.
INSERT INTO public.company_costs(id,company_id,name,amount,vat_rate,is_paid,due_date)
 VALUES('af310000-0000-4000-a000-000000000041','af310000-0000-4000-a000-000000000001','Mixed VAT cost',100,22,false,'2026-01-31');
INSERT INTO public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,cedente_piva,imponibile_totale,iva_totale,totale_documento,stato,tipo_documento)
 VALUES('af310000-0000-4000-a000-000000000043','af310000-0000-4000-a000-000000000001','SYN-MIX-43','2026-01-01','Synthetic supplier','11111111111',100,22,122,'contabilizzata','TD01');
INSERT INTO public.rate_fornitori(id,company_id,company_cost_id,numero,origine,fattura_ricevuta_id)
 VALUES('af310000-0000-4000-a000-000000000042','af310000-0000-4000-a000-000000000001','af310000-0000-4000-a000-000000000041',1,'costo','af310000-0000-4000-a000-000000000043');
INSERT INTO public.bank_transactions(id,company_id,account_id,external_transaction_id,amount,transaction_type,booking_date)
 VALUES('af310000-0000-4000-a000-000000000044','af310000-0000-4000-a000-000000000001',gen_random_uuid(),'fixture-mixed',-22,'debit','2026-01-02');
INSERT INTO public.bank_reconciliations(company_id,transaction_id,rata_fornitore_id,fattura_ricevuta_id,matched_amount,payment_source)
 VALUES('af310000-0000-4000-a000-000000000001','af310000-0000-4000-a000-000000000044','af310000-0000-4000-a000-000000000042',
 'af310000-0000-4000-a000-000000000043',22,'{"tipo":"quota_fornitore"}');
UPDATE private.authorization_actions SET binding_ready=true
 WHERE action_id LIKE 'can_manage_payments.%' OR action_id IN('can_view_billing.1','can_view_prima_nota.2','can_view_prima_nota.5');
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af310000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af310000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $real_save$
DECLARE r jsonb;
BEGIN
 r:=public.authorization_save_user('af310000-0000-4000-a000-000000000001','af310000-0000-4000-a000-000000000011',0,'{}',
  '{"can_view_billing.1":{"decision":"allow","scope":"company"},
    "can_manage_payments.1":{"decision":"allow","scope":"company"},
    "can_manage_payments.2":{"decision":"allow","scope":"company"},
    "can_manage_payments.3":{"decision":"allow","scope":"company"},
    "can_manage_payments.4":{"decision":"deny","scope":"company"},
    "can_view_prima_nota.2":{"decision":"deny","scope":"company"},
    "can_view_prima_nota.5":{"decision":"deny","scope":"company"}}');
 IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'EIC_PAYMENTS_SAVE';END IF;
END $real_save$;
RESET ROLE;
DO $legacy_untouched$BEGIN
 IF EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af310000-0000-4000-a000-000000000011' AND(can_manage_payments OR can_view_billing OR can_view_prima_nota))THEN RAISE EXCEPTION 'EIC_PAYMENTS_LEGACY_FLAG_CHANGED';END IF;
END $legacy_untouched$;
SELECT set_config('request.jwt.claim.sub','af310000-0000-4000-a000-000000000011',true),set_config('request.jwt.claims','{"sub":"af310000-0000-4000-a000-000000000011","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $positive$
DECLARE c constant uuid:='af310000-0000-4000-a000-000000000001';i constant uuid:='af310000-0000-4000-a000-000000000030';
 k constant uuid:='af310000-0000-4000-a000-000000000050';cost constant uuid:='af310000-0000-4000-a000-000000000040';r jsonb;refused boolean;
BEGIN
 r:=public.authorization_payments_receive(c,'invoice',i,k,20,'cash','2026-01-03');
 IF r->>'esito'<>'registrato' THEN RAISE EXCEPTION 'EIC_PAYMENTS_RECEIVE %',r;END IF;
 IF NOT coalesce((public.authorization_payments_receive(c,'invoice',i,k,20,'cash','2026-01-03')->>'replayed')::boolean,false)THEN RAISE EXCEPTION 'EIC_PAYMENTS_REPLAY';END IF;
 refused:=false;BEGIN PERFORM public.authorization_payments_receive(c,'invoice',i,k,21,'cash','2026-01-03');EXCEPTION WHEN sqlstate 'PT409' THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'EIC_PAYMENTS_CHANGED_PAYLOAD';END IF;
 PERFORM public.authorization_payments_reverse_receipt(c,'invoice',(r->>'pagamento_id')::uuid);
 -- Non consentire 101 quando il residuo è 100. Il fallimento deve essere quello contabile.
 BEGIN
  PERFORM public.authorization_payments_spend(c,'af310000-0000-4000-a000-000000000041',gen_random_uuid(),101,'2026-01-03','contanti');
  RAISE EXCEPTION 'Pagamento oltre il residuo accettato';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Importo superiore al residuo o documento già pagato' THEN RAISE; END IF;
 END;
 r:=public.authorization_payments_spend(c,'af310000-0000-4000-a000-000000000041',gen_random_uuid(),100,'2026-01-03','contanti');
 IF (r->>'pagato')::numeric IS DISTINCT FROM 122 OR (r->>'residuo')::numeric IS DISTINCT FROM 0 THEN
  RAISE EXCEPTION 'Quota autonoma assente o duplicata nel saldo'; END IF;
 r:=public.authorization_payments_spend(c,cost,gen_random_uuid(),122,'2026-01-03','contanti');
 IF (r->>'pagato')::numeric<>122 THEN RAISE EXCEPTION 'EIC_PAYMENTS_SPEND %',r;END IF;
 refused:=false;BEGIN PERFORM public.authorization_payments_reverse_spend(c,cost,'2026-01-04');EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'EIC_PAYMENTS_REVERSE_SPEND_WITHOUT_4';END IF;
 refused:=false;BEGIN PERFORM public.authorization_payments_spend('af310000-0000-4000-a000-000000000002',cost,gen_random_uuid(),122,'2026-01-03','contanti');EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'EIC_PAYMENTS_FOREIGN_TENANT';END IF;
END $positive$;
RESET ROLE;
DO $effects$BEGIN
 IF (SELECT paid_amount FROM public.invoices WHERE id='af310000-0000-4000-a000-000000000030')<>0 THEN RAISE EXCEPTION 'EIC_PAYMENTS_REVERSAL_BALANCE';END IF;
 IF EXISTS(SELECT 1 FROM public.invoice_payments WHERE invoice_id='af310000-0000-4000-a000-000000000030')THEN RAISE EXCEPTION 'EIC_PAYMENTS_REVERSAL_ROW';END IF;
 IF NOT(SELECT is_paid FROM public.company_costs WHERE id='af310000-0000-4000-a000-000000000040')THEN RAISE EXCEPTION 'EIC_PAYMENTS_COST_NOT_PAID';END IF;
 IF (SELECT count(*) FROM public.prima_nota_entries WHERE cost_id='af310000-0000-4000-a000-000000000040' AND is_auto)<>1 THEN RAISE EXCEPTION 'EIC_PAYMENTS_PN_CALLBACK';END IF;
END $effects$;
-- Revocation: the deny reaches the native body, not only the wrapper.
UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,can_manage_payments.1,decision}','"deny"')
 WHERE user_id='af310000-0000-4000-a000-000000000011' AND company_id='af310000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $revoked$DECLARE refused boolean:=false;BEGIN
 BEGIN PERFORM public.registra_incasso_importato_idempotente('af310000-0000-4000-a000-000000000001','af310000-0000-4000-a000-000000000030',gen_random_uuid(),20,'2026-01-03','cash');
 EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'EIC_PAYMENTS_NATIVE_BODY_AFTER_REVOKE';END IF;
END $revoked$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
