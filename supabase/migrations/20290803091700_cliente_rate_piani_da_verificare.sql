-- Il portale riceve solo le proprie commesse, con lo stesso perimetro di
-- cliente_rate_commesse. Il segnale non espone importi o altre commesse.
create or replace function public.cliente_rate_piani_da_verificare(p_order_id uuid default null)
returns table(order_id uuid,company_id uuid,da_verificare boolean)
language plpgsql stable security definer set search_path='' as $$
declare ristretta boolean:=false; aziende_con_importi uuid[];
begin
 if auth.uid() is null or public.utente_bloccato() then
  raise exception 'Accesso richiesto' using errcode='42501';
 end if;
 if to_regclass('private.commercial_rpc_versions') is not null then
  ristretta:=private.commercial_rpc_restricted(null::uuid,array[p_order_id]);
  if ristretta and current_setting('role',true) is distinct from 'authenticated' then
   raise exception 'Accesso richiesto' using errcode='42501';
  end if;
  if ristretta then
   -- La policy office_financial_select di orders vale nel ramo RLS del portale.
   select coalesce(array_agg(c.company_id),'{}'::uuid[]) into aziende_con_importi from (
    select distinct o.company_id from public.orders o where o.customer_id=auth.uid()
     and o.deleted_at is null and (p_order_id is null or o.id=p_order_id)) c
   where coalesce((private.office_company_rights(c.company_id)->>'amounts')::boolean,false);
  end if;
 end if;
 return query
 with mie as materialized (
  select o.id,o.company_id from public.orders o
  where o.customer_id=auth.uid() and o.deleted_at is null
    and (p_order_id is null or o.id=p_order_id)
    and coalesce(public.user_can_access_company(o.company_id),false)
    and (not ristretta or o.company_id=any(aziende_con_importi))
    and private.fattura_commessa_commerciale_visibile(o.company_id,o.id)

 ), aziende as materialized (select distinct m.company_id from mie m),
 eff as materialized (
  select r.* from aziende a cross join lateral public.rate_importi(a.company_id) r
  join mie m on m.id=r.order_id
 ), anomalie as (
  select distinct i.order_id from public.order_installments i
  join mie m on m.id=i.order_id
  left join eff e on e.installment_id=i.id and e.order_id=i.order_id
  where private.fattura_riga_commerciale_visibile(m.company_id,to_jsonb(i)) is not true
    or (i.documento_quota_lorda is not null
    and (e.importo is null or round(i.documento_quota_lorda,2) is distinct from round(i.amount,2)
      or round(i.documento_quota_lorda,2) is distinct from round(e.importo,2)))
    or private.rata_fattura_da_verificare(m.company_id,i.order_id,i.documento_fiscale_id)
    or private.rata_documento_condiviso_senza_quota(i.id,i.documento_fiscale_id,i.documento_quota_lorda)
 )
 select m.id,m.company_id,(a.order_id is not null) from mie m left join anomalie a on a.order_id=m.id;
end $$;
revoke all on function public.cliente_rate_piani_da_verificare(uuid) from public,anon;
grant execute on function public.cliente_rate_piani_da_verificare(uuid) to authenticated;

-- Una sola lettura coerente: rate e segnali condividono lo snapshot dello
-- statement. Se una delle due letture fallisce non restituiamo dati parziali.
create or replace function public.cliente_rate_con_verifica(p_order_id uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 with piani as materialized (select * from public.cliente_rate_piani_da_verificare(p_order_id)),
 rate as materialized (
  select r.* from public.cliente_rate_commesse(p_order_id) r
  join piani p on p.order_id=r.order_id and p.company_id=r.company_id and not p.da_verificare
 )
 select jsonb_build_object(
  'rate',coalesce((select jsonb_agg(to_jsonb(r)) from rate r),'[]'::jsonb),
  'piani',coalesce((select jsonb_agg(to_jsonb(p)) from piani p),'[]'::jsonb)
 );
$$;
revoke all on function public.cliente_rate_con_verifica(uuid) from public,anon;
grant execute on function public.cliente_rate_con_verifica(uuid) to authenticated;
