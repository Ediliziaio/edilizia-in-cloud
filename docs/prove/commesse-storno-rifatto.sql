-- SOLA LETTURA. Non eseguita in produzione da chi l'ha scritta (22/12/2026, conto economico V01).
-- Commesse il cui margine cambia con 20291231150700 perché una fattura d'acquisto è stata
-- annullata per intero da una nota di credito e poi rifatta sullo stesso ordine.
-- «costo_in_piu» è l'impegno che torna sull'ordine: il margine scende della stessa cifra.
-- Si lancia PRIMA della migrazione; dopo, le stesse righe mostrano lo stesso importo.
begin transaction read only;
set local statement_timeout = '30s';
with annullati as (
  select c.id, c.purchase_order_id, c.company_id, min(fr.data_fattura) as dal,
         sum(abs(coalesce(fr.imponibile_totale, 0))) as credito
    from public.company_costs c
    join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
   where c.purchase_order_id is not null and c.annullato_il is null and coalesce(c.amount, 0) <= 0.005
     and fr.tipo_documento in ('TD04', 'TD08', 'passive_credit_note')
   group by c.id, c.purchase_order_id, c.company_id
), nuove as (
  select c.purchase_order_id, c.company_id, c.id as costo, fr.data_fattura, coalesce(fr.imponibile_totale, 0) as importo
    from public.company_costs c
    join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
   where c.purchase_order_id in (select purchase_order_id from annullati) and c.annullato_il is null
     and fr.stato = 'contabilizzata' and fr.tipo_documento not in ('TD04', 'TD08', 'passive_credit_note')
  union all
  select q.purchase_order_id, q.company_id, c.id, fr.data_fattura, q.importo
    from public.fattura_ricevuta_ordini q
    join public.fatture_ricevute fr on fr.id = q.fattura_id and fr.company_id = q.company_id
    join public.company_costs c on c.id = fr.company_cost_id and c.company_id = fr.company_id
   where q.purchase_order_id in (select purchase_order_id from annullati) and c.annullato_il is null
     and fr.stato = 'contabilizzata'
), rifatti as (
  select a.purchase_order_id, a.company_id, sum(least(a.credito, coalesce(n.tot, 0))) as rifatto
    from annullati a
    left join lateral (select sum(importo) as tot from nuove
                        where purchase_order_id = a.purchase_order_id and company_id = a.company_id
                          and costo <> a.id and data_fattura >= a.dal) n on true
   group by a.purchase_order_id, a.company_id
), crediti as (
  select c.purchase_order_id, sum(abs(coalesce(fr.imponibile_totale, 0))) as tot
    from public.company_costs c
    join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
   where c.purchase_order_id in (select purchase_order_id from annullati) and c.annullato_il is null
     and fr.tipo_documento in ('TD04', 'TD08', 'passive_credit_note')
   group by 1
), registrati as (
  select a.purchase_order_id,
         coalesce((select sum(c.amount) from public.company_costs c
                    where c.purchase_order_id = a.purchase_order_id and c.annullato_il is null), 0)
         + coalesce((select sum(q.importo) from public.fattura_ricevuta_ordini q
                      join public.fatture_ricevute fr on fr.id = q.fattura_id and fr.stato = 'contabilizzata'
                      join public.company_costs c on c.id = fr.company_cost_id and c.annullato_il is null
                     where q.purchase_order_id = a.purchase_order_id), 0) as tot
    from (select distinct purchase_order_id from annullati) a
)
select po.company_id, po.order_id, count(*) as ordini,
       sum(greatest(0, coalesce(po.subtotal, 0) - g.tot - k.tot + r.rifatto)
           - greatest(0, coalesce(po.subtotal, 0) - g.tot - k.tot))::numeric(14, 2) as costo_in_piu
  from rifatti r
  join public.purchase_orders po on po.id = r.purchase_order_id and po.company_id = r.company_id
  join crediti k on k.purchase_order_id = po.id
  join registrati g on g.purchase_order_id = po.id
 where r.rifatto > 0 and po.order_id is not null
   and po.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
 group by po.company_id, po.order_id
having sum(greatest(0, coalesce(po.subtotal, 0) - g.tot - k.tot + r.rifatto)
           - greatest(0, coalesce(po.subtotal, 0) - g.tot - k.tot)) > 0
 order by costo_in_piu desc;
rollback;
