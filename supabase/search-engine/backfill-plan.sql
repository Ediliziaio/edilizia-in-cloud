select source,company_id,count(*)::integer documents from(
 select 'ricevute'::text source,company_id from public.fatture_ricevute
 union all select 'native',company_id from public.documenti_fiscali
 union all select 'importate',company_id from public.invoices
)s group by source,company_id order by company_id,source;
