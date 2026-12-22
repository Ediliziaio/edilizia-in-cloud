-- Inserimento solo nel clone usa e getta del laboratorio.
do $$
declare
 a uuid:='d2000000-0000-4000-a000-000000000002';
 o uuid; f uuid; s uuid; fornitore uuid; prezzo integer; r record;
begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$'
    or not exists(select from companies where id=a and email='ce22@example.invalid')
    or not exists(select from orders where company_id=a and description='Ristrutturazione completa · CE22')
    or exists(select from orders where company_id=a and description like 'Storico CE22%')
 then raise exception 'Solo clone CE22 senza storico'; end if;
 insert into company_feature_overrides(company_id,feature_key,is_enabled,access_level,notes)
 values(a,'preventivi_analisi_costi',true,'enabled','Solo demo CE22');
 select id into strict fornitore from suppliers where company_id=a and name='Prova Posa';
 foreach prezzo in array array[15,16,17] loop
   insert into orders(company_id,description,total_amount,vat_rate)
     values(a,'Storico CE22 '||prezzo,32000,0) returning id into o;
   for r in select * from (values (1,'Posa',1000,'m²',prezzo*1000),(2,'Finiture',100,'m²',3100)) x(pos,nome,q,um,costo)
   loop
     insert into order_work_phases(company_id,order_id,name,position,start_date,end_date)
       values(a,o,r.nome,r.pos,current_date-90,current_date-30) returning id into f;
     insert into order_work_subphases(phase_id,name,position,fatta,fatta_il,quantita_contratto,unita_contratto,quantita_fatta,percentuale)
       values(f,r.nome,1,true,now()-interval '30 days',r.q,r.um,r.q,100) returning id into s;
     insert into order_work_phase_voci(company_id,order_id,phase_id,subphase_id,descrizione,origine,origine_id,quantita,unita)
       values(a,o,f,s,r.nome,'preventivo',gen_random_uuid(),r.q,r.um);
     insert into company_costs(company_id,order_id,order_work_phase_id,supplier_id,name,amount,category,due_date)
       values(a,o,f,fornitore,r.nome||' CE22 '||prezzo,r.costo,'subappalti',current_date-30);
     update order_work_phases set status='completata',percentuale=100,completata_il=now()-interval '30 days' where id=f;
   end loop;
 end loop;
end$$;
