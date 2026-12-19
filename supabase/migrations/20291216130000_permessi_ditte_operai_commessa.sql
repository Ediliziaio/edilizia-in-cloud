begin;
alter table public.companies add column if not exists brand_logo_dark_url text;

-- Le regole esistenti continuano a verificare azienda, blocchi e visibilità commerciale.
drop policy if exists permesso_ditta_select on public.subappaltatori_sicurezza;
create policy permesso_ditta_select on public.subappaltatori_sicurezza
as restrictive for select to authenticated using (
  public.has_permission_for_company(auth.uid(),'can_view_subappaltatori',company_id)
  or public.has_permission_for_company(auth.uid(),'can_view_sicurezza_cantiere',company_id)
  or public.has_permission_for_company(auth.uid(),'can_view_subappaltatori_amministrazione',company_id)
);

do $$
declare
  azione text;
  limite text := '(public.utente_sola_lettura(company_id) is false
    and public.has_permission_for_company(auth.uid(), ''can_view_subappaltatori'', company_id) is true
    and public.has_permission_for_company(auth.uid(), ''can_edit_orders'', company_id) is true)';
begin
  foreach azione in array array['insert','update','delete'] loop
    execute format('drop policy if exists %I on public.subappaltatori_sicurezza','permesso_ditta_'||azione);
    execute format('create policy %I on public.subappaltatori_sicurezza as restrictive for %s to authenticated %s %s',
      'permesso_ditta_'||azione, azione,
      case when azione <> 'insert' then 'using '||limite else '' end,
      case when azione <> 'delete' then 'with check '||limite else '' end);
  end loop;
end $$;

create or replace function public.commessa_operai_assegnabili(p_order_id uuid, p_company_id uuid)
returns table(id uuid, first_name text, last_name text, user_id uuid)
language sql stable security definer set search_path = '' as $$
  select e.id,e.first_name::text,e.last_name::text,e.user_id
  from public.employees e
  where e.company_id=p_company_id and e.is_active is true
    and auth.uid() is not null
    and public.user_can_access_company(p_company_id) is true
    and public.utente_bloccato() is false
    and public.utente_sola_lettura(p_company_id) is false
    and public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company_id) is true
    and exists (select 1 from public.orders o where o.id=p_order_id and o.company_id=p_company_id
      and o.deleted_at is null and public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id))
  order by e.last_name,e.first_name,e.id
$$;
revoke all on function public.commessa_operai_assegnabili(uuid,uuid) from public,anon;
grant execute on function public.commessa_operai_assegnabili(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
