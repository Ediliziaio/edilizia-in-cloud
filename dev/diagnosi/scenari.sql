-- Solo sul clone di prova. Il blocco interno annulla tutte le scritture sulle fonti.
create table if not exists private.diagnosi_simulazioni_demo(scenario text primary key, finestre jsonb not null);
grant select on private.diagnosi_simulazioni_demo to diagnosi_demo_reader;
do $$
declare a uuid:='d2000000-0000-4000-a000-000000000002'; fornitore uuid; p uuid; s uuid; c uuid; d date; k int; esito jsonb; tipo text; fine date:=(now() at time zone 'Europe/Rome')::date;
begin
 if not exists(select from companies where id=a and name='Demo Azienda 2 S.r.l. · simulazione locale') then raise exception 'Clone non riconosciuto'; end if;
 foreach tipo in array array['bad','better'] loop
 begin
 insert into marketing_contacts(company_id,first_name) values(a,'Test locale') returning id into c;
 insert into marketing_pipelines(company_id,name) values(a,'Test locale') returning id into p;
 insert into marketing_pipeline_stages(company_id,pipeline_id,name) values(a,p,'Test locale') returning id into s;
 insert into suppliers(company_id,name) values(a,'Test fornitore') returning id into fornitore;
 insert into hr_profili(company_id,nome,cognome) select a,'Test presenza',x::text from generate_series(1,12)x;
 for i in 0..5 loop
 d:=fine-(5-i)*7;
 k:=case when tipo='bad' then i else 5-i end;
 insert into marketing_opportunities(company_id,contact_id,pipeline_id,stage_id,name,source,status,created_at,won_at,lost_at)
 select a,c,p,s,'Test '||i||'-'||x,case when x>2*k then 'campagna demo' end,case when x<=20-4*k then 'won' else 'lost' end,d,
 case when x<=20-4*k then d end,case when x>20-4*k then d end from generate_series(1,20)x;
 with nuove as (insert into orders(company_id,description,total_amount,created_at)
 select a,'Test locale '||i||'-'||x,10000,d from generate_series(1,10)x returning id)
 insert into company_costs(company_id,name,order_id,amount,due_date,created_at)
 select a,'Test costo '||id,id,5000+k*1000,d+90,d from nuove;
 update scadenze set paid_amount=15000-2500*k where company_id=a and description='test locale';
 update hr_giornate set anomalia=false where company_id=a and anomalia;
 insert into hr_giornate(company_id,profilo_id,data,anomalia)
 select a,id,d,row_number() over(order by id)<=1+2*k from hr_profili where company_id=a and nome='Test presenza';
 update order_work_phases set status='completata',completata_il=d where company_id=a and name='Test fase' and completata_il is null;
 insert into order_work_phases(company_id,order_id,name,end_date)
 select a,id,'Test fase',d-1 from orders where company_id=a and created_at::date=d order by id limit 2+k;
 update purchase_orders set status='ricevuto',actual_delivery_date=d where company_id=a and supplier_id=fornitore and actual_delivery_date is null;
 insert into purchase_orders(company_id,supplier_id,oda_number,status,expected_delivery_date)
 select a,fornitore,'TEST-'||i||'-'||x,'confermato',d-1 from generate_series(1,1+k)x;
 perform private.diagnosi_rileva(a,d);
 end loop;
 select jsonb_object_agg(periodo,serie) into esito from (select periodo,jsonb_object_agg(giorno,valori) serie from private.diagnosi_demo where giorno between fine-35 and fine group by periodo) r;
 raise sqlstate 'Z0001';
 exception when sqlstate 'Z0001' then null;
 end;
 insert into private.diagnosi_simulazioni_demo values(tipo,esito) on conflict(scenario) do update set finestre=excluded.finestre;
 end loop;
end$$;
select scenario,key,value->>'marketing',value->>'staff',value->>'phases',value->>'orders' from private.diagnosi_simulazioni_demo,jsonb_each(finestre->'365') order by 1,2;
