-- La quantità collegata a un arrivo già registrato copre la riga del DDT,
-- senza creare una nuova consegna o un movimento di magazzino.
create or replace function public.ddt_ricezioni_documentali_riepilogo(p_ddt uuid)
returns table(riga_id uuid, quantita numeric)
language plpgsql stable security definer set search_path = '' as $$
declare azienda uuid;
begin
 select d.company_id into azienda from public.ddt_ricezione d where d.id=p_ddt;
 if azienda is null or auth.uid() is null or coalesce(public.utente_bloccato(),true)
   or coalesce(public.utente_e_cliente_esterno(),true)
   or not coalesce(public.user_can_access_company(azienda),false)
   or not (coalesce(public.e_super_admin_dentro(azienda),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_orders',azienda),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_warehouse',azienda),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',azienda),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',azienda),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_edit_warehouse',azienda),false)) then
  raise exception 'Documento non accessibile.' using errcode='42501';
 end if;
 if exists (
   select 1 from public.ricezione_autonoma_ddt_quote q
   join public.ddt_righe r on r.id=q.ddt_riga_id and r.company_id=q.company_id
   left join public.warehouse_oda_scan_receipts_v3 s on s.id=q.ricezione_id and s.company_id=q.company_id
   where r.ddt_ricezione_id=p_ddt and q.company_id=azienda
     and (s.id is null or not coalesce(public.warehouse_location_allowed_v3(azienda,s.warehouse_id),false))
 ) then
  raise exception 'Ricezioni non accessibili.' using errcode='42501';
 end if;
 return query select q.ddt_riga_id, sum(q.quantita)::numeric
 from public.ricezione_autonoma_ddt_quote q
 join public.ddt_righe r on r.id=q.ddt_riga_id and r.company_id=q.company_id
 where r.ddt_ricezione_id=p_ddt and q.company_id=azienda
 group by q.ddt_riga_id;
end $$;
revoke all on function public.ddt_ricezioni_documentali_riepilogo(uuid) from public,anon;
grant execute on function public.ddt_ricezioni_documentali_riepilogo(uuid) to authenticated;
