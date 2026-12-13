-- Gli incassi legacy leggono il totale del documento. Senza attribuzione
-- intera certa alla commessa, non si può interpretare quel totale come rata.
create or replace function private.rata_fattura_da_verificare(p_company uuid,p_order uuid,p_documento uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select p_documento is not null and not exists (
  select 1 from public.documenti_fiscali d
  cross join lateral private.fattura_quota_stato(p_company,d.id,p_order) s
  where d.id=p_documento and d.company_id=p_company and d.deleted_at is null
  and d.totale_documento is not null and abs(d.totale_documento)>0
  and coalesce(d.stato::text,'') not in ('annullata','annullato','cancelled','canceled','void','deleted','stornata','rifiutata','in_invio','errore')
  and (s.stato='intera' or (s.stato='quota' and round(s.importo,2)=round(abs(d.totale_documento),2)))
 )
$$;
revoke all on function private.rata_fattura_da_verificare(uuid,uuid,uuid) from public,anon,authenticated;

-- Una rata senza quota non distingue il proprio incasso da quello destinato
-- ad altre rate dello stesso documento; il piano richiede verifica.
create or replace function private.rata_documento_condiviso_senza_quota(p_rata uuid,p_documento uuid,p_quota numeric)
returns boolean language sql stable security definer set search_path='' as $$
 select p_documento is not null and exists(
  select 1 from public.order_installments j
  where j.documento_fiscale_id=p_documento
    and j.id<>p_rata and (p_quota is null or j.documento_quota_lorda is null)
 )
$$;
revoke all on function private.rata_documento_condiviso_senza_quota(uuid,uuid,numeric) from public,anon,authenticated;

-- Segnala solo l'esistenza di assegnazioni di rata ambigue alla commessa
-- autorizzata; non rivela importi, documenti o altre commesse.
create or replace function public.rate_piano_da_verificare(p_company uuid,p_order uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
   or public.user_can_access_company(p_company) is not true
   or not exists(select 1 from public.orders o where o.id=p_order and o.company_id=p_company
     and o.deleted_at is null and private.office_visible_order(o.id)
     and private.fattura_commessa_commerciale_visibile(p_company,o.id))
   or not (coalesce((private.office_order_rights(p_order)->>'amounts')::boolean,false)
     or public.puo_gestire_documento_fiscale(p_company,'fattura')) then
  raise exception 'Commessa non disponibile' using errcode='42501';
 end if;
 return exists(with eff as materialized (select ri.* from public.rate_importi(p_company) ri where ri.order_id=p_order)
   select 1 from public.order_installments i left join eff on eff.installment_id=i.id
   where i.order_id=p_order and (
     (i.documento_quota_lorda is not null and (eff.importo is null or round(i.documento_quota_lorda,2) is distinct from round(i.amount,2)
       or round(i.documento_quota_lorda,2) is distinct from round(eff.importo,2)))
     or private.rata_fattura_da_verificare(p_company,i.order_id,i.documento_fiscale_id)
     or private.rata_documento_condiviso_senza_quota(i.id,i.documento_fiscale_id,i.documento_quota_lorda)));

end $$;
revoke all on function public.rate_piano_da_verificare(uuid,uuid) from public,anon;
grant execute on function public.rate_piano_da_verificare(uuid,uuid) to authenticated;
