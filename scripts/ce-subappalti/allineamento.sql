-- Eseguire esclusivamente dopo demo-locale.sql nel clone CE22.
-- Ogni mutazione di prova è annullata anche quando il chiamante conferma la demo.
savepoint collaudo_effettivi;
do $$
declare
 a uuid:='d2000000-0000-4000-a000-000000000002';
 o uuid;
 r record;
 v record;
 k uuid;
 oda uuid;
 oda2 uuid;
 fattura uuid;
 n int:=0;
begin
 select ord.id into strict o from orders ord join companies c on c.id=ord.company_id
 where c.id=a and c.email='ce22@example.invalid' and ord.description='Ristrutturazione completa · CE22';
 for r in select t.id,t.total_cost,p.name from order_external_teams t
 join order_work_phases p on p.id=t.phase_id where t.order_id=o loop
   -- Dimezzando la copertura della squadra, i SAL verificati rimangono maturati.
   update order_external_teams set total_cost=r.total_cost/2 where id=r.id;
   select * into strict v from economia_commesse(array[o]);
   if commessa_sal_sub_incluso(o) is distinct from r.total_cost/2
     or v.consuntivo is distinct from 50000 or v.costo_diretto is distinct from r.total_cost/2
     or v.costo_manodopera is distinct from 50000-r.total_cost/2 then
     raise exception 'Copertura parziale %',r.name;
   end if;
   update order_external_teams set total_cost=r.total_cost where id=r.id;
   n:=n+1;
 end loop;
 if n<>6 then raise exception 'Attesi sei incarichi'; end if;
 select count(*) righe,sum((x->>'importo')::numeric) dovuto,sum((x->>'pagato')::numeric) pagato,
   sum((x->>'residuo')::numeric) residuo into v
 from jsonb_array_elements(commessa_quadro_pagamenti(o)->'uscite') x;
 if v.righe<>6 or v.dovuto is distinct from 50000 or v.pagato is distinct from 50000 or v.residuo is distinct from 0
 then raise exception 'Uscite non riconciliate %',v; end if;
 insert into company_costs(company_id,order_id,name,amount,category,due_date)
 values(a,o,'CE26 materiali',150,'materiali',current_date) returning id into k;
 if (select consuntivo from v_ordine_marginalita where id=o) is distinct from 50150 then raise exception 'Costo indipendente'; end if;
 update company_costs set annullato_il=now() where id=k;
 if (select consuntivo from v_ordine_marginalita where id=o) is distinct from 50000
   or (select margine from economia_commesse(array[o])) is distinct from 35000 then raise exception 'Costo annullato'; end if;
 insert into company_costs(company_id,order_id,name,amount,category,due_date,allocations)
 values(a,o,'CE26 riparto',100,'materiali',current_date,jsonb_build_array(jsonb_build_object('order_id',o,'pct',33.33,'importo',33.34))) returning id into k;
 if (select consuntivo from economia_commesse(array[o])) is distinct from 50033.34 then raise exception 'Quota esplicita'; end if;
 update company_costs set annullato_il=now() where id=k;
 if (select consuntivo from economia_commesse(array[o])) is distinct from 50000 then raise exception 'Quota annullata'; end if;
 if (select sum(importo) from private.ce_quote_attive(-10.01,jsonb_build_array(
    jsonb_build_object('order_id',o,'pct',50),jsonb_build_object('order_id',gen_random_uuid(),'pct',50)))) is distinct from -10.01
 then raise exception 'Centesimi storno'; end if;
 insert into purchase_orders(company_id,order_id,supplier_id,oda_number,status,subtotal)
 select a,o,id,'CE36-ODA-1','confermato',1000 from suppliers where company_id=a order by id limit 1
 returning id into strict oda;
 if (select consuntivo from economia_commesse(array[o])) is distinct from 51000 then raise exception 'Impegno ODA mancante'; end if;
 insert into company_costs(company_id,order_id,purchase_order_id,name,amount,category,due_date)
 values(a,o,oda,'CE36 con ODA',1450,'materiali',current_date) returning id into k;
 if (select consuntivo from economia_commesse(array[o])) is distinct from 51450 then raise exception 'Costo superiore a ODA'; end if;
 update company_costs set annullato_il=now() where id=k;
 if (select consuntivo from economia_commesse(array[o])) is distinct from 51000 then raise exception 'Costo annullato ancora incluso in ODA, totale %',(select consuntivo from economia_commesse(array[o])); end if;
 insert into purchase_orders(company_id,order_id,supplier_id,oda_number,status,subtotal)
 select a,o,supplier_id,'CE36-ODA-2','confermato',500 from purchase_orders where id=oda returning id into strict oda2;
 insert into company_costs(company_id,name,amount,category,due_date)
 values(a,'CE36 ripartito',1900,'materiali',current_date) returning id into k;
 insert into fatture_ricevute(company_id,cedente_piva,cedente_ragione_sociale,numero_fattura,data_fattura,imponibile_totale,totale_documento,iva_totale,tipo_documento,stato,company_cost_id)
 values(a,'00000000001','Fornitore CE36','CE36-01',current_date,1900,1900,0,'TD01','contabilizzata',k) returning id into fattura;
 insert into fattura_ricevuta_ordini(company_id,fattura_id,purchase_order_id,importo)
 values(a,fattura,oda,1200),(a,fattura,oda2,700);
 if (select consuntivo from economia_commesse(array[o])) is distinct from 51900 then raise exception 'Quote ODA non riconciliate'; end if;
 update company_costs set annullato_il=now() where id=k;
 if (select consuntivo from economia_commesse(array[o])) is distinct from 51500 then raise exception 'Quote annullate ancora conteggiate'; end if;
 update purchase_orders set status='annullato' where id in (oda,oda2);
 if (select consuntivo from economia_commesse(array[o])) is distinct from 50000 then raise exception 'ODA annullato ancora incluso'; end if;
 perform set_config('ce.prova_ordine',o::text,true);
 raise notice 'CE26 sei coperture parziali, quadro pagamenti, annullamenti e centesimi OK';
end$$;
select set_config('request.jwt.claim.sub',id::text,true) u,
 set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true) claims
 from auth.users where email='ce22-other@example.invalid' \gset
set local role authenticated;
do $$
declare o uuid:=current_setting('ce.prova_ordine');
begin
 if auth.uid() is null or commessa_sal_sub_incluso(o) is not null then raise exception 'Accesso SAL fuori azienda'; end if;
 begin
   if exists(select from economia_commesse(array[o])) then raise exception 'Accesso fuori azienda'; end if;
 exception when insufficient_privilege then
   raise notice 'Lettura economica esterna negata';
 end;
end$$;
rollback to collaudo_effettivi;
release savepoint collaudo_effettivi;
