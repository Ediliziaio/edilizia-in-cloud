reset role;
set local request.jwt.claims='{"role":"service_role"}';
do $$
declare a uuid:='d2000000-0000-4000-a000-000000000002';o uuid;t uuid;f uuid; r record; rata uuid; i int:=0;
begin
select id into strict o from orders where company_id=a and description='Ristrutturazione completa · CE22';
if not exists(select from companies where id=a and email='ce22@example.invalid') or exists(select from order_work_phases where order_id=o) then raise exception 'Solo demo CE22 vuota';end if;
update companies set onboarding_vertical_completed=true,vertical_key='edili_generaliste',vertical='generico' where id=a;
update orders set work_start_date=current_date-90,work_end_date=current_date where id=o;
for r in select c.descrizione_lavori nome,b.budget from contratti_subappalto c join subappalto_confronti b on b.contratto_id=c.id and b.versione=1 where c.order_id=o order by c.descrizione_lavori loop
i:=i+1;
insert into order_work_phases(company_id,order_id,name,position,start_date,end_date)values(a,o,r.nome,i,current_date-90,current_date) returning id into f;
insert into external_teams(company_id,name) values(a,'Prova '||r.nome) returning id into t;
insert into order_external_teams(order_id,external_team_id,phase_id,cost_preventivo,total_cost,vat_rate)values(o,t,f,r.budget,0,0);
end loop;
if i<>6 then raise exception 'Contratti mancanti';end if;
insert into order_installments(order_id,position,label,type,amount,expected_date)values(o,1,'Saldo lavori','balance',85000,current_date+30) returning id into rata;
insert into sal_records(company_id,order_id,numero_sal,stato,importo_totale,data_emissione,installment_id) values(a,o,1,'approvato',85000,current_date,rata);
end$$;
