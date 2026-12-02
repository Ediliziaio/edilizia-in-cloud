set local lock_timeout = '3s';
set local statement_timeout = '180s';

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

drop function if exists private.ordine_valori_protetti(uuid);