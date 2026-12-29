set local lock_timeout='3s';
set local statement_timeout='30s';
-- Sono comprese le bolle create da fattura_crea_bolle (source = fattura).
-- La vista non modifica né le righe originali né la giacenza.
create or replace view public.ddt_codici_fornitore with (security_invoker = true) as
select r.id, r.company_id, r.ddt_ricezione_id, d.supplier_id, r.codice_articolo, c.stock_id
from public.ddt_righe r
join public.ddt_ricezione d on d.id = r.ddt_ricezione_id and d.company_id = r.company_id
join public.warehouse_supplier_codes c on c.company_id = d.company_id
  and c.supplier_id = d.supplier_id and lower(c.code) = lower(btrim(r.codice_articolo))
where d.supplier_id is not null and nullif(btrim(r.codice_articolo),'') is not null;
revoke all on public.ddt_codici_fornitore from public, anon, authenticated;
grant select on public.ddt_codici_fornitore to authenticated;
