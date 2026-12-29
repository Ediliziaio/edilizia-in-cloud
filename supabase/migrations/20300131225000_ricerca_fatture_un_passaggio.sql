-- Ricerca nelle fatture: 3-5 secondi con due parole comuni, a volte oltre gli 8 del limite («Ricerca non disponibile»).
-- Stessi risultati, stesso ordine, stesse regole di lettura: cambia solo quante volte si rileggono le righe.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- L'indice delle parole cresce ogni giorno ma, con la soglia normale (20% di 1,6 milioni), restava settimane senza
-- pulizia: ogni ricerca che poteva leggere il solo indice tornava alla tabella 259.000 volte.
ALTER TABLE search_private.invoice_postings SET (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02);
ALTER TABLE search_private.invoice_units SET (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02);

-- Il permesso sull'ordine si controlla una volta per ordine, non una per ogni sua riga (1.075 volte per 214 ordini).
CREATE OR REPLACE FUNCTION search_private.invoice_acl_order_lines()
 RETURNS TABLE(company_id uuid, document_id uuid, order_id uuid, item_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
WITH x AS MATERIALIZED (
  SELECT f.id AS doc, f.company_id, f.purchase_order_id AS po FROM public.fatture_ricevute f
   WHERE f.purchase_order_id IS NOT NULL AND f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
  UNION SELECT f.id, f.company_id, f.purchase_order_id FROM public.fatture_ricevute f
   WHERE f.purchase_order_id IS NOT NULL AND (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL
  UNION SELECT l.fattura_id, l.company_id, l.purchase_order_id FROM public.fattura_ricevuta_ordini l
   WHERE l.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
  UNION SELECT l.fattura_id, l.company_id, l.purchase_order_id FROM public.fattura_ricevuta_ordini l
   WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL
), ordini AS MATERIALIZED (
  SELECT p.id, p.company_id FROM public.purchase_orders p WHERE p.id IN (SELECT x.po FROM x)
)
SELECT p.company_id, x.doc, p.id, i.id
  FROM ordini p
  JOIN x ON x.po = p.id AND x.company_id = p.company_id
  JOIN public.purchase_order_items i ON i.purchase_order_id = p.id AND i.company_id = p.company_id;
$function$;

CREATE OR REPLACE FUNCTION search_private.search_broad_documents(p_company_id uuid, p_direction text, p_query jsonb, p_limit integer, p_offset integer, payments jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare terms text[];phrases text[];excluded text[];candidate text; parole text[];filters jsonb;numeric_value numeric;
 metadata_only boolean;row_filters boolean;bands integer[];band integer;remaining integer;probe integer;
 gathered jsonb='[]';trovate jsonb='[]';trovate_ok boolean=false;skip_keys text[]='{}';rec record;answer jsonb;query_year integer;year_from date;year_to date;
begin
 -- The public entry point validates the full contract; this non-exposed helper
 -- also bounds work if called directly from an authenticated SQL session.
 if auth.uid() is null or p_company_id is null or p_direction not in ('ricevute','emesse') or p_direction is null then raise exception 'Parametri ricerca non validi' using errcode='22023';end if;
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 10000 or p_query->>'version' is distinct from '1' then raise exception 'Limiti ricerca non validi' using errcode='22023';end if;
 if jsonb_typeof(p_query->'terms') is distinct from 'array' or jsonb_typeof(p_query->'phrases') is distinct from 'array' or jsonb_typeof(p_query->'excluded') is distinct from 'array' or jsonb_typeof(p_query->'filters') is distinct from 'array' then raise exception 'Query non valida' using errcode='22023';end if;
 if jsonb_array_length(p_query->'terms')+jsonb_array_length(p_query->'phrases')+jsonb_array_length(p_query->'excluded')>20 or jsonb_array_length(p_query->'filters')>10 then raise exception 'Query troppo complessa' using errcode='22023';end if;
 select coalesce(array_agg(value),'{}') into terms from jsonb_array_elements_text(p_query->'terms');
 select coalesce(array_agg(value),'{}') into phrases from jsonb_array_elements_text(p_query->'phrases');
 select coalesce(array_agg(value),'{}') into excluded from jsonb_array_elements_text(p_query->'excluded');
 filters:=p_query->'filters';select s.candidate, s.parole into candidate, parole from search_private.parole_candidate(p_company_id, terms, phrases) s;
 -- Reject other years before expensive row/financial traversal, using source dates.
 -- Final filters_match still applies every original condition on the same unit.
 select(f->>'value')::integer into query_year from jsonb_array_elements(filters)f where f->>'field'='anno'and f->>'value'~'^(19|20|21)[0-9]{2}$'limit 1;
 if query_year is not null then year_from:=make_date(query_year,1,1);year_to:=make_date(query_year+1,1,1);end if;
 row_filters:=exists(select 1 from jsonb_array_elements(filters) f where f->>'field' in ('prezzo','iva','articolo'));
 metadata_only:=cardinality(terms)=0 and cardinality(phrases)=0 and not row_filters;
 numeric_value:=case when cardinality(terms)=1 and cardinality(phrases)=0 and cardinality(excluded)=0 then search_private.number(terms[1]) end;
 if metadata_only then bands:=array[60];
 elsif cardinality(terms)=0 then bands:=array[100,60,50,40];
 elsif numeric_value is not null then bands:=array[120,100,90,80,60,50,40];
 else bands:=array[120,100,80,60,50,40];end if;
 -- Un passaggio solo: le righe che contengono la parola più rara si leggono una volta, si confrontano con tutta la
 -- ricerca e ogni documento prende la fascia migliore. Prima ogni fascia rileggeva tutte le fatture dell'azienda,
 -- dalla più recente, finché non riempiva la pagina: due parole comuni che raramente stanno insieme costavano 1,4
 -- secondi per fascia. Oltre ventimila righe (termini di una o due lettere) resta il giro per fasce qui sotto,
 -- che si ferma appena la pagina è piena.
 if candidate is not null and not metadata_only then
  with t as materialized (
   select p.source,p.document_id,p.unit_key,p.rank_base,p.token_count
   from search_private.invoice_postings p
   where p.company_id=p_company_id and p.token = any(parole) and p.rank_base in (100,60,50,40)
    and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate')))
   limit 20001
  ), quante as materialized (select count(*) n from t), migliori as (
   select d.source,d.id,d.data,
    max(case when p.rank_base in (100,60) and cardinality(terms)>0 and u.tokens=terms then p.rank_base+20 else p.rank_base end) score
   from t p
   join search_private.invoice_units u on u.source=p.source and u.document_id=p.document_id and u.unit_key=p.unit_key
   join search_private.documents d on ((p_direction='ricevute' and d.source='ricevute') or (p_direction='emesse' and d.source in ('native','importate'))) and d.source=p.source and d.id=p.document_id and d.company_id=p_company_id
   where (select n from quante)<=20000
    and u.field not in ('copertura_xml','copertura_dati') and search_private.contains_terms(u.tokens, terms, u.field in ('numero_fattura','numero','invoice_number','cedente_ragione_sociale','cliente_snapshot','client_company_name')) and not(u.tokens && excluded)
    and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
    and search_private.filters_match(d.doc,d.source,u.unit_key,filters,payments)
   group by d.source,d.id,d.data
  ), pagina as (
   select * from migliori order by score desc,data desc,id,source limit p_offset+p_limit+1
  ) select (select n from quante)<=20000,
    coalesce((select jsonb_agg(jsonb_build_object('source',source,'id',id,'data',data,'score',score) order by score desc,data desc,id,source) from pagina),'[]'::jsonb)
   into trovate_ok,trovate;
  if trovate_ok then
   if numeric_value is null then
    gathered:=trovate;bands:='{}';
   else
    -- Un numero può essere anche un importo (fascia 90): prima le corrispondenze migliori, poi gli importi, poi il resto.
    select coalesce(jsonb_agg(x) filter(where (x->>'score')::integer>90),'[]'::jsonb),
           coalesce(array_agg((x->>'source')||'|'||(x->>'id')) filter(where (x->>'score')::integer>90),'{}')
      into gathered,skip_keys from jsonb_array_elements(trovate) x;
    bands:=array[90];
   end if;
  end if;
 end if;
 foreach band in array bands loop
  remaining:=p_offset+p_limit+1-jsonb_array_length(gathered);
  exit when remaining<=0;
  probe:=201;
  if candidate is not null and band<>90 then
   -- Exact bands are empty immediately when the indexed token count differs.
   select count(*) into probe from (
    select 1 from search_private.invoice_postings p
    where p.company_id=p_company_id and p.token = any(parole) and p.rank_base=case band when 120 then 100 when 80 then 60 else band end
     and (band not in (120,80) or p.token_count=cardinality(terms))
     and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate')))
    limit 201
   ) limited;
  end if;
  if probe=0 then continue;end if;
  if probe<=200 and candidate is not null and band<>90 then
   -- A rare higher-ranked exact result must precede newer broad results,
   -- without scanning all document headers to locate that rare result.
   for rec in
    select d.source,d.id,d.data
    from search_private.invoice_postings p
    join search_private.invoice_units u
     on u.source=p.source and u.document_id=p.document_id and u.unit_key=p.unit_key
    join search_private.documents d on ((p_direction='ricevute' and d.source='ricevute') or (p_direction='emesse' and d.source in ('native','importate'))) and d.source=p.source and d.id=p.document_id and d.company_id=p.company_id
    where p.company_id=p_company_id and p.token = any(parole) and p.rank_base=case band when 120 then 100 when 80 then 60 else band end
     and (band not in (120,80) or p.token_count=cardinality(terms))
     and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate')))
     and not((d.source||'|'||d.id::text)=any(skip_keys))
     and u.field not in ('copertura_xml','copertura_dati') and search_private.contains_terms(u.tokens, terms, u.field in ('numero_fattura','numero','invoice_number','cedente_ragione_sociale','cliente_snapshot','client_company_name')) and not(u.tokens && excluded)
     and ((band in (120,80) and u.tokens=terms) or (band in (100,60) and (cardinality(terms)=0 or u.tokens<>terms)) or band in (50,40))
     and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
     and search_private.filters_match(d.doc,d.source,u.unit_key,filters,payments)
    group by d.source,d.id,d.data order by d.data desc,d.id,d.source limit remaining
   loop
    gathered:=gathered||jsonb_build_object('source',rec.source,'id',rec.id,'data',rec.data,'score',band);
    skip_keys:=array_append(skip_keys,rec.source||'|'||rec.id::text);
   end loop;
  elsif band=90 then
   -- Importi (20290822170200): un solo comando su tutta l'azienda. Il giro documento per documento
   -- rileggeva l'indice a ogni fattura sotto le regole di lettura (circa 30 ms l'una): 15 s su mille fatture.
   for rec in
    with docs as materialized (
     select d.source,d.id,d.data,d.doc from search_private.invoice_units h
     join search_private.documents d on ((p_direction='ricevute' and d.source='ricevute') or (p_direction='emesse' and d.source in ('native','importate'))) and d.source=h.source and d.id=h.document_id and d.company_id=h.company_id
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
  else
   -- The partial metadata index supplies document/date order before LATERAL
   -- checks. OFFSET 0 prevents hoisting the per-document search above LIMIT.
   for rec in
    select d.source,d.id,d.data
    from (
     select h.source,h.document_id,h.company_id,h.document_date,h.unit_key from search_private.invoice_units h
     where h.unit_key='document' and h.company_id=p_company_id
      and ((p_direction='ricevute' and h.source='ricevute') or (p_direction='emesse' and h.source in ('native','importate')))
      and not((h.source||'|'||h.document_id::text)=any(skip_keys))
     order by h.document_date desc,h.document_id,h.source offset 0
    ) h
    join lateral (select d.* from search_private.documents d where d.source=h.source and d.id=h.document_id and d.company_id=h.company_id and(year_from is null or(d.data>=year_from and d.data<year_to))offset 0) d on true
    join lateral (
     select 1 from search_private.invoice_units u
     where band<>90 and u.source=h.source and u.document_id=h.document_id
      and u.field not in ('copertura_xml','copertura_dati')
      and (not metadata_only or u.unit_key='document')
      and (metadata_only or search_private.unit_rank(u.scope,u.line)=case band when 120 then 100 when 80 then 60 else band end)
      and search_private.contains_terms(u.tokens, terms, u.field in ('numero_fattura','numero','invoice_number','cedente_ragione_sociale','cliente_snapshot','client_company_name')) and not(u.tokens && excluded)
      and (metadata_only or (band in (120,80) and u.tokens=terms) or (band in (100,60) and (cardinality(terms)=0 or u.tokens<>terms)) or band in (50,40))
      and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
      and search_private.filters_match(d.doc,d.source,u.unit_key,filters,payments)
     union all
     select 1 from search_private.financial_units(d.doc,d.source) a
     where band=90 and a.amount=numeric_value and search_private.filters_match(d.doc,d.source,a.unit_key,filters,payments)
     limit 1 offset 0
    ) hit on true
    where h.unit_key='document' and h.company_id=p_company_id
     and ((p_direction='ricevute' and h.source='ricevute') or (p_direction='emesse' and h.source in ('native','importate')))
     and not((h.source||'|'||h.document_id::text)=any(skip_keys))
    order by h.document_date desc,h.document_id,h.source limit remaining
   loop
    gathered:=gathered||jsonb_build_object('source',rec.source,'id',rec.id,'data',rec.data,'score',band);
    skip_keys:=array_append(skip_keys,rec.source||'|'||rec.id::text);
   end loop;
  end if;
 end loop;
 -- Dopo gli importi, le corrispondenze meno forti dei documenti che un importo non ha già portato dentro.
 if trovate_ok and numeric_value is not null then
  select gathered||coalesce(jsonb_agg(x order by (x->>'score')::integer desc,(x->>'data')::date desc,(x->>'id')::uuid,x->>'source'),'[]'::jsonb)
    into gathered from jsonb_array_elements(trovate) x
   where not(((x->>'source')||'|'||(x->>'id'))=any(skip_keys));
 end if;
 -- Original tables consume only identifiers. Reuse identical gathered matches,
 -- rank and pagination; avoid all_hits/snippets that this consumer never reads.
 if p_query->>'mode'='ids'then
  with chosen as(
   select g.source,g.id,g.score,g.data from jsonb_to_recordset(gathered)g(source text,id uuid,data date,score integer)
   order by g.score desc,g.data desc,g.id,g.source limit p_limit offset p_offset
  )select jsonb_build_object('results',coalesce((select jsonb_agg(jsonb_build_object('source',source,'id',id)order by score desc,data desc,id,source)from chosen),'[]'::jsonb),
   'hasMore',jsonb_array_length(gathered)>p_offset+p_limit)into answer;
  return answer;
 end if;

 with chosen as materialized (
  select g.source,g.id,g.score from jsonb_to_recordset(gathered) g(source text,id uuid,data date,score integer)
  order by g.score desc,g.data desc,g.id,g.source limit p_limit offset p_offset
 ), page_documents as materialized (
  select d.*,g.score from chosen g join search_private.documents d on ((p_direction='ricevute' and d.source='ricevute') or (p_direction='emesse' and d.source in ('native','importate'))) and d.source=g.source and d.id=g.id and d.company_id=p_company_id
 ), all_hits as (
  select d.source,d.id,
   case when metadata_only then 'filtri_documento' else u.field end field,u.line,u.unit_key,
   case when metadata_only then (select string_agg((f->>'field')||(f->>'operator')||(f->>'value'),' · ') from jsonb_array_elements(filters) f) else u.original end original,
   search_private.unit_rank(u.scope,u.line)+case when u.scope='original' and cardinality(terms)>0 and u.tokens=terms then 20 else 0 end score
  from page_documents d join search_private.invoice_units u on u.source=d.source and u.document_id=d.id
  where u.field not in ('copertura_xml','copertura_dati') and (not metadata_only or u.unit_key='document')
   and search_private.contains_terms(u.tokens, terms, u.field in ('numero_fattura','numero','invoice_number','cedente_ragione_sociale','cliente_snapshot','client_company_name')) and not(u.tokens && excluded)
   and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
   and search_private.filters_match(d.doc,d.source,u.unit_key,filters,payments)
  union all
  select d.source,d.id,a.field,a.line,a.unit_key,a.amount::text,90
  from page_documents d cross join lateral search_private.financial_units(d.doc,d.source) a
  where numeric_value is not null and a.amount=numeric_value and search_private.filters_match(d.doc,d.source,a.unit_key,filters,payments)
 ), ranked_hits as (
  select a.*,row_number() over(partition by a.source,a.id order by a.score desc,a.unit_key,a.field) rn from all_hits a
 ), summaries as (
  select source,id,count(*)::integer match_count,
   jsonb_agg(jsonb_build_object('field',field,'line',line,'text',left(original,400),'origin',search_private.match_origin(source,id,p_company_id,unit_key)) order by score desc,unit_key,field) filter(where rn<=5) matches
  from ranked_hits group by source,id
 ), results as (
  select d.source,d.id,d.numero,d.data,d.controparte,d.totale,d.stato,d.tipo,d.score,payments->(d.source||'|'||d.id::text)payment_info,s.match_count,s.matches
  from page_documents d join summaries s on s.source=d.source and s.id=d.id
 )
 select jsonb_build_object('results',coalesce((select jsonb_agg(to_jsonb(r) order by score desc,data desc,id,source) from results r),'[]'::jsonb),
  'hasMore',jsonb_array_length(gathered)>p_offset+p_limit,
  'coverage',jsonb_build_object('version',1,'scope','Fatture, testi degli allegati già acquisiti e documenti collegati esplicitamente','partial',true,
    'limitations',jsonb_build_array('I file senza testo acquisito non vengono riletti','I documenti collegati non dimostrano fatturazione, consegna o pagamento')))
 into answer;
 return answer;
end $function$;
