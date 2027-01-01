-- Il censimento iniziale aveva registrato la provenienza di questi PDF ma il
-- primo lotto di 500 preventivi non ne aveva completato l'indicizzazione.
-- Solo originali con una provenienza univoca di Demo Azienda 2. Nessun
-- aggiornamento a preventivi, file, permessi, firme o importi.
do $ripristino$
declare
  azienda constant uuid := 'd2000000-0000-4000-a000-000000000002';
  preventivo public.quotes%rowtype;
begin
  if not exists (select from public.companies where id = azienda) then return; end if;
  for preventivo in
    select q.* from public.quotes q
    join private.commercial_storage_claims c
      on c.origin_table = 'quotes' and c.origin_id = q.id and c.company_id = q.company_id
      and c.bucket_id = 'quote-pdfs' and c.object_path = q.pdf_storage_path
    join storage.objects f on f.bucket_id = c.bucket_id and f.name = c.object_path
    where q.company_id = azienda and f.metadata->>'mimetype' = 'application/pdf'
      and exists (select from public.orders o where o.company_id = azienda
        and o.quote_id = q.id and o.deleted_at is null)
      and (q.pdf_storage_path ~ ('^' || azienda || '/' || q.id || '/demo-[a-zA-Z0-9_-]+[.]pdf$')
        or (q.quote_number ~ '^PRV/[0-9]+/[0-9]+$'
          and q.pdf_storage_path = azienda || '/' || replace(q.quote_number, '/', '-') || '.pdf'))
      and q.computo_upload_id is null and q.ai_pdf_run_id is null
      and private.commercial_storage_row_references('quotes', to_jsonb(q))
        = jsonb_build_array(jsonb_build_object('bucket', c.bucket_id, 'path', c.object_path))
      and private.commercial_storage_path_sources(c.bucket_id, c.object_path) = '[]'::jsonb
      and not exists (select from private.commercial_storage_backfill_issues i
        where i.origin_table = 'quotes' and i.origin_id = q.id)
      and not exists (select from private.commercial_storage_claims x
        where x.bucket_id = c.bucket_id and x.object_path = c.object_path
          and (x.company_id, x.origin_table, x.origin_id) is distinct from (c.company_id, c.origin_table, c.origin_id))
      and not exists (select from private.commercial_storage_links l
        where l.bucket_id = c.bucket_id and l.object_path = c.object_path)
      and not exists (select from public.quotes other
        where other.pdf_storage_path = q.pdf_storage_path and other.id <> q.id)
    order by q.pdf_storage_path for update of q
  loop
    if private.commercial_storage_register('quotes', to_jsonb(preventivo), false) <> 1 then
      raise exception 'Indicizzazione del preventivo incompleta';
    end if;
  end loop;
end
$ripristino$;
