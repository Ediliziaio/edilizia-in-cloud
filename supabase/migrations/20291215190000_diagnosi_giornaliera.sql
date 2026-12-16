create table private.diagnosi_giornaliera(
 azienda uuid references public.companies(id) on delete cascade,
 giorno date, periodo int check(periodo in (30,90,365)), valori jsonb not null,
 primary key(azienda,giorno,periodo)
);
revoke all on private.diagnosi_giornaliera from public,anon,authenticated;

-- Una singola lettura delle commesse per le tre finestre. Nessuna identità utente simulata.
create function private.diagnosi_rileva(a uuid,d date) returns void language sql
set search_path='' set timezone='Europe/Rome' as $$
insert into private.diagnosi_giornaliera
with jobs as materialized (
 select o.created_at,round(b.preventivo_totale,2) v,round(b.consuntivo,2) c,
 (b.preventivo_totale>0 and b.consuntivo>0 and b.movimenti_magazzino_senza_costo=0
 and abs(round(b.preventivo_totale,2)-round(b.consuntivo,2)-round(b.margine,2))<=0.02) ok
 from public.orders o left join private.office_order_economics_base b on b.id=o.id and b.company_id=a
 where o.company_id=a and o.deleted_at is null and o.created_at>=d-364 and o.created_at<d+1
), dues as materialized (
 select direction,due_date,round(amount*100)-round(coalesce(paid_amount,0)*100) cents,
 due_date is not null and direction in ('entrata','uscita') and amount>0 and
 round(coalesce(paid_amount,0)*100) between 0 and round(amount*100)-1
 and (status<>'parziale' or round(paid_amount*100)>0) ok
 from public.scadenze where company_id=a and status in ('da_pagare','parziale') and is_previsionale is not true
), crm as materialized (
 select source,status,case when status='won' then won_at else lost_at end dt from public.marketing_opportunities
 where company_id=a and deleted_at is null and status in ('won','lost')
)
select a,d,n,jsonb_build_object(
 'margin',case when k>=10 and 2*k>=t then 100.0*(v-c)/v end,
 'loss',case when k>=10 and 2*k>=t then 100.0*l/k end,
 'coverage',100.0*k/nullif(t,0),
 'marketing',(select case when count(*)>=20 and not exists(select from crm where dt is null or dt>=d+1)
 then 100.0*count(*) filter(where nullif(trim(source),'') is null)/count(*) end from crm where dt>=d+1-n and dt<d+1),
 'conversion',(select case when count(*)>=20 and not exists(select from crm where dt is null or dt>=d+1)
 then 100.0*count(*) filter(where status='won')/count(*) end from crm where dt>=d+1-n and dt<d+1),
 'credit',(select case when count(*) filter(where ok is not true)=0 then coalesce(sum(cents) filter(where direction='entrata' and due_date<d),0) end from dues),
 'debt',(select case when count(*) filter(where ok is not true)=0 then coalesce(sum(cents) filter(where direction='uscita' and due_date<d),0) end from dues),
 'phases',(select count(*) from public.order_work_phases f join public.orders o on o.id=f.order_id where f.company_id=a and o.company_id=a and o.deleted_at is null and f.end_date<d and f.status<>'completata' and f.completata_il is null),
 'orders',(select count(*) from public.purchase_orders where company_id=a and status in ('inviato','confermato','parziale') and expected_delivery_date<d and actual_delivery_date is null),
 'staff',(select count(*) from public.hr_giornate where company_id=a and data between d+1-n and d and anomalia),
 'claims',(select count(*) from public.customer_complaints where company_id=a and resolved_at is null and created_at>=d+1-n and created_at<d+1),
 'costs',(select count(*) from public.company_costs where company_id=a and annullato_il is null and order_id is null and created_at>=d+1-n and created_at<d+1))
from unnest(array[30,90,365]) n cross join lateral (
 select count(*) t,count(*) filter(where ok) k,count(*) filter(where ok and c>v) l,sum(v) filter(where ok) v,sum(c) filter(where ok) c from jobs where created_at>=d+1-n
) x
on conflict(azienda,giorno,periodo) do update set valori=excluded.valori
$$;
revoke all on function private.diagnosi_rileva(uuid,date) from public,anon,authenticated;

create table private.diagnosi_retry(azienda uuid primary key references public.companies(id) on delete cascade, ultimo timestamptz not null);
revoke all on private.diagnosi_retry from public,anon,authenticated;
create function private.diagnosi_batch() returns void language plpgsql set search_path='' as $$
declare a uuid; d date:=(now() at time zone 'Europe/Rome')::date;
begin
 if not pg_try_advisory_xact_lock(711245797) then return; end if;
 delete from private.diagnosi_giornaliera where giorno<d-179;
 for a in select id from public.companies where not exists(
 select from private.diagnosi_giornaliera where azienda=companies.id and giorno=d and periodo=365)
 order by (select ultimo from private.diagnosi_retry where azienda=companies.id) nulls first,id limit 20 loop
 begin perform private.diagnosi_rileva(a,d);delete from private.diagnosi_retry where azienda=a;
 exception when others then insert into private.diagnosi_retry values(a,clock_timestamp()) on conflict(azienda) do update set ultimo=excluded.ultimo; raise warning 'Diagnosi % fallita %',a,sqlstate; end;
 end loop;
end$$;
revoke all on function private.diagnosi_batch() from public,anon,authenticated;
create function public.admin_diagnosi_storico(azienda_id uuid,finestra int) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if public.has_role(auth.uid(),'super_admin') is not true then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_object_agg(giorno,valori),'{}') from private.diagnosi_giornaliera where azienda=azienda_id and periodo=finestra);
end$$;
revoke all on function public.admin_diagnosi_storico(uuid,int) from public,anon;
grant execute on function public.admin_diagnosi_storico(uuid,int) to authenticated;
select cron.schedule('diagnosi-giornaliera','*/10 * * * *','select private.diagnosi_batch()');
