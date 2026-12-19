-- Stesse rate e stessi permessi della vista principale. Una rata è elencata
-- una sola volta nel filtro, anche con più fatture o quote corrispondenti.
create function public.scadenzario_fonti_cartella(p_company_id uuid, p_cartella text)
returns setof public.scadenze
language plpgsql stable security invoker set search_path = ''
as $$
declare
  sg boolean := p_cartella = '__spese_generali__';
  cantiere uuid;
begin
  perform public.assert_company_access(p_company_id);
  if p_cartella is null or p_cartella = '' then raise exception 'Seleziona un cantiere'; end if;
  if not sg then cantiere := p_cartella::uuid; end if;
  return query
    with cantieri as materialized (
      select o.id from public.orders o
      where o.company_id=p_company_id and o.deleted_at is null
        and (o.id=cantiere or o.commessa_generale_id=cantiere)
    ), documenti as materialized (
      select f.id, f.company_cost_id from public.fatture_ricevute f
      where f.company_id=p_company_id and
        case when sg then f.protocollo_spese_generali
             else f.protocollo_commessa_id in (select id from cantieri) end
    ), costi as (
      select c.id from public.company_costs c
      where c.company_id=p_company_id and
        case when sg then c.senza_fattura and c.order_id is null
          and coalesce(c.allocations,'[]'::jsonb) in ('[]'::jsonb,'null'::jsonb)
        else c.order_id in (select id from cantieri) or exists (
          select 1 from jsonb_array_elements(case when jsonb_typeof(c.allocations)='array'
            then c.allocations else '[]'::jsonb end) q
          join cantieri o on o.id::text = q->>'order_id'
        ) end
      union all select company_cost_id from documenti where company_cost_id is not null
    )
    select s.* from public.scadenzario_fonti(p_company_id) s
    where s.company_id=p_company_id and (
      -- Una vecchia destinazione della rata non prevale sulle quote correnti.
      (s.order_id in (select id from cantieri) and not exists (
        select 1 from public.company_costs attuale
        where attuale.company_id=p_company_id and attuale.id=s.cost_id and (
          attuale.order_id is not null or
          case when jsonb_typeof(attuale.allocations)='array'
               then jsonb_array_length(attuale.allocations)>0 else false end
        )
      ))
      or s.cost_id in (select id from costi)
      or s.fattura_ricevuta_id in (select id from documenti)
    );
end $$;
revoke all on function public.scadenzario_fonti_cartella(uuid,text) from public, anon;
grant execute on function public.scadenzario_fonti_cartella(uuid,text) to authenticated, service_role;
