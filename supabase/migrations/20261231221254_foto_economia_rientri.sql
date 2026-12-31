-- Un solo snapshot MVCC per le basi del margine. Nessuna tabella di cache.
-- Funzione invoker: restano in vigore le policy aziendali e i filtri delle RPC originali.
create or replace function public.foto_economia_commessa(p_company uuid, p_order uuid)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $foto$
declare
  risultato jsonb;
begin
  if (auth.uid() is not null and p_company = public.get_my_company_id()
    and public.puo_vedere_commessa(p_order)
    and public.puo_vedere_costi(p_company)
    and public.has_permission_for_company(auth.uid(),'can_view_margins',p_company)
    and public.has_permission_for_company(auth.uid(),'can_view_order_amounts',p_company)
    and exists(select from public.orders o where o.company_id=p_company and o.id=p_order and o.deleted_at is null)
  ) is not true then
    raise exception 'Commessa non disponibile' using errcode='42501';
  end if;

  with ordini as materialized (
    select p.id,p.subtotal,p.issue_date,p.oda_number,p.supplier_id,
      case when s.id is not null then jsonb_build_object('name',s.name,'tipo',s.tipo) end suppliers
    from public.purchase_orders p left join public.suppliers s on s.id=p.supplier_id and s.company_id=p_company
    where p.company_id=p_company and p.order_id=p_order and p.status in ('inviato','confermato','parziale','ricevuto')
  ), costi as materialized (
    select c.id,c.purchase_order_id,c.amount from public.company_costs c
    join ordini o on o.id=c.purchase_order_id where c.company_id=p_company and c.annullato_il is null
  ), documenti as materialized (
    select f.company_cost_id,f.data_fattura,f.imponibile_totale,f.tipo_documento,f.stato
    from public.fatture_ricevute f join costi c on c.id=f.company_cost_id where f.company_id=p_company
  ), quote as (
    select q.id,q.purchase_order_id,q.importo,
      jsonb_build_object('id',f.id,'numero_fattura',f.numero_fattura,'data_fattura',f.data_fattura,
        'iva_totale',f.iva_totale,'totale_documento',f.totale_documento,'imponibile_totale',f.imponibile_totale,
        'tipo_documento',f.tipo_documento,'stato',f.stato,'company_cost_id',f.company_cost_id) fattura
    from public.fattura_ricevuta_ordini q
    join ordini o on o.id=q.purchase_order_id
    join public.fatture_ricevute f on f.id=q.fattura_id and f.company_id=p_company
    join public.company_costs c on c.id=f.company_cost_id and c.company_id=p_company and c.annullato_il is null
    where q.company_id=p_company
  ), altre as (
    -- Di un altro ordine serve solo la quota da togliere dal costo condiviso.
    select f.company_cost_id,sum(q.importo) importo
    from costi c join public.fatture_ricevute f on f.company_cost_id=c.id and f.company_id=p_company
    join public.fattura_ricevuta_ordini q on q.fattura_id=f.id and q.company_id=p_company
    where f.stato='contabilizzata' and not exists(select from ordini o where o.id=q.purchase_order_id)
    group by f.company_cost_id
  )
  select jsonb_build_object(
    'ordine',p_order,'azienda',p_company,'istante',statement_timestamp(),
    'revisione',jsonb_build_object('snapshot',md5(pg_current_snapshot()::text),
      'campo',(select revisione::text from public.commessa_campo_sync where company_id=p_company and order_id=p_order order by aggiornato_il desc,revisione desc limit 1),
      'finanza',(select revisione::text from public.finanza_revisioni where company_id=p_company order by updated_at desc,revisione desc limit 1)),
    'avanzamento',o.percentuale_avanzamento,
    'fasi',coalesce((select jsonb_agg(jsonb_build_object('status',w.status,'percentuale',w.percentuale) order by w.id)
      from public.order_work_phases w where w.order_id=p_order and w.company_id=p_company),'[]'),
    'economia',jsonb_build_object(
      'preventivo_contratto',e.preventivo_contratto,'variazioni_approvate',e.variazioni_approvate,
      'preventivo_totale',e.preventivo_totale,'costo_acquisti',e.costo_acquisti,
      'costo_materiali_magazzino',e.costo_materiali_magazzino,'movimenti_magazzino_senza_costo',e.movimenti_magazzino_senza_costo,
      'costo_manodopera',e.costo_manodopera,'costo_provvigioni',e.costo_provvigioni,'costo_rimborsi_km',e.costo_rimborsi_km,
      'rimborsi_km_da_approvare',e.rimborsi_km_da_approvare,'numero_rimborsi_km_da_approvare',e.numero_rimborsi_km_da_approvare,
      'costo_errori',e.costo_errori,'costo_diretto',e.costo_diretto,'consuntivo',e.consuntivo,'margine',e.margine,'margine_perc',e.margine_perc),
    -- Stessa valorizzazione per lotto della vista (20291231180400), sotto RLS.
    -- Il costo acquisti è già netto. Il reso serve solo a verificare il riparto.
    'rientri',coalesce(round(((select array[sum(ce_resi.importo), count(*) filter (where ce_resi.da_verificare)::numeric]
      from (
        select case
            when ce_riga.valore_oda>0 and ce_riga.certo then
              least(ce_riga.valore_oda, ce_riga.reso_lotti * case
                when round(ce_riga.uscito_lotti,2)>round(ce_riga.valore_oda,2) then ce_riga.valore_oda/ce_riga.uscito_lotti
                else 1::numeric end)
            else ce_riga.valore_oda*least(1::numeric, ce_riga.tornato /
              nullif(greatest(ce_riga.uscito,ce_riga.coperta,ce_riga.tornato),0::numeric))
          end as importo,
          ce_riga.valore_oda>0 and not ce_riga.certo and ce_riga.articoli>1 as da_verificare
        from (
          select min(ce_lotti_resi.valore_oda) valore_oda, min(ce_lotti_resi.coperta) coperta,
            sum(ce_lotti_resi.uscito) uscito, sum(ce_lotti_resi.tornato) tornato,
            count(distinct ce_lotti_resi.stock_item_id) articoli,
            sum(ce_lotti_resi.tornato*ce_lotti_resi.minimo) reso_lotti,
            sum(ce_lotti_resi.uscito*ce_lotti_resi.minimo) filter (where ce_lotti_resi.prezzo_certo) uscito_lotti,
            not bool_or(ce_lotti_resi.divisa) and bool_and(ce_lotti_resi.tornato=0
              or (ce_lotti_resi.prezzo_certo and ce_lotti_resi.tornato<=ce_lotti_resi.uscito)) certo
          from (
            select wm.order_item_id, wm.stock_item_id, wm.lot_number, cop.coperta, cop.valore_oda,
              sum(case when wm.movement_type='scarico' then wm.quantity
                  when coalesce(wm.notes,'') like 'Divisione tra le fasi:%' then -wm.quantity else 0 end) uscito,
              sum(case when wm.movement_type='carico'
                  and coalesce(wm.notes,'') not like 'Divisione tra le fasi:%' then wm.quantity else 0 end) tornato,
              min(wm.unit_cost) minimo,
              bool_or(coalesce(wm.notes,'') like 'Divisione tra le fasi:%') divisa,
              min(wm.unit_cost)=max(wm.unit_cost)
                and bool_and(nullif(btrim(wm.lot_number),'') is not null
                  and coalesce(wm.unit_cost,0)>0 and coalesce(wm.quantity,0)>0
                  and not coalesce(wm.costo_provvisorio,false)) prezzo_certo
            from public.warehouse_movements wm
            join lateral (
  select poi.order_item_id, po2.order_id,
         sum(poi.quantity)::numeric,
         sum(coalesce(poi.line_total, poi.quantity * poi.unit_price * (1 - coalesce(poi.discount_percent, 0) / 100)))::numeric
    from public.purchase_order_items poi
    join public.purchase_orders po2 on po2.id = poi.purchase_order_id
   where poi.order_item_id is not null
     and po2.order_id = o.id
     and po2.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
 and po2.company_id=o.company_id and poi.company_id=o.company_id group by poi.order_item_id,po2.order_id) cop(order_item_id,order_id,coperta,valore_oda)
              on cop.order_item_id=wm.order_item_id and cop.order_id=wm.order_id
            where wm.order_id=o.id and wm.company_id=o.company_id
              and (wm.movement_type='scarico' or (wm.movement_type='carico' and wm.rientro_commessa))
            group by wm.order_item_id, wm.stock_item_id, wm.lot_number, cop.coperta, cop.valore_oda
          ) ce_lotti_resi
          group by ce_lotti_resi.order_item_id
          having sum(ce_lotti_resi.tornato)>0
        ) ce_riga
      ) ce_resi))[1],2),0),
    'quadro',public.commessa_quadro_pagamenti(p_order),
    'merce',(select to_jsonb(m) from public.commessa_merce_da_fatturare(p_order) m),
    'ordini',coalesce((select jsonb_agg(to_jsonb(p) order by id) from ordini p),'[]'),
    'costi',coalesce((select jsonb_agg(to_jsonb(c) order by id) from costi c),'[]'),
    'documenti',coalesce((select jsonb_agg(to_jsonb(f)) from documenti f),'[]'),
    'quote',coalesce((select jsonb_agg(to_jsonb(q) order by id) from quote q),'[]'),
    'altre',coalesce((select jsonb_agg(to_jsonb(a)) from altre a),'[]')
  ) into strict risultato
  from public.orders o join public.economia_commesse(array[p_order]) e on e.id=o.id and e.company_id=o.company_id
  where o.id=p_order and o.company_id=p_company and o.deleted_at is null;
  return risultato;
end $foto$;
revoke all on function public.foto_economia_commessa(uuid,uuid) from public,anon;
grant execute on function public.foto_economia_commessa(uuid,uuid) to authenticated;
