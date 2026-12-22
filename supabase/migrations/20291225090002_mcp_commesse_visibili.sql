-- La lettura dello staff passa dal token personale, con RLS e controllo
-- della singola commessa. Non conferisce diritti di lettura sulle tabelle.
set local lock_timeout='3s';
create or replace function public.mcp_commesse_visibili(
  p_company uuid, p_query text, p_status text, p_posizione integer, p_limite integer
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  u uuid := auth.uid();
  solo_mie boolean;
  importi boolean;
begin
  if u is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.utente_bloccato() or public.has_permission_for_company(u,'can_view_orders',p_company) is not true then
    raise exception 'Ricerca non autorizzata' using errcode='42501';
  end if;
  select bool_or(sp.only_assigned),bool_and(sp.can_view_order_amounts is true)
    into solo_mie,importi from public.staff_permissions sp
    where sp.user_id=u and sp.company_id=p_company and sp.can_view_orders is true;
  if importi is null then raise exception 'Ricerca non autorizzata' using errcode='42501';end if;
  return (select coalesce(jsonb_agg(r.dati order by r.created_at desc,r.id),'[]'::jsonb) from (
    select o.id,o.created_at,
      jsonb_build_object('id',o.id,'order_code',o.order_code,'description',o.description,
        'status',o.status,'percentuale_avanzamento',o.percentuale_avanzamento,
        'work_start_date',o.work_start_date,'work_end_date',o.work_end_date)
      || case when importi then jsonb_build_object('total_amount',o.total_amount) else '{}'::jsonb end dati
    from public.orders_visibili o where o.company_id=p_company and o.deleted_at is null
      and (not coalesce(solo_mie,false) or o.assigned_to=u)
      and public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id) is true
      and (p_status is null or o.status=p_status)
      and (p_query is null or strpos(lower(o.order_code),lower(p_query))>0
           or strpos(lower(o.description),lower(p_query))>0)
    order by o.created_at desc,o.id
    limit least(greatest(p_limite,1),50)+1 offset greatest(p_posizione,0)
  ) r);
end $$;
revoke all on function public.mcp_commesse_visibili(uuid,text,text,integer,integer) from public,anon;
grant execute on function public.mcp_commesse_visibili(uuid,text,text,integer,integer) to authenticated;
notify pgrst,'reload schema';
