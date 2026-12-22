-- Una generale nel cestino nasconde le figlie dal primo livello.
create or replace function private.verifica_generale_attiva()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and old.workflow_kind='generale' and new.deleted_at is not null and old.deleted_at is null
     and exists(select from public.orders where company_id=old.company_id and commessa_generale_id=old.id and deleted_at is null) then
    raise exception 'Scollega le commesse attive prima di eliminare la generale.' using errcode='23514';
  end if;
  if new.deleted_at is null and new.commessa_generale_id is not null then
    perform 1 from public.orders where id=new.commessa_generale_id and company_id=new.company_id
      and workflow_kind='generale' and deleted_at is null for share;
    if not found then raise exception 'La commessa generale non è disponibile.' using errcode='23514'; end if;
  end if;
  return new;
end $$;
revoke all on function private.verifica_generale_attiva() from public;
drop trigger if exists verifica_generale_attiva on public.orders;
create trigger verifica_generale_attiva before insert or update of deleted_at,commessa_generale_id
on public.orders for each row execute function private.verifica_generale_attiva();
-- Rimuove solo il riferimento a generali eliminate della stessa azienda.
update public.orders f set commessa_generale_id=null, updated_at=now()
from public.orders g where f.commessa_generale_id=g.id and f.company_id=g.company_id
and f.deleted_at is null and f.workflow_kind='commessa' and g.workflow_kind='generale' and g.deleted_at is not null;
