-- Verifica transazionale sullo schema completo nel contenitore senza rete.
begin;
set local session_replication_role=replica;
insert into companies(id,name,email,status,payment_method) values('d2000000-0000-4000-a000-000000000002','Collaudo logistica','logistica@example.test','active','comped');
insert into auth.users(id) values ('80000000-0000-4000-a000-000000000001');
insert into profiles(id,company_id,first_name,last_name,email) values ('80000000-0000-4000-a000-000000000001','d2000000-0000-4000-a000-000000000002','Test','Logistica','logistica@example.test');
insert into user_roles(user_id,role) values ('80000000-0000-4000-a000-000000000001','company_admin');
insert into warehouses(company_id,name,is_default,is_active) values('d2000000-0000-4000-a000-000000000002','Magazzino QA',true,true);
set local session_replication_role=origin;
SET LOCAL request.jwt.claim.sub='80000000-0000-4000-a000-000000000001';
SET LOCAL request.jwt.claims='{"sub":"80000000-0000-4000-a000-000000000001","role":"authenticated"}';
SET LOCAL request.headers='{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}';
CREATE TEMP TABLE qa_ids AS SELECT gen_random_uuid() supplier_id,gen_random_uuid() order_id,gen_random_uuid() stock_id,
gen_random_uuid() order_item_id,gen_random_uuid() po_id,gen_random_uuid() poi_id,gen_random_uuid() invoice_id,
gen_random_uuid() ddt_id,gen_random_uuid() ddt_riga_id,gen_random_uuid() receive_key,gen_random_uuid() invoice_key,
gen_random_uuid() ddt_key,w.id warehouse_id FROM public.warehouses w
WHERE w.company_id='d2000000-0000-4000-a000-000000000002' ORDER BY w.is_default DESC,w.id LIMIT 1;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM qa_ids) THEN RAISE EXCEPTION 'Magazzino sintetico assente'; END IF; END $$;
INSERT INTO public.suppliers(id,company_id,name) SELECT supplier_id,'d2000000-0000-4000-a000-000000000002','Fornitore QA' FROM qa_ids;
INSERT INTO public.orders(id,company_id,description,order_code) SELECT order_id,'d2000000-0000-4000-a000-000000000002','Collaudo QA','QA-'||order_id FROM qa_ids;
INSERT INTO public.warehouse_stock(id,company_id,warehouse_id,name,quantity,unit_cost,unita_misura,tracking_mode) SELECT stock_id,'d2000000-0000-4000-a000-000000000002',warehouse_id,'Articolo QA',0,10,'pz','serialized' FROM qa_ids;
INSERT INTO public.order_items(id,order_id,name,quantity,stock_item_id,unita_misura,purchase_price) SELECT order_item_id,order_id,'Posizione QA',2,stock_id,'pz',10 FROM qa_ids;
INSERT INTO public.purchase_orders(id,company_id,supplier_id,oda_number,status,order_id,delivery_warehouse_id) SELECT po_id,'d2000000-0000-4000-a000-000000000002',supplier_id,'QA-'||po_id,'confermato',order_id,warehouse_id FROM qa_ids;
INSERT INTO public.purchase_order_items(id,company_id,purchase_order_id,order_item_id,stock_item_id,description,quantity,unit_of_measure,unit_price) SELECT poi_id,'d2000000-0000-4000-a000-000000000002',po_id,order_item_id,stock_id,'Posizione QA',2,'pz',10 FROM qa_ids;
INSERT INTO public.fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) SELECT invoice_id,'d2000000-0000-4000-a000-000000000002','Fornitore QA','QA-'||invoice_id,CURRENT_DATE,supplier_id,'[{"numero_linea":1,"quantita":2,"unita_misura":"pz","imponibile":40}]'::jsonb FROM qa_ids;
INSERT INTO public.fatture_ricevute(company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,tipo_documento,righe)
SELECT 'd2000000-0000-4000-a000-000000000002','Fornitore QA','NC-QA',CURRENT_DATE,supplier_id,'TD04','[{"numero_linea":3,"quantita":1,"unita_misura":"pz","imponibile":20}]'::jsonb FROM qa_ids;
GRANT SELECT ON qa_ids TO authenticated;
SET LOCAL ROLE authenticated;
savepoint prima;
-- Le colonne lette via PostgREST devono essere accessibili nella sessione personale.
select id,numero_fattura,cedente_ragione_sociale,data_fattura,stato,fornitore_id,righe from fatture_ricevute limit 0;
select id,stock_item_id,quantity,quantity_received,warehouse_id,unit_of_measure,ripartito,destinazioni_previste,misura_tipo,updated_at from purchase_order_items limit 0;
select id,quantita,unita_misura,tipo,consegna_origine_id,destinazione,warehouse_id,order_id,stock_item_id,purchase_order_item_id from ddt_consegne limit 0;
select id,name,quantity,unita_misura,tracking_mode,requires_warranty from warehouse_stock limit 0;
select id,stock_item_id,serial_number,status,warehouse_id,warranty_expires_at from stock_units limit 0;
do $$
declare x record; payload jsonb; esito jsonb; pagina jsonb; rid uuid; quota uuid; nota uuid; rettifica uuid:=gen_random_uuid(); rientro uuid:=gen_random_uuid();
begin
 select * into x from qa_ids;
 perform public.programmazione_calendario('d2000000-0000-4000-a000-000000000002',current_date,current_date,true);
 payload:=jsonb_build_array(jsonb_build_object('stock_item_id',x.stock_id,'oda_item_id',x.poi_id,'quantity',2,'expected_received',0,'serial_numbers','["QA1","QA2"]'::jsonb));
 for n in 1..2 loop
  esito:=public.warehouse_receive_oda_autonoma(x.po_id,x.warehouse_id,payload,current_date,x.receive_key,null);
  if esito->>'created_units' is distinct from '2' or esito->>'shipped_items' is distinct from '1' then raise exception 'Carico errato %',esito; end if;
 end loop;
 if (select count(*) from stock_units where stock_item_id=x.stock_id)<>2 then raise exception 'Matricole duplicate o non visibili'; end if;
 perform public.fattura_ddt_riepilogo(x.invoice_id);
 pagina:=public.fattura_ricezioni_autonome_candidati(x.invoice_id,'1',null);
 rid:=(pagina#>>'{candidati,0,ricezione_id}')::uuid;
 if rid is null or pagina#>>'{candidati,0,unita_da_verificare}' is distinct from 'false' or pagina#>>'{candidati,0,compatibile}' is distinct from 'true'
 or pagina#>>'{candidati,0,puo_collegare}' is distinct from 'true' then raise exception 'Candidato errato %',pagina; end if;
 for n in 1..2 loop
  esito:=public.fattura_collega_ricezione_autonoma(x.invoice_id,'1',rid,1,x.invoice_key,true);
  if esito->>'collegamento_id' is null then raise exception 'Collegamento assente'; end if;
 end loop;
 pagina:=public.fattura_ricezioni_autonome_candidati(x.invoice_id,'1',null);
 if (pagina#>>'{riga,residuo}')::numeric is distinct from 1 or (pagina#>>'{candidati,0,residuo_ricezione}')::numeric is distinct from 1 then raise exception 'Residui errati %',pagina; end if;
 quota:=(pagina#>>'{candidati,0,quote,0,quota_id}')::uuid;
 pagina:=public.fattura_ricezione_note_candidati(quota,null,null);
 nota:=(pagina#>>'{candidati,0,nota_id}')::uuid;
 if nota is null or pagina->>'unita_da_verificare' is distinct from 'false' then raise exception 'Nota non disponibile %',pagina; end if;
 for n in 1..2 loop
  esito:=public.fattura_rettifica_ricezione_autonoma(quota,1,'Nota di prova',nota,'3',rettifica,true);
  if esito->>'rettifica_id' is null then raise exception 'Rettifica non registrata'; end if;
 end loop;
 pagina:=public.fattura_ricezioni_autonome_candidati(x.invoice_id,'1',null);
 if (pagina#>>'{candidati,0,quote,0,residuo}')::numeric is distinct from 0 then raise exception 'Quota residua incoerente'; end if;
 perform public.warehouse_register_uscita_v2(x.warehouse_id,jsonb_build_object('tipo','cantiere','order_id',x.order_id),
 jsonb_build_array(jsonb_build_object('stock_item_id',x.stock_id,'order_item_id',x.order_item_id,'quantity',1,'serial_numbers','["QA1"]'::jsonb)),gen_random_uuid(),null,null);
 pagina:=public.warehouse_return_candidates_v2(x.order_id);
 if pagina#>>'{0,serials,0,serial_number}' is distinct from 'QA1' or pagina#>>'{0,blocked}' is not null then raise exception 'Rientro non disponibile %',pagina; end if;
 for n in 1..2 loop
  esito:=public.warehouse_return_material_v2(x.order_id,x.stock_id,x.order_item_id,1,'["QA1"]'::jsonb,rientro,0);
  if (esito->>'avanzano')::numeric is distinct from 0 then raise exception 'Rientro errato %',esito; end if;
 end loop;
 if (select quantity from warehouse_stock where id=x.stock_id) is distinct from 2 or (select count(*) from stock_units where stock_item_id=x.stock_id and status='available')<>2 then raise exception 'Giacenza incoerente'; end if;
end $$;
reset role;
INSERT INTO public.ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,numero_ddt,supplier_id) SELECT ddt_id,'d2000000-0000-4000-a000-000000000002',po_id,warehouse_id,'DDT-QA',supplier_id FROM qa_ids;
INSERT INTO public.ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) SELECT ddt_riga_id,'d2000000-0000-4000-a000-000000000002',ddt_id,'Posizione QA','pz',2,poi_id FROM qa_ids;
set local role authenticated;
do $$
declare x record; pagina jsonb; c jsonb; esito jsonb;
begin
 select * into x from qa_ids;
 pagina:=public.ricezione_autonoma_candidati_ddt(x.po_id,null,null);
 c:=pagina#>'{candidati,0}';
 if c->>'compatibile' is distinct from 'true' or c->>'unita_da_verificare' is distinct from 'false' or c->>'esclusa' is distinct from 'false' then raise exception 'Bolla non abbinabile %',pagina; end if;
 for n in 1..2 loop
  esito:=public.ricezione_autonoma_collega_ddt(x.ddt_id,x.ddt_riga_id,(c->>'ricezione_id')::uuid,2,2,2,x.ddt_key);
  if esito->>'collegamento_id' is null then raise exception 'Associazione assente'; end if;
 end loop;
 if (select quantity from warehouse_stock where id=x.stock_id) is distinct from 2 or (select quantita from public.ddt_ricezioni_documentali_riepilogo(x.ddt_id) where riga_id=x.ddt_riga_id) is distinct from 2 then raise exception 'Doppio carico o documento assente'; end if;
end $$;
rollback to prima;
reset role;
update warehouse_stock set tracking_mode='fungible' where id=(select stock_id from qa_ids);
INSERT INTO public.ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,numero_ddt,supplier_id) SELECT ddt_id,'d2000000-0000-4000-a000-000000000002',po_id,warehouse_id,'DDT-QA',supplier_id FROM qa_ids;
INSERT INTO public.ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) SELECT ddt_riga_id,'d2000000-0000-4000-a000-000000000002',ddt_id,'Posizione QA','pz',2,poi_id FROM qa_ids;
set local role authenticated;
do $$
declare x record; riga jsonb; origine uuid; chiave uuid:=gen_random_uuid();
begin
 select * into x from qa_ids;
 perform public.ddt_ricezioni_documentali_riepilogo(x.ddt_id);
 riga:=jsonb_build_object('riga_id',x.ddt_riga_id,'quantita',2,'tipo','ingresso','residuo_atteso',2,'warehouse_id',x.warehouse_id,'stock_item_id',x.stock_id,'order_id',x.order_id,'destinazione','magazzino','crea_articolo',false,'accetta_eccedenza',false,'conferma_unita',false);
 perform public.ddt_conferma_consegna(x.ddt_key,x.ddt_id,jsonb_build_array(riga));
 select id into strict origine from ddt_consegne where riga_id=x.ddt_riga_id and tipo='ingresso';
 riga:=riga||jsonb_build_object('tipo','reso','quantita',1,'residuo_atteso',0,'consegna_origine_id',origine);
 for n in 1..2 loop
  perform public.ddt_conferma_consegna(chiave,x.ddt_id,jsonb_build_array(riga));
 end loop;
 if (select quantity from warehouse_stock where id=x.stock_id) is distinct from 1 or (select quantity_received from purchase_order_items where id=x.poi_id) is distinct from 1 then raise exception 'Reso errato'; end if;
end $$;
rollback;
