-- Solo per la simulazione locale generata da ordini-tardivi.sql.
-- Le due destinazioni sono scelte di scenario, mai dedotte dalle descrizioni in azienda.
begin;
set local statement_timeout='30s';
set local lock_timeout='3s';
do $$
declare
 a constant uuid := 'd2000000-0000-4000-a000-000000000002';
 o constant uuid := 'd2550000-0000-4000-a000-000000000048';
 u uuid; f uuid; g uuid; n uuid; s uuid; noleggio uuid; ordine uuid; voce record;
 prima jsonb; dopo jsonb; importi numeric[]; modificati int := 0;
begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$'
    or not exists(select from companies where id=a and email='ce22@example.invalid')
 then raise exception 'Solo clone CE22'; end if;
 select id into strict u from auth.users where email='ce22-admin@example.invalid';
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 perform from orders where company_id=a and id=o and order_code='DEMO-2025-048'
   and description='Rinnovo locali commerciali · Simulazione 048' and client_name='Cliente demo locale'
   and work_end_date=date '2025-12-03' for update;
 if not found then raise exception 'Scenario 048 non riconosciuto'; end if;
 select id into strict f from order_work_phases where company_id=a and order_id=o and name='Materiali e forniture';
 select id into strict g from order_work_phases where company_id=a and order_id=o and name='Opere e finiture';
 select id into strict s from suppliers where company_id=a and name='Forniture • Simulazione locale' and tipo='materiali';
 perform from company_costs where company_id=a and order_id=o for update;
 select jsonb_agg(jsonb_build_array(id,amount,is_paid,paid_date,due_date,purchase_order_id) order by id)
 into prima from company_costs where company_id=a and order_id=o;
 for voce in select * from (values
   ('0056',3080,array[3183]::numeric[]),('0057',670,array[714]::numeric[]),
   ('0058',697,array[731.50]),('0059',650,array[693.40]),('0060',100,array[48,90]::numeric[])
 ) as v(num,ordinato,attesi) loop
   select id into strict ordine from purchase_orders where company_id=a and order_id=o and supplier_id=s
     and oda_number='ODA-2026-'||voce.num and status='ricevuto' and subtotal=voce.ordinato
     and issue_date=date '2026-11-19' for update;
   if (select count(*)=1 and bool_and(order_item_id is null and description='Fornitura successiva'
        and quantity=1 and unit_price=voce.ordinato) from purchase_order_items
        where company_id=a and purchase_order_id=ordine) is not true then raise exception 'Righe diverse %',voce.num; end if;
   select array_agg(amount order by amount) into importi from company_costs
     where company_id=a and order_id=o and purchase_order_id=ordine and supplier_id=s
       and annullato_il is null and category='materiali' and (order_work_phase_id is null or order_work_phase_id=f)
       and name='Fornitura successiva · ODA-2026-'||voce.num||' · '||amount;
   if importi is distinct from voce.attesi or
     (select count(*) from company_costs where purchase_order_id=ordine) <> cardinality(voce.attesi)
     then raise exception 'Registrazioni o fase diverse %',voce.num; end if;
   update company_costs set order_work_phase_id=f where company_id=a and order_id=o
     and purchase_order_id=ordine and order_work_phase_id is null;
   if found then modificati:=modificati+1; end if;
 end loop;
 if not exists(select from suppliers where company_id=a and name='Noli Demo 048') then
   insert into suppliers(company_id,name,tipo) values(a,'Noli Demo 048','noli_servizi');
 end if;
 select id into strict n from suppliers where company_id=a and name='Noli Demo 048' and tipo='noli_servizi';
 select id into strict noleggio from company_costs where company_id=a and order_id=o and order_work_phase_id=g
   and name='Trasporti, consumabili e noleggi' and category='trasporti_noleggi' and amount=1706.16
   and purchase_order_id is null and annullato_il is null and (supplier_id is null or supplier_id=n);
 update company_costs set supplier_id=n where company_id=a and order_id=o and id=noleggio and supplier_id is null;
 select jsonb_agg(jsonb_build_array(id,amount,is_paid,paid_date,due_date,purchase_order_id) order by id)
 into dopo from company_costs where company_id=a and order_id=o;
 if prima is distinct from dopo or not exists(select from private.office_order_economics_base
   where company_id=a and id=o and round(costo_acquisti,2)=34251.49 and round(consuntivo,2)=59843.84
   and round(margine,2)=-1579.76) or not exists(select from company_costs
   where company_id=a and order_id=o and order_work_phase_id=f and purchase_order_id is not null
   having count(distinct purchase_order_id)=5 and count(*)=6 and sum(amount)=5459.90)
   or not exists(select from company_costs where id=noleggio and supplier_id=n)
 then raise exception 'Quadratura 048 non superata'; end if;
 raise notice '048 verificata. Ordini aggiornati %, 6 costi su 5 ODA, 1 noleggio. Importi e pagamenti invariati.',modificati;
end$$;
commit;
