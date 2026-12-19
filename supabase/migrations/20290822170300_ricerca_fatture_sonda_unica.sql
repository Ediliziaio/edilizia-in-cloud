-- Ricerca fatture: la scansione iniziale dell'indice si fa una volta sola (07/12/2026).
--
-- `search_broad_documents` cerca il termine dentro i token con strpos, che sotto le regole di lettura
-- non può usare un indice: ogni passata scorre tutte le righe dell'azienda nell'indice (104 mila per
-- Demo 2, circa un secondo). Prima ne faceva una per fascia per contare (fino a sei) e un'altra per
-- ogni fascia «esatta» per leggere. Ora una sola passata raccoglie le righe trovate, fino a mille;
-- conteggi e fasce esatte lavorano su quelle. Oltre mille righe, o con termini di una-due lettere,
-- resta tutto come prima.
--
-- Provato come utente su Demo 2 contro la versione precedente (a, cemento, cancelleria, sim-l4b-001,
-- 553, 2024; ricevute ed emesse): risultati identici. cemento ricevute 2,2 → 1,2 s, sim-l4b-001
-- 3,5 → 1,9 s, emesse senza risultati 1,1 → 0,3 s.
SET LOCAL lock_timeout = '3s';

DO $x$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('search_private.search_broad_documents(uuid,text,jsonb,integer,integer,jsonb)'::regprocedure);
  IF position('trovate_ok' IN d) = 0 THEN
 d := replace(d, 'gathered jsonb=''[]'';', 'gathered jsonb=''[]'';sonde integer[];trovate jsonb;trovate_ok boolean=false;');
 d := replace(d, E' foreach band in array bands loop',
$s1$ -- Sonda unica (20290822170300). strpos non può usare un indice sotto le regole di lettura: ogni
 -- passata scorre tutte le righe dell'azienda nell'indice. Prima se ne faceva una per fascia per
 -- contare, e un'altra per ogni fascia «esatta» per leggere. Ora una passata raccoglie le righe
 -- trovate (fino a mille): i conteggi e le fasce esatte lavorano su quelle. Oltre mille righe
 -- (parole comuni) o per termini di una-due lettere resta tutto come prima: sonde per fascia,
 -- che si fermano a 201.
 if candidate is not null and char_length(candidate) >= 3 then
  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into trovate from (
   select p.company_id, p.token, p.rank_base, p.token_count, p.source, p.document_id, p.unit_key
   from search_private.invoice_postings p
   where p.company_id=p_company_id and strpos(p.token, candidate) > 0 and p.rank_base in (100,60,50,40)
    and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate')))
   limit 1001) s;
  trovate_ok := jsonb_array_length(trovate) <= 1000;
  if trovate_ok then
   select array[count(*) filter(where x.rank_base=100 and x.token_count=cardinality(terms)),
                count(*) filter(where x.rank_base=100),
                count(*) filter(where x.rank_base=60 and x.token_count=cardinality(terms)),
                count(*) filter(where x.rank_base=60),
                count(*) filter(where x.rank_base=50),
                count(*) filter(where x.rank_base=40)]::integer[] into sonde
   from jsonb_to_recordset(trovate) x(rank_base integer, token_count integer);
  else
   trovate := '[]'::jsonb;
  end if;
 end if;
 foreach band in array bands loop$s1$);
 d := replace(d, E'   select count(*) into probe from (\n    select 1 from search_private.invoice_postings p\n    where p.company_id=p_company_id and strpos(p.token, candidate) > 0 and p.rank_base=case band when 120 then 100 when 80 then 60 else band end\n     and (band not in (120,80) or p.token_count=cardinality(terms))\n     and ((p_direction=''ricevute'' and p.source=''ricevute'') or (p_direction=''emesse'' and p.source in (''native'',''importate'')))\n    limit 201\n   ) limited;',
  E'   if trovate_ok then probe:=least(201, coalesce(sonde[case band when 120 then 1 when 100 then 2 when 80 then 3 when 60 then 4 when 50 then 5 when 40 then 6 end], 0));\n   else\n   select count(*) into probe from (\n    select 1 from search_private.invoice_postings p\n    where p.company_id=p_company_id and strpos(p.token, candidate) > 0 and p.rank_base=case band when 120 then 100 when 80 then 60 else band end\n     and (band not in (120,80) or p.token_count=cardinality(terms))\n     and ((p_direction=''ricevute'' and p.source=''ricevute'') or (p_direction=''emesse'' and p.source in (''native'',''importate'')))\n    limit 201\n   ) limited;\n   end if;');
 d := replace(d, E'    from search_private.invoice_postings p join search_private.invoice_units u\n',
  E'    from (select x.* from jsonb_to_recordset(trovate) x(company_id uuid, token text, rank_base integer, token_count integer, source text, document_id uuid, unit_key text) where trovate_ok\n          union all select p0.company_id, p0.token, p0.rank_base, p0.token_count, p0.source, p0.document_id, p0.unit_key from search_private.invoice_postings p0 where not trovate_ok) p\n    join search_private.invoice_units u\n');
 if position('sonde[case band' in d)=0 or position('into sonde' in d)=0 or position('where not trovate_ok) p' in d)=0 then raise exception 'search_broad_documents: sonda non sostituita'; end if;
    EXECUTE d;
  END IF;
END $x$;
