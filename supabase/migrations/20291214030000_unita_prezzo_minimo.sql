-- La lettura utilizza le stesse policy RLS del listino. Nessun aggiornamento dello storico.
set local lock_timeout = '3s';
alter table public.unita_immobiliari add column prezzo_minimo numeric(14,2)
  check (prezzo_minimo >= 0);
comment on column public.unita_immobiliari.prezzo_minimo is
  'Soglia commerciale netta prima delle varianti. NULL se non impostata.';

create function private.imposta_minimo_unita(p_generale uuid, p_unita uuid, p_minimo numeric, p_prima numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  azienda uuid := public.get_order_company_id(p_generale);
  utente uuid := auth.uid();
begin
  if utente is null or azienda is null or public.utente_bloccato() is not false
    or public.has_permission_for_company(utente,'can_view_orders',azienda) is not true
    or public.has_permission_for_company(utente,'can_view_order_amounts',azienda) is not true
    or public.has_permission_for_company(utente,'can_edit_orders',azienda) is not true
    or private.commercial_rpc_restricted(null::uuid,array[p_generale,p_unita]) is not false then
    raise exception 'Modifica del minimo non consentita.' using errcode='42501';
  end if;
  perform private.commercial_rpc_assert_legacy(null::uuid,array[p_generale,p_unita]);
  if p_minimo < 0 or p_minimo >= 1000000000000 or p_minimo <> round(p_minimo,2) then
    raise exception 'Prezzo minimo non valido.' using errcode='22023';
  end if;
  update public.unita_immobiliari u
    set prezzo_minimo=p_minimo, updated_at=now()
    from public.orders f join public.orders g on g.id=f.commessa_generale_id
    join public.commesse_generali cg on cg.order_id=g.id
    where u.order_id=p_unita and f.id=u.order_id and g.id=p_generale
      and u.company_id=azienda and f.company_id=azienda and g.company_id=azienda
      and u.divisa_il is null and f.deleted_at is null and g.deleted_at is null
      and u.prezzo_minimo is not distinct from p_prima;
  if not found then
    raise exception 'Unità non disponibile o prezzo cambiato. Ricarica prima di riprovare.' using errcode='P0002';
  end if;
end $$;

create function public.generale_unita_minimo(p_generale uuid, p_unita uuid, p_minimo numeric, p_prima numeric)
returns void language sql security invoker set search_path = '' as $$
  select private.imposta_minimo_unita(p_generale,p_unita,p_minimo,p_prima)
$$;
revoke all on function private.imposta_minimo_unita(uuid,uuid,numeric,numeric) from public, anon;
revoke all on function public.generale_unita_minimo(uuid,uuid,numeric,numeric) from public, anon;
grant execute on function private.imposta_minimo_unita(uuid,uuid,numeric,numeric) to authenticated;
grant execute on function public.generale_unita_minimo(uuid,uuid,numeric,numeric) to authenticated;
