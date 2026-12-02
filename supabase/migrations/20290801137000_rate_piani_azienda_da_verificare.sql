-- Restituisce una riga per commessa visibile, con diritto importi o fatturazione.
-- La funzione aziendale rate_importi viene eseguita una sola volta.
create or replace function public.rate_piani_azienda_da_verificare(p_company uuid)
returns table(order_id uuid, da_verificare boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
   or public.user_can_access_company(p_company) is not true then
  raise exception 'Azienda non disponibile' using errcode='42501';
 end if;
 return query
 with visibili as materialized (
  select o.id from public.orders o where o.company_id=p_company and o.deleted_at is null
   and private.office_visible_order(o.id)
   and private.fattura_commessa_commerciale_visibile(p_company,o.id)
   and (coalesce((private.office_order_rights(o.id)->>'amounts')::boolean,false)
     or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))
 ), eff as materialized (
  select ri.installment_id,ri.order_id,ri.importo from public.rate_importi(p_company) ri
  join visibili v on v.id=ri.order_id
 ), anomalie as (
  select distinct i.order_id from public.order_installments i
  join visibili v on v.id=i.order_id
  left join eff on eff.installment_id=i.id and eff.order_id=i.order_id
  where (i.documento_quota_lorda is not null
    and (eff.importo is null or round(i.documento_quota_lorda,2) is distinct from round(i.amount,2)
      or round(i.documento_quota_lorda,2) is distinct from round(eff.importo,2)))
    or private.rata_fattura_da_verificare(p_company,i.order_id,i.documento_fiscale_id)
    or private.rata_documento_condiviso_senza_quota(i.id,i.documento_fiscale_id,i.documento_quota_lorda)
 )
 select v.id,(a.order_id is not null) from visibili v left join anomalie a on a.order_id=v.id;
end $$;
revoke all on function public.rate_piani_azienda_da_verificare(uuid) from public,anon;
grant execute on function public.rate_piani_azienda_da_verificare(uuid) to authenticated;
