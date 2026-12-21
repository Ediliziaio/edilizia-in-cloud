-- Solo nel clone CE22. Due prodotti, un'unica riga a corpo.
\set ON_ERROR_STOP on
begin;
set local statement_timeout='60s';
do $test$
declare
  a uuid := 'd2000000-0000-4000-a000-000000000002';
  o uuid := gen_random_uuid();
  u uuid; i uuid; s uuid; p uuid; x uuid; y uuid; r uuid;
  actual numeric;
begin
  if current_database() !~ '^ce22_[0-9a-f]{10}$'
    or not exists(select from companies where id=a and email='ce22@example.invalid')
  then raise exception 'Richiesto clone isolato CE22'; end if;
  select id into strict u from auth.users where email='ce22-admin@example.invalid';
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  insert into orders(id,company_id,description,total_amount,vat_rate) values(o,a,'Prova resi',250,10);
  insert into suppliers(company_id,name,tipo) values(a,'Test resi','materiali') returning id into s;
  insert into order_items(order_id,name,quantity,purchase_price) values(o,'Materiali a corpo',1,200) returning id into i;
  insert into purchase_orders(company_id,order_id,supplier_id,oda_number,status,subtotal)
    values(a,o,s,'TEST-RESI-54','ricevuto',200) returning id into p;
  insert into purchase_order_items(company_id,purchase_order_id,description,order_item_id,quantity,unit_price)
    values(a,p,'A corpo',i,1,200);
  insert into warehouse_stock(company_id,name) values(a,'Prodotto X') returning id into x;
  insert into warehouse_stock(company_id,name) values(a,'Prodotto Y') returning id into y;
  insert into warehouse_movements(company_id,order_id,order_item_id,stock_item_id,movement_type,quantity,unit_cost,lot_number,performed_by,rientro_commessa)
    values (a,o,i,x,'scarico',10,10,'A',u,false),(a,o,i,y,'scarico',100,1,'B',u,false);
  insert into warehouse_movements(company_id,order_id,order_item_id,stock_item_id,movement_type,quantity,unit_cost,lot_number,performed_by,rientro_commessa)
    values (a,o,i,x,'carico',2,10,'A',u,true) returning id into r;
  select costo_acquisti into strict actual from private.office_order_economics_base where id=o;
  if actual is distinct from 180 then raise exception 'Costo con reso %',actual; end if;
  select costo_acquisti into strict actual from public.v_ordine_marginalita where id=o;
  if actual is distinct from 180 then raise exception 'Lettore pubblico %',actual; end if;
  update warehouse_movements set lot_number='altro' where id=r;
  select round(costo_acquisti,2) into strict actual from private.office_order_economics_base where id=o;
  if actual is distinct from 196.36 then raise exception 'Lotto non verificato %',actual; end if;
  update warehouse_movements set lot_number='A', costo_provvisorio=true where id=r;
  select round(costo_acquisti,2) into strict actual from private.office_order_economics_base where id=o;
  if actual is distinct from 196.36 then raise exception 'Prezzo provvisorio %',actual; end if;
  raise notice 'CE resi OK';
end
$test$;
rollback;
