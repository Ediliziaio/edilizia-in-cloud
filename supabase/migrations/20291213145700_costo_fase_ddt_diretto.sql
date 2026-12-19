-- Sostituzione gestionale del solo importo di acquisto interamente riconciliato.
-- Prezzo contrattuale, tariffa al cliente e registri fisici rimangono invariati.
set local lock_timeout='3s';
create or replace function public.costi_fase_ddt_diretto(p_order_id uuid)
returns table(acquisto uuid, quantita numeric, importo numeric)
language plpgsql stable security definer set search_path='' as $$
declare azienda uuid;
begin
  select o.company_id into azienda from public.orders o where o.id=p_order_id and o.deleted_at is null;
  if (azienda is not null and auth.uid() is not null and not public.utente_bloccato()
    and not public.utente_e_cliente_esterno() and public.user_can_access_company(azienda)
    and azienda=public.get_my_company_id() and public.puo_vedere_commessa(p_order_id)
    and public.puo_vedere_documenti_fornitore()
    and public.has_permission_for_company(auth.uid(),'can_view_costs',azienda)) is not true then
    return;
  end if;
  return query
    select i.id, i.quantity::numeric, round(i.quantity*v.prezzo_unitario,2)
    from public.purchase_orders po
    join public.purchase_order_items i on i.purchase_order_id=po.id and i.company_id=azienda
    join public.order_items oi on oi.id=i.order_item_id and oi.order_id=p_order_id
    join public.ddt_consegne c on c.purchase_order_item_id=i.id and c.company_id=azienda
      and c.order_id=p_order_id and c.order_item_id=oi.id and c.destinazione='cantiere' and c.tipo='ingresso'
    join public.ddt_righe r on r.id=c.riga_id and r.ddt_ricezione_id=c.ddt_id and r.company_id=azienda
    join public.ddt_valorizzazioni v on v.riga_id=r.id and v.ddt_id=c.ddt_id and v.company_id=azienda
    join public.fatture_ricevute f on f.id=v.fattura_id and f.company_id=azienda and f.fornitore_id=po.supplier_id
    where po.company_id=azienda and po.order_id=p_order_id
      and i.quantity>0 and i.quantity_received=i.quantity and c.quantita=i.quantity
      and r.quantita=i.quantity and v.quantita=i.quantity and v.prezzo_unitario>0
      and public.ddt_unita(public.unita_confrontabile(i.unit_of_measure))=public.ddt_unita(public.unita_confrontabile(r.unita_misura))
      and public.ddt_unita(public.unita_confrontabile(i.unit_of_measure))=public.ddt_unita(public.unita_confrontabile(oi.unita_misura))
      and exists(select from public.fattura_ddt fd where fd.company_id=azienda
        and fd.ddt_ricezione_id=c.ddt_id and fd.fattura_ricevuta_id=v.fattura_id)
      and not exists(select from public.ddt_consegne z where z.company_id=azienda and z.id<>c.id
        and (z.purchase_order_item_id=i.id or z.consegna_origine_id=c.id or z.riga_id=r.id))
      and not exists(select from public.fattura_ddt_quantita rett join public.fattura_ddt_quantita orig
        on orig.id=rett.rettifica_di and orig.company_id=rett.company_id
        where rett.company_id=azienda and orig.ddt_riga=c.riga_id)
      and not exists(select from public.ddt_valorizzazioni altra where altra.company_id=azienda
        and altra.riga_id=r.id and altra.fattura_id<>v.fattura_id)
    order by i.id;
end $$;
revoke all on function public.costi_fase_ddt_diretto(uuid) from public,anon;
grant execute on function public.costi_fase_ddt_diretto(uuid) to authenticated;
