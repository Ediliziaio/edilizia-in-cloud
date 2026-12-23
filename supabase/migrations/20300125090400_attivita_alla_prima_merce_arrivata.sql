-- Attività: la regola «Primo materiale arrivato» scatta quando la merce arriva davvero (23/12/2026).
--
-- La regola (20291225170000) guardava solo order_items.status scritto a mano. La conferma della bolla e l'arrivo
-- sull'ordine d'acquisto quello stato non lo toccano: la merce arrivava e l'attività «verificare quantità e pianificare
-- la posa» non nasceva mai. Ora la regola parte anche da lì. Resta una sola attività per commessa (order_task_runs),
-- anche con più arrivi o con ordine e bolla insieme. Vale dagli arrivi registrati da qui in avanti.
--
-- È la funzione di prima con un ramo in più: se l'attività non si può creare, l'arrivo si registra comunque.
set local lock_timeout = '3s';

create or replace function public.order_task_event() returns trigger language plpgsql security definer set search_path='' as $$
declare oid uuid;cid uuid;ev text;owner uuid;subject text;memo text;
begin
 if tg_table_name='order_items' then
  if new.status is null or new.status not in ('in_magazzino','in_cantiere','disponibile') then return new;end if;
  if tg_op='UPDATE' and old.status in ('in_magazzino','in_cantiere','disponibile') and old.order_id is not distinct from new.order_id then return new;end if;
  select id,company_id into oid,cid from public.orders where id=new.order_id and deleted_at is null;
 elsif tg_table_name in ('purchase_order_items','ddt_consegne') then
  -- L'arrivo vero: ordine d'acquisto o bolla. Lo stato scritto sulla riga non lo toccano.
  select o.id,o.company_id into oid,cid from public.order_items i join public.orders o on o.id=i.order_id
   where i.id=new.order_item_id and i.natura_riga='materiale' and o.deleted_at is null;
  if oid is null then return new;end if;
 else
  if new.deleted_at is not null then return new;end if;
  oid:=new.id;cid:=new.company_id;
 end if;
 for ev,owner in select r.event,r.owner_id from public.order_task_rules r join public.profiles p on p.id=r.owner_id and p.company_id=r.company_id
  join public.user_roles u on u.user_id=p.id and u.role::text='company_admin'
  where r.company_id=cid and p.deleted_at is null and not coalesce(p.is_blocked,false)
  and (r.event='material' and tg_table_name<>'orders' or r.event in ('deposit','closed') and tg_table_name='orders')
 loop
  memo:=null;
  if ev='deposit' then
   if new.deposit_paid is not true then continue;end if;
   if tg_op='UPDATE' and old.deposit_paid is true then continue;end if;
   subject:='Acconto ricevuto · Verificare e avviare gli approvvigionamenti';
  elsif ev='closed' then
   if tg_op='UPDATE' and old.current_status_id is not distinct from new.current_status_id then continue;end if;
   if not exists(select from public.order_statuses where company_id=cid and id=new.current_status_id and lower(trim(name)) in ('concluso','conclusa','chiuso','chiusa','completato','completata','fine lavori','lavori conclusi')) then continue;end if;
   subject:='Fine lavori · Controllare consegna e fatturazione';
   memo:=E'☐ Fotografie e verbale\n☐ Firma del cliente\n☐ Saldo e fattura';
  else subject:='Materiale disponibile · Verificare quantità e pianificare la posa';
  end if;
  insert into public.order_task_runs(company_id,event,origin,occurrence) values(cid,ev,oid,'once') on conflict do nothing;
  if found then
   insert into public.tasks(company_id,order_id,title,notes,created_by,assigned_to,priority,status,category,due_date)
   values(cid,oid,subject,memo,owner,owner,'alta','da_fare','ordini',(now() at time zone 'Europe/Rome')::date+1);
  end if;
 end loop;
 return new;
exception when others then
 raise warning 'order_task_event % failed (%)',tg_table_name,sqlstate;
 return new;
end $$;
revoke all on function public.order_task_event() from public,anon,authenticated;

drop trigger if exists order_task_arrivo on public.purchase_order_items;
create trigger order_task_arrivo after update of quantity_received on public.purchase_order_items for each row
 when (new.order_item_id is not null and coalesce(new.quantity_received,0) > coalesce(old.quantity_received,0))
 execute function public.order_task_event();
drop trigger if exists order_task_arrivo on public.ddt_consegne;
create trigger order_task_arrivo after insert on public.ddt_consegne for each row
 when (new.order_item_id is not null and new.tipo='ingresso')
 execute function public.order_task_event();
