-- ONLY canonical disposable full-history reconstruction, never a customer DB.
-- Invented identity/domain seed follows commercial-financial-activation.sql.
-- Replica mode is confined to that seed. No helper replacements, new grants,
-- policy changes or trigger exclusions are used for any command under test.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method) VALUES
 ('ad110000-0000-4000-a000-000000000001','ODA contract laboratory','oda-contract@example.test','active','comped'),
 ('ad110000-0000-4000-a000-000000000002','Foreign ODA laboratory','foreign-oda-contract@example.test','active','comped');
INSERT INTO auth.users(id) VALUES
 ('ad110000-0000-4000-a000-000000000010'),('ad110000-0000-4000-a000-000000000011');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email) VALUES
 ('ad110000-0000-4000-a000-000000000010','ad110000-0000-4000-a000-000000000001','Synthetic','Purchasing','oda-admin@example.test'),
 ('ad110000-0000-4000-a000-000000000011','ad110000-0000-4000-a000-000000000002','Foreign','Purchasing','oda-foreign@example.test');
INSERT INTO public.user_roles(user_id,role) VALUES
 ('ad110000-0000-4000-a000-000000000010','company_admin'),
 ('ad110000-0000-4000-a000-000000000011','company_admin');
INSERT INTO private.commercial_access_serialization(company_id) VALUES
 ('ad110000-0000-4000-a000-000000000001'),('ad110000-0000-4000-a000-000000000002');
INSERT INTO public.orders(id,company_id,description,total_amount,order_type,valorizzazione,created_by) VALUES
 ('ad110000-0000-4000-a000-000000000020','ad110000-0000-4000-a000-000000000001','Synthetic ODA contract',2000,'appaltatore_lavoro','a_misura','ad110000-0000-4000-a000-000000000010'),
 ('ad110000-0000-4000-a000-000000000021','ad110000-0000-4000-a000-000000000002','Foreign ODA contract',9000,'appaltatore_lavoro','a_misura','ad110000-0000-4000-a000-000000000011');
INSERT INTO public.suppliers(id,company_id,name) VALUES
 ('ad110000-0000-4000-a000-000000000030','ad110000-0000-4000-a000-000000000001','Synthetic ODA supplier'),
 ('ad110000-0000-4000-a000-000000000031','ad110000-0000-4000-a000-000000000002','Foreign ODA supplier');
INSERT INTO public.warehouses(id,company_id,name,is_active) VALUES
 ('ad110000-0000-4000-a000-000000000040','ad110000-0000-4000-a000-000000000001','Synthetic ODA warehouse',true),
 ('ad110000-0000-4000-a000-000000000041','ad110000-0000-4000-a000-000000000002','Foreign ODA warehouse',true);
INSERT INTO public.warehouse_stock(id,company_id,warehouse_id,name,quantity,unit_cost,unita_misura,tracking_mode) VALUES
 ('ad110000-0000-4000-a000-000000000050','ad110000-0000-4000-a000-000000000001','ad110000-0000-4000-a000-000000000040','Synthetic ODA stock',0,100,'pz','fungible'),
 ('ad110000-0000-4000-a000-000000000051','ad110000-0000-4000-a000-000000000002','ad110000-0000-4000-a000-000000000041','Foreign ODA stock',0,999,'pz','fungible');
INSERT INTO public.order_items(id,order_id,name,quantity,purchase_price,origine_materiale,unita_misura,natura_riga) VALUES
 ('ad110000-0000-4000-a000-000000000060','ad110000-0000-4000-a000-000000000020','Synthetic ODA material',2,100,'manuale','pz','materiale');
SET LOCAL session_replication_role=origin;

SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ad110000-0000-4000-a000-000000000010"}';
SET LOCAL request.jwt.claim.sub='ad110000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.method='POST';
SET LOCAL request.path='/rpc/crea_oda_documento_atomica';
SET LOCAL ROLE authenticated;
DO $contracts$
DECLARE
 c constant uuid:='ad110000-0000-4000-a000-000000000001';
 commessa constant uuid:='ad110000-0000-4000-a000-000000000020';
 fornitore constant uuid:='ad110000-0000-4000-a000-000000000030';
 deposito constant uuid:='ad110000-0000-4000-a000-000000000040';
 articolo constant uuid:='ad110000-0000-4000-a000-000000000060';
 stock constant uuid:='ad110000-0000-4000-a000-000000000050';
 richiesta constant uuid:='ad110000-0000-4000-a000-000000000070';
 ricezione constant uuid:='ad110000-0000-4000-a000-000000000071';
 testata jsonb:='{"origine":"documento","payment_terms":"Bonifico30","notes":"Synthetic contract"}';
 righe jsonb;
 risultato jsonb; replay jsonb; po uuid; item uuid; snapshot public.purchase_orders;
 scans jsonb; ricevuta jsonb; prima integer; prezzo numeric;
BEGIN
 IF current_user<>'authenticated' OR auth.uid() IS DISTINCT FROM 'ad110000-0000-4000-a000-000000000010'::uuid
   OR current_setting('session_replication_role')<>'origin' THEN RAISE EXCEPTION 'EIC_MASTER_ODA_INVALID_EXECUTION_CONTEXT';END IF;
 righe:=jsonb_build_array(jsonb_build_object('order_item_id',articolo,'description','Synthetic ODA material',
   'quantity',2,'unit_of_measure','pz','unit_price',100,'vat_rate',22,'discount_percent',0,
   'discount_fixed',10,'price_pending',false,'sku','ODA-CI-1'));
 risultato:=public.crea_oda_documento_atomica(c,commessa,fornitore,richiesta,testata,righe,null);
 po:=(risultato->>'poId')::uuid;
 IF po IS NULL OR coalesce((risultato->>'riutilizzata')::boolean,true) THEN RAISE EXCEPTION 'EIC_MASTER_ODA_CREATE_RESULT';END IF;
 PERFORM set_config('eic.fixture.master_oda',po::text,true);
 SELECT * INTO STRICT snapshot FROM public.purchase_orders WHERE id=po;
 IF snapshot.company_id<>c OR snapshot.order_id<>commessa OR snapshot.creation_request_id<>richiesta
   OR snapshot.creation_fingerprint IS NULL OR snapshot.subtotal<>190 THEN
   RAISE EXCEPTION 'EIC_MASTER_ODA_CREATE_SEAL_TOTAL';END IF;
 SELECT id INTO STRICT item FROM public.purchase_order_items WHERE purchase_order_id=po;
 replay:=public.crea_oda_documento_atomica(c,commessa,fornitore,richiesta,testata,righe,null);
 IF replay->>'poId'<>po::text OR (replay->>'riutilizzata')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'EIC_MASTER_ODA_REPLAY';END IF;
 IF (SELECT count(*) FROM public.purchase_orders WHERE company_id=c AND creation_request_id=richiesta)<>1
   OR (SELECT count(*) FROM public.purchase_order_items WHERE purchase_order_id=po)<>1 THEN
   RAISE EXCEPTION 'EIC_MASTER_ODA_DUPLICATE';END IF;
 BEGIN
   PERFORM public.crea_oda_documento_atomica(c,commessa,fornitore,richiesta,testata||'{"notes":"Changed request"}',righe,null);
   RAISE EXCEPTION 'EIC_MASTER_ODA_REQUEST_REBOUND';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;END;
 -- Raw metadata cannot impersonate the verified creation command.
 BEGIN
   INSERT INTO public.purchase_orders(company_id,order_id,supplier_id,created_by,status,oda_number,origine,creation_request_id)
   VALUES(c,commessa,fornitore,auth.uid(),'bozza','','documento','ad110000-0000-4000-a000-000000000079');
   RAISE EXCEPTION 'EIC_MASTER_ODA_RAW_IDENTITY_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 -- Final discount is the real INVOKER RPC; all normal commercial/economic
 -- callbacks execute, including the cost projection onto the linked material.
 PERFORM set_config('request.path','/rpc/oda_sconto_finale_salva',true);
 PERFORM public.oda_sconto_finale_salva(po,'amount',20,snapshot.updated_at);
 SELECT * INTO STRICT snapshot FROM public.purchase_orders WHERE id=po;
 IF snapshot.subtotal<>170 OR snapshot.vat_total<>37.40 OR snapshot.total<>207.40 THEN
   RAISE EXCEPTION 'EIC_MASTER_ODA_DISCOUNT_TOTAL %/%/%',snapshot.subtotal,snapshot.vat_total,snapshot.total;END IF;
 SELECT purchase_price INTO STRICT prezzo FROM public.order_items WHERE id=articolo;
 IF prezzo<>85 THEN RAISE EXCEPTION 'EIC_MASTER_ODA_LINKED_MATERIAL_COST %',prezzo;END IF;
 -- Attach the stock through the ordinary authorized writer, not a seed update.
 UPDATE public.purchase_order_items SET stock_item_id=stock WHERE id=item;
 UPDATE public.purchase_orders SET status='confermato',delivery_warehouse_id=deposito WHERE id=po;
 scans:=jsonb_build_array(jsonb_build_object('stock_item_id',stock,'oda_item_id',item,'quantity',1,'serial_numbers',jsonb_build_array()));
 PERFORM set_config('request.path','/rpc/warehouse_receive_oda_v3',true);
 ricevuta:=public.warehouse_receive_oda_v3(po,deposito,scans,'SYNTHETIC-DDT-1',null,ricezione);
 IF coalesce((ricevuta->>'shipped_items')::integer,0)<>1 THEN RAISE EXCEPTION 'EIC_MASTER_ODA_RECEIPT_RESULT %',ricevuta;END IF;
 IF (SELECT quantity_received FROM public.purchase_order_items WHERE id=item)<>1 THEN RAISE EXCEPTION 'EIC_MASTER_ODA_RECEIPT_QUANTITY';END IF;
 IF (SELECT quantity FROM public.warehouse_stock WHERE id=stock)<>1 THEN RAISE EXCEPTION 'EIC_MASTER_ODA_STOCK_QUANTITY';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.warehouse_movements WHERE company_id=c AND stock_item_id=stock AND movement_type='carico' AND quantity=1 AND unit_cost=85) THEN
   RAISE EXCEPTION 'EIC_MASTER_ODA_RECEIPT_NET_COST';END IF;
 SELECT count(*) INTO prima FROM public.warehouse_movements WHERE company_id=c AND stock_item_id=stock;
 replay:=public.warehouse_receive_oda_v3(po,deposito,scans,'SYNTHETIC-DDT-1',null,ricezione);
 IF replay IS DISTINCT FROM ricevuta OR (SELECT count(*) FROM public.warehouse_movements WHERE company_id=c AND stock_item_id=stock)<>prima THEN
   RAISE EXCEPTION 'EIC_MASTER_ODA_RECEIPT_DUPLICATE';END IF;
 -- Redistribution must not rewrite the cost of the already received unit.
 BEGIN
   INSERT INTO public.purchase_order_items(company_id,purchase_order_id,description,quantity,unit_price,vat_rate)
   VALUES(c,po,'Would redistribute received cost',1,100,22);
   RAISE EXCEPTION 'EIC_MASTER_ODA_RECEIVED_COST_REWRITTEN';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 IF (SELECT line_total FROM public.purchase_order_items WHERE id=item)<>170 THEN RAISE EXCEPTION 'EIC_MASTER_ODA_RECEIVED_COST_CHANGED';END IF;
 -- Tenant manipulation must fail before creating an order or receiving stock.
 BEGIN
   PERFORM public.crea_oda_documento_atomica('ad110000-0000-4000-a000-000000000002',
     'ad110000-0000-4000-a000-000000000021','ad110000-0000-4000-a000-000000000031',
     'ad110000-0000-4000-a000-000000000072',testata,righe,null);
   RAISE EXCEPTION 'EIC_MASTER_ODA_FOREIGN_CREATE_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
   PERFORM public.warehouse_receive_oda_v3(po,'ad110000-0000-4000-a000-000000000041',
     jsonb_build_array(jsonb_build_object('stock_item_id','ad110000-0000-4000-a000-000000000051','oda_item_id',item,'quantity',1)),
     'FOREIGN',null,'ad110000-0000-4000-a000-000000000073');
   RAISE EXCEPTION 'EIC_MASTER_ODA_FOREIGN_WAREHOUSE_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 RAISE NOTICE 'EIC_MASTER_ODA_COMMANDS_PASS';
END $contracts$;
RESET ROLE;
-- Owner inspection is strictly AFTER the authenticated commands, not a way to
-- bypass their guards. Foreign rows and all failed atomic calls remain intact.
DO $postconditions$
BEGIN
 IF EXISTS(SELECT 1 FROM public.purchase_orders WHERE company_id='ad110000-0000-4000-a000-000000000002')
   OR EXISTS(SELECT 1 FROM public.warehouse_movements WHERE company_id='ad110000-0000-4000-a000-000000000002')
   OR (SELECT quantity FROM public.warehouse_stock WHERE id='ad110000-0000-4000-a000-000000000051')<>0 THEN
   RAISE EXCEPTION 'EIC_MASTER_ODA_FOREIGN_SIDE_EFFECT';END IF;
 IF (SELECT count(*) FROM public.purchase_order_items WHERE purchase_order_id=current_setting('eic.fixture.master_oda')::uuid)<>1 THEN
   RAISE EXCEPTION 'EIC_MASTER_ODA_PARTIAL_FAILED_INSERT';END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
 RAISE NOTICE 'EIC_MASTER_ODA_FULL_HISTORY_PASS';
END $postconditions$;
ROLLBACK;
