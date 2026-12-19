-- Piano economico della commessa generale: il PAGATO accanto al fatturato (18/12/2026).
--
-- `generale_piano_righe_reali` dice quanto è REGISTRATO (fatture ricevute contabilizzate,
-- ordini, ore, fatture emesse, rogiti). Qui, per le stesse righe e con lo stesso id
-- («fonte:rif:commessa»), quanto di quel registrato è già uscito o entrato davvero, e quando.
-- Strada additiva: la firma di `generale_piano_righe_reali` non cambia, perché la leggono anche
-- `generale_piano_righe_abbinate`, la fotografia di fine mese e `generale_piano_numeri`.
--
-- Da dove viene il pagato:
--   spesa / spesa divisa  la QUOTA pagata del costo (0..1) per l'importo netto della riga:
--                         1 se `is_paid`; altrimenti la copertura delle sue rate fornitore
--                         (`private.rate_copertura_visibile`: banca, prima nota, anticipi);
--                         senza rate, la prima nota del costo sul suo lordo;
--   oda                   la parte pagata dei costi agganciati all'ordine;
--   squadra               `is_paid`, altrimenti la parte pagata dei costi agganciati;
--   provvigione           `is_paid`;
--   fattura / rogito      gli stessi incassi di `generale_piano_incassi` (pagamenti delle
--                         fatture; caparre, acconti e saldi delle unità senza fatture);
--   documento fiscale     `importo_pagato` in proporzione sull'imponibile.
-- Ore, magazzino, rimborsi km, errori, rettifiche e interessi non hanno un pagamento da
-- seguire (stipendi, materiale già in casa, movimenti già avvenuti): li tratta il client.
-- Un incasso di un'unità non ancora rogitata non ha una riga del reale: esce lo stesso, col suo
-- id «rogito:…», e il client lo mostra come anticipo.

create or replace function private.generale_piano_pagamenti(p_generale_id uuid, p_costi boolean, p_ricavi boolean)
returns table(riga_id text, fonte text, tipo text, data date, importo numeric)
language sql
stable security definer
set search_path to ''
as $function$
  with s as materialized (
    select o.id, o.company_id
      from public.orders o
     where o.deleted_at is null
       and (o.id = p_generale_id or o.commessa_generale_id = p_generale_id)
  ),
  cc as materialized (
    select c.id, c.company_id, c.order_id, c.amount, c.vat_rate, coalesce(c.is_paid, false) as is_paid, c.paid_date,
           c.allocations, c.purchase_order_id, c.order_external_team_id
      from public.company_costs c
     where p_costi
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
     where p_costi
    union all
    select 'provvigione:' || osp.id::text || ':' || osp.order_id::text, 'provvigione', osp.paid_date,
           greatest(greatest(coalesce(osp.commission_amount, 0), 0) - greatest(coalesce(osp.deduction_amount, 0), 0), 0)
      from public.order_salespeople osp
      join s on s.id = osp.order_id
     where p_costi and coalesce(osp.is_paid, false)
  ),
  ricavi as (
    select coalesce('fattura:' || i.id::text || ':' || i.order_id::text, 'rogito:' || u.id::text || ':' || u.order_id::text) as riga_id,
           case when i.id is not null then 'fattura' else 'rogito' end as fonte,
           max(x.data) as data, sum(x.importo) as importo
      from public.generale_piano_incassi(p_generale_id) x
      left join public.invoices i on i.id = x.fattura_id
      left join public.unita_movimenti um on um.id = x.fattura_id and i.id is null
      left join public.unita_immobiliari u on u.id = um.unita_id and u.company_id = um.company_id
     where p_ricavi and (i.id is not null or u.id is not null)
     group by 1, 2
    union all
    select 'documento_fiscale:' || d.id::text || ':' || d.ordine_id::text, 'documento_fiscale', d.pagato_at::date,
           case when d.tipo = 'nota_credito' then -1 else 1 end * coalesce(d.imponibile_totale, d.totale_documento, 0)
             * least(1, greatest(0, coalesce(d.importo_pagato, 0) / nullif(abs(d.totale_documento), 0)))
      from public.documenti_fiscali d
      join s on s.id = d.ordine_id and s.company_id = d.company_id
     where p_ricavi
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
grant execute on function private.generale_piano_pagamenti(uuid, boolean, boolean) to authenticated, service_role;

-- La RPC del browser. Stessi permessi di `commessa_generale_piano_reale`: commesse e margini per
-- entrare, «Costi» per il pagato dei costi, «Importi» per gli incassi. Gira coi diritti di chi
-- chiama: la commessa generale la deve vedere lui (regole per riga comprese).
create or replace function public.commessa_generale_piano_pagato(p_generale_id uuid)
returns jsonb
language plpgsql
stable
set search_path to ''
as $function$
declare
  v_azienda uuid := public.get_order_company_id(p_generale_id);
  v_costi boolean;
  v_importi boolean;
begin
  if auth.uid() is null or v_azienda is null
     or not public.has_permission_for_company(auth.uid(), 'can_view_orders', v_azienda)
     or not public.has_permission_for_company(auth.uid(), 'can_view_margins', v_azienda) then
    raise exception 'Non hai il permesso di vedere il piano economico di questa commessa.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.commesse_generali g where g.order_id = p_generale_id) then
    raise exception 'Commessa generale non trovata.' using errcode = 'P0002';
  end if;
  v_costi := public.puo_vedere_costi(auth.uid(), v_azienda);
  v_importi := public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', v_azienda);
  return jsonb_build_object(
    'permessi', jsonb_build_object('costi', v_costi, 'importi', v_importi),
    'pagamenti', coalesce((
      select jsonb_agg(jsonb_build_object('riga_id', x.riga_id, 'fonte', x.fonte, 'tipo', x.tipo, 'data', x.data, 'importo', x.importo)
                       order by x.riga_id)
        from private.generale_piano_pagamenti(p_generale_id, v_costi, v_importi) x), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.commessa_generale_piano_pagato(uuid) from public, anon;
grant execute on function public.commessa_generale_piano_pagato(uuid) to authenticated, service_role;
