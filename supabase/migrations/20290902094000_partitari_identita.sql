-- Identità derivate dai documenti visibili, senza materializzare anagrafiche parallele.
create or replace view public.contabilita_identita_partite with (security_invoker=true) as
select s.company_id,s.esercizio,s.id,
  case when k.identita is not null then md5(s.company_id::text || ':' || k.identita) end as soggetto_id
from public.contabilita_scritture s
left join public.contabilita_scritture o on o.company_id=s.company_id and o.id=s.storno_di
cross join lateral (select coalesce(o.origine,s.origine) tipo,coalesce(o.origine_id,s.origine_id) rif) x
left join public.prima_nota_entries pn on pn.company_id=s.company_id and pn.id=x.rif and x.tipo in ('prima_nota','incasso_documento')
left join public.invoice_payments ip on ip.company_id=s.company_id and ip.id=x.rif and x.tipo='incasso'
left join public.invoices i on i.company_id=s.company_id and i.id=case
  when x.tipo in ('fattura_emessa','incasso_fattura') then x.rif else coalesce(ip.invoice_id,pn.invoice_id) end
left join public.documenti_fiscali d on d.company_id=s.company_id and d.id=case
  when x.tipo='fattura_emessa' then x.rif else pn.documento_fiscale_id end
left join public.fatture_ricevute f on f.company_id=s.company_id and f.id=x.rif and x.tipo in ('fattura_ricevuta','pagamento')
cross join lateral (
  select coalesce('fornitore:'||coalesce(f.fornitore_id,pn.supplier_id)::text,
    'passiva:'||upper(coalesce(nullif(trim(f.cedente_piva),''),nullif(trim(f.cedente_cf),''))),
    'attiva:'||upper(coalesce(nullif(trim(i.client_vat_number),''),nullif(trim(d.cliente_snapshot->>'partita_iva'),''),
      nullif(trim(i.client_fiscal_code),''),nullif(trim(d.cliente_snapshot->>'codice_fiscale'),''))),
    'cliente:'||i.client_id::text) as identita
) k;
revoke all on public.contabilita_identita_partite from public,anon;
grant select on public.contabilita_identita_partite to authenticated,service_role;
