-- Riepilogo delle sole quote effettivamente riferite all'ordine. Le fatture
-- restano protette dalle stesse autorizzazioni della relativa anagrafica.
create or replace function public.oda_fatture_ricezioni_riepilogo(p_oda uuid)
returns table(fattura_id uuid, imponibile numeric, da_verificare boolean)
language plpgsql stable security definer set search_path = '' as $$
declare azienda uuid;
begin
 select po.company_id into azienda from public.purchase_orders po where po.id=p_oda;
 if azienda is null or auth.uid() is null or coalesce(public.utente_bloccato(),true)
   or coalesce(public.utente_e_cliente_esterno(),true)
   or not coalesce(public.user_can_access_company(azienda),false)
   or azienda is distinct from public.get_my_company_id()
   or not coalesce(public.puo_vedere_documenti_fornitore(),false)
   or not (coalesce(public.utente_super_admin(),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_costs',azienda),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',azienda),false)) then
  raise exception 'Ordine non accessibile.' using errcode='42501';
 end if;
 if exists (select 1 from public.warehouse_oda_scan_receipts_v3 r
   where r.company_id=azienda and r.purchase_order_id=p_oda
   and (exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=azienda and q.ricezione_id=r.id)
     or exists(select 1 from public.ricezione_autonoma_ddt_quote q
       join public.ddt_righe dr on dr.id=q.ddt_riga_id and dr.company_id=q.company_id
       join public.fattura_ddt fd on fd.ddt_ricezione_id=dr.ddt_ricezione_id and fd.company_id=dr.company_id
       where q.company_id=azienda and q.ricezione_id=r.id))
   and not coalesce(public.warehouse_location_allowed_v3(azienda,r.warehouse_id),false)) then
  raise exception 'Ricezioni non accessibili.' using errcode='42501';
 end if;
 return query
 with dirette as (
  select q.fattura_id, sum((q.quantita-coalesce(z.quantita,0))*q.prezzo_unitario) netto,
   bool_or(coalesce(z.quantita,0)>0) incerta
  from public.fattura_ricezione_autonoma_quote q
  join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
  left join lateral (select sum(t.quantita) quantita from public.fattura_ricezione_autonoma_rettifiche t where t.company_id=q.company_id and t.quota_id=q.id) z on true
  where q.company_id=azienda and rec.purchase_order_id=p_oda
  group by q.fattura_id
 ), ddt as (
  select fd.fattura_ricevuta_id fattura_id,
   sum(case when v.quantita=r.quantita and c.quantita=r.quantita then q.quantita*v.prezzo_unitario else 0 end) netto,
   bool_or(v.id is null or c.quantita is distinct from r.quantita or v.quantita is distinct from r.quantita
    or (select coalesce(sum(z.quantita),0) from public.ricezione_autonoma_ddt_quote z where z.company_id=q.company_id and z.ddt_riga_id=q.ddt_riga_id)<>r.quantita
    or exists(select 1 from public.fattura_ddt_quantita rett join public.fattura_ddt_quantita orig on orig.id=rett.rettifica_di and orig.company_id=rett.company_id where rett.company_id=q.company_id and orig.ddt_riga=r.id)) incerta
  from public.ricezione_autonoma_ddt_quote q
  join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
  join public.ddt_righe r on r.id=q.ddt_riga_id and r.company_id=q.company_id
  join (select distinct company_id,ddt_ricezione_id,fattura_ricevuta_id from public.fattura_ddt) fd
    on fd.ddt_ricezione_id=r.ddt_ricezione_id and fd.company_id=q.company_id
  left join public.ddt_valorizzazioni v on v.riga_id=r.id and v.fattura_id=fd.fattura_ricevuta_id and v.company_id=q.company_id
  left join lateral (select sum(x.quantita) quantita from public.fattura_ddt_consumi(azienda,array[r.ddt_ricezione_id],null) x where x.riga_id=r.id and x.fattura_id=fd.fattura_ricevuta_id) c on true
  where q.company_id=azienda and rec.purchase_order_id=p_oda
   and not exists(select 1 from public.fattura_ricezione_autonoma_quote fq where fq.company_id=q.company_id and fq.ricezione_id=q.ricezione_id and fq.fattura_id=fd.fattura_ricevuta_id)
  group by fd.fattura_ricevuta_id
 ), tutte as (select * from dirette union all select * from ddt)
 select t.fattura_id, sum(t.netto), bool_or(t.incerta)
 from tutte t join public.fatture_ricevute f on f.id=t.fattura_id and f.company_id=azienda
 where coalesce(f.stato not in ('annullata','scartata','rifiutata','eliminata'),true)
 group by t.fattura_id;
end $$;
revoke all on function public.oda_fatture_ricezioni_riepilogo(uuid) from public,anon;
grant execute on function public.oda_fatture_ricezioni_riepilogo(uuid) to authenticated;
