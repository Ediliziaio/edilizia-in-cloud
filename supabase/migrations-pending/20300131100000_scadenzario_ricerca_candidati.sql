-- NON APPLICATA: aspetta il sì di Florin. Vedi il resoconto del difetto 51.
--
-- La ricerca dello Scadenzario cercava il testo nei costi e nelle fatture dopo le regole di accesso, riga per riga:
-- in Demo Azienda 2 (regole commerciali attive) 1,1 s sui costi e 1,3 s sulle fatture, anche senza nessun risultato
-- (misurato il 28/12/2026 in una transazione annullata). Ora prima si trovano gli id che contengono il testo, poi le
-- regole di accesso si applicano solo a quelli (1 e 6 ms). Stesse righe: le regole di prima valgono ancora tutte.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- Solo identificativi, e solo a chi lavora nell'azienda: non dà accesso a niente, restringe la lettura che segue.
create or replace function private.scadenzario_ricerca_candidati(p_company uuid, p_q text)
returns table(costi uuid[], fatture uuid[])
language sql stable security definer set search_path = ''
as $$
  with chi as (
    select 1 where auth.uid() is not null and (
      private.commercial_member(auth.uid(), p_company)
      or public.user_can_read_accountant_company(p_company)
      or public.has_role(auth.uid(), 'super_admin'::public.app_role))
      or coalesce(current_setting('role', true), '') = 'service_role'
  )
  select
    array(select c.id from public.company_costs c, chi where c.company_id = p_company
      and strpos(lower(c.documento_riferimento), p_q) > 0),
    array(select i.id from public.invoices i, chi where i.company_id = p_company
      and (strpos(lower(i.invoice_number), p_q) > 0 or strpos(lower(i.client_company_name), p_q) > 0))
$$;
revoke all on function private.scadenzario_ricerca_candidati(uuid,text) from public, anon;
grant execute on function private.scadenzario_ricerca_candidati(uuid,text) to authenticated, service_role;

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
  candidati as materialized (
    select k.* from termine cross join lateral private.scadenzario_ricerca_candidati(p_company_id, termine.q) k where termine.q <> ''
  ),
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
    or s.cost_id in (select c.id from public.company_costs c where c.company_id=p_company_id
      and c.id = any(array(select unnest(k.costi) from candidati k)))
    or s.supplier_id in (select a.id from public.suppliers a cross join termine t where a.company_id=p_company_id
      and strpos(lower(a.name),t.q)>0)
    or s.invoice_id in (select i.id from public.invoices i where i.company_id=p_company_id
      and i.id = any(array(select unnest(k.fatture) from candidati k)))
    or coalesce(s.invoice_id,substring(s.notes from '\[DOC:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\]')::uuid)
      in (select d.id from public.documenti_fiscali d cross join termine t where d.company_id=p_company_id
        and strpos(lower(d.numero::text),t.q)>0)
  )
$$;
revoke all on function public.scadenzario_ricerca_documenti(uuid,text,text) from public, anon;
grant execute on function public.scadenzario_ricerca_documenti(uuid,text,text) to authenticated, service_role;
