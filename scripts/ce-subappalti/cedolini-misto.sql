-- Commessa sintetica, solo nel clone locale di Demo Azienda 2.
begin;
do $$ begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$' or not exists(select from companies where id='d2000000-0000-4000-a000-000000000002' and email='ce22@example.invalid')
 then raise exception 'Solo clone CE22'; end if;
end$$;
select id utente from auth.users where email='ce22-admin@example.invalid' \gset
select set_config('request.jwt.claim.sub',:'utente',true) as utente, set_config('request.jwt.claims',jsonb_build_object('sub',:'utente','role','authenticated')::text,true) as claims \gset ce_
-- Solo mesi delle assegnazioni di prova. Il terzo operaio resta senza cedolino.
with demo as (
insert into hr_cedolini(company_id,employee_id,anno,mese,stato,ore_lavorate,lordo,contributi_datore,netto,data_emissione,data_pagamento)
select e.company_id,e.id,extract(year from p.start_date),extract(month from p.start_date),
       case e.first_name when 'Luca' then 'pagato' else 'emesso' end,
       a.hours_worked, a.hours_worked*18, a.hours_worked*5, a.hours_worked*14,
       (date_trunc('month',p.start_date)+interval '1 month')::date,
       case when e.first_name='Luca' then (date_trunc('month',p.start_date)+interval '1 month 9 days')::date end
from order_employees a join employees e on e.id=a.employee_id
join order_work_phases p on p.id=a.phase_id and p.order_id=a.order_id and p.company_id=e.company_id
where a.order_id='d2330000-0000-4000-a000-000000000033' and e.company_id='d2000000-0000-4000-a000-000000000002'
  and e.last_name='Demo CE33' and e.first_name in ('Luca','Marco')
on conflict(employee_id,anno,mese) do nothing
returning id,company_id,employee_id,anno,mese
)
-- Metadati sintetici per la relazione obbligatoria. Il clone locale non offre Storage.
insert into hr_paghe_documenti(company_id,tipo,per_dipendente,employee_id,cedolino_id,anno,mese,titolo,file_path)
select company_id,'cedolino',false,employee_id,id,anno,mese,'CE33 · Simulazione locale',
       company_id::text||'/ce33-demo/'||id::text||'.pdf' from demo;
-- Anche dopo il cedolino pagato i costi e i flussi della commessa devono restare gli stessi.
do $$ declare o uuid:='d2330000-0000-4000-a000-000000000033';
begin
 if (select consuntivo from v_ordine_marginalita where id=o) is distinct from 49320
    or (select margine from v_ordine_marginalita where id=o) is distinct from 30680
    or (select sum(total_cost) from order_employees where order_id=o) is distinct from 10720
    or (select count(*) from prima_nota_entries where order_id=o and direction='uscita')<>3
    or (select count(*) from scadenze where order_id=o)<>3
 then raise exception 'Il cedolino ha modificato la commessa'; end if;
end $$;
set local role authenticated;
do $$ begin
 if (select count(*) from hr_cedolini where company_id='d2000000-0000-4000-a000-000000000002')<>2
 then raise exception 'Stati paga CE33 mancanti'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',id::text,true) as altro,
       set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true) as claims
 from auth.users where email='ce22-other@example.invalid' \gset ce_
set local role authenticated;
do $$ begin
 if exists(select from hr_cedolini where company_id='d2000000-0000-4000-a000-000000000002')
 then raise exception 'Cedolini visibili in altra azienda'; end if;
end $$;
commit;
