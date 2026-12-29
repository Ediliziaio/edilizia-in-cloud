-- Solo sul ramo di prova. Dati sintetici, nessuna persistenza.
begin;
set local statement_timeout='30s';
do $test$
declare
 az uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); g uuid:=gen_random_uuid();
 w uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
 r uuid:=gen_random_uuid(); inv uuid:=gen_random_uuid(); bol uuid; rig uuid; dip uuid:=gen_random_uuid();
 ced uuid:=gen_random_uuid(); sc uuid; res jsonb; car jsonb; richiesta uuid; totale numeric; po uuid:=gen_random_uuid();
begin
 insert into companies(id,name,email) values(az,'Collaudo codici','qa-'||az||'@example.invalid');
 insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role,created_at,updated_at)
 values(u,'qa-'||u||'@example.invalid','{}','{}','authenticated','authenticated',now(),now());
 insert into profiles(id,company_id,first_name,last_name,email) values(u,az,'QA','Test','qa-'||u||'@example.invalid')
 on conflict(id) do update set company_id=az;
 insert into user_roles(user_id,role) values(u,'company_admin') on conflict do nothing;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into suppliers(id,company_id,name) values(f,az,'Fornitore A'),(g,az,'Fornitore B');
 insert into warehouses(id,company_id,name) values(w,az,'Deposito QA');
 insert into warehouse_stock(id,company_id,warehouse_id,name,internal_code,quantity,unit_cost,unita_misura,supplier_id)
 values(a,az,w,'Legante','INT',0,10,'pz',f),(b,az,w,'Legante','B-02',0,10,'pz',g);
 insert into ddt_ricezione(id,company_id,numero_ddt,warehouse_id,supplier_id,destinazione,data_ricezione)
 values(d,az,'DDT-QA',w,g,'magazzino',current_date);
 insert into ddt_righe(id,company_id,ddt_ricezione_id,posizione,descrizione,codice_articolo,quantita,unita_misura,prezzo_unitario,importo)
 values(r,az,d,1,'Malta chiara',' b-02 ',2,'pz',10,20);
 insert into purchase_orders(id,company_id,supplier_id,oda_number,status,delivery_warehouse_id) values(po,az,g,'QA-ODA-1','confermato',w);
 insert into purchase_order_items(company_id,purchase_order_id,description,quantity,unit_of_measure,stock_item_id) values(az,po,'Legante',2,'pz',a);
 update ddt_righe set purchase_order_item_id=(select id from purchase_order_items where purchase_order_id=po) where id=r;
 insert into ddt_ordini_acquisto(company_id,ddt_id,purchase_order_id) values(az,d,po);
 insert into fatture_ricevute(id,company_id,fornitore_id,cedente_ragione_sociale,numero_fattura,data_fattura,tipo_documento,righe)
 values(inv,az,f,'Fornitore A','F-QA',current_date,'TD01','[{"descrizione":"Miscela bianca","codice_articolo":"A-01","quantita":3,"unita_misura":"pz","imponibile":30,"aliquota_iva":22}]');
 set local role authenticated;
 update companies set onboarding_vertical_completed=true where id=az;
 perform * from ddt_ordini_collegati where ddt_id=d;
 perform * from goods_receipts where company_id=az;
 insert into warehouse_supplier_codes(company_id,supplier_id,stock_id,code) values(az,f,a,'A-01'),(az,g,b,'B-02');
 begin
   insert into warehouse_supplier_codes(company_id,supplier_id,stock_id,code) values(az,f,b,'a-01');
   raise exception 'Codice duplicato accettato';
 exception when unique_violation then null; end;
 insert into warehouse_supplier_codes(company_id,supplier_id,stock_id,code) values(az,f,a,'B-02');
 assert (select count(*)=1 and bool_and(stock_id=b) from ddt_codici_fornitore where id=r),'Fornitore errato';
 perform magazzino_unisci_articoli(a,array[b]);
 assert exists(select from ddt_codici_fornitore where id=r and stock_id=a),'DDT senza riconoscimento';
 res:=fattura_crea_bolle(inv);
 bol:=(res->'creati'->0->>'id')::uuid;
 assert bol is not null, res::text;
 select id into strict rig from ddt_codici_fornitore where ddt_ricezione_id=bol and stock_id=a and supplier_id=f;
 for car in select * from (values (jsonb_build_object('id',r,'d',d,'q',2)),(jsonb_build_object('id',rig,'d',bol,'q',3))) x(v) loop
   richiesta:=gen_random_uuid();
   for giro in 1..2 loop
   res:=ddt_conferma_consegna(richiesta,(car->>'d')::uuid,jsonb_build_array(jsonb_build_object(
     'riga_id',car->>'id','quantita',car->'q','residuo_atteso',car->'q','destinazione','magazzino',
     'warehouse_id',w,'tipo','ingresso','crea_articolo',false,'stock_item_id',(select stock_id from ddt_codici_fornitore where id=(car->>'id')::uuid),'conferma_unita',false,'accetta_eccedenza',false)));
   end loop;
 end loop;
 select quantity into strict totale from warehouse_stock where id=a;
 assert (select count(*) from ddt_consegne where company_id=az and stock_item_id=a)=2,'Doppia consegna';
 reset role;
 assert exists(select from purchase_order_items where purchase_order_id=po and quantity_received=2),'Quantità ordine';
 assert totale=5,'Giacenza inattesa';
 set local role authenticated;
 assert (select count(*) from warehouse_stock where company_id=az)=1,'Doppione';
 reset role;
 insert into employees(id,company_id,first_name,last_name) values(dip,az,'Luigi','Test');
 insert into hr_profili(id,company_id,employee_id,nome,cognome,matricola,attivo) values(ced,az,dip,'Luigi','Test','QA01',true);
 set local role authenticated;
 res:=paghe_salva_caricamento(jsonb_build_object('company_id',az,'nomi_file',jsonb_build_array('prova.pdf'),
   'anno',2026,'mese',11,'pagine',1,'pubblica',true,'documenti',jsonb_build_array(jsonb_build_object(
   'tipo','cedolino','per_dipendente',true,'hr_profilo_id',ced,'anno',2026,'mese',11,'titolo','Cedolino QA',
   'file_path',az::text||'/2026-11/'||gen_random_uuid()::text||'.pdf','pagine',1,'nome_letto','Luigi Test',
   'cedolino',jsonb_build_object('lordo',1800,'netto',1300,'contributi_dipendente',200,'ritenute_irpef',300,'mensilita','ordinaria')))));
 select scadenza_id into strict sc from hr_cedolini where company_id=az and employee_id=dip and stato='emesso' and netto=1300;
 assert sc is not null,'Scadenza assente';
 richiesta:=gen_random_uuid();
 for i in 1..2 loop
   res:=mark_scadenza_paid_con_richiesta(sc,400,'bonifico',current_date,null,'banca',richiesta);
   assert not (res ? 'error'),res::text;
 end loop;
 assert exists(select from scadenze where id=sc and status='parziale' and paid_amount=400 and amount-paid_amount=900),'Acconto';
 res:=mark_scadenza_paid_con_richiesta(sc,900,'bonifico',current_date,null,'banca',gen_random_uuid());
 assert exists(select from hr_cedolini where scadenza_id=sc and employee_id=dip and stato='pagato'),'Saldo';
 reset role;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 set local role authenticated;
 assert not exists(select from ddt_codici_fornitore where company_id=az),'Accesso non autorizzato alle righe';
 assert not exists(select from warehouse_supplier_codes where company_id=az),'Accesso non autorizzato ai codici';
 reset role;
 perform set_config('qa.risultato','Fattura + DDT su articolo unico, giacenza '||totale||', cedolino saldato con acconto e saldo',true);
end $test$;
select current_setting('qa.risultato') as esito;
rollback;
