-- La fase è partita lunedì ma il primo rapportino è di mercoledì: l'inizio
-- reale si corregge a mano, come la fine (`completata_il`).
--
-- Finora l'inizio reale del cronoprogramma veniva solo dal primo rapportino
-- sulla fase: senza rapportini non esisteva, e non c'era modo di scriverlo.
-- `iniziata_il` è un giorno di calendario (come start_date/end_date): quando
-- c'è, vince sul primo rapportino.
--
-- Non è una colonna del cantiere (vedi fase_campi_protetti): la cambia chi ha
-- «Ordini e Commesse», come le altre date.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.order_work_phases add column if not exists iniziata_il date;
comment on column public.order_work_phases.iniziata_il is
  'Giorno in cui la fase è davvero iniziata, scritto a mano dall''ufficio. Quando c''è, vince sul primo rapportino nel cronoprogramma.';

-- Una colonna nuova su questa tabella non è leggibile dal browser finché non
-- si rilanciano i due blocchi di 20290327110000 e 20290327110100: la vista
-- (che il client legge al posto della tabella) e il GRANT per colonna.

-- Viste: stesse colonne, stesso ordine della tabella; le protette dalla funzione.
do $viste$
declare t record; cols text;
begin
 for t in select * from (values
   ('order_work_phases', 'f', '{"importo_venduto":"private.fase_importo_venduto"}'::jsonb),
   ('order_work_phase_voci', 'v', '{"importo":"private.voce_importo","costo_manodopera":"private.voce_costo_manodopera","costo_materiali":"private.voce_costo_materiali"}'::jsonb)
 ) x(tabella, alias, protette) loop
  select string_agg(case when t.protette ? a.attname
      then format('%s(%I.id) as %I', t.protette ->> a.attname, t.alias, a.attname)
      else format('%I.%I', t.alias, a.attname) end, ', ' order by a.attnum)
    into cols
    from pg_attribute a
   where a.attrelid = format('public.%I', t.tabella)::regclass and a.attnum > 0 and not a.attisdropped;
  execute format('create or replace view public.%I with (security_invoker = true) as select %s from public.%I %I',
    t.tabella || '_visibili', cols, t.tabella, t.alias);
  execute format('revoke all on public.%I from public, anon', t.tabella || '_visibili');
  execute format('grant select on public.%I to authenticated, service_role', t.tabella || '_visibili');
 end loop;
end $viste$;

-- Permessi per colonna sulle tabelle grezze: tutto tranne gli importi.
do $colonne$
declare t record; cols text;
begin
 for t in select * from (values
   ('order_work_phases', array['importo_venduto']),
   ('order_work_phase_voci', array['importo', 'costo_manodopera', 'costo_materiali'])
 ) x(tabella, protette) loop
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
    from pg_attribute a
   where a.attrelid = format('public.%I', t.tabella)::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname <> all (t.protette);
  execute format('revoke select on public.%I from authenticated, anon', t.tabella);
  execute format('revoke select (%s) on public.%I from authenticated, anon',
    (select string_agg(quote_ident(c), ', ') from unnest(t.protette) c), t.tabella);
  execute format('grant select (%s) on public.%I to authenticated', cols, t.tabella);
 end loop;
end $colonne$;
