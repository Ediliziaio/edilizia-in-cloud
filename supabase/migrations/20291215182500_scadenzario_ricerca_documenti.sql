-- Ricerca prima di paginazione e conteggio. Le fonti conservano i controlli
-- aziendali e la cartella. I riferimenti sono letti con la RLS del chiamante.
create or replace function public.scadenzario_ricerca_documenti(
  p_company_id uuid, p_cerca text, p_cartella text default null
) returns setof public.scadenze
language sql stable security invoker set search_path = ''
as $$
  with fonti as materialized (
    select * from public.scadenzario_fonti(p_company_id) where p_cartella is null
    union all
    select * from public.scadenzario_fonti_cartella(p_company_id,p_cartella) where p_cartella is not null
  ), termine as (select lower(btrim(p_cerca)) as q),
  ricevute as materialized (
    select f.id,f.company_cost_id from public.fatture_ricevute f, termine
    where f.company_id=p_company_id and (strpos(lower(f.numero_fattura),q)>0
      or strpos(lower(f.cedente_ragione_sociale),q)>0)
  )
  select s.* from fonti s, termine
  where s.company_id=p_company_id and q<>'' and (
    strpos(lower(s.description),q)>0
    or s.fattura_ricevuta_id in (select id from ricevute)
    or s.cost_id in (select company_cost_id from ricevute where company_cost_id is not null)
    or s.cost_id in (select c.id from public.company_costs c cross join termine t where c.company_id=p_company_id
      and strpos(lower(c.documento_riferimento),t.q)>0)
    or s.supplier_id in (select a.id from public.suppliers a cross join termine t where a.company_id=p_company_id
      and strpos(lower(a.name),t.q)>0)
    or s.invoice_id in (select i.id from public.invoices i cross join termine t where i.company_id=p_company_id
      and (strpos(lower(i.invoice_number),t.q)>0 or strpos(lower(i.client_company_name),t.q)>0))
    or coalesce(s.invoice_id,substring(s.notes from '\[DOC:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\]')::uuid)
      in (select d.id from public.documenti_fiscali d cross join termine t where d.company_id=p_company_id
        and strpos(lower(d.numero::text),t.q)>0)
  )
$$;
revoke all on function public.scadenzario_ricerca_documenti(uuid,text,text) from public, anon;
grant execute on function public.scadenzario_ricerca_documenti(uuid,text,text) to authenticated, service_role;
