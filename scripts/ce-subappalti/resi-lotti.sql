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
  c record;
  lettore numeric;
  incerti bigint;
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
  -- Regola del prezzo certo (20291231110400). Stessi casi del test resoAcquisto.
  -- m: articolo, lotto, uscito, reso, prezzo, prezzo del reso, provvisorio.
  for c in select * from (values
    ('consumo parziale: 10 X e 90 Y su 200',200::numeric,1::numeric,'[["x","A",10,2,10,10,false],["y","B",90,0,1,1,false]]'::jsonb,180::numeric,0),
    ('un lotto non reso e provvisorio non toglie certezza',200,1,'[["x","A",10,2,10,10,false],["y","B",90,0,1,1,true]]',180,0),
    ('sconto di testata 10%: 2 X valgono 18',180,1,'[["x","A",10,2,10,10,false],["y","B",100,0,1,1,false]]',162,0),
    ('sconto di testata, reso completo: mai sotto zero',180,1,'[["x","A",10,10,10,10,false],["y","B",100,100,1,1,false]]',0,0),
    ('un articolo solo, riga a corpo, lotto certo',200,1,'[["x","A",10,2,10,10,false]]',180,0),
    ('un articolo solo, prezzo incerto: proporzione, senza segnale',200,1,'[["x","A",10,2,10,11,false]]',160,0),
    ('articoli diversi, prezzo del reso diverso: storico e da verificare',200,1,'[["x","A",10,2,10,11,false],["y","B",90,0,1,1,false]]',196,1),
    ('articoli diversi, reso oltre l uscito: storico e da verificare',200,1,'[["x","A",10,11,10,10,false],["y","B",90,0,1,1,false]]',178,1)
  ) t(nome,valore,coperta,m,atteso,verificare) loop
    delete from warehouse_movements where order_id=o;
    update purchase_order_items set unit_price=c.valore where purchase_order_id=p;
    insert into warehouse_movements(company_id,order_id,order_item_id,stock_item_id,movement_type,quantity,unit_cost,lot_number,performed_by,rientro_commessa,costo_provvisorio)
      select a,o,i,case when v->>0='x' then x else y end,'scarico',(v->>2)::numeric,(v->>4)::numeric,v->>1,u,false,(v->>6)::boolean
      from jsonb_array_elements(c.m) v;
    insert into warehouse_movements(company_id,order_id,order_item_id,stock_item_id,movement_type,quantity,unit_cost,lot_number,performed_by,rientro_commessa)
      select a,o,i,case when v->>0='x' then x else y end,'carico',(v->>3)::numeric,(v->>5)::numeric,v->>1,u,true
      from jsonb_array_elements(c.m) v where (v->>3)::numeric>0;
    select costo_acquisti,movimenti_magazzino_senza_costo into strict actual,incerti from private.office_order_economics_base where id=o;
    if actual is distinct from c.atteso or incerti is distinct from c.verificare then
      raise exception '%: costo % (atteso %), da verificare % (atteso %)',c.nome,actual,c.atteso,incerti,c.verificare; end if;
    select costo_acquisti into strict lettore from public.v_ordine_marginalita where id=o;
    if lettore is distinct from actual then raise exception '%: vista %',c.nome,lettore; end if;
    perform public.ordine_margine_valuta(o,null);
    select margine into strict lettore from public.ordine_margine_stato where order_id=o;
    if lettore is distinct from 250-actual then raise exception '%: funzione %',c.nome,lettore; end if;
  end loop;
  -- Un solo arrotondamento: le voci mostrate sommano esattamente al consuntivo.
  insert into order_errors(order_id,company_id,description,amount,created_by) values(o,a,'Terzi di centesimo',10.3333,u);
  if exists(select from private.office_order_economics_base b where b.consuntivo<>round(b.consuntivo,2) or b.margine<>round(b.margine,2)
      or b.consuntivo<>b.costo_acquisti+b.costo_materiali_magazzino+b.costo_errori+b.costo_manodopera+b.costo_provvigioni+b.costo_diretto+b.costo_rimborsi_km
      or b.margine<>b.preventivo_totale-b.consuntivo)
    or (select costo_errori from public.v_ordine_marginalita where id=o) is distinct from 10.33 then
    raise exception 'Arrotondamento non coerente';
  end if;
  raise notice 'CE resi OK';
end
$test$;
rollback;
