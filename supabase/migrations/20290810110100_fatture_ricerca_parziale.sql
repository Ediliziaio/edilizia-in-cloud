-- Creata con Supabase CLI il 04/12/2026, ordinata dopo le dipendenze del motore.
set local lock_timeout = '3s';
set local statement_timeout = '60s';
-- La ricerca libera confronta sottostringhe letterali; le frasi fra virgolette
-- conservano la semantica esatta. Restano invariati RLS, filtri e paginazione.
create or replace function search_private.contains_terms(actual text[], wanted text[], partial_numbers boolean default false)
returns boolean language sql immutable security invoker set search_path = '' as $$
 select not exists (
   select 1 from unnest(wanted) w
   where not exists (select 1 from unnest(actual) a where case when (not partial_numbers and w ~ '^[0-9]+$') or w ~ '^(m[0-9]+|dn[0-9]+|[0-9]+([.][0-9]+)?(mm2|m2|m3|kwh|kw|mm|cm|kg|g|l|m)|[0-9.]+x[0-9.x]+(mm)?)$' then a=w else strpos(a,w)>0 end)
 );
$$;
revoke all on function search_private.contains_terms(text[],text[],boolean) from public, anon;
grant execute on function search_private.contains_terms(text[],text[],boolean) to authenticated;

do $patch$
declare signature text; definition text; revised text;
begin
 foreach signature in array array[
   'public.search_invoice_documents(uuid,text,jsonb,integer,integer)',
   'search_private.search_broad_documents(uuid,text,jsonb,integer,integer,jsonb)',
   'search_private.filters_match(jsonb,text,text,jsonb,jsonb)'
 ] loop
   definition := pg_get_functiondef(signature::regprocedure);
   revised := regexp_replace(definition, '([ui])\.tokens\s*@>\s*terms', 'search_private.contains_terms(\1.tokens, terms, \1.field in (''numero_fattura'',''numero'',''invoice_number'',''cedente_ragione_sociale'',''cliente_snapshot'',''client_company_name''))', 'g');
   revised := regexp_replace(revised, 'p\.token\s*=\s*candidate', 'strpos(p.token, candidate) > 0', 'g');
   revised := regexp_replace(revised, 'vals\s*@>\s*search_private.tokens\(value\)', 'search_private.contains_terms(vals, search_private.tokens(value))', 'g');
   revised:=replace(revised,'search_private.tokens(coalesce(d->>''numero_fattura'',d->>''numero'',d->>''invoice_number'')) @> search_private.tokens(value)','search_private.contains_terms(search_private.tokens(coalesce(d->>''numero_fattura'',d->>''numero'',d->>''invoice_number'')),search_private.tokens(value),true)');
   revised:=replace(revised,'search_private.tokens(coalesce(d->>''cedente_ragione_sociale'',nullif(d->''cliente_snapshot''->>''ragione_sociale'',''''),d->>''client_company_name'',concat_ws('' '',d->''cliente_snapshot''->>''nome'',d->''cliente_snapshot''->>''cognome''))) @> search_private.tokens(value)','search_private.contains_terms(search_private.tokens(coalesce(d->>''cedente_ragione_sociale'',nullif(d->''cliente_snapshot''->>''ragione_sociale'',''''),d->>''client_company_name'',concat_ws('' '',d->''cliente_snapshot''->>''nome'',d->''cliente_snapshot''->>''cognome''))),search_private.tokens(value),true)');
   revised:=replace(revised,'select i.* from search_private.invoice_postings','select distinct i.* from search_private.invoice_postings');
   if revised = definition and position('search_private.contains_terms' in definition) = 0 then
     raise exception 'La funzione % non corrisponde alla versione attesa', signature;
   end if;
   execute revised;
 end loop;
end $patch$;
