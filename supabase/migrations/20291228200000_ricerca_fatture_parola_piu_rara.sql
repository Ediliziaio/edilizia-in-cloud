set local lock_timeout = '3s';
create or replace function search_private.parole_candidate(p_company_id uuid, p_terms text[], p_phrases text[])
returns table(candidate text, parole text[])
language plpgsql stable security definer set search_path = ''
as $fn$
begin
  if auth.uid() is null
     or not coalesce(public.user_can_access_company(p_company_id) or public.user_can_read_accountant_company(p_company_id), false) then
    -- Nessun accesso all'azienda: le regole di lettura non darebbero comunque alcuna riga.
    return query select search_private.candidate_token(p_terms, p_phrases), '{}'::text[];
    return;
  end if;
  return query
  with termini as (
    select distinct t from unnest(p_terms || string_to_array(array_to_string(p_phrases, ' '), ' ')) t where t <> ''
  ), dizionario as materialized (
    select p.token, count(*) n from search_private.invoice_postings p
     where p.company_id = p_company_id and exists (select 1 from termini) group by p.token
  )
  select t.t, coalesce(array_agg(d.token) filter (where d.token is not null), '{}')
    from termini t left join dizionario d on strpos(d.token, t.t) > 0
   group by t.t
   order by coalesce(sum(d.n), 0), length(t.t) desc, t.t
   limit 1;
end $fn$;

revoke all on function search_private.parole_candidate(uuid, text[], text[]) from public, anon;
grant execute on function search_private.parole_candidate(uuid, text[], text[]) to authenticated;

do $mig$
declare
  f regprocedure;
  d text;
  direzione constant text := $q$((p_direction='ricevute' and d.source='ricevute') or (p_direction='emesse' and d.source in ('native','importate')))$q$;
begin
  foreach f in array array[
    'public.search_invoice_documents(uuid,text,jsonb,integer,integer)'::regprocedure,
    'search_private.search_broad_documents(uuid,text,jsonb,integer,integer,jsonb)'::regprocedure
  ] loop
    d := pg_get_functiondef(f);
    continue when position('parole_candidate' in d) > 0;
    if position('candidate:=search_private.candidate_token(terms,phrases);' in d) = 0
       or position('candidate text;' in d) = 0
       or position('strpos(p.token, candidate) > 0' in d) = 0 then
      raise exception 'Corpo di % diverso da quello atteso: correzione non applicata', f;
    end if;
    d := replace(d, 'candidate text;', 'candidate text; parole text[];');
    d := replace(d, 'candidate:=search_private.candidate_token(terms,phrases);',
      'select s.candidate, s.parole into candidate, parole from search_private.parole_candidate(p_company_id, terms, phrases) s;');
    d := replace(d, 'strpos(p.token, candidate) > 0', 'p.token = any(parole)');
    -- La vista documents unisce ricevute, native e importate: senza una direzione costante ogni
    -- risultato delle ricevute rileggeva anche tutte le emesse (250 ms l'uno).
    d := replace(d, 'join search_private.documents d on d.source=', 'join search_private.documents d on ' || direzione || ' and d.source=');
    execute d;
  end loop;
end $mig$;
