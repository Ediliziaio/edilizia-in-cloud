set local lock_timeout = '3s';

create or replace function private.generale_piano_pagamenti(p_generale_id uuid, p_costi boolean, p_ricavi boolean)
returns table(riga_id text, fonte text, tipo text, data date, importo numeric)
language sql
stable security definer
set search_path to ''
as $function$
  with diritti as materialized (
    select g.company_id,
           p_costi and public.puo_vedere_costi(auth.uid(), g.company_id) as costi,
           p_ricavi and public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', g.company_id) as ricavi
      from public.commesse_generali g
      join public.orders principale on principale.id = g.order_id and principale.company_id = g.company_id
     where g.order_id = p_generale_id and principale.deleted_at is null
       and auth.uid() is not null
       and public.has_permission_for_company(auth.uid(), 'can_view_orders', g.company_id)
       and public.has_permission_for_company(auth.uid(), 'can_view_margins', g.company_id)
  ), s as materialized (
    select o.id, o.company_id
      from public.orders o join diritti g on o.company_id = g.company_id
     where o.deleted_at is null
       and (o.id = p_generale_id or o.commessa_generale_id = p_generale_id)
  ),
  cc as materialized (
    select c.id, c.company_id, c.order_id, c.amount, c.vat_rate, coalesce(c.is_paid, false) as is_paid, c.paid_date,
           c.allocations, c.purchase_order_id, c.order_external_team_id
      from public.company_costs c
     where (select costi from diritti)
       and c.company_id in (select s.company_id from s)
       and (c.order_id in (select s.id from s)
            or (jsonb_typeof(c.allocations) = 'array' and jsonb_array_length(c.allocations) > 0)
            or c.purchase_order_id in (select po.id from public.purchase_orders po join s on s.id = po.order_id and s.company_id = po.company_id)
            or c.order_external_team_id in (select ot.id from public.order_external_teams ot join s on s.id = ot.order_id))
  ),
  quota as materialized (
    select c.id,
           case when c.is_paid then 1::numeric
                when r.tot > 0 then least(1, greatest(0, coalesce(r.coperto, 0) / r.tot))
                when l.lordo > 0 then least(1, greatest(0, coalesce(pn.versato, 0) / l.lordo))
                else 0 end as frazione,
           case when c.is_paid then c.paid_date when r.tot > 0 then r.data else pn.data end as data
      from cc c
      -- Il costo già pagato non interroga le rate: alla funzione arriva null e torna vuota.
      left join lateral (
        select sum(k.importo) as tot, sum(k.coperto) as coperto, max(k.data_prova) as data
          from private.rate_copertura_visibile(case when c.is_paid then null else c.id end) k
      ) r on true
      left join lateral (
        select sum(case when p.direction = 'uscita' then p.amount else -p.amount end) as versato, max(p.entry_date) as data
          from public.prima_nota_entries p
         where p.company_id = c.company_id and p.cost_id = c.id and not c.is_paid
      ) pn on true
      cross join lateral (select abs(coalesce(c.amount, 0)) * (1 + coalesce(c.vat_rate, 0) / 100) as lordo) l
  ),
  costi as (
    select 'spesa:' || c.id::text || ':' || c.order_id::text as riga_id, 'spesa'::text as fonte, q.data,
           coalesce(c.amount, 0) * q.frazione as importo
      from cc c
      join quota q on q.id = c.id
      join s on s.id = c.order_id
     where c.purchase_order_id is null and c.order_external_team_id is null
       and (c.allocations is null or jsonb_typeof(c.allocations) <> 'array' or jsonb_array_length(c.allocations) = 0)
    union all
    select 'spesa_divisa:' || c.id::text || ':' || (a.value ->> 'order_id'), 'spesa_divisa', q.data,
           coalesce(c.amount, 0) * (a.value ->> 'pct')::numeric / 100 * q.frazione
      from cc c
      join quota q on q.id = c.id
      cross join lateral jsonb_array_elements(c.allocations) a(value)
     where jsonb_typeof(c.allocations) = 'array' and jsonb_array_length(c.allocations) > 0
       and c.purchase_order_id is null and c.order_external_team_id is null
       and (a.value ->> 'order_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       and (a.value ->> 'pct') ~ '^[0-9]+(\.[0-9]+)?$'
       and (a.value ->> 'order_id')::uuid in (select s.id from s)
    union all
    select 'oda:' || po.id::text || ':' || po.order_id::text, 'oda', max(q.data), sum(coalesce(c.amount, 0) * q.frazione)
      from public.purchase_orders po
      join s on s.id = po.order_id and s.company_id = po.company_id
      join cc c on c.purchase_order_id = po.id
      join quota q on q.id = c.id
     where po.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
     group by po.id, po.order_id
    union all
    select 'squadra:' || ot.id::text || ':' || ot.order_id::text, 'squadra',
           case when coalesce(ot.is_paid, false) then coalesce(ot.paid_date, ot.payment_date) else k.data end,
           case when coalesce(ot.is_paid, false) then coalesce(ot.total_cost, 0) / (1 + coalesce(ot.vat_rate, 22) / 100)
                else coalesce(k.pagato, 0) end
      from public.order_external_teams ot
      join s on s.id = ot.order_id
      left join lateral (
        select sum(coalesce(c.amount, 0) * q.frazione) as pagato, max(q.data) as data
          from cc c join quota q on q.id = c.id
         where c.order_external_team_id = ot.id
      ) k on true
     where (select costi from diritti)
    union all
    select 'provvigione:' || osp.id::text || ':' || osp.order_id::text, 'provvigione', osp.paid_date,
           greatest(greatest(coalesce(osp.commission_amount, 0), 0) - greatest(coalesce(osp.deduction_amount, 0), 0), 0)
      from public.order_salespeople osp
      join s on s.id = osp.order_id
     where (select costi from diritti) and coalesce(osp.is_paid, false)
  ),
  ricavi as (
    select coalesce('fattura:' || i.id::text || ':' || i.order_id::text, 'rogito:' || u.id::text || ':' || u.order_id::text) as riga_id,
           case when i.id is not null then 'fattura' else 'rogito' end as fonte,
           max(x.data) as data, sum(x.importo) as importo
      from public.generale_piano_incassi(p_generale_id) x
      left join public.invoices i on i.id = x.fattura_id
      left join public.unita_movimenti um on um.id = x.fattura_id and i.id is null
      left join public.unita_immobiliari u on u.id = um.unita_id and u.company_id = um.company_id
      join s on s.id = coalesce(i.order_id, u.order_id) and s.company_id = coalesce(i.company_id, u.company_id)
     where (select ricavi from diritti) and (i.id is not null or u.id is not null)
     group by 1, 2
    union all
    select 'documento_fiscale:' || d.id::text || ':' || d.ordine_id::text, 'documento_fiscale', d.pagato_at::date,
           case when d.tipo = 'nota_credito' then -1 else 1 end * coalesce(d.imponibile_totale, d.totale_documento, 0)
             * least(1, greatest(0, coalesce(d.importo_pagato, 0) / nullif(abs(d.totale_documento), 0)))
      from public.documenti_fiscali d
      join s on s.id = d.ordine_id and s.company_id = d.company_id
     where (select ricavi from diritti)
       and d.deleted_at is null
       and d.tipo in ('fattura', 'fattura_pa', 'nota_credito')
       and coalesce(d.stato, '') not in ('bozza', 'annullata', 'rifiutata')
       and upper(btrim(coalesce(d.sdi_stato, ''))) <> 'NS'
       and coalesce(d.importo_pagato, 0) > 0
  )
  select c.riga_id, c.fonte, 'costo'::text, c.data, round(c.importo, 2)
    from costi c
   where round(c.importo, 2) <> 0
  union all
  select r.riga_id, r.fonte, 'ricavo'::text, r.data, round(r.importo, 2)
    from ricavi r
   where round(r.importo, 2) <> 0;
$function$;
revoke all on function private.generale_piano_pagamenti(uuid, boolean, boolean) from public, anon;

create or replace function private.generale_piano_iva(p_generale_id uuid, p_costi boolean, p_ricavi boolean)
returns table(riga_id text, iva numeric, quota numeric)
language sql
stable security definer
set search_path to ''
as $function$
  with diritti as materialized (
    select g.company_id,
           p_costi and public.puo_vedere_costi(auth.uid(), g.company_id) as costi,
           p_ricavi and public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', g.company_id) as ricavi
      from public.commesse_generali g
      join public.orders principale on principale.id = g.order_id and principale.company_id = g.company_id
     where g.order_id = p_generale_id and principale.deleted_at is null
       and auth.uid() is not null
       and public.has_permission_for_company(auth.uid(), 'can_view_orders', g.company_id)
       and public.has_permission_for_company(auth.uid(), 'can_view_margins', g.company_id)
  ), s as materialized (
    select o.id, o.company_id
      from public.orders o join diritti g on o.company_id = g.company_id
     where o.deleted_at is null
       and (o.id = p_generale_id or o.commessa_generale_id = p_generale_id)
  ),
  cc as materialized (
    select c.id, c.company_id, c.order_id, c.amount, c.vat_rate, c.allocations, c.purchase_order_id, c.order_external_team_id
      from public.company_costs c
     where (select costi from diritti)
       and c.company_id in (select s.company_id from s)
       and (c.order_id in (select s.id from s)
            or (jsonb_typeof(c.allocations) = 'array' and jsonb_array_length(c.allocations) > 0)
            or c.purchase_order_id in (select po.id from public.purchase_orders po join s on s.id = po.order_id and s.company_id = po.company_id))
  ),
  doc as materialized (
    select fr.company_cost_id as cost_id,
           bool_or(fr.tipo_documento in ('TD16', 'TD17', 'TD18', 'TD19') or fr.aliquota_reverse_charge is not null) as inversione,
           sum(abs(coalesce(fr.imponibile_totale, 0))) as imponibile,
           sum(abs(coalesce(fr.iva_totale, 0))) as iva
      from public.fatture_ricevute fr
      join cc on cc.id = fr.company_cost_id and cc.company_id = fr.company_id
     group by fr.company_cost_id
  ),
  q as materialized (
    select c.id,
           case when d.cost_id is not null
                then case when d.inversione then 0::numeric
                          when d.imponibile > 0 then d.iva / d.imponibile
                          else 0::numeric end
                else greatest(coalesce(c.vat_rate, 0), 0) / 100 end as quota
      from cc c
      left join doc d on d.cost_id = c.id
  ),
  costi as (
    select 'spesa:' || c.id::text || ':' || c.order_id::text as riga_id, coalesce(c.amount, 0) * q.quota as iva, q.quota
      from cc c
      join q on q.id = c.id
      join s on s.id = c.order_id
     where c.purchase_order_id is null and c.order_external_team_id is null
       and (c.allocations is null or jsonb_typeof(c.allocations) <> 'array' or jsonb_array_length(c.allocations) = 0)
    union all
    select 'spesa_divisa:' || c.id::text || ':' || (a.value ->> 'order_id'),
           coalesce(c.amount, 0) * (a.value ->> 'pct')::numeric / 100 * q.quota, q.quota
      from cc c
      join q on q.id = c.id
      cross join lateral jsonb_array_elements(c.allocations) a(value)
     where jsonb_typeof(c.allocations) = 'array' and jsonb_array_length(c.allocations) > 0
       and c.purchase_order_id is null and c.order_external_team_id is null
       and (a.value ->> 'order_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       and (a.value ->> 'pct') ~ '^[0-9]+(\.[0-9]+)?$'
       and (a.value ->> 'order_id')::uuid in (select s.id from s)
    union all
    select 'oda:' || po.id::text || ':' || po.order_id::text, null::numeric,
           coalesce(k.iva / nullif(k.imponibile, 0),
                    case when coalesce(po.subtotal, 0) > 0 then greatest(coalesce(po.vat_total, 0), 0) / po.subtotal end,
                    0)
      from public.purchase_orders po
      join s on s.id = po.order_id and s.company_id = po.company_id
      left join lateral (
        select sum(abs(coalesce(c.amount, 0)) * q.quota) as iva, sum(abs(coalesce(c.amount, 0))) as imponibile
          from cc c join q on q.id = c.id
         where c.purchase_order_id = po.id
      ) k on true
     where (select costi from diritti) and po.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
    union all
    select 'squadra:' || ot.id::text || ':' || ot.order_id::text,
           coalesce(ot.total_cost, 0) - coalesce(ot.total_cost, 0) / (1 + coalesce(ot.vat_rate, 22) / 100), null::numeric
      from public.order_external_teams ot
      join s on s.id = ot.order_id
     where (select costi from diritti)
  ),
  ricavi as (
    select 'fattura:' || i.id::text || ':' || i.order_id::text as riga_id,
           coalesce(i.tax_amount, coalesce(i.total, 0) - coalesce(i.subtotal, coalesce(i.total, 0)))
             - coalesce((select sum(coalesce(nc.tax_amount, coalesce(nc.total, 0) - coalesce(nc.subtotal, coalesce(nc.total, 0))))
                           from public.invoices nc
                          where nc.credited_invoice_id = i.id
                            and nc.document_type in ('credit_note', 'nota_credito')
                            and nc.deleted_at is null
                            and coalesce(nc.status, '') <> 'cancelled'), 0) as iva,
           null::numeric as quota
      from public.invoices i
      join s on s.id = i.order_id and s.company_id = i.company_id
     where (select ricavi from diritti)
       and i.deleted_at is null
       and i.document_type in ('invoice', 'fattura', 'fattura_accompagnatoria', 'parcella')
       and i.status not in ('cancelled', 'canceled', 'annullata', 'credited')
    union all
    select 'documento_fiscale:' || d.id::text || ':' || d.ordine_id::text,
           case when d.tipo = 'nota_credito' then -1 else 1 end
             * case when d.imponibile_totale is null or upper(coalesce(d.esigibilita_iva, '')) = 'S' then 0
                    else coalesce(d.iva_totale, 0) end,
           null::numeric
      from public.documenti_fiscali d
      join s on s.id = d.ordine_id and s.company_id = d.company_id
     where (select ricavi from diritti)
       and d.deleted_at is null
       and d.tipo in ('fattura', 'fattura_pa', 'nota_credito')
       and coalesce(d.stato, '') not in ('bozza', 'annullata', 'rifiutata')
       and upper(btrim(coalesce(d.sdi_stato, ''))) <> 'NS'
  )
  select x.riga_id, round(x.iva, 2), round(x.quota, 6) from costi x
  union all
  select x.riga_id, round(x.iva, 2), x.quota from ricavi x;
$function$;
revoke all on function private.generale_piano_iva(uuid, boolean, boolean) from public, anon;
