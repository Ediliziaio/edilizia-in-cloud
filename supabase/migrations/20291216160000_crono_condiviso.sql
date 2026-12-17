create table public.crono_impostazioni (
 order_id uuid primary key references public.orders(id) on delete cascade,
 giorni integer[] not null default '{1,2,3,4,5}',
 revisione integer not null default 0
);
create table public.crono_precedenze (
 order_id uuid not null references public.crono_impostazioni(order_id) on delete cascade,
 fase uuid primary key references public.order_work_phases(id) on delete cascade,
 dopo uuid not null references public.order_work_phases(id) on delete cascade,
 check(fase<>dopo)
);
create index crono_precedenze_ordine on public.crono_precedenze(order_id);
create index crono_precedenze_dopo on public.crono_precedenze(dopo);
alter table public.crono_impostazioni enable row level security;
alter table public.crono_precedenze enable row level security;
revoke all on public.crono_impostazioni,public.crono_precedenze from public,anon,authenticated;
grant select on public.crono_impostazioni,public.crono_precedenze to authenticated;
create policy crono_lettura on public.crono_impostazioni for select to authenticated using (
 exists(select 1 from public.orders o where o.id=crono_impostazioni.order_id and o.deleted_at is null
 and public.has_permission_for_company(auth.uid(),'can_view_orders',o.company_id)
 and public.check_staff_visibility(auth.uid(),o.assigned_to)));
create policy crono_link_lettura on public.crono_precedenze for select to authenticated using (
 exists(select 1 from public.crono_impostazioni i where i.order_id=crono_precedenze.order_id));

create function public.crono_modifica(p_ordine uuid,p_versione integer,p_giorni integer[],p_fase uuid,p_dopo uuid)
returns integer language plpgsql security definer set search_path='' set lock_timeout='3s' as $$
declare azienda uuid; assegnato uuid; versione integer;
begin
 select company_id,assigned_to into azienda,assegnato from public.orders where id=p_ordine and deleted_at is null for update;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or public.has_permission_for_company(auth.uid(),'can_edit_orders',azienda) is not true
    or public.has_permission_for_company(auth.uid(),'can_view_orders',azienda) is not true
    or public.check_staff_visibility(auth.uid(),assegnato) is not true
 then raise exception 'Modifica non autorizzata' using errcode='42501';end if;
 perform public.assert_company_access(azienda);
 insert into public.crono_impostazioni(order_id) values(p_ordine) on conflict do nothing;
 update public.crono_impostazioni set revisione=revisione+1 where order_id=p_ordine and revisione=p_versione returning revisione into versione;
 if not found then raise exception 'Piano modificato da un altro operatore. Riprova.'; end if;
 if p_giorni is not null then
   if p_fase is not null or p_dopo is not null or cardinality(p_giorni) not between 1 and 7 or array_ndims(p_giorni)<>1
     or cardinality(p_giorni)<>(select count(distinct x) from unnest(p_giorni) x where x between 0 and 6)
   then raise exception 'Giorni non validi';end if;
   update public.crono_impostazioni set giorni=p_giorni where order_id=p_ordine;
 else
   if p_fase is null or p_fase=p_dopo or
     (select count(*) from public.order_work_phases where order_id=p_ordine and company_id=azienda and id in (p_fase,p_dopo))<>(case when p_dopo is null then 1 else 2 end)
   then raise exception 'Fase non valida';end if;
   delete from public.crono_precedenze where order_id=p_ordine and fase=p_fase;
   if p_dopo is not null then
     if exists(with recursive catena(id) as (select p_dopo union select c.dopo from public.crono_precedenze c join catena a on c.fase=a.id where c.order_id=p_ordine) select 1 from catena where id=p_fase)
     then raise exception 'Dipendenza circolare. Scegli un’altra fase.';end if;
     insert into public.crono_precedenze(order_id,fase,dopo) values(p_ordine,p_fase,p_dopo);
   end if;
 end if;
 insert into public.commessa_campo_sync(order_id,company_id) values(p_ordine,azienda)
 on conflict(order_id) do update set company_id=excluded.company_id,revisione=commessa_campo_sync.revisione+1,aggiornato_il=clock_timestamp();
 return versione;
end $$;
revoke all on function public.crono_modifica(uuid,integer,integer[],uuid,uuid) from public,anon;
grant execute on function public.crono_modifica(uuid,integer,integer[],uuid,uuid) to authenticated;
notify pgrst,'reload schema';
