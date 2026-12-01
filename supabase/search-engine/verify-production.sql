with authoritative as(
 select 'ricevute'::text source,id,company_id from public.fatture_ricevute
 union all select 'native',id,company_id from public.documenti_fiscali where deleted_at is null and tipo not in('ddt','preventivo','proforma')
 union all select 'importate',id,company_id from public.invoices where deleted_at is null and document_type<>'proforma'
), coverage as(
 select a.source,a.company_id,count(*)::int expected,count(u.document_id)::int indexed,
 count(*)filter(where u.document_id is null)::int missing
 from authoritative a left join search_private.invoice_units u on u.source=a.source and u.document_id=a.id and u.company_id=a.company_id and u.unit_key='document'
 group by a.source,a.company_id
) select jsonb_build_object(
 'coverage',coalesce((select jsonb_agg(to_jsonb(c)order by c.company_id,c.source)from coverage c),'[]'::jsonb),
 'expected_documents',(select count(*)from authoritative),
 'missing_documents',(select coalesce(sum(missing),0)from coverage),
 'orphan_document_units',(select count(*)from search_private.invoice_units u where u.unit_key='document'and not exists(select 1 from authoritative a where a.source=u.source and a.id=u.document_id and a.company_id=u.company_id)),
 'index_errors',(select count(*)from search_private.index_errors),
 'wrong_versions',(select count(*)from search_private.invoice_units where normalization_version<>1),
 'units',(select count(*)from search_private.invoice_units),
 'postings',(select count(*)from search_private.invoice_postings),
 'bytes',(select coalesce(sum(pg_total_relation_size(c.oid)),0)from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='search_private'and c.relkind='r'),
 'triggers_missing',(select count(*)from(
  select v.table_name,v.trigger_name from(values('fatture_ricevute','search_invoice_changed'),('documenti_fiscali','search_invoice_changed'),('invoices','search_invoice_changed'),('invoice_lines','search_invoice_line_changed'))v(table_name,trigger_name)
  union all select t,'search_extra_'||op from unnest(array['fattura_allegati','document_analysis_results','fattura_ddt','fattura_ricevuta_ordini','ddt_ricezione','ddt_righe','purchase_orders','purchase_order_items','documenti_fiscali'])t cross join unnest(array['insert','update','delete'])op
 )expected where not exists(select 1 from pg_trigger tg join pg_class c on c.oid=tg.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'and c.relname=expected.table_name and tg.tgname=expected.trigger_name and tg.tgenabled<>'D')),
 'rls_tables',(select count(*)from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='search_private'and c.relkind='r'and c.relrowsecurity),
 'rpc',to_regprocedure('public.search_invoice_documents(uuid,text,jsonb,integer,integer)')::text
 ) verification;
