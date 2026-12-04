-- Gli importi protetti arrivano da una VISTA definer, non da una funzione
-- chiamata riga per riga: 925 ms → 291 ms sull'elenco commesse.
--
-- 20290801170000 faceva arrivare le colonne protette a `orders_visibili` da
-- `private.ordine_valori_protetti(uuid)`, una funzione SECURITY DEFINER in
-- LATERAL. Funzionava, ma costava: misurato sull'azienda con 385 commesse,
-- utente vero con «Venduto e importi», pagina da 50 ordinata per data:
--   forma precedente (CASE in linea, prima della revoca)  288-293 ms
--   funzione definer per riga                             923-932 ms
--   vista definer in LATERAL                              291-315 ms
-- Due cose la rendevano lenta:
--   * ~2 ms per chiamata (contesto SECURITY DEFINER + ricerca per chiave
--     primaria + venti CASE su jsonb), per 385 righe;
--   * il LATERAL si calcola PRIMA di ORDER BY e LIMIT, quindi si pagava su
--     tutte le righe visibili e non solo sulle 50 restituite — e si pagava
--     anche quando la query NON chiedeva nessun importo (967 ms per un
--     `select id, order_code`). Cioè su ogni lettura delle commesse.
-- Il 02/12/2026 l'elenco commesse era andato in timeout a 8 s in produzione:
-- una regressione di 3 volte su quella query non è accettabile.
--
-- Una VISTA non security_invoker gira coi diritti del proprietario, quindi può
-- leggere le colonne revocate senza una chiamata di funzione per riga: il
-- lavoro torna basato sugli insiemi. Il mascheramento resta DENTRO la vista
-- definer (una riga di un'azienda a cui chi legge non ha accesso dà importi
-- NULL, perché office_diritti_commessa_visibile restituisce `{}`), così la
-- vista non espone niente più di quanto esponga `orders_visibili`.
--
-- Quello che NON cambia, ed è il motivo per cui la vista sta in `private` e si
-- legge in LATERAL da `public.orders`:
--   * le RIGHE continuano a uscire da `public.orders` letta da chi chiama
--     (orders_visibili è security_invoker): la RLS della tabella si applica
--     tutta, comprese le regole restrittive. La vista definer dà solo i VALORI,
--     agganciati per id, e non decide quali righe si vedono.
--   * LATERAL e non JOIN: così i valori si calcolano solo per le righe che
--     escono da `public.orders`, non per tutte le commesse della piattaforma.
--     Con un JOIN normale il costo crescerebbe col numero totale di commesse.
--   * `private` non è esposto da PostgREST: la vista non è raggiungibile dal
--     browser (come le altre funzioni `private.*` concesse ad authenticated).
set local lock_timeout = '3s';
set local statement_timeout = '180s';

-- 1. La vista definer coi valori mascherati, generata da office_projection_fields.
do $vista_valori$
declare espressioni text;
begin
  select string_agg(format('case when coalesce((d.r ->> %L)::boolean, false) then o.%I end as %I',
                           f.right_name, f.column_name, f.column_name), ', ' order by a.attnum)
    into espressioni
    from private.office_projection_fields f
    join pg_attribute a on a.attrelid = 'public.orders'::regclass and a.attname = f.column_name
                       and a.attnum > 0 and not a.attisdropped
   where f.table_name = 'orders';
  if espressioni is null then
    raise exception 'private.office_projection_fields non elenca le colonne protette di orders';
  end if;
  -- Di proposito SENZA security_invoker: deve girare coi diritti del
  -- proprietario per leggere le colonne revocate.
  execute format(
    'create or replace view private.ordine_valori_protetti as select o.id, %s '
    'from public.orders o '
    'cross join lateral (select private.office_diritti_commessa_visibile(o.company_id) as r) d',
    espressioni);
end $vista_valori$;

revoke all on private.ordine_valori_protetti from public, anon;
grant select on private.ordine_valori_protetti to authenticated, service_role;
comment on view private.ordine_valori_protetti is
  'Valori delle colonne protette di orders, già mascherati dai diritti di chi legge. Vista NON security_invoker di proposito: deve leggere le colonne revocate. Non decide le righe (non ha RLS): le righe le decide orders_visibili leggendo public.orders da chi chiama. Non esposta da PostgREST (schema private). Generata da private.office_projection_fields: migrazione 20290801170100.';

-- 2. orders_visibili prende i valori dalla vista, in LATERAL sull'id.
--    Il CAST resta: un CASE perde il modificatore di tipo e CREATE OR REPLACE
--    VIEW non permette di cambiare il tipo di una colonna già esistente.
do $vista$
declare protette text[]; esistenti text; mancanti text;
begin
  select array_agg(column_name) into protette
    from private.office_projection_fields where table_name = 'orders';

  select string_agg(case when a.attname = any(protette)
                           then format('cast(p.%I as %s) as %I', a.attname, format_type(t.atttypid, t.atttypmod), a.attname)
                         else format('o.%I', a.attname) end, ', ' order by a.attnum)
    into esistenti
    from pg_attribute a
    left join pg_attribute t on t.attrelid = 'public.orders'::regclass and t.attname = a.attname
                            and t.attnum > 0 and not t.attisdropped
   where a.attrelid = 'public.orders_visibili'::regclass and a.attnum > 0 and not a.attisdropped;

  select string_agg(case when a.attname = any(protette)
                           then format('cast(p.%I as %s) as %I', a.attname, format_type(a.atttypid, a.atttypmod), a.attname)
                         else format('o.%I', a.attname) end, ', ' order by a.attnum)
    into mancanti
    from pg_attribute a
   where a.attrelid = 'public.orders'::regclass and a.attnum > 0 and not a.attisdropped
     and not exists (select 1 from pg_attribute v
                      where v.attrelid = 'public.orders_visibili'::regclass
                        and v.attnum > 0 and not v.attisdropped and v.attname = a.attname);

  execute format(
    'create or replace view public.orders_visibili with (security_invoker = true, security_barrier = true) as '
    'select %s from public.orders o '
    'left join lateral (select * from private.ordine_valori_protetti x where x.id = o.id) p on true '
    'where coalesce(auth.role(), '''') = ''service_role'' or private.office_visible_order(o.id)',
    esistenti || coalesce(', ' || mancanti, ''));
end $vista$;

-- 3. Via la funzione per riga: non la usa più nessuno.
drop function if exists private.ordine_valori_protetti(uuid);
