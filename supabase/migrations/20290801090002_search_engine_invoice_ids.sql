-- Generated with Supabase CLI, reordered after the installed base version.
-- Only two existing read-only functions change; their grants/RLS remain intact.
-- Read-only optimization: existing RPC/helper, unchanged invoker authorization.
-- No tables, indexes, policies, grants or backfill. Legacy full responses remain.
do $preflight$
begin
 if to_regprocedure('public.search_invoice_documents(uuid,text,jsonb,integer,integer)')is null
 or to_regprocedure('search_private.search_broad_documents(uuid,text,jsonb,integer,integer,jsonb)')is null
 then raise exception 'Install the invoice search base before the ids projection';end if;
end $preflight$;

create or replace function search_private.search_broad_documents(p_company_id uuid,p_direction text,p_query jsonb,p_limit integer,p_offset integer,payments jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare terms text[];phrases text[];excluded text[];candidate text;filters jsonb;numeric_value numeric;
 metadata_only boolean;row_filters boolean;bands integer[];band integer;remaining integer;probe integer;
 gathered jsonb='[]';skip_keys text[]='{}';rec record;answer jsonb;query_year integer;year_from date;year_to date;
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
 filters:=p_query->'filters';candidate:=search_private.candidate_token(terms,phrases);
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
 foreach band in array bands loop
  remaining:=p_offset+p_limit+1-jsonb_array_length(gathered);
  exit when remaining<=0;
  probe:=201;
  if candidate is not null and band<>90 then
   -- Exact bands are empty immediately when the indexed token count differs.
   select count(*) into probe from (
    select 1 from search_private.invoice_postings p
    where p.company_id=p_company_id and p.token=candidate and p.rank_base=case band when 120 then 100 when 80 then 60 else band end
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
    from search_private.invoice_postings p join search_private.invoice_units u
     on u.source=p.source and u.document_id=p.document_id and u.unit_key=p.unit_key
    join search_private.documents d on d.source=p.source and d.id=p.document_id and d.company_id=p.company_id
    where p.company_id=p_company_id and p.token=candidate and p.rank_base=case band when 120 then 100 when 80 then 60 else band end
     and (band not in (120,80) or p.token_count=cardinality(terms))
     and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate')))
     and not((d.source||'|'||d.id::text)=any(skip_keys))
     and u.field not in ('copertura_xml','copertura_dati') and u.tokens @> terms and not(u.tokens && excluded)
     and ((band in (120,80) and u.tokens=terms) or (band in (100,60) and (cardinality(terms)=0 or u.tokens<>terms)) or band in (50,40))
     and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
     and search_private.filters_match(d.doc,d.source,u.unit_key,filters,payments)
    group by d.source,d.id,d.data order by d.data desc,d.id,d.source limit remaining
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
      and u.tokens @> terms and not(u.tokens && excluded)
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
  select d.*,g.score from chosen g join search_private.documents d on d.source=g.source and d.id=g.id and d.company_id=p_company_id
 ), all_hits as (
  select d.source,d.id,
   case when metadata_only then 'filtri_documento' else u.field end field,u.line,u.unit_key,
   case when metadata_only then (select string_agg((f->>'field')||(f->>'operator')||(f->>'value'),' · ') from jsonb_array_elements(filters) f) else u.original end original,
   search_private.unit_rank(u.scope,u.line)+case when u.scope='original' and cardinality(terms)>0 and u.tokens=terms then 20 else 0 end score
  from page_documents d join search_private.invoice_units u on u.source=d.source and u.document_id=d.id
  where u.field not in ('copertura_xml','copertura_dati') and (not metadata_only or u.unit_key='document')
   and u.tokens @> terms and not(u.tokens && excluded)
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
end $$;

create or replace function public.search_invoice_documents(p_company_id uuid,p_direction text,p_query jsonb,p_limit integer default 25,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare terms text[]; exclusions text[]; phrases text[]; q jsonb; f jsonb; answer jsonb; candidate text; candidate_count integer; payments jsonb;
begin
 if auth.uid() is null then raise exception 'Autenticazione richiesta' using errcode='42501'; end if;
 if p_direction not in ('ricevute','emesse') or p_direction is null or p_company_id is null or p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0 or p_offset>10000 then raise exception 'Parametri ricerca non validi' using errcode='22023'; end if;
 if jsonb_typeof(p_query)<>'object' or p_query is null or p_query->>'version' is distinct from '1' or length(coalesce(p_query->>'raw',''))>400 then raise exception 'Contratto ricerca non valido' using errcode='22023'; end if;
 if p_query ? 'mode' and (jsonb_typeof(p_query->'mode')is distinct from 'string' or p_query->>'mode'<>'ids')then raise exception 'Modalità ricerca non valida'using errcode='22023';end if;
 foreach q in array array[p_query->'terms',p_query->'phrases',p_query->'excluded',p_query->'filters',p_query->'errors'] loop
  if jsonb_typeof(q) is distinct from 'array' then raise exception 'Array ricerca non valido' using errcode='22023'; end if;
 end loop;
 if jsonb_array_length(p_query->'terms')+jsonb_array_length(p_query->'phrases')+jsonb_array_length(p_query->'filters')=0 then raise exception 'Inserisci almeno un termine o filtro' using errcode='22023'; end if;
 if jsonb_array_length(p_query->'errors')>0 or jsonb_array_length(p_query->'terms')+jsonb_array_length(p_query->'phrases')+jsonb_array_length(p_query->'excluded')>20 or jsonb_array_length(p_query->'filters')>10 then raise exception 'Ricerca non valida o troppo complessa' using errcode='22023'; end if;
 for q in select value from jsonb_array_elements((p_query->'terms')||(p_query->'phrases')||(p_query->'excluded')) loop
  if jsonb_typeof(q)<>'string' or length(q#>>'{}')>400 or length(q#>>'{}')=0 then raise exception 'Termine non valido' using errcode='22023'; end if;
 end loop;
 for f in select value from jsonb_array_elements(p_query->'filters') loop
  if jsonb_typeof(f)<>'object' or coalesce(f->>'field','') not in ('fattura','fornitore','cliente','articolo','anno','prezzo','importo','iva','stato','residuo','pagamento','data_emissione','data_ricezione','data_scadenza','data_pagamento') or coalesce(f->>'operator','') not in (':','=','<','>','<=','>=') or jsonb_typeof(f->'value') is distinct from 'string' or length(f->>'value') not between 1 and 200 then raise exception 'Filtro non valido' using errcode='22023'; end if;
  if f->>'field' in ('prezzo','importo','iva','residuo') then
   if search_private.number(f->>'value') is null then raise exception 'Numero filtro non valido' using errcode='22023'; end if;
  elsif f->>'field'in('data_emissione','data_ricezione','data_scadenza','data_pagamento')then
   if search_private.date_value(f->>'value')is null then raise exception'Data filtro non valida'using errcode='22023';end if;
  elsif f->>'operator' not in (':','=') then raise exception 'Operatore filtro non valido' using errcode='22023'; end if;
  if f->>'field' in ('fattura','fornitore','cliente','articolo','stato') and cardinality(search_private.tokens(f->>'value'))=0 then raise exception 'Filtro senza termini' using errcode='22023'; end if;
  if f->>'field'='pagamento'and lower(f->>'value')not in('pagata','parziale','da-pagare','non-previsto')then raise exception'Stato pagamento non valido'using errcode='22023';end if;
  if f->>'field'='anno' and f->>'value' !~ '^(19|20|21)[0-9]{2}$' then raise exception 'Anno non valido' using errcode='22023'; end if;
 end loop;
 if jsonb_array_length(p_query->'excluded')>0 and jsonb_array_length(p_query->'terms')+jsonb_array_length(p_query->'phrases')=0 and not exists(select 1 from jsonb_array_elements(p_query->'filters') ff where ff->>'field' in ('articolo','prezzo','iva')) then raise exception 'Aggiungi un termine positivo o un filtro di riga' using errcode='22023';end if;
 select coalesce(array_agg(value),'{}') into terms from jsonb_array_elements_text(p_query->'terms');
 select coalesce(array_agg(value),'{}') into exclusions from jsonb_array_elements_text(p_query->'excluded');
 select coalesce(array_agg(value),'{}') into phrases from jsonb_array_elements_text(p_query->'phrases');
 payments:=search_private.financial_context(p_company_id,p_direction,p_query->'filters');
 if p_query->>'mode'='ids'then return search_private.search_broad_documents(p_company_id,p_direction,p_query,p_limit,p_offset,payments);end if;
 candidate:=search_private.candidate_token(terms,phrases);
 if candidate is not null then
  select count(*) into candidate_count from (select 1 from search_private.invoice_postings p where p.company_id=p_company_id and p.token=candidate and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate'))) limit 201) probe;
 end if;
 if candidate is null or candidate_count>200 or (cardinality(terms)=1 and search_private.number(terms[1]) is not null) then
  return search_private.search_broad_documents(p_company_id,p_direction,p_query,p_limit,p_offset,payments);
 end if;
 -- Equality postings narrow rows before expensive source checks; the complete
 -- unit predicate below enforces every term and the same-original-line rule.
 with candidate_units as (
  select i.* from search_private.invoice_postings p join search_private.invoice_units i
   on i.source=p.source and i.document_id=p.document_id and i.unit_key=p.unit_key
  where candidate is not null and p.company_id=p_company_id and p.token=candidate
  union all
  select i.* from search_private.invoice_units i where candidate is null and i.company_id=p_company_id
 ), candidates as materialized (
  select i.source,i.document_id,i.company_id,i.unit_key,
   case when cardinality(terms)=0 and cardinality(phrases)=0 and not exists(select 1 from jsonb_array_elements(p_query->'filters') flt(v) where flt.v->>'field' in ('prezzo','iva','articolo')) then 'filtri_documento' else i.field end field,
   i.line,
   case when cardinality(terms)=0 and cardinality(phrases)=0 and not exists(select 1 from jsonb_array_elements(p_query->'filters') flt(v) where flt.v->>'field' in ('prezzo','iva','articolo')) then (select string_agg((flt.v->>'field')||(flt.v->>'operator')||(flt.v->>'value'),' · ') from jsonb_array_elements(p_query->'filters') flt(v)) else i.original end original,
   search_private.unit_rank(i.scope,i.line) + case when i.scope='original' and cardinality(terms)>0 and i.tokens=terms then 20 else 0 end score
  from candidate_units i
  where i.company_id=p_company_id and ((p_direction='ricevute' and i.source='ricevute') or (p_direction='emesse' and i.source in ('native','importate')))
   and (cardinality(terms)>0 or cardinality(phrases)>0 or exists(select 1 from jsonb_array_elements(p_query->'filters') flt(v) where flt.v->>'field' in ('prezzo','iva','articolo')) or i.unit_key='document')
   and i.field not in ('copertura_xml','copertura_dati') and i.tokens @> terms and not(i.tokens && exclusions)
   and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(i.tokens,' ')||' ')=0)
 ), numeric_candidates as (
  select d.source,d.id document_id,d.company_id,a.unit_key,a.field,a.line,a.amount::text original,90 score
  from search_private.documents d
  cross join lateral search_private.financial_units(d.doc,d.source) a
  where cardinality(terms)=1 and search_private.number(terms[1]) is not null
   and cardinality(phrases)=0 and cardinality(exclusions)=0
   and d.company_id=p_company_id and ((p_direction='ricevute' and d.source='ricevute') or (p_direction='emesse' and d.source in ('native','importate')))
   and a.amount=search_private.number(terms[1])
 ), combined as (
  select c.source,c.document_id,c.company_id,c.unit_key,c.field,c.line,c.original,c.score from candidates c
  union all select * from numeric_candidates
 ), ranked_matches as (
  select d.*,c.field,c.line,c.original,c.score,c.unit_key,
   row_number() over(partition by d.source,d.id order by c.score desc,c.unit_key,c.field) rn
  from combined c join search_private.documents d on d.source=c.source and d.id=c.document_id and d.company_id=c.company_id
  where search_private.filters_match(d.doc,d.source,c.unit_key,p_query->'filters',payments)
 ), matched as (
  select d.source,d.id,d.numero,d.data,d.controparte,d.totale,d.stato,d.tipo,payments->(d.source||'|'||d.id::text)payment_info,max(d.score) score,
   count(*)::integer match_count,
   jsonb_agg(jsonb_build_object('field',d.field,'line',d.line,'text',left(d.original,400),'origin',search_private.match_origin(d.source,d.id,p_company_id,d.unit_key)) order by d.score desc,d.unit_key,d.field) filter(where d.rn<=5) matches
  from ranked_matches d
  group by d.source,d.id,d.numero,d.data,d.controparte,d.totale,d.stato,d.tipo
 ), page as (select * from matched order by score desc,data desc,id,source limit p_limit+1 offset p_offset),
 chosen as (select * from page order by score desc,data desc,id,source limit p_limit)
 select jsonb_build_object('results',coalesce((select jsonb_agg(to_jsonb(chosen) order by score desc,data desc,id,source) from chosen),'[]'::jsonb),
  'hasMore',(select count(*)>p_limit from page),
  'coverage',jsonb_build_object('version',1,'scope','Fatture, testi degli allegati già acquisiti e documenti collegati esplicitamente','partial',true,
    'limitations',jsonb_build_array('I file senza testo acquisito non vengono riletti','I documenti collegati non dimostrano fatturazione, consegna o pagamento')))
 into answer;
 return answer;
end $$;
