-- Solo residui comuni nella stima per unità. Nessuna riscrittura di costi o vendite.
set local lock_timeout = '3s';
alter table public.generale_piano_versioni add column criteri_residui jsonb not null default '{}';

create function private.salva_criteri_residui(p_generale uuid, p_versione uuid, p_prima jsonb, p_criteri jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  azienda uuid := public.get_order_company_id(p_generale);
  utente uuid := auth.uid();
begin
  if utente is null or azienda is null or public.utente_bloccato() is not false
    or public.puo_modificare_commessa(p_generale) is not true
    or public.has_permission_for_company(utente,'can_view_orders',azienda) is not true
    or public.has_permission_for_company(utente,'can_view_order_amounts',azienda) is not true
    or public.has_permission_for_company(utente,'can_view_costs',azienda) is not true
    or public.has_permission_for_company(utente,'can_view_margins',azienda) is not true
    or public.has_permission_for_company(utente,'can_edit_orders',azienda) is not true
    or private.commercial_rpc_restricted(null::uuid,array[p_generale]) is not false then
    raise exception 'Modifica del riparto non consentita.' using errcode='42501';
  end if;
  perform private.commercial_rpc_assert_legacy(null::uuid,array[p_generale]);
  if jsonb_typeof(p_criteri) is distinct from 'object' then
    raise exception 'Riparto non valido.' using errcode='22023';
  end if;
  if exists (select 1 from jsonb_each_text(p_criteri)
    where key not in ('terreno','oneri','progettazione','costruzione','materiali','manodopera','subappalti','noli',
      'sicurezza','allacci','commercializzazione','finanziari','generali','imprevisti','iva','altri_costi')
    or value is null or value not in ('mq','millesimi','uguale','prezzo')) then
    raise exception 'Categoria o criterio non valido.' using errcode='22023';
  end if;
  update public.generale_piano_versioni v set criteri_residui=p_criteri, updated_at=now()
    where v.id=p_versione and v.generale_id=p_generale and v.company_id=azienda
      and v.stato='bozza' and v.criteri_residui=p_prima
      and exists(select from public.orders g where g.id=p_generale and g.company_id=azienda
        and g.workflow_kind='generale' and g.deleted_at is null);
  if not found then
    raise exception 'Bozza non modificabile o riparto cambiato. Ricarica il piano.' using errcode='P0002';
  end if;
end $$;

create function public.generale_riparto_residui(p_generale uuid, p_versione uuid, p_prima jsonb, p_criteri jsonb)
returns void language sql security invoker set search_path = '' as $$
  select private.salva_criteri_residui(p_generale,p_versione,p_prima,p_criteri)
$$;
revoke all on function private.salva_criteri_residui(uuid,uuid,jsonb,jsonb) from public, anon;
revoke all on function public.generale_riparto_residui(uuid,uuid,jsonb,jsonb) from public, anon;
grant execute on function private.salva_criteri_residui(uuid,uuid,jsonb,jsonb) to authenticated;
grant execute on function public.generale_riparto_residui(uuid,uuid,jsonb,jsonb) to authenticated;
