-- Solo per un clone nuovo CE22. Per un clone già popolato usare associazioni-048.sql.
begin;
set local statement_timeout='40s';
do $$
declare
 a uuid:='d2000000-0000-4000-a000-000000000002';
 noli uuid; o uuid; u uuid; s uuid; x uuid; y uuid; i uuid; p uuid; f uuid; g uuid; t uuid; r record; j record;
 val numeric; k uuid; dip uuid; h numeric; c numeric; z int;
begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$' or not exists(select from companies where id=a and email='ce22@example.invalid') then raise exception 'Solo clone CE55'; end if;
 select id into strict u from auth.users where email='ce22-admin@example.invalid';
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 insert into suppliers(company_id,name,tipo) values(a,'Forniture • Simulazione locale','materiali') returning id into s;
 insert into suppliers(company_id,name,tipo) values(a,'Noli Demo 048','noli_servizi') returning id into noli;
 insert into warehouse_stock(company_id,name) values(a,'Rivestimenti di prova') returning id into x;
 insert into warehouse_stock(company_id,name) values(a,'Fornitura di prova') returning id into y;
 for r in select * from (values
 ('d2550000-0000-4000-a000-000000000048'::uuid,'DEMO-2025-048','Rinnovo locali commerciali · Simulazione 048',58264.08,68246.26,29345.89,554.30,1706.16,59843.84,date '2025-10-09',date '2025-12-03'),
 ('d2550000-0000-4000-a000-000000000007'::uuid,'DEMO-2025-007','Ristrutturazione · Simulazione 007',162307.08,190114.57,152091.66,3089.10,4752.86,180563.42,date '2025-02-06',date '2025-04-02')
 ) as dati(id,cod,nome,netto,vend,ord,reso,diretti,atteso,dal,al) loop
 o:=r.id;
 insert into orders(id,company_id,order_code,description,client_name,total_amount,vat_rate,work_start_date,work_end_date,percentuale_avanzamento)
 values(o,a,r.cod,r.nome,'Cliente demo locale',r.netto,10,r.dal,r.al,100);
 insert into order_work_phases(company_id,order_id,name,position,start_date,end_date,importo_venduto,percentuale)
 values(a,o,'Materiali e forniture',1,r.dal,r.al,round(r.vend*0.6,2),100) returning id into f;
 insert into order_work_phases(company_id,order_id,name,position,start_date,end_date,importo_venduto,percentuale)
 values(a,o,'Opere e finiture',2,r.dal,r.al,r.vend-round(r.vend*0.6,2),100) returning id into g;
 insert into order_items(order_id,name,quantity,purchase_price,unit_price,phase_id,status)
 values(o,'Fornitura materiali a corpo',1,r.ord,r.netto,f,'ordinato') returning id into i;
 insert into purchase_orders(company_id,order_id,supplier_id,oda_number,status,subtotal,issue_date)
 values(a,o,s,'LOCALE-'||r.cod,'ricevuto',r.ord,r.dal-7) returning id into p;
 insert into purchase_order_items(company_id,purchase_order_id,description,order_item_id,quantity,unit_price,quantity_received)
 values(a,p,'Materiali a corpo',i,1,r.ord,1);
 insert into company_costs(company_id,order_id,supplier_id,purchase_order_id,name,amount,category,due_date)
 values(a,o,s,p,'Fornitura originaria · simulazione',r.ord,'materiali',r.al);
 insert into warehouse_movements(company_id,order_id,order_item_id,stock_item_id,movement_type,quantity,unit_cost,lot_number,performed_by,rientro_commessa)
 values (a,o,i,x,'scarico',20,r.reso/10,'A',u,false),(a,o,i,y,'scarico',1,r.ord-2*r.reso,'B',u,false),(a,o,i,x,'carico',10,r.reso/10,'A',u,true);
 insert into company_costs(company_id,order_id,order_work_phase_id,supplier_id,name,amount,category,due_date)
 values(a,o,g,case when r.cod='DEMO-2025-048' then noli end,'Trasporti, consumabili e noleggi',r.diretti,'trasporti_noleggi',r.al);
 if r.cod='DEMO-2025-048' then
 insert into external_teams(company_id,name) values(a,'Squadra esterna demo') returning id into t;
 insert into order_external_teams(order_id,external_team_id,phase_id,cost_preventivo,total_cost,vat_rate) values(o,t,g,23886.19,23886.19,0);
 for j in select * from (values ('0056',3080,3183),('0057',670,714),('0058',697,731.50),('0059',650,693.40),('0060',100,138)) as altre(num,budget,netto) loop
 insert into purchase_orders(company_id,order_id,supplier_id,oda_number,status,subtotal,issue_date)
 values(a,o,s,'ODA-2026-'||j.num,'ricevuto',j.budget,'2026-11-19') returning id into p;
 insert into purchase_order_items(company_id,purchase_order_id,description,quantity,unit_price,quantity_received) values(a,p,'Fornitura successiva',1,j.budget,1);
 foreach val in array case when j.num='0060' then array[48,90]::numeric[] else array[j.netto] end loop
 insert into company_costs(company_id,order_id,supplier_id,purchase_order_id,order_work_phase_id,name,amount,category,documento_data,due_date)
 values(a,o,s,p,f,'Fornitura successiva · ODA-2026-'||j.num||' · '||val,val,'materiali','2026-11-19','2026-12-19');
 end loop;
 end loop;
 if not exists(select from company_costs where company_id=a and order_id=o and order_work_phase_id=f
    and purchase_order_id is not null having count(distinct purchase_order_id)=5 and count(*)=6 and sum(amount)=5459.90)
    or not exists(select from company_costs where company_id=a and order_id=o and supplier_id=noli
    and order_work_phase_id=g and amount=1706.16)
 then raise exception 'Associazioni incomplete per la 048'; end if;
 else
 for z in 1..3 loop
 h:=case when z=3 then 27.775 else 28 end;
 insert into employees(company_id,first_name,last_name,qualifica,area,profilo_costo,costo_orario,data_assunzione)
 values(a,'Operaio '||z,'Locale','Muratore','cantiere','operaio',h,r.dal) returning id into dip;
 insert into order_employees(order_id,employee_id,hours_worked,hourly_rate,total_cost,phase_id,cost_preventivo,planned_hours,planned_hourly_rate)
 values(o,dip,320,h,320*h,g,320*h,320,h);
 end loop;
 end if;
 insert into order_installments(order_id,position,label,type,amount,expected_date)values(o,1,'Saldo lavori','balance',r.netto*1.1,r.al) returning id into k;
 insert into sal_records(company_id,order_id,numero_sal,stato,importo_totale,data_emissione,installment_id,ce_base_importo) values(a,o,1,'approvato',r.netto,r.al,k,'progressivo');
 select round(consuntivo,2) into strict c from private.office_order_economics_base where id=o;
 if c is distinct from r.atteso then raise exception 'Costo simulato % diverso dal previsto % su %',c,r.atteso,r.cod; end if;
 raise notice 'Verificato % costo % margine %',r.cod,c,r.netto-c;
 end loop;
end$$;
commit;
