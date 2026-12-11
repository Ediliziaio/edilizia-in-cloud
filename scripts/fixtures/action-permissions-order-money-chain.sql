-- Disposable full-history proof. Original calculators, projections, row
-- policies, dispatcher and bootstrap; no simulated business dependencies.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af250000-0000-4000-a000-000000000001','Order money laboratory','order-money@example.test','active','comped','native'),
 ('af250000-0000-4000-a000-000000000002','Foreign money laboratory','order-money-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af250000-0000-4000-a000-000000000010','order-money-staff@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af250000-0000-4000-a000-000000000010','af250000-0000-4000-a000-000000000001','Synthetic','Money','order-money-staff@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af250000-0000-4000-a000-000000000010','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,
 can_view_orders,can_edit_orders,can_view_order_amounts,can_view_costs,can_view_margins,can_manage_payments)
 VALUES('af250000-0000-4000-a000-000000000010','af250000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,true);
INSERT INTO public.order_statuses(id,company_id,name,position)
 VALUES('af250000-0000-4000-a000-000000000020','af250000-0000-4000-a000-000000000001','Inizio',0),
 ('af250000-0000-4000-a000-000000000021','af250000-0000-4000-a000-000000000002','Altro inizio',0);
INSERT INTO public.orders(id,company_id,description,order_code,total_amount,vat_rate,current_status_id,deposit_amount,balance_amount)
 VALUES('af250000-0000-4000-a000-000000000030','af250000-0000-4000-a000-000000000001','Money synthetic order','LAB-MONEY',1000,22,'af250000-0000-4000-a000-000000000020',400,820),
 ('af250000-0000-4000-a000-000000000031','af250000-0000-4000-a000-000000000002','Foreign order','LAB-FOREIGN',9999,22,'af250000-0000-4000-a000-000000000021',0,9999);
INSERT INTO public.order_installments(order_id,position,amount,is_paid)
 VALUES('af250000-0000-4000-a000-000000000030',0,400,false),('af250000-0000-4000-a000-000000000030',1,820,false);
INSERT INTO public.order_items(id,order_id,name,quantity,unit_price,discount_percent,purchase_price,vat_rate)
 VALUES('af250000-0000-4000-a000-000000000060','af250000-0000-4000-a000-000000000030','Native item',2,125,10,40,22),
 ('af250000-0000-4000-a000-000000000061','af250000-0000-4000-a000-000000000031','Foreign item',1,777,0,500,22);
INSERT INTO public.ordini_variazione(id,company_id,order_id,numero_odv,titolo,descrizione,impatto_economico,status,created_by)
 VALUES('af250000-0000-4000-a000-000000000040','af250000-0000-4000-a000-000000000001','af250000-0000-4000-a000-000000000030',1,'Native extra','Approved synthetic extra',50,'approvato','af250000-0000-4000-a000-000000000010');
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company']
 WHERE action_id IN('can_view_order_amounts.1','can_view_order_amounts.2','can_view_order_amounts.3','can_view_orders.1');
SET LOCAL request.headers='{"x-azienda-scheda":"af250000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af250000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af250000-0000-4000-a000-000000000010","role":"authenticated"}';
CREATE TEMP TABLE order_money_native_baseline AS SELECT private.authorization_order_money_rights_native('af250000-0000-4000-a000-000000000001') AS expected;
GRANT SELECT ON order_money_native_baseline TO authenticated;
SET LOCAL ROLE authenticated;
DO $inherited_money$
DECLARE rights jsonb;
BEGIN
 rights:=private.office_company_rights('af250000-0000-4000-a000-000000000001');
 IF rights IS DISTINCT FROM(SELECT expected FROM order_money_native_baseline) THEN
  RAISE EXCEPTION 'No-override money changed native rights';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE id='af250000-0000-4000-a000-000000000060' AND unit_price=125 AND purchase_price=40) THEN
  RAISE EXCEPTION 'Inherited raw item visibility changed';END IF;
END $inherited_money$;
-- authorization_order_items is an owner view that filters its own rows: a row of
-- another company never appears, and a user of no company sees nothing at all.
DO $owner_view_rows$
BEGIN
 IF EXISTS(SELECT 1 FROM public.authorization_order_items WHERE id='af250000-0000-4000-a000-000000000061') THEN
  RAISE EXCEPTION 'Owner item view disclosed another company row';END IF;
END $owner_view_rows$;
RESET ROLE;
SET LOCAL request.headers='{}';
SET LOCAL request.jwt.claim.sub='af250000-0000-4000-a000-0000000000ff';
SET LOCAL request.jwt.claims='{"sub":"af250000-0000-4000-a000-0000000000ff","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $owner_view_outsider$
BEGIN
 IF EXISTS(SELECT 1 FROM public.authorization_order_items) THEN
  RAISE EXCEPTION 'Owner item view disclosed rows to a user of no company';END IF;
END $owner_view_outsider$;
RESET ROLE;
SET LOCAL request.headers='{"x-azienda-scheda":"af250000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.sub='af250000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af250000-0000-4000-a000-000000000010","role":"authenticated"}';
UPDATE public.staff_permissions SET can_view_order_amounts=false,can_view_costs=false,can_view_margins=false,can_manage_payments=false,
 action_permissions='{"version":1,"actions":{"can_view_order_amounts.1":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $prices_only$
DECLARE body jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.authorization_order_items WHERE id='af250000-0000-4000-a000-000000000060' AND unit_price=125 AND purchase_price IS NULL) THEN
  RAISE EXCEPTION 'Positive prices lost original rows or disclosed costs';END IF;
 IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='af250000-0000-4000-a000-000000000030' AND(total_amount IS NOT NULL OR deposit_amount IS NOT NULL)) THEN
  RAISE EXCEPTION 'Price grant disclosed contract or installment totals';END IF;
 IF EXISTS(SELECT 1 FROM public.economia_commesse(ARRAY['af250000-0000-4000-a000-000000000030'::uuid]) WHERE preventivo_contratto IS NOT NULL OR variazioni_approvate IS NOT NULL OR preventivo_totale IS NOT NULL) THEN
  RAISE EXCEPTION 'Price grant disclosed an economic total';END IF;
 body:=public.scheda_commessa('af250000-0000-4000-a000-000000000030','af250000-0000-4000-a000-000000000001',false,false);
 IF body::text NOT LIKE '%Native item%' THEN RAISE EXCEPTION 'Typed item projection lost native detail bootstrap';END IF;
END $prices_only$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_order_amounts.2":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $contract_only$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='af250000-0000-4000-a000-000000000030' AND total_amount=1000 AND vat_rate=22 AND deposit_amount IS NULL) THEN
  RAISE EXCEPTION 'Contract-only projection lost its fields or exposed installment totals';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.economia_commesse(ARRAY['af250000-0000-4000-a000-000000000030'::uuid]) WHERE preventivo_contratto=1000 AND variazioni_approvate=50 AND preventivo_totale IS NULL) THEN
  RAISE EXCEPTION 'Native economic contract/variation values did not remain separate';END IF;
 IF EXISTS(SELECT 1 FROM public.authorization_order_items WHERE unit_price IS NOT NULL) THEN
  RAISE EXCEPTION 'Contract grant disclosed item prices';END IF;
END $contract_only$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_order_amounts.3":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $totals_only$
DECLARE body jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='af250000-0000-4000-a000-000000000030' AND total_amount IS NULL AND deposit_amount=400 AND balance_amount=820) THEN
  RAISE EXCEPTION 'Totals-only projection lost installment totals or exposed base contract';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.economia_commesse(ARRAY['af250000-0000-4000-a000-000000000030'::uuid]) WHERE preventivo_contratto IS NULL AND variazioni_approvate IS NULL AND preventivo_totale=1050) THEN
  RAISE EXCEPTION 'Authorized total did not use the native approved-variation calculation';END IF;
 body:=public.commessa_quadro_pagamenti('af250000-0000-4000-a000-000000000030');
 IF jsonb_array_length(coalesce(body->'rate','[]'))<>2 THEN RAISE EXCEPTION 'Totals grant lost the native payment overview';END IF;
 IF EXISTS(SELECT 1 FROM public.authorization_order_items WHERE unit_price IS NOT NULL OR purchase_price IS NOT NULL) THEN
  RAISE EXCEPTION 'Totals grant disclosed prices or costs';END IF;
END $totals_only$;
RESET ROLE;
UPDATE public.staff_permissions SET can_view_order_amounts=true,can_view_costs=true,can_view_margins=true,
 action_permissions='{"version":1,"actions":{"can_view_order_amounts.1":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $raw_denials$
BEGIN
 IF EXISTS(SELECT 1 FROM public.order_items WHERE unit_price IS NOT NULL)
  OR EXISTS(SELECT 1 FROM public.order_items_senza_prezzi WHERE unit_price IS NOT NULL)
  OR EXISTS(SELECT 1 FROM public.authorization_order_items WHERE unit_price IS NOT NULL) THEN
  RAISE EXCEPTION 'An explicit price denial was bypassed through a raw or historical reader';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.authorization_order_items WHERE quantity=2 AND purchase_price=40) THEN
  RAISE EXCEPTION 'Price denial removed separately authorized quantities/costs';END IF;
 IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='af250000-0000-4000-a000-000000000031') THEN
  RAISE EXCEPTION 'Money grant crossed tenant';END IF;
END $raw_denials$;
RESET ROLE;
DO $preserved_money$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id='af250000-0000-4000-a000-000000000030' AND total_amount=1000)
  OR NOT EXISTS(SELECT 1 FROM public.order_items WHERE id='af250000-0000-4000-a000-000000000060' AND unit_price=125 AND purchase_price=40) THEN
  RAISE EXCEPTION 'A financial read changed stored business values';END IF;
END $preserved_money$;
SELECT 'order_money_canonical PASS' AS result;
ROLLBACK;
