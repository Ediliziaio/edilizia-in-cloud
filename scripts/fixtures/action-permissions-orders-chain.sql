-- Disposable full-history replay only. Invented identities and orders;
-- original RLS, dispatcher, business validation and callbacks. Full rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af210000-0000-4000-a000-000000000001','Order permission laboratory','order-lab@example.test','active','comped','native'),
 ('af210000-0000-4000-a000-000000000002','Foreign laboratory','order-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email)
 VALUES('af210000-0000-4000-a000-000000000010','order-office@example.test'),
 ('af210000-0000-4000-a000-000000000011','order-foreign@example.test'),
 ('af210000-0000-4000-a000-000000000012','order-customer@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af210000-0000-4000-a000-000000000010','af210000-0000-4000-a000-000000000001','Synthetic','Office','order-office@example.test',false),
 ('af210000-0000-4000-a000-000000000011','af210000-0000-4000-a000-000000000002','Synthetic','Foreign','order-foreign@example.test',false),
 ('af210000-0000-4000-a000-000000000012','af210000-0000-4000-a000-000000000001','Synthetic','Customer','order-customer@example.test',false);
INSERT INTO public.user_roles(user_id,role)
 VALUES('af210000-0000-4000-a000-000000000010','company_staff'),('af210000-0000-4000-a000-000000000012','customer');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,
 can_view_orders,can_edit_orders,can_delete_orders,can_view_costs,can_view_order_amounts,can_view_margins,can_manage_payments)
 VALUES('af210000-0000-4000-a000-000000000010','af210000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,true,true);
INSERT INTO public.order_statuses(id,company_id,name,position)
 VALUES('af210000-0000-4000-a000-000000000020','af210000-0000-4000-a000-000000000001','Inizio',0),
 ('af210000-0000-4000-a000-000000000021','af210000-0000-4000-a000-000000000001','In lavorazione',1),
 ('af210000-0000-4000-a000-000000000022','af210000-0000-4000-a000-000000000002','Stato esterno',0);
INSERT INTO public.orders(id,company_id,description,order_code,total_amount,vat_rate,current_status_id,internal_notes)
 VALUES('af210000-0000-4000-a000-000000000030','af210000-0000-4000-a000-000000000001','Synthetic order','LAB-ORDER',427000,22,'af210000-0000-4000-a000-000000000020','Before edit'),
 ('af210000-0000-4000-a000-000000000031','af210000-0000-4000-a000-000000000002','Foreign order','LAB-OTHER',999,22,'af210000-0000-4000-a000-000000000022','Private');
SET LOCAL session_replication_role=origin;
CREATE TEMP TABLE order_staff_baseline AS SELECT private.authorization_interruttori_visibili(to_jsonb(s))-ARRAY['action_permissions','action_permissions_revision','updated_at'] AS saved
 FROM public.staff_permissions s WHERE user_id='af210000-0000-4000-a000-000000000010';
CREATE TABLE private.order_chain_frames_probe(n integer);
CREATE FUNCTION private.order_chain_frames_probe() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
 AS $$BEGIN INSERT INTO private.order_chain_frames_probe VALUES(1);RETURN NEW;END$$;
CREATE TRIGGER order_chain_frames_probe AFTER INSERT ON private.authorization_orders_frames
 FOR EACH ROW EXECUTE FUNCTION private.order_chain_frames_probe();
CREATE TRIGGER order_chain_causes_probe AFTER INSERT ON private.authorization_order_causes
 FOR EACH ROW EXECUTE FUNCTION private.order_chain_frames_probe();
SET LOCAL request.headers='{"x-azienda-scheda":"af210000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af210000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af210000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $inherited$
DECLARE result jsonb;ver integer;
BEGIN
 SELECT version INTO ver FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000030';
 IF ver IS NULL THEN RAISE EXCEPTION 'Inherited order consultation lost';END IF;
 result:=public.commessa_salva('af210000-0000-4000-a000-000000000030','{"internal_notes":"Inherited native save"}',NULL,NULL,NULL,NULL,ver);
 IF result->>'commessa'<>'af210000-0000-4000-a000-000000000030' THEN RAISE EXCEPTION 'Native save receipt changed';END IF;
 PERFORM public.change_order_status('af210000-0000-4000-a000-000000000030','af210000-0000-4000-a000-000000000021',NULL);
 IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000031') THEN RAISE EXCEPTION 'Foreign order visible';END IF;
END $inherited$;
RESET ROLE;
DO $inherited_cost$ BEGIN
 IF EXISTS(SELECT 1 FROM private.order_chain_frames_probe) THEN RAISE EXCEPTION 'Inherited order writes created new authorization frames';END IF;
END $inherited_cost$;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_orders.2":{"decision":"deny","scope":"company"},"can_view_orders.3":{"decision":"deny","scope":"company"},"can_delete_orders.1":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $denials$
DECLARE denied boolean;
BEGIN
 denied:=false;BEGIN PERFORM public.commessa_salva('af210000-0000-4000-a000-000000000030','{"internal_notes":"Forbidden save"}',NULL,NULL,NULL,NULL,NULL);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Native save ignored edit denial';END IF;
 denied:=false;BEGIN PERFORM public.change_order_status('af210000-0000-4000-a000-000000000030','af210000-0000-4000-a000-000000000020',NULL);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Native transition ignored edit denial';END IF;
 denied:=false;BEGIN PERFORM public.create_order_atomic('{"company_id":"af210000-0000-4000-a000-000000000001","description":"Forbidden new order"}','[]',NULL,NULL,'[]');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Native create ignored creation denial';END IF;
 denied:=false;BEGIN PERFORM public.crea_commessa_preventivo_atomic('af210000-0000-4000-a000-000000000030','{"company_id":"af210000-0000-4000-a000-000000000001"}','[]',NULL,'[]',NULL);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Quote conversion ignored creation denial';END IF;
 denied:=false;BEGIN PERFORM public.set_order_trashed('af210000-0000-4000-a000-000000000030','af210000-0000-4000-a000-000000000001',true,false);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Native trash ignored deletion denial';END IF;
 denied:=false;BEGIN UPDATE public.orders SET internal_notes='Forbidden direct write' WHERE id='af210000-0000-4000-a000-000000000030';
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Direct write bypassed edit denial';END IF;
END $denials$;
RESET ROLE;
SAVEPOINT specific_assignment;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.6';
UPDATE public.staff_permissions SET can_edit_orders=false,
 action_permissions='{"version":1,"actions":{"can_view_orders.3":{"decision":"deny","scope":"company"},"can_view_orders.6":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $specific$
DECLARE ver integer;result jsonb;denied boolean:=false;
BEGIN
 SELECT version INTO ver FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000030';
 result:=public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',ver,'{"assigned_to":"af210000-0000-4000-a000-000000000010"}');
 IF result->>'order_id'<>'af210000-0000-4000-a000-000000000030' THEN RAISE EXCEPTION 'Independent assignment not confirmed';END IF;
 result:=public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',(result->>'version')::integer,'{"assigned_to":"af210000-0000-4000-a000-000000000010"}');
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',(result->>'version')::integer,'{"assigned_to":"af210000-0000-4000-a000-000000000011"}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Independent assignment linked a foreign tenant';END IF;
 denied:=false;
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',(result->>'version')::integer,'{"internal_notes":"Not assignment"}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Assignment promoted general editing';END IF;
 IF(SELECT can_edit_orders FROM public.staff_permissions WHERE user_id='af210000-0000-4000-a000-000000000010') THEN RAISE EXCEPTION 'Assignment changed a global permission';END IF;
END $specific$;
RESET ROLE;
ROLLBACK TO specific_assignment;
RELEASE specific_assignment;
SAVEPOINT independent_customer;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.5';
UPDATE public.staff_permissions SET can_edit_orders=false,can_view_customers=false,can_edit_customers=false,
 action_permissions='{"version":1,"actions":{"can_view_orders.3":{"decision":"deny","scope":"company"},"can_view_orders.5":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $customer$
DECLARE result jsonb;ver integer;denied boolean:=false;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.get_company_customers('af210000-0000-4000-a000-000000000001') WHERE id='af210000-0000-4000-a000-000000000012') THEN
  RAISE EXCEPTION 'Minimum native customer picker requires unrelated CRM permissions';END IF;
 SELECT version INTO ver FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000030';
 result:=public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',ver,'{"customer_id":"af210000-0000-4000-a000-000000000012"}');
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',(result->>'version')::integer,'{"internal_notes":"Not customer authority"}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Customer link promoted general editing';END IF;
END $customer$;
RESET ROLE;
DO $customer_persisted$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030' AND customer_id='af210000-0000-4000-a000-000000000012'
  AND total_amount=427000 AND internal_notes='Inherited native save') THEN RAISE EXCEPTION 'Customer-only operation changed unrelated values';END IF;
END $customer_persisted$;
ROLLBACK TO independent_customer;
RELEASE independent_customer;
-- Exercise the exact candidate policy validator through the real public
-- administration API with all native helpers and audit callbacks enabled.
SAVEPOINT order_candidate_api;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) VALUES('af210000-0000-4000-a000-000000000014','order-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af210000-0000-4000-a000-000000000014','af210000-0000-4000-a000-000000000001','Synthetic','Administrator','order-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af210000-0000-4000-a000-000000000014','company_admin');
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true WHERE action_id IN('can_view_orders.1','can_view_orders.3');
SET LOCAL request.jwt.claim.sub='af210000-0000-4000-a000-000000000014';
SET LOCAL request.jwt.claims='{"sub":"af210000-0000-4000-a000-000000000014","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $candidate_policy_api$
DECLARE revision bigint;result jsonb;refused boolean:=false;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions
  WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
 BEGIN PERFORM public.authorization_save_user('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000010',revision,'{}',
  '{"can_view_orders.1":{"decision":"deny","scope":"company"},"can_view_orders.3":{"decision":"allow","scope":"company"}}');
 EXCEPTION WHEN invalid_parameter_value THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'Candidate policy API saved an unusable order grant';END IF;
 IF(SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id='af210000-0000-4000-a000-000000000010'
  AND company_id='af210000-0000-4000-a000-000000000001')<>revision THEN RAISE EXCEPTION 'Rejected candidate changed the saved revision';END IF;
 result:=public.authorization_save_user('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000010',revision,'{"can_view_orders":false}',
  '{"can_view_orders.1":{"decision":"allow","scope":"company"},"can_view_orders.3":{"decision":"allow","scope":"company"}}');
 IF result->>'changed'<>'true' THEN RAISE EXCEPTION 'Complete candidate read/edit policy was not accepted atomically';END IF;
END $candidate_policy_api$;
RESET ROLE;
ROLLBACK TO order_candidate_api;
RELEASE order_candidate_api;
-- Only new positive header grants depend on consultation. Creation remains
-- valid without it; the native RPCs and physical readers enforce the denial.
SAVEPOINT positive_header_requires_consultation;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company']
 WHERE action_id IN('can_view_orders.1','can_view_orders.2','can_view_orders.3','can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1');
-- Corrupted historical input: runtime guards still fail closed.
SET LOCAL session_replication_role=replica;
UPDATE public.staff_permissions SET can_edit_orders=false,
 action_permissions='{"version":1,"actions":{"can_view_orders.1":{"decision":"deny","scope":"company"},"can_view_orders.2":{"decision":"allow","scope":"company"},"can_view_orders.3":{"decision":"allow","scope":"company"},"can_view_orders.4":{"decision":"allow","scope":"company"},"can_view_orders.5":{"decision":"allow","scope":"company"},"can_view_orders.6":{"decision":"allow","scope":"company"},"can_delete_orders.1":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
DO $positive_dependency$
DECLARE patch jsonb;denied boolean;result jsonb;
BEGIN
 FOREACH patch IN ARRAY ARRAY['{"internal_notes":"No consultation"}'::jsonb,
  '{"customer_id":"af210000-0000-4000-a000-000000000012"}'::jsonb,
  '{"assigned_to":"af210000-0000-4000-a000-000000000010"}'::jsonb] LOOP
  denied:=false;
  BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',0,patch);
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'A positive header grant bypassed consultation';END IF;
 END LOOP;
 denied:=false;
 BEGIN PERFORM public.authorization_order_status('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030','af210000-0000-4000-a000-000000000020',0);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'A positive closure grant bypassed consultation';END IF;
 denied:=false;
 BEGIN PERFORM public.authorization_order_trash('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',true);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'A positive trash grant bypassed consultation';END IF;
 result:=public.authorization_order_create('af210000-0000-4000-a000-000000000001',
  '{"company_id":"af210000-0000-4000-a000-000000000001","description":"Creation without consultation","current_status_id":"af210000-0000-4000-a000-000000000020"}');
 IF result->>'success'<>'true' THEN RAISE EXCEPTION 'Creation incorrectly depends on consultation';END IF;
END $positive_dependency$;
RESET ROLE;
ROLLBACK TO positive_header_requires_consultation;
RELEASE positive_header_requires_consultation;
SAVEPOINT consultation_keeps_native_resource_scope;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('can_view_orders.1','can_view_orders.6');
UPDATE public.staff_permissions SET can_view_orders=false,can_edit_orders=false,only_my_warehouse=true,
 action_permissions='{"version":1,"actions":{"can_view_orders.1":{"decision":"allow","scope":"company"},"can_view_orders.6":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $consultation_native_scope$
DECLARE denied boolean:=false;
BEGIN
 IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000030') THEN
  RAISE EXCEPTION 'Company consultation bypassed the native warehouse resource scope';END IF;
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',0,
  '{"assigned_to":"af210000-0000-4000-a000-000000000010"}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Company assignment bypassed native resource visibility';END IF;
END $consultation_native_scope$;
RESET ROLE;
ROLLBACK TO consultation_keeps_native_resource_scope;
RELEASE consultation_keeps_native_resource_scope;
SAVEPOINT consultation_denial_fences_inherited_header;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_orders.1":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $inherited_header_read_denied$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',0,'{"internal_notes":"Hidden inherited API write"}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Explicit consultation denial left inherited header editing open';END IF;
END $inherited_header_read_denied$;
RESET ROLE;
ROLLBACK TO consultation_denial_fences_inherited_header;
RELEASE consultation_denial_fences_inherited_header;
-- Native child editing remains under the native edit permission. Commission
-- terms are configured by the database administrator before the staff command.
SAVEPOINT independent_stock_commission;
SET LOCAL session_replication_role=replica;
INSERT INTO public.warehouse_stock(id,company_id,name,quantity,unit_cost)
 VALUES('af210000-0000-4000-a000-000000000060','af210000-0000-4000-a000-000000000001','Synthetic stocked material',20,5);
INSERT INTO public.salespeople(id,company_id,first_name,last_name,commission_type,commission_value)
 VALUES('af210000-0000-4000-a000-000000000061','af210000-0000-4000-a000-000000000001','Synthetic','Representative','percentage_sold',2);
SET LOCAL session_replication_role=origin;
INSERT INTO public.order_salespeople(order_id,salesperson_id,commission_type,commission_value)
 VALUES('af210000-0000-4000-a000-000000000030','af210000-0000-4000-a000-000000000061','percentage_sold',2);
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.3';
UPDATE public.staff_permissions SET can_edit_orders=true,
 action_permissions='{"version":1,"actions":{"can_view_orders.3":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $stock_commission$
DECLARE result jsonb;ver integer;item_id uuid;items jsonb;denied boolean:=false;
BEGIN
 SELECT version INTO ver FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000030';
 result:=public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',ver,'{}',NULL,NULL,
  '[{"name":"Synthetic stocked material","quantity":2,"stock_item_id":"af210000-0000-4000-a000-000000000060","purchase_price":5,"vat_rate":22}]',NULL);
 IF result->'result'->>'voci_inserite'<>'1' OR result->'result'->>'movimenti_magazzino'<>'1' THEN
  RAISE EXCEPTION 'Native item and stock writes were not retained';END IF;
 SELECT id INTO item_id FROM public.order_items WHERE order_id='af210000-0000-4000-a000-000000000030';
 IF item_id IS NULL THEN RAISE EXCEPTION 'Native material not persisted';END IF;
 items:=jsonb_build_array(jsonb_build_object('id',item_id,'name','Synthetic stocked material','quantity',3,
  'stock_item_id','af210000-0000-4000-a000-000000000060','purchase_price',5,'vat_rate',22));
 result:=public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',(result->>'version')::integer,'{}',NULL,NULL,items,NULL);
 IF result->'result'->>'voci_aggiornate'<>'1' OR result->'result'->>'movimenti_magazzino'<>'1' THEN
  RAISE EXCEPTION 'Native stock delta did not follow edited quantity';END IF;
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',(result->>'version')::integer,'{}',NULL,NULL,NULL,
  '{"salesperson_id":"af210000-0000-4000-a000-000000000061","commission_type":"fixed","commission_value":17.45}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Native editing bypassed administrative commission terms';END IF;
END $stock_commission$;
RESET ROLE;
UPDATE public.staff_permissions SET can_edit_orders=false
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $header_derived_commission$
DECLARE result jsonb;ver integer;denied boolean;payload record;
BEGIN
 SELECT version INTO ver FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000030';
 result:=public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',ver,
  '{"internal_notes":"Header preserves native child data","total_amount":430000}',NULL,NULL,NULL,NULL);
 IF result->'result'->>'voci_rimosse'<>'0' OR result->'result'->>'movimenti_magazzino'<>'0' THEN
  RAISE EXCEPTION 'Omitted child payload changed materials or stock';END IF;
 FOR payload IN SELECT * FROM (VALUES
  ('[]'::jsonb,NULL::jsonb,NULL::jsonb,NULL::jsonb),
  (NULL,'[]',NULL,NULL),
  (NULL,NULL,'[]',NULL),
  (NULL,NULL,NULL,'{}'),
  (NULL,NULL,NULL,'{"salesperson_id":"af210000-0000-4000-a000-000000000061","commission_type":"fixed","commission_value":17.45}')
 ) x(rates,bonus,items,salesperson) LOOP
  denied:=false;
  BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',
   (result->>'version')::integer,'{}',payload.rates,payload.bonus,payload.items,payload.salesperson);
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'Header grant accepted a native-only child payload';END IF;
 END LOOP;
END $header_derived_commission$;
RESET ROLE;
DO $stock_commission_persisted$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id='af210000-0000-4000-a000-000000000030' AND quantity=3) THEN
  RAISE EXCEPTION 'Header-only native save removed its existing child';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.warehouse_stock WHERE id='af210000-0000-4000-a000-000000000060' AND quantity=17) THEN
  RAISE EXCEPTION 'Stock decremented incorrectly';END IF;
 IF(SELECT count(*) FROM public.warehouse_movements WHERE order_id='af210000-0000-4000-a000-000000000030' AND stock_item_id='af210000-0000-4000-a000-000000000060')<>2 THEN
  RAISE EXCEPTION 'Native stock movement history missing';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_salespeople WHERE order_id='af210000-0000-4000-a000-000000000030'
  AND salesperson_id='af210000-0000-4000-a000-000000000061' AND commission_type='percentage_sold' AND commission_value=2
  AND commission_amount=8600 AND NOT is_paid) THEN
  RAISE EXCEPTION 'Derived commission or its existing administrative terms changed';END IF;
 IF EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af210000-0000-4000-a000-000000000010' AND can_edit_orders) THEN
  RAISE EXCEPTION 'Header save promoted general editing';END IF;
END $stock_commission_persisted$;
ROLLBACK TO independent_stock_commission;
RELEASE independent_stock_commission;
SAVEPOINT independent_creation;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.2';
UPDATE public.staff_permissions SET can_edit_orders=false,
 action_permissions='{"version":1,"actions":{"can_view_orders.3":{"decision":"deny","scope":"company"},"can_view_orders.2":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $creation$
DECLARE result jsonb;created uuid;denied boolean:=false;
BEGIN
 BEGIN PERFORM public.authorization_order_create('af210000-0000-4000-a000-000000000001',
  '{"company_id":"af210000-0000-4000-a000-000000000001","description":"Unsupported custom pipeline","initial_pipeline_id":"af210000-0000-4000-a000-000000000099"}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Creation-only unsupported pipeline was not refused before INSERT';END IF;
 denied:=false;
 result:=public.authorization_order_create('af210000-0000-4000-a000-000000000001',
 '{"company_id":"af210000-0000-4000-a000-000000000001","description":"Independent creation","current_status_id":"af210000-0000-4000-a000-000000000020","total_amount":0,"indirizzo_lavori":"Initial synthetic site","work_address":"Initial synthetic site","workflow_kind":"contratto","creation_request_id":"af210000-0000-4000-a000-000000000040","initial_phases":[{"nome":"Initial native phase","data_inizio":"2026-12-07","data_fine":"2026-12-09","sottofasi":[{"nome":"Initial native child","peso":1,"giorni":3}]}],"initial_pa":[{"tipo":"contratto","numero":"Initial agreement","cig":"Z1A2B3C4D5","cup":"A12345678901234"}]}');
 created:=(result->>'order_id')::uuid;
 IF result->>'success'<>'true' OR created IS NULL THEN RAISE EXCEPTION 'Independent native creation unconfirmed';END IF;
 IF public.authorization_order_create('af210000-0000-4000-a000-000000000001',
 '{"company_id":"af210000-0000-4000-a000-000000000001","description":"Independent creation","current_status_id":"af210000-0000-4000-a000-000000000020","total_amount":0,"indirizzo_lavori":"Initial synthetic site","work_address":"Initial synthetic site","workflow_kind":"contratto","creation_request_id":"af210000-0000-4000-a000-000000000040","initial_phases":[{"nome":"Initial native phase","data_inizio":"2026-12-07","data_fine":"2026-12-09","sottofasi":[{"nome":"Initial native child","peso":1,"giorni":3}]}],"initial_pa":[{"tipo":"contratto","numero":"Initial agreement","cig":"Z1A2B3C4D5","cup":"A12345678901234"}]}') IS DISTINCT FROM(result||'{"already_created":true}'::jsonb) THEN
  RAISE EXCEPTION 'Native creation retry generated a different acknowledgement';END IF;
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001',created,(result->>'version')::integer,'{"internal_notes":"Not creation"}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Creation promoted general editing';END IF;
END $creation$;
RESET ROLE;
DO $initial_data$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE company_id='af210000-0000-4000-a000-000000000001' AND description='Independent creation'
  AND indirizzo_lavori='Initial synthetic site' AND work_address='Initial synthetic site' AND workflow_kind='contratto'
  AND created_by='af210000-0000-4000-a000-000000000010') THEN RAISE EXCEPTION 'Native initial creation fields lost';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_work_phases f JOIN public.orders o ON o.id=f.order_id
  JOIN public.order_work_subphases c ON c.phase_id=f.id WHERE o.description='Independent creation'
  AND f.name='Initial native phase' AND f.start_date='2026-12-07' AND f.end_date='2026-12-09'
  AND c.name='Initial native child' AND c.giorni=3) THEN RAISE EXCEPTION 'Native initial phases, dates or children lost';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_riferimenti_pa r JOIN public.orders o ON o.id=r.order_id
  WHERE o.description='Independent creation' AND o.riferimenti_pa_attivi AND r.cig='Z1A2B3C4D5' AND r.cup='A12345678901234') THEN
  RAISE EXCEPTION 'Native initial PA references lost';END IF;
END $initial_data$;
ROLLBACK TO independent_creation;
RELEASE independent_creation;
SAVEPOINT independent_quote;
SET LOCAL session_replication_role=replica;
INSERT INTO public.quotes(id,company_id,quote_number,status,created_by,customer_id,subtotal,total,vat_amount,client_name,client_email,indirizzo_lavori)
 VALUES('af210000-0000-4000-a000-000000000050','af210000-0000-4000-a000-000000000001','LAB-ACCEPTED','accettata',
 'af210000-0000-4000-a000-000000000010','af210000-0000-4000-a000-000000000012',100,122,22,'Synthetic Customer','order-customer@example.test','Synthetic quote site');
INSERT INTO public.quote_items(id,quote_id,company_id,name,item_type,item_category,quantity,unit_price,unit_of_measure,prezzo_acquisto)
 VALUES('af210000-0000-4000-a000-000000000051','af210000-0000-4000-a000-000000000050','af210000-0000-4000-a000-000000000001','Synthetic installation','service','posa',1,100,'ore',20);
INSERT INTO public.blocca_prezzo(id,company_id,quote_id,customer_id,importo,stato)
 VALUES('af210000-0000-4000-a000-000000000052','af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000050',
 'af210000-0000-4000-a000-000000000012',25,'incassato');
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.2';
UPDATE public.staff_permissions SET can_edit_orders=false,can_view_preventivi=true,
 action_permissions='{"version":1,"actions":{"can_view_orders.3":{"decision":"deny","scope":"company"},"can_view_orders.2":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $quote$
DECLARE result jsonb;quote_version integer;rejected boolean:=false;
BEGIN
 SELECT version INTO quote_version FROM public.quotes WHERE id='af210000-0000-4000-a000-000000000050';
 IF quote_version IS NULL THEN RAISE EXCEPTION 'Synthetic accepted quote is not visible';END IF;
 result:=public.authorization_order_from_quote('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000050',quote_version,
 '{"company_id":"af210000-0000-4000-a000-000000000001","description":"Independent quote conversion","work_start_date":"2026-12-04","work_end_date":"2026-12-09","initial_quote_calendar":{"saturday":false,"closures":["2026-12-08"]},"current_status_id":"af210000-0000-4000-a000-000000000020","customer_id":"af210000-0000-4000-a000-000000000012","has_building_bonus":true,"bonus_lines":[{"label":"Synthetic bonus","imponibile":100,"aliquota_detrazione":50}]}');
 IF result->>'success'<>'true' OR result->>'quote_id'<>'af210000-0000-4000-a000-000000000050' OR result->>'phases_created'<>'1' THEN
  RAISE EXCEPTION 'Native quote conversion was not confirmed';END IF;
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001',(result->>'order_id')::uuid,(result->>'version')::integer,'{"internal_notes":"Not creation authority"}');
 EXCEPTION WHEN insufficient_privilege THEN rejected:=true;END;
 IF NOT rejected THEN RAISE EXCEPTION 'Quote creation promoted general editing';END IF;
END $quote$;
RESET ROLE;
DO $quote_persisted$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE quote_id='af210000-0000-4000-a000-000000000050' AND company_id='af210000-0000-4000-a000-000000000001'
  AND quote_number='LAB-ACCEPTED' AND total_amount=100 AND client_email='order-customer@example.test'
  AND indirizzo_lavori='Synthetic quote site' AND created_by='af210000-0000-4000-a000-000000000010') THEN
  RAISE EXCEPTION 'Native quote provenance was lost';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_work_phases f JOIN public.orders o ON o.id=f.order_id
  WHERE o.quote_id='af210000-0000-4000-a000-000000000050' AND f.name='Synthetic installation' AND f.start_date='2026-12-04' AND f.end_date='2026-12-09') THEN
  RAISE EXCEPTION 'Native quote phase copy was lost';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.blocca_prezzo b JOIN public.orders o ON o.id=b.order_id
  WHERE b.id='af210000-0000-4000-a000-000000000052' AND o.quote_id=b.quote_id AND b.importo=25 AND b.stato='incassato'
  AND b.customer_id='af210000-0000-4000-a000-000000000012') THEN RAISE EXCEPTION 'Initial price lock link or native facts lost';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_bonus_lines b JOIN public.orders o ON o.id=b.order_id
  WHERE o.quote_id='af210000-0000-4000-a000-000000000050' AND b.company_id=o.company_id AND b.position=0
   AND b.imponibile=100 AND b.aliquota_detrazione=50) THEN RAISE EXCEPTION 'Initial bonus allocation lost';END IF;
END $quote_persisted$;
ROLLBACK TO independent_quote;
RELEASE independent_quote;
SAVEPOINT independent_closure;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.4';
UPDATE public.staff_permissions SET can_edit_orders=false,
 action_permissions='{"version":1,"actions":{"can_view_orders.3":{"decision":"deny","scope":"company"},"can_view_orders.4":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $closure$
DECLARE result jsonb;ver integer;denied boolean:=false;
BEGIN
 result:=public.authorization_order_status_context('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030');
 result:=public.authorization_order_status('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',
  'af210000-0000-4000-a000-000000000020',(result->>'version')::integer);
 result:=public.authorization_order_status('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',
  'af210000-0000-4000-a000-000000000021',(result->>'version')::integer);
 BEGIN PERFORM public.authorization_order_save('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',
  (result->>'version')::integer,'{"internal_notes":"Not closure authority"}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Closure promoted general editing';END IF;
END $closure$;
RESET ROLE;
ROLLBACK TO independent_closure;
RELEASE independent_closure;
SAVEPOINT independent_trash;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_delete_orders.1';
UPDATE public.staff_permissions SET can_edit_orders=false,can_delete_orders=false,
 action_permissions='{"version":1,"actions":{"can_view_orders.3":{"decision":"deny","scope":"company"},"can_delete_orders.1":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $trash$
DECLARE result jsonb;
BEGIN
 result:=public.authorization_order_trash('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',true);
 IF result->>'trashed'<>'true' THEN RAISE EXCEPTION 'Independent trash was not persisted';END IF;
 result:=public.authorization_order_trash('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',false);
 IF result->>'trashed'<>'false' THEN RAISE EXCEPTION 'Independent restore was not persisted';END IF;
END $trash$;
RESET ROLE;
UPDATE public.orders SET balance_paid=true WHERE id='af210000-0000-4000-a000-000000000030';
SET LOCAL ROLE authenticated;
DO $paid_job$
DECLARE refused boolean:=false;
BEGIN
 BEGIN PERFORM public.authorization_order_trash('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',true);
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%rate già incassate o fatturate%' THEN RAISE;END IF;
  refused:=true;
 END;
 IF NOT refused THEN RAISE EXCEPTION 'Independent trash bypassed native payment protection';END IF;
END $paid_job$;
RESET ROLE;
DO $trash_flags$
BEGIN
 IF EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001'
  AND(can_edit_orders OR can_delete_orders)) THEN RAISE EXCEPTION 'Independent trash promoted a coarse permission';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030' AND deleted_at IS NULL AND balance_paid AND total_amount=427000) THEN
  RAISE EXCEPTION 'Refused trash changed an existing financial fact';END IF;
END $trash_flags$;
SET LOCAL session_replication_role=replica;
INSERT INTO public.warehouse_stock(id,company_id,name,quantity,unit_cost)
 VALUES('af210000-0000-4000-a000-000000000062','af210000-0000-4000-a000-000000000001','Synthetic detachable stock',9,7);
INSERT INTO public.warehouse_movements(id,stock_item_id,movement_type,quantity,performed_by,order_id,company_id,unit_cost)
 VALUES('af210000-0000-4000-a000-000000000063','af210000-0000-4000-a000-000000000062','scarico',1,'af210000-0000-4000-a000-000000000010',
  'af210000-0000-4000-a000-000000000030','af210000-0000-4000-a000-000000000001',7);
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
DO $detach_positive$
DECLARE result jsonb;
BEGIN
 result:=public.authorization_order_trash('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000030',true,true);
 IF result->>'trashed'<>'true' THEN RAISE EXCEPTION 'Native second-confirmation trash failed';END IF;
END $detach_positive$;
RESET ROLE;
DO $detach_persisted$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.warehouse_movements WHERE id='af210000-0000-4000-a000-000000000063'
  AND order_id IS NULL AND quantity=1 AND unit_cost=7 AND movement_type='scarico') THEN RAISE EXCEPTION 'Native detachment lost or changed its document';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.warehouse_stock WHERE id='af210000-0000-4000-a000-000000000062' AND quantity=9) THEN RAISE EXCEPTION 'Detachment changed stock';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030' AND deleted_at IS NOT NULL AND total_amount=427000 AND balance_paid) THEN
  RAISE EXCEPTION 'Native detachment changed an established payment fact';END IF;
END $detach_persisted$;
ROLLBACK TO independent_trash;
RELEASE independent_trash;
SAVEPOINT independent_consultation;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.1';
UPDATE public.staff_permissions SET can_view_orders=false,can_view_order_amounts=false,can_view_costs=false,can_view_margins=false,can_manage_payments=false,can_manage_purchasing=false,
 action_permissions='{"version":1,"actions":{"can_view_orders.1":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $consultation$
DECLARE masked record;denied boolean:=false;
BEGIN
 SELECT description,total_amount,financing_cost INTO masked FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000030';
 IF NOT FOUND OR masked.description<>'Synthetic order' THEN RAISE EXCEPTION 'Independent consultation was not granted';END IF;
 IF masked.total_amount IS NOT NULL OR masked.financing_cost IS NOT NULL THEN RAISE EXCEPTION 'Consultation promoted protected economic values';END IF;
 IF NOT private.office_visible_order('af210000-0000-4000-a000-000000000030') THEN RAISE EXCEPTION 'Independent consultation absent from the native owner-reader scope';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.commesse_importi_finanziari('af210000-0000-4000-a000-000000000001',ARRAY['af210000-0000-4000-a000-000000000030'::uuid]) f
  WHERE f.id='af210000-0000-4000-a000-000000000030' AND f.crediti_misura IS NULL AND f.incasso_unita_lordo IS NULL
  AND f.coperto_unita_netto IS NULL AND f.permuta_unita_netto IS NULL) THEN
  RAISE EXCEPTION 'Independent list financial supplement failed or promoted values';END IF;
 IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE company_id='af210000-0000-4000-a000-000000000002') THEN RAISE EXCEPTION 'Independent consultation crossed company scope';END IF;
 BEGIN PERFORM total_amount FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030';
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Independent consultation granted raw financial column access';END IF;
END $consultation$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_orders.1":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $consultation_denied$
DECLARE denied boolean:=false;bootstrap jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='af210000-0000-4000-a000-000000000030')
  OR EXISTS(SELECT 1 FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030') THEN
  RAISE EXCEPTION 'Consultation denial did not cover direct and projected readers';END IF;
 BEGIN PERFORM * FROM public.commesse_importi_finanziari('af210000-0000-4000-a000-000000000001',ARRAY['af210000-0000-4000-a000-000000000030'::uuid]);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Consultation denial did not cover the financial list supplement';END IF;
 BEGIN bootstrap:=public.scheda_commessa('af210000-0000-4000-a000-000000000030','af210000-0000-4000-a000-000000000001',false,false);
 EXCEPTION WHEN insufficient_privilege THEN bootstrap:=NULL;END;
 IF bootstrap IS NOT NULL THEN RAISE EXCEPTION 'Consultation denial leaked the native detail bootstrap';END IF;
END $consultation_denied$;
RESET ROLE;
ROLLBACK TO independent_consultation;
RELEASE independent_consultation;
SAVEPOINT generic_consultation_keeps_financial_source;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.1';
UPDATE public.staff_permissions SET can_view_prima_nota=true,
 action_permissions='{"version":1,"actions":{"can_view_orders.1":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
INSERT INTO public.prima_nota_gruppi(id,company_id,direction,descrizione,importo,entry_date,created_by)
 VALUES('af210000-0000-4000-a000-000000000090','af210000-0000-4000-a000-000000000001','entrata','Order source remains native',10,'2026-01-03','af210000-0000-4000-a000-000000000010');
INSERT INTO public.prima_nota_entries(id,company_id,gruppo_id,direction,description,amount,entry_date,order_id,is_auto,created_by)
 VALUES('af210000-0000-4000-a000-000000000091','af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000090','entrata','Native financial order source',10,'2026-01-03','af210000-0000-4000-a000-000000000030',false,'af210000-0000-4000-a000-000000000010');
SET LOCAL ROLE authenticated;
DO $legacy_staff_has_no_group_reversal$
DECLARE denied boolean:=false;
BEGIN
 -- Independent native history: prima_nota_annulla_gruppo in 20290524160000
 -- admits only company administrator, super admin or writing accountant.
 IF public.authorization_ledger_group_reversal_access(ARRAY['af210000-0000-4000-a000-000000000090'::uuid])->'af210000-0000-4000-a000-000000000090'->>'allowed'<>'false' THEN
  RAISE EXCEPTION 'Legacy staff was promoted to group reversal without PN4';END IF;
 BEGIN PERFORM public.authorization_ledger_reverse_group('af210000-0000-4000-a000-000000000090','Legacy staff has no group authority');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Legacy staff reversed a group without PN4';END IF;
END $legacy_staff_has_no_group_reversal$;
RESET ROLE;
-- The positive source proof must have real reversal authority. Grant it via
-- the actual policy API while preserving the explicit orders workspace deny.
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) VALUES('af210000-0000-4000-a000-000000000092','order-source-grant-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES('af210000-0000-4000-a000-000000000092','af210000-0000-4000-a000-000000000001','Synthetic','Source grant administrator','order-source-grant-admin@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af210000-0000-4000-a000-000000000092','company_admin');
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('can_view_prima_nota.1','can_view_prima_nota.4');
SET LOCAL session_replication_role=origin;
SELECT set_config('request.jwt.claim.sub','af210000-0000-4000-a000-000000000092',true),set_config('request.jwt.claims','{"sub":"af210000-0000-4000-a000-000000000092","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $source_reversal_grant$
DECLARE revision bigint;r jsonb;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af210000-0000-4000-a000-000000000010' AND company_id='af210000-0000-4000-a000-000000000001';
 r:=public.authorization_save_user('af210000-0000-4000-a000-000000000001','af210000-0000-4000-a000-000000000010',revision,'{}',
  '{"can_view_prima_nota.1":{"decision":"allow","scope":"company"},"can_view_prima_nota.4":{"decision":"allow","scope":"company"}}');
 IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'Native source PN4 grant was not saved';END IF;
END $source_reversal_grant$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af210000-0000-4000-a000-000000000010',true),set_config('request.jwt.claims','{"sub":"af210000-0000-4000-a000-000000000010","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $generic_read_and_source$
DECLARE c constant uuid:='af210000-0000-4000-a000-000000000001';
 o constant uuid:='af210000-0000-4000-a000-000000000030';g constant uuid:='af210000-0000-4000-a000-000000000090';
 exposed boolean:=false;bootstrap jsonb;
BEGIN
 IF(SELECT action_permissions->'actions'->'can_view_orders.1'->>'decision' FROM public.staff_permissions WHERE user_id=auth.uid() AND company_id=c) IS DISTINCT FROM 'deny' THEN
  RAISE EXCEPTION 'PN4 grant altered the order workspace denial';END IF;
 -- This actor retains all native view/amount/cost flags. A module denial
 -- must not be bypassed by the owner path through a previously known ID.
 BEGIN SELECT EXISTS(SELECT 1 FROM public.economia_commesse(ARRAY[o])) INTO exposed;
 EXCEPTION WHEN insufficient_privilege THEN exposed:=false;END;
 IF exposed THEN RAISE EXCEPTION 'Generic economic gateway bypassed explicit order consultation denial';END IF;
 BEGIN SELECT EXISTS(SELECT 1 FROM public.v_ordine_marginalita WHERE id=o) INTO exposed;
 EXCEPTION WHEN insufficient_privilege THEN exposed:=false;END;
 IF exposed THEN RAISE EXCEPTION 'Generic economic projection bypassed explicit order consultation denial';END IF;
 BEGIN bootstrap:=public.scheda_commessa(o,c,true,false);EXCEPTION WHEN insufficient_privilege THEN bootstrap:=NULL;END;
 IF bootstrap IS NOT NULL THEN RAISE EXCEPTION 'Full economic detail bootstrap bypassed consultation denial';END IF;
 -- Since 20300131060000 the denial also switches off the coarse order permission, so the shared
 -- predicate closes too (it feeds quotes, purchase orders and SAL). What was granted separately must stay.
 IF private.office_visible_order(o) THEN RAISE EXCEPTION 'Order workspace denial left the shared order predicate open';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id='af210000-0000-4000-a000-000000000091') THEN
  RAISE EXCEPTION 'Order workspace denial hid a separately authorized native ledger source';END IF;
 IF public.authorization_ledger_group_reversal_access(ARRAY[g])->g::text->>'allowed'<>'true' THEN
  RAISE EXCEPTION 'Order workspace denial revoked native source-authorized reversal';END IF;
 IF public.authorization_ledger_reverse_group(g,'Authorized source remains independent')<>1 THEN
  RAISE EXCEPTION 'Authorized native source reversal failed after order consultation denial';END IF;
END $generic_read_and_source$;
RESET ROLE;
ROLLBACK TO generic_consultation_keeps_financial_source;
RELEASE generic_consultation_keeps_financial_source;
DO $unchanged$
BEGIN
 IF (SELECT internal_notes FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030')<>'Inherited native save'
 OR (SELECT total_amount FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030')<>427000
 OR (SELECT current_status_id FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030')<>'af210000-0000-4000-a000-000000000021'::uuid
 OR (SELECT deleted_at FROM public.orders WHERE id='af210000-0000-4000-a000-000000000030') IS NOT NULL THEN
  RAISE EXCEPTION 'Denied operation changed an order or financial data';END IF;
 IF (SELECT private.authorization_interruttori_visibili(to_jsonb(s))-ARRAY['action_permissions','action_permissions_revision','updated_at'] FROM public.staff_permissions s WHERE user_id='af210000-0000-4000-a000-000000000010')
 IS DISTINCT FROM(SELECT saved FROM order_staff_baseline) THEN RAISE EXCEPTION 'Legacy staff permissions were changed';END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_orders_frames) OR EXISTS(SELECT 1 FROM private.authorization_order_causes) THEN
  RAISE EXCEPTION 'Order authority context leaked after a native callback';END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_actions WHERE action_id LIKE 'can_view_orders.%' AND binding_ready) THEN
  RAISE EXCEPTION 'Incomplete order reader was marked ready';END IF;
END $unchanged$;
ROLLBACK;
