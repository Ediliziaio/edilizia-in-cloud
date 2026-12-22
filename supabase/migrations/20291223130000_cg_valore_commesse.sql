create or replace function public.cg_valore_commesse(p_company_id uuid)
returns table (order_id uuid, valore numeric)
language plpgsql
stable
security definer
set search_path = ''
as $f$
declare
  diritti jsonb;
begin
  if public.utente_e_cliente_esterno() or not public.user_can_access_company(p_company_id) then
    raise exception 'Azienda non disponibile' using errcode = '42501';
  end if;
  diritti := coalesce(private.office_company_rights(p_company_id), '{}'::jsonb);
  if not (coalesce((diritti->>'amounts')::boolean, false) and coalesce((diritti->>'costs')::boolean, false)) then
    raise exception 'Importi e costi non consentiti' using errcode = '42501';
  end if;
  return query
    select o.id, o.total_amount
      from public.orders o
     where o.company_id = p_company_id
       and o.deleted_at is null
       and coalesce(o.total_amount, 0) > 0;
end
$f$;

revoke all on function public.cg_valore_commesse(uuid) from public, anon;
grant execute on function public.cg_valore_commesse(uuid) to authenticated, service_role;
