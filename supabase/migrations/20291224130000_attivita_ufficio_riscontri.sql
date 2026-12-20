-- Segnalazione all'area della scheda. Nessun contenuto interno nella notifica.
set local lock_timeout='3s';
alter table public.task_comments add column notify_office_id uuid;
create table public.task_office_mentions(
 comment_id uuid not null references public.task_comments(id) on delete cascade,
 user_id uuid not null, primary key(comment_id,user_id)
);
alter table public.task_office_mentions enable row level security;
revoke all on public.task_office_mentions from public,anon,authenticated;
grant select on public.task_office_mentions to authenticated;
create policy mine on public.task_office_mentions for select to authenticated using (
 user_id=auth.uid() and exists(select from public.task_comments c join public.tasks t on t.id=c.task_id
 where c.id=comment_id and t.company_id=public.get_effective_company_id()));
create function public.task_office_mention() returns trigger language plpgsql security definer set search_path='' as $$
declare company uuid:=public.get_effective_company_id();
begin
 if tg_op='UPDATE' then
  if new.notify_office_id is distinct from old.notify_office_id then raise insufficient_privilege;end if;
  return new;
 end if;
 if new.notify_office_id is null then return new; end if;
 if new.user_id is distinct from auth.uid() or auth.uid() is null or public.utente_bloccato() is not false
 or public.utente_sola_lettura(company) is not false or public.utente_e_cliente_esterno() is not false
 or not exists(select from public.tasks t join public.company_uffici u on u.id=t.ufficio_id and u.company_id=t.company_id
  where t.company_id=company and t.id=new.task_id and u.attivo and u.id=new.notify_office_id)
 or not (coalesce(public.e_amministratore_di(company),false) or exists(select from public.ufficio_membri where company_id=company and ufficio_id=new.notify_office_id and profile_id=auth.uid()))
 then raise insufficient_privilege; end if;
 insert into public.task_office_mentions(comment_id,user_id)
 select distinct new.id,m.profile_id from public.ufficio_membri m join public.profiles p on p.id=m.profile_id and p.company_id=m.company_id
 where m.ufficio_id=new.notify_office_id and m.company_id=company and p.deleted_at is null and not coalesce(p.is_blocked,false) and p.id<>auth.uid();
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 select company,m.user_id,'task_mention','Menzione al tuo ufficio','Apri la scheda','/azienda/attivita?tab=posta&scheda='||new.task_id
 from public.task_office_mentions m where comment_id=new.id and m.user_id is distinct from new.mention_user_id and not(m.user_id=any(new.notify_ids));
 return new;
end $$;
revoke all on function public.task_office_mention() from public,anon,authenticated;
create trigger task_office_mention after insert or update of notify_office_id on public.task_comments for each row execute function public.task_office_mention();

-- Il vincolo facoltativo automatizza il controllo. Nessuna scrittura su contabilità o magazzino.
create table public.task_source_checks(
 task_id uuid primary key references public.tasks(id) on delete cascade,
 company_id uuid not null, source_kind text not null,source_id uuid not null,
 enabled boolean not null, actor uuid not null, changed_at timestamptz not null default clock_timestamp()
);
alter table public.task_source_checks enable row level security;
revoke all on public.task_source_checks from public,anon,authenticated;
grant select,insert,update on public.task_source_checks to authenticated;
create policy task_check_admin on public.task_source_checks for all to authenticated
 using (company_id=public.get_effective_company_id() and public.e_amministratore_di(company_id)
 and not public.utente_bloccato() and exists(select from public.tasks t where t.id=task_id and t.company_id=task_source_checks.company_id))
 with check (company_id=public.get_effective_company_id() and public.e_amministratore_di(company_id) and actor=auth.uid()
 and not public.utente_sola_lettura(company_id) and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and exists(select from public.tasks t where t.id=task_id and t.company_id=task_source_checks.company_id and t.source_kind=task_source_checks.source_kind and t.source_id=task_source_checks.source_id));
create function public.task_source_result(p_company uuid,p_kind text,p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare ok boolean; remaining numeric; term date; n int;
begin
 if p_kind='invoices' then
 select i.total>0 and coalesce(i.paid_amount,0)>=i.total and i.status::text not in ('draft','bozza','cancelled','annullata','void','annullato'),
 greatest(0,i.total-coalesce(i.paid_amount,0)),i.due_date into ok,remaining,term from public.invoices i where i.company_id=p_company and i.id=p_id;
 elsif p_kind='purchase_orders' then
 select count(x.id),bool_and(x.quantity>0 and coalesce(x.quantity_received,0)>=x.quantity) and o.status::text not in ('bozza','annullato'),o.expected_delivery_date
 into n,ok,term from public.purchase_orders o left join public.purchase_order_items x on x.purchase_order_id=o.id and x.company_id=o.company_id
 where o.company_id=p_company and o.id=p_id group by o.id,o.status,o.expected_delivery_date;
 if n=0 then ok:=false;end if;
 elsif p_kind='ddt_ricezione' then
 select d.righe>0 and d.righe_aperte=0 and d.stato in ('confermata','fatturata'),d.righe_aperte into ok,remaining
 from public.ddt_stato_conferma(p_company) d where d.ddt_id=p_id;
 end if;
 return jsonb_build_object('ok',ok,'remaining',remaining,'term',term);
end $$;
revoke all on function public.task_source_result(uuid,text,uuid) from public,anon;
grant execute on function public.task_source_result(uuid,text,uuid) to authenticated;
create function public.attivita_riscontro(p_company uuid,p_task uuid,p_enable boolean default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t public.tasks; result jsonb;
begin
 if auth.uid() is null or p_company is distinct from public.get_effective_company_id() or public.e_amministratore_di(p_company) is not true
 or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false then raise insufficient_privilege;end if;
 if p_enable is null then select * into t from public.tasks where id=p_task and company_id=p_company;
 else select * into t from public.tasks where id=p_task and company_id=p_company for update;end if;
 if not found then raise insufficient_privilege;end if;
 if t.source_id is null or t.source_kind not in ('purchase_orders','invoices','ddt_ricezione') then return null;end if;
 result:=public.task_source_result(p_company,t.source_kind,t.source_id);
 if p_enable is not null then
  if public.utente_sola_lettura(p_company) is not false or (p_enable and (result->>'ok' is null or t.status='completata' or exists(select from public.company_task_statuses where company_id=p_company and value=t.status and stage='done'))) then raise insufficient_privilege; end if;
  insert into public.task_source_checks(task_id,company_id,source_kind,source_id,enabled,actor)
   values(p_task,p_company,t.source_kind,t.source_id,p_enable,auth.uid())
   on conflict(task_id) do update set enabled=excluded.enabled,actor=excluded.actor,source_kind=excluded.source_kind,source_id=excluded.source_id,changed_at=clock_timestamp();
 end if;
 return result||jsonb_build_object('kind',t.source_kind,'enabled',exists(select from public.task_source_checks where task_id=t.id and enabled));
end $$;
revoke all on function public.attivita_riscontro(uuid,uuid,boolean) from public,anon;
grant execute on function public.attivita_riscontro(uuid,uuid,boolean) to authenticated;
create function public.task_source_close_check() returns trigger language plpgsql security definer set search_path='' as $$
declare rule public.task_source_checks;
begin
 select * into rule from public.task_source_checks where task_id=old.id and enabled;
 if not found then return new;end if;
 if new.source_kind is distinct from rule.source_kind or new.source_id is distinct from rule.source_id or new.company_id is distinct from rule.company_id then
 raise exception 'Disattiva prima il controllo della fonte' using errcode='PT409';end if;
 if new.status is distinct from old.status and (new.status='completata' or exists(select from public.company_task_statuses where company_id=new.company_id and value=new.status and stage='done'))
 and (public.task_source_result(new.company_id,new.source_kind,new.source_id)->>'ok') is distinct from 'true'
 then raise exception 'Controllo della fonte non superato' using errcode='PT409';end if;
 return new;
end $$;
revoke all on function public.task_source_close_check() from public,anon,authenticated;
create trigger task_source_close_check before update of status,source_kind,source_id,company_id on public.tasks for each row execute function public.task_source_close_check();
create or replace function public.attivita_posta(p_company uuid,p_mode text,p_offset int default 0,p_ids uuid[] default null)
returns jsonb language sql stable security invoker set search_path='' as $$
with mine as (select auth.uid() as uid), base as (
 select t.id,t.title,t.status,t.priority,t.due_date,t.assigned_to,t.order_id,
 coalesce(s.stage,case when t.status='completata' then 'done' else 'active' end) stage,
 t.assigned_to=m.uid as assigned, t.created_by=m.uid as creator,
 (select max(a.created_at) from public.task_actions a where a.task_id=t.id and a.actor=m.uid and a.kind='read') seen,
 (select a.kind from public.task_actions a where a.task_id=t.id and a.recipient=m.uid and a.kind in ('follow','unfollow','invite','watch','remove') order by a.created_at desc limit 1) following
 from public.tasks t cross join mine m left join public.company_task_statuses s on s.company_id=t.company_id and s.value=t.status
 where t.company_id=p_company and p_company=public.get_effective_company_id() and m.uid is not null
 and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and (p_ids is null or t.id=any(p_ids[1:100]))
), facts as (
 select b.*,x.*,y.*,
 (select count(*) from public.task_attachments f where f.task_id=b.id and f.company_id=p_company) files,
 (select count(*) from public.task_checklist_items v where v.task_id=b.id) checks,
 (select count(*) from public.task_checklist_items v where v.task_id=b.id and v.is_completed) checked,coalesce(b.following in ('follow','invite','watch'),false) followed,
 exists(select from public.task_actions d where d.kind='delegate' and d.id=b.id and d.actor=auth.uid()) delegated
 from base b
 cross join lateral (select count(*) messages,max(c.created_at) latest,
 count(*) filter(where c.user_id<>auth.uid() and c.created_at>coalesce(b.seen,'-infinity')) unread,
 bool_or(c.user_id=auth.uid()) participated,
 bool_or(c.mention_user_id=auth.uid() or auth.uid()=any(c.notify_ids) or exists(select from public.task_office_mentions om where om.comment_id=c.id and om.user_id=auth.uid())) mentioned
 from public.task_comments c where c.task_id=b.id) x
 cross join lateral (select max(a.created_at) changed,
 count(*) filter(where a.kind='delegate') children,
 bool_or(a.recipient=auth.uid() and a.kind='review') review,
 bool_or(a.recipient=auth.uid() and a.kind='request') requested,
 bool_or(a.actor=auth.uid() and a.kind in ('review','request')) waiting
 from public.task_actions a where a.task_id=b.id and a.kind<>'read'
 and not exists(select from public.task_actions r where r.task_id=b.id and r.reference_id=a.id and r.kind in ('approve','reject','answer','cancel'))) y
), chosen as (
 select *,count(*) over() as total from facts where case p_mode
 when 'mine' then assigned and stage<>'done'
 when 'review' then review when 'request' then requested when 'waiting' then waiting
 when 'mentions' then mentioned when 'following' then followed when 'delegated' then delegated
 when 'late' then (assigned or delegated) and stage not in ('done','blocked') and status<>'in_attesa' and due_date<(now() at time zone 'Europe/Rome')::date
 when 'unread' then unread>0 and (assigned or creator or followed or participated or mentioned)
 when 'rows' then p_ids is not null else false end
 order by greatest(latest,changed) desc nulls last,due_date,id limit 50 offset greatest(0,p_offset)
) select coalesce(jsonb_agg(chosen),'[]'::jsonb) from chosen
$$;
