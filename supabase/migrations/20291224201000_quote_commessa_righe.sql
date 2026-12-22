-- Rilettura delle sole parti richieste. L'invocante deve poter leggere costo e fattura.
-- Nessuna attribuzione inventata se manca una riga o più documenti condividono il costo.
create or replace function public.parti_costi_commessa(p_ordine uuid, p_costi uuid[])
returns table(costo_id uuid, parti jsonb)
language sql stable security invoker set search_path = '' as $$
  with quote as (
    select c.id, c.company_id, c.category, c.amount, a.q,
           f.righe, f.conti_righe, count(*) over (partition by c.id) as corrispondenze
    from public.company_costs c
    join public.orders o on o.company_id=c.company_id and o.id=p_ordine
    join public.fatture_ricevute f on f.company_cost_id=c.id and f.company_id=c.company_id
    cross join lateral jsonb_array_elements(case when jsonb_typeof(c.allocations)='array' then c.allocations else '[]' end) a(q)
    where c.id=any(p_costi) and public.puo_vedere_costi(c.company_id)
      and a.q->>'order_id'=p_ordine::text and jsonb_typeof(a.q->'righe')='array'
  ), selezione as (
    select q.*, x.righe_scelte, x.distinte
    from quote q
    cross join lateral (
      select jsonb_agg(r || jsonb_build_object('numero_linea',num,'imponibile',
        coalesce(nullif(r->>'imponibile',''),r->>'prezzo_totale',r->>'totale_riga',r->>'totale'))) as righe_scelte,
        count(distinct num) as distinte
      from (
        select r,coalesce(nullif(r->>'numero_linea',''),n::text) as num
        from jsonb_array_elements(case when jsonb_typeof(q.righe)='array' then q.righe else '[]' end) with ordinality t(r,n)
      ) v where num in (select jsonb_array_elements_text(q.q->'righe'))
    ) x
    where q.corrispondenze=1 and jsonb_typeof(q.conti_righe)='object' and q.conti_righe<>'{}'::jsonb
  )
  select id, public.costo_ripartizione_da_righe(righe_scelte,conti_righe,category,
    sign(amount)*abs((q->>'importo')::numeric),company_id)
  from selezione where distinte>0 and distinte=jsonb_array_length(q->'righe')
    and distinte=jsonb_array_length(righe_scelte) and q->>'importo' is not null
$$;
revoke all on function public.parti_costi_commessa(uuid,uuid[]) from public,anon;
grant execute on function public.parti_costi_commessa(uuid,uuid[]) to authenticated;
