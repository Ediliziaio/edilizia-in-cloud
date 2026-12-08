-- Ricerca fatture: la fascia «importo» (cerca 553, 100, 2024…) in un solo comando (07/12/2026).
--
-- Con un numero la ricerca prova anche gli importi (totale, imponibile, IVA, prezzi di riga, righe
-- XML). Lo faceva fattura per fattura: per ognuna `financial_units` rileggeva l'indice, e sotto le
-- regole di lettura (20290822170100) ogni rilettura costa circa 30 ms. Su mille fatture ricevute
-- (Demo 2) erano 15 secondi della fascia, 18-19 secondi in tutto: oltre i 12 secondi dopo cui
-- l'elenco dice «La ricerca non è disponibile».
--
-- Qui la fascia 90 legge una volta i documenti dell'azienda e confronta gli importi in blocco, con
-- le stesse sorgenti di `financial_units` e lo stesso `filters_match`. Provato come utente su
-- Demo 2 contro la versione precedente (553 e 100, ricevute ed emesse): risultati identici,
-- 553 ricevute da 18,7 s a 4,4 s. Il ramo vecchio della fascia 90 resta nel giro generale ma non
-- viene più raggiunto.
SET LOCAL lock_timeout = '3s';

DO $x$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('search_private.search_broad_documents(uuid,text,jsonb,integer,integer,jsonb)'::regprocedure);
  IF position('elsif band=90 then' IN d) = 0 THEN
    d := replace(d, E'  else\n   -- The partial metadata index', $b9$  elsif band=90 then
   -- Importi (20290822170200): un solo comando su tutta l'azienda. Il giro documento per documento
   -- rileggeva l'indice a ogni fattura sotto le regole di lettura (circa 30 ms l'una): 15 s su mille fatture.
   for rec in
    with docs as materialized (
     select d.source,d.id,d.data,d.doc from search_private.invoice_units h
     join search_private.documents d on d.source=h.source and d.id=h.document_id and d.company_id=h.company_id
     where h.unit_key='document' and h.company_id=p_company_id
      and ((p_direction='ricevute' and h.source='ricevute') or (p_direction='emesse' and h.source in ('native','importate')))
      and not((h.source||'|'||h.document_id::text)=any(skip_keys))
      and (year_from is null or (d.data>=year_from and d.data<year_to))
    ), hits as materialized (
     select x.source,x.id,'amount:'||v.k unit_key from docs x cross join lateral (values
       ('totale_documento',coalesce(x.doc->>'totale_documento',x.doc->>'total')),
       ('imponibile_documento',coalesce(x.doc->>'imponibile_totale',x.doc->>'subtotal')),
       ('iva_documento',coalesce(x.doc->>'iva_totale',x.doc->>'tax_amount'))) v(k,v)
      where search_private.number(v.v)=numeric_value
     union all
     select x.source,x.id,'line:'||r.ord from docs x
      cross join lateral jsonb_array_elements(case when jsonb_typeof(x.doc->'righe')='array' then x.doc->'righe' else '[]'::jsonb end) with ordinality r(e,ord)
      where x.source in ('ricevute','native') and numeric_value in (search_private.number(coalesce(r.e->>'prezzo_unitario',r.e->>'prezzoUnitario')),
        search_private.number(coalesce(r.e->>'imponibile',r.e->>'prezzo_totale')),search_private.number(r.e->>'totale_riga'))
     union all
     select x.source,x.id,'import-line:'||l.id from docs x join public.invoice_lines l on l.invoice_id=x.id
      where x.source='importate' and numeric_value in (l.unit_price,l.line_net,l.line_gross)
     union all
     select x.source,x.id,i.unit_key from docs x join search_private.invoice_units i on i.source=x.source and i.document_id=x.id
      where x.source='ricevute' and i.parsed_line is not null
       and numeric_value in (search_private.number(i.parsed_line->>'prezzo_unitario'),search_private.number(i.parsed_line->>'imponibile'))
    )
    select x.source,x.id,x.data from docs x
    where exists(select 1 from hits a where a.source=x.source and a.id=x.id and search_private.filters_match(x.doc,x.source,a.unit_key,filters,payments))
    order by x.data desc,x.id,x.source limit remaining
   loop
    gathered:=gathered||jsonb_build_object('source',rec.source,'id',rec.id,'data',rec.data,'score',band);
    skip_keys:=array_append(skip_keys,rec.source||'|'||rec.id::text);
   end loop;
$b9$ || E'  else\n   -- The partial metadata index');
    IF position('elsif band=90 then' IN d) = 0 THEN
      RAISE EXCEPTION 'search_broad_documents: punto di inserimento non trovato';
    END IF;
    EXECUTE d;
  END IF;
END $x$;
