create or replace function public.commessa_date_pagamenti(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $f$
declare
  v_company uuid;
  risultato jsonb;
begin
  if not private.office_visible_order(p_order_id)
     or not coalesce((private.office_order_rights(p_order_id)->>'costs')::boolean, false) then
    raise exception 'Costi non consentiti' using errcode = '42501';
  end if;
  select o.company_id into v_company from public.orders o where o.id = p_order_id;

  with costi as (
    select c.id
      from public.company_costs c
     where c.company_id = v_company
       and (c.order_id = p_order_id
            or c.allocations @> jsonb_build_array(jsonb_build_object('order_id', p_order_id::text)))
  ),
  mov_costi as (
    select 'costo'::text as origine_tipo, c.id as origine_id, p.entry_date as data,
           sum(case when p.direction = 'uscita' then p.amount else -p.amount end) as importo
      from costi c
      join public.prima_nota_entries p
        on p.company_id = v_company
       and (p.cost_id = c.id
            or exists (select 1 from public.scadenze d where d.id = p.scadenza_id and d.cost_id = c.id))
     group by c.id, p.entry_date
  ),
  sal as (
    select ss.id, coalesce(ss.contratto_id, ss.subappaltatore_id) as origine_id, ss.data_pagamento,
           case when ss.stato = 'pagato' then greatest(coalesce(ss.pagato_registrato, 0), coalesce(ss.importo_netto, 0))
                else coalesce(ss.pagato_registrato, 0) end as pagato
      from public.sal_subappaltatori ss
     where ss.order_id = p_order_id and ss.company_id = v_company
  ),
  mov_sal_pn as (
    select 'subappalto'::text as origine_tipo, s.origine_id, p.entry_date as data,
           sum(case when p.direction = 'uscita' then p.amount else -p.amount end) as importo
      from sal s
      join public.prima_nota_entries p on p.company_id = v_company and p.sal_sub_id = s.id
     group by s.origine_id, p.entry_date
  ),
  mov_sal_data as (
    select 'subappalto'::text as origine_tipo, s.origine_id, s.data_pagamento as data, sum(s.pagato) as importo
      from sal s
     where s.pagato > 0 and s.data_pagamento is not null
       and not exists (select 1 from public.prima_nota_entries p where p.company_id = v_company and p.sal_sub_id = s.id)
     group by s.origine_id, s.data_pagamento
  ),
  tutti as (
    select * from mov_costi
    union all select * from mov_sal_pn
    union all select * from mov_sal_data
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'origine_tipo', origine_tipo, 'origine_id', origine_id, 'data', data, 'importo', round(importo, 2))
           order by data, origine_id), '[]'::jsonb)
    into risultato
    from tutti
   where data is not null and importo <> 0;

  return risultato;
end
$f$;

revoke all on function public.commessa_date_pagamenti(uuid) from public, anon;
grant execute on function public.commessa_date_pagamenti(uuid) to authenticated, service_role;
