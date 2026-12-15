set local lock_timeout='3s';
set local statement_timeout='30s';
-- Recupera solo scadenze future con incaricato univoco nella stessa azienda.
create or replace function public.recupera_richiami_crm(p_company uuid) returns integer
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
with legacy as (
 select o.*,m.parts, (o.next_action_date + m.parts[1]::time) at time zone 'Europe/Rome' as istante
 from public.marketing_opportunities o
 cross join lateral regexp_matches(o.next_action,'^Richiamare \(tel\) · ((?:[01][0-9]|2[0-3]):[0-5][0-9]) · (.+)$') m(parts)
 where o.company_id=p_company and o.deleted_at is null and o.status='open' and o.contact_id is not null
 and o.next_action_date >= (now() at time zone 'Europe/Rome')::date
)
insert into public.tasks(id,company_id,opportunity_id,contact_id,title,assigned_to,due_date,callback_at,callback_label,created_by)
select gen_random_uuid(),l.company_id,l.id,l.contact_id,'Richiamare alle '||l.parts[1]||' · '||coalesce(l.name,'Contatto'),
 p.id,l.next_action_date,l.istante,l.next_action,auth.uid()
from legacy l join public.profiles p on p.company_id=l.company_id
 and trim(concat_ws(' ',p.first_name,p.last_name))=l.parts[2]
where l.istante>now() and to_char(l.istante at time zone 'Europe/Rome','HH24:MI')=l.parts[1]
 and p.id=auth.uid()
 and not exists(select 1 from public.profiles q where q.company_id=p.company_id and q.id<>p.id
 and trim(concat_ws(' ',q.first_name,q.last_name))=l.parts[2])
 and not exists(select 1 from public.tasks t where t.opportunity_id=l.id and t.company_id=l.company_id
 and t.status not in ('annullata','completata') and (t.callback_at is not null or t.due_date=l.next_action_date))
on conflict do nothing;
get diagnostics n = row_count;
return n;
end $$;
revoke all on function public.recupera_richiami_crm(uuid) from public,anon;
grant execute on function public.recupera_richiami_crm(uuid) to authenticated;

create or replace function public.rinvia_richiamo(p_company uuid,p_avviso uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare t public.tasks; futuro timestamptz:=now()+interval '30 minutes';
begin
 select a.* into t from public.tasks a join public.notifications n on n.entity_id=a.id and n.company_id=a.company_id
 where n.id=p_avviso and n.company_id=p_company and n.user_id=auth.uid() and a.assigned_to=auth.uid()
 and n.entity_type='task' and not n.is_read and not n.is_dismissed
 and ((n.type='task_due' and n.created_at=a.callback_notified_at)
 or (n.type='task_overdue' and n.created_at=a.callback_overdue_at))
 and a.callback_at is not null and a.status not in ('annullata','completata') for update of a,n;
 if not found then raise exception 'Avviso superato'; end if;
 perform 1 from public.marketing_opportunities where company_id=p_company and id=t.opportunity_id
 and deleted_at is null and status='open' and contact_id=t.contact_id and next_action=t.callback_label
 and next_action_date=t.due_date for update;
 if not found then raise exception 'Trattativa cambiata'; end if;
 futuro:=greatest(futuro,t.callback_at+interval '30 minutes');
 update public.tasks set callback_at=futuro,due_date=(futuro at time zone 'Europe/Rome')::date where id=t.id and company_id=p_company;
 if not found then raise exception 'Modifica non consentita'; end if;
 update public.notifications set is_read=true where id=p_avviso and user_id=auth.uid();
 if not found then raise exception 'Avviso non modificabile'; end if;
end $$;
revoke all on function public.rinvia_richiamo(uuid,uuid) from public,anon;
grant execute on function public.rinvia_richiamo(uuid,uuid) to authenticated;

create table if not exists public.crm_regole_richiami(
 company_id uuid primary key references public.companies(id) on delete cascade,
 segnala_senza_azione boolean not null default false
);
alter table public.crm_regole_richiami enable row level security;
drop policy if exists lettura on public.crm_regole_richiami;
create policy lettura on public.crm_regole_richiami for select to authenticated
 using(company_id=public.get_user_company_id(auth.uid()));
drop policy if exists gestione on public.crm_regole_richiami;
create policy gestione on public.crm_regole_richiami for all to authenticated
 using(company_id=public.get_user_company_id(auth.uid()) and public.e_amministratore_di(company_id))
 with check (company_id=public.get_user_company_id(auth.uid()) and public.e_amministratore_di(company_id));
grant select,insert,update on public.crm_regole_richiami to authenticated;

create or replace function public.tempi_risposta_crm(p_company uuid)
returns table(totale bigint,tentati bigint,risposte bigint,primo numeric,media numeric,mediana numeric,entro_ora bigint)
language sql stable security invoker set search_path='' as $$
with tempi as (
 select o.id,o.created_at,min(l.started_at) as tentativo,
 min(l.started_at) filter(where l.outcome='answered') as risposta
 from public.marketing_opportunities o
 left join public.call_logs l on l.company_id=o.company_id and l.contact_id=o.contact_id
 and l.started_at between o.created_at and now()
 and (l.commercial_opportunity_id=o.id or (l.commercial_opportunity_id is null and not exists(
 select 1 from public.marketing_opportunities x where x.company_id=o.company_id and x.contact_id=o.contact_id and x.id<>o.id)))
 where o.deleted_at is null and o.created_at between now()-interval '30 days' and now()
 and o.company_id=p_company and o.assigned_to=auth.uid()
 group by o.id,o.created_at
)
select count(*) as totale,count(tentativo) as tentati,count(risposta) as risposte,
 round(avg(extract(epoch from tentativo-created_at))/60,1) as primo,
 round(avg(extract(epoch from risposta-created_at))/60,1) as media,
 round((percentile_cont(0.5) within group(order by extract(epoch from risposta-created_at)/60))::numeric,1) as mediana,
 count(*) filter(where risposta-created_at<=interval '1 hour') as entro_ora
 from tempi
$$;
revoke all on function public.tempi_risposta_crm(uuid) from public,anon;
grant execute on function public.tempi_risposta_crm(uuid) to authenticated;
