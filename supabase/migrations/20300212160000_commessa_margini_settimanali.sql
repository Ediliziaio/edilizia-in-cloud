-- Ultima osservazione disponibile della settimana italiana, senza riempire i vuoti.
-- Nessuna lettura diretta dello storico delle automazioni da parte del browser.
create or replace function public.commessa_margini_settimanali(p_company uuid,p_order uuid)
returns table(giorno date,margine numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (auth.uid() is not null and p_company = public.get_my_company_id()
    and public.puo_vedere_commessa(p_order)
    and public.puo_vedere_costi(p_company)
    and private.office_company_rights(p_company) @> '{"costs":true,"margins":true,"amounts":true}'::jsonb
    and public.has_permission_for_company(auth.uid(),'can_view_margins',p_company)
    and public.has_permission_for_company(auth.uid(),'can_view_order_amounts',p_company)
    and exists(select from public.orders o where o.company_id=p_company and o.id=p_order and o.deleted_at is null)
  ) is not true then
    raise exception 'Commessa non disponibile' using errcode='42501';
  end if;
  return query
    select distinct on (date_trunc('week',s.giorno::timestamp)) s.giorno,s.margine
    from public.ordine_margine_storico s
    where s.company_id=p_company and s.order_id=p_order
      and s.giorno between date_trunc('week',statement_timestamp() at time zone 'Europe/Rome')::date - 77
        and (statement_timestamp() at time zone 'Europe/Rome')::date
    order by date_trunc('week',s.giorno::timestamp) desc, s.giorno desc;
end;
$$;
revoke all on function public.commessa_margini_settimanali(uuid,uuid) from public,anon;
grant execute on function public.commessa_margini_settimanali(uuid,uuid) to authenticated;
