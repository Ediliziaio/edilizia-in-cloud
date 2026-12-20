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

-- Solo la ristrutturazione sintetica CE22. Le descrizioni sono chiavi
-- della fixture, mai un criterio di abbinamento nel gestionale.
select set_config('request.jwt.claim.sub',id::text,true) u,
 set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true) claims
 from auth.users where email='ce22-admin@example.invalid' \gset
do $$
declare
 a uuid:='d2000000-0000-4000-a000-000000000002';
 o uuid;
 n integer;
 r record;
 v record;
begin
 select id into strict o from orders where company_id=a and description='Ristrutturazione completa · CE22';
 if not exists(select from companies where id=a and email='ce22@example.invalid') then raise exception 'Solo CE22'; end if;
 update company_costs k set order_external_team_id=t.id,order_work_phase_id=p.id
 from order_external_teams t join order_work_phases p on p.id=t.phase_id
 join contratti_subappalto c on c.order_id=p.order_id and c.descrizione_lavori=p.name
 join fatture_ricevute f on f.contratto_subappalto_id=c.id
 where k.id=f.company_cost_id and k.company_id=a and k.order_id=o and k.order_external_team_id is null;
 get diagnostics n=row_count;
 if n<>12 then raise exception 'Attese dodici fatture'; end if;
 update order_external_teams t set total_cost=(select sum(amount) from company_costs k where k.order_external_team_id=t.id)
 where t.order_id=o;
 n:=0;
 for r in
   select p.name,t.total_cost,count(distinct s.id) sal,count(distinct f.id) fatture,
          sum(s.importo_lordo) maturato,sum(s.pagato_registrato) pagato,
          sum(sc.amount) dovuto,sum(sc.paid_amount) saldato
   from order_external_teams t join order_work_phases p on p.id=t.phase_id
   join company_costs k on k.order_external_team_id=t.id
   join fatture_ricevute f on f.company_cost_id=k.id
   join sal_subappaltatori s on s.id=f.sal_subappaltatore_id
   join scadenzario_fonti(a) sc on sc.cost_id=k.id
   where t.order_id=o group by p.name,t.total_cost
 loop
   if r.sal<>2 or r.fatture<>2 or r.total_cost is distinct from r.maturato
      or r.pagato is distinct from r.total_cost or r.dovuto is distinct from r.total_cost
      or r.saldato is distinct from r.total_cost then raise exception 'Incoerenza %',r; end if;
   raise notice 'CE25 %',r;
   n:=n+1;
 end loop;
 if n<>6 or private.sal_sub_da_fatturare(o)<>0 then raise exception 'Copertura SAL incompleta'; end if;
 select * into strict v from v_ordine_marginalita where id=o;
 if v.consuntivo is distinct from 50000 or v.margine is distinct from 35000 or v.costo_diretto is distinct from 0
 then raise exception 'Margine incoerente %',v; end if;
 if not exists(select 1 from prima_nota_entries pn
   join bank_reconciliations b on b.prima_nota_id=pn.id and b.transaction_id=pn.bank_transaction_id and b.unmatched_at is null
   where pn.company_id=a and pn.direction='uscita'
   having count(*)=24 and count(distinct pn.id)=24 and count(distinct b.transaction_id)=24 and sum(pn.amount)=50000)
 then raise exception 'Riconciliazioni incoerenti'; end if;
end$$;

-- Nella simulazione tutte le misure sono state eseguite e approvate.
update order_work_phases set status='completata', percentuale=100, completata_il=now()
where company_id='d2000000-0000-4000-a000-000000000002' and order_id in (
 select o.id from orders o join companies a on a.id=o.company_id
 where o.description='Ristrutturazione completa · CE22' and a.email='ce22@example.invalid');
