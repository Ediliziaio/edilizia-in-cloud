-- Quanto l'AI legge bene le bolle, mese per mese: riga letta contro riga registrata da una persona.
-- Sola lettura e solo conteggi: nessun nome, nessun dato delle aziende. Si lancia quando serve il voto della lettura.
-- Confronto per posizione: se qualcuno aggiunge una riga in mezzo, quelle dopo risultano diverse (stima prudente).
with j as (
  select id, ddt_id, created_at, result from public.ddt_document_jobs
   where status = 'registered' and ddt_id is not null and jsonb_typeof(result->'righe_merce') = 'array'
), ai as (
  select to_char(j.created_at at time zone 'Europe/Rome', 'YYYY-MM') mese, j.id, j.ddt_id, o pos, x->>'quantita' q,
         upper(trim(coalesce(x->>'unita_misura', ''))) um, trim(coalesce(x->>'codice_articolo', '')) cod, trim(coalesce(x->>'descrizione', '')) descr
    from j, jsonb_array_elements(j.result->'righe_merce') with ordinality t(x, o)
), d as (
  select ddt_ricezione_id, row_number() over (partition by ddt_ricezione_id order by posizione, created_at) pos, quantita,
         upper(trim(coalesce(unita_misura, ''))) um, trim(coalesce(codice_articolo, '')) cod, trim(coalesce(descrizione, '')) descr
    from public.ddt_righe
), p as (
  select ai.mese, ai.id, coalesce(ai.q ~ '^-?[0-9]+(\.[0-9]+)?$' and ai.q::numeric = d.quantita, false) q_ok,
         coalesce(ai.um = d.um, false) um_ok, coalesce(ai.cod = d.cod, false) cod_ok, coalesce(ai.descr = d.descr, false) descr_ok
    from ai left join d on d.ddt_ricezione_id = ai.ddt_id and d.pos = ai.pos
)
select mese, count(distinct id) bolle, count(*) righe,
       round(100.0 * avg((q_ok)::int), 1) quantita_pct, round(100.0 * avg((um_ok)::int), 1) unita_pct,
       round(100.0 * avg((cod_ok)::int), 1) codice_pct, round(100.0 * avg((descr_ok)::int), 1) descrizione_pct,
       round(100.0 * avg((q_ok and um_ok and cod_ok and descr_ok)::int), 1) righe_identiche_pct
  from p group by mese order by mese;
