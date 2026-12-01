-- Riallineamento di una migrazione già applicata.
-- Rimuove i limiti di precisione dalle percentuali derivate di marginalità.
-- Le percentuali immesse dagli utenti restano invariate.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 1. Margine della commessa (scritto dal trigger a ogni costo, riga, fattura o rapportino).
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'ordine_margine_stato'
                and column_name = 'margine_perc' and numeric_precision is not null) then
    alter table public.ordine_margine_stato alter column margine_perc type numeric;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'ordine_margine_stato'
                and column_name = 'soglia_perc' and numeric_precision is not null) then
    alter table public.ordine_margine_stato alter column soglia_perc type numeric;
  end if;
end $$;

-- 2. Margini del preventivo: stessa aritmetica, stesso rischio su un prezzo simbolico.
--    `quotes.margine_totale_percentuale` la usa `v_preventivo_analisi`: la vista va ricreata
--    con le stesse opzioni (security_invoker) e gli stessi permessi, o si perde.
do $$
declare
  v_serve boolean := exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'quotes'
       and column_name = 'margine_totale_percentuale' and numeric_precision is not null);
begin
  if v_serve then
    drop view if exists public.v_preventivo_analisi;
    alter table public.quotes alter column margine_totale_percentuale type numeric;
  end if;

  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'quotes'
                and column_name = 'margine_pct_snapshot' and numeric_precision is not null) then
    alter table public.quotes alter column margine_pct_snapshot type numeric;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'quote_items'
                and column_name = 'margine_percentuale' and numeric_precision is not null) then
    alter table public.quote_items alter column margine_percentuale type numeric;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'quote_approvals'
                and column_name = 'margine_stimato_pct' and numeric_precision is not null) then
    alter table public.quote_approvals alter column margine_stimato_pct type numeric;
  end if;
end $$;

create or replace view public.v_preventivo_analisi with (security_invoker = true) as
 select q.id as quote_id,
    q.company_id,
    q.quote_number,
    q.status,
    q.tipo_lavoro,
    q.total as ricavo_totale,
    q.totale_costo_interno as costo_totale,
    q.totale_overhead as overhead,
    q.margine_totale_percentuale as margine_pct,
    q.created_at,
    q.signed_at,
    sum(case when qi.item_category = 'prodotto'::text then qi.line_total else 0::numeric end) as ricavo_prodotti,
    sum(case when qi.item_category = 'posa'::text then qi.line_total else 0::numeric end) as ricavo_posa,
    sum(case when qi.item_category = 'prodotto'::text then coalesce(qi.prezzo_acquisto, 0::numeric) * coalesce(qi.quantity, 0::numeric) else 0::numeric end) as costo_prodotti,
    sum(case when qi.item_category = 'posa'::text then coalesce(qi.prezzo_acquisto, 0::numeric) * coalesce(qi.quantity, 0::numeric) else 0::numeric end) as costo_posa,
    count(distinct qi.article_template_id) filter (where qi.article_template_id is not null) as num_prodotti_distinti
   from quotes q
     left join quote_items qi on qi.quote_id = q.id
  where q.company_id = get_my_company_id()
  group by q.id, q.company_id, q.quote_number, q.status, q.tipo_lavoro, q.total,
           q.totale_costo_interno, q.totale_overhead, q.margine_totale_percentuale,
           q.created_at, q.signed_at;

grant all on public.v_preventivo_analisi to authenticated, service_role;
