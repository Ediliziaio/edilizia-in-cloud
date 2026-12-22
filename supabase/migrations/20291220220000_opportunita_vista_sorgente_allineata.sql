-- Kanban Opportunità fermo ("Schede non caricate", conteggi a zero) — 19/12/2026.
--
-- opportunita_filtrate() è dichiarata RETURNS SETOF marketing_opportunities e
-- legge `select o.*` dalla vista commercial_opportunity_source. Quella vista
-- espande le colonne UNA volta, alla creazione: quando a marketing_opportunities
-- è stata aggiunta `importazione_id` la vista ne è rimasta senza, e ogni
-- chiamata (riepilogo, kanban, pagina, ids) falliva con 42P13
-- «return type mismatch in function declared to return marketing_opportunities».
-- Per tutte le aziende con opportunità.
--
-- Rimedio: la vista si ricostruisce dalle colonne vere della tabella, e da ora
-- si riallinea da sola a ogni ALTER TABLE su marketing_opportunities.

create or replace function private.rigenera_vista_commercial_opportunity_source()
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $f$
declare
  cols text;
begin
  select string_agg(
           case when a.attname = 'value'
                then 'COALESCE(s.value, o.value) AS value'
                else format('o.%I', a.attname) end,
           E',\n    ' order by a.attnum)
    into cols
    from pg_attribute a
   where a.attrelid = 'public.marketing_opportunities'::regclass
     and a.attnum > 0 and not a.attisdropped;

  execute format($v$
    create or replace view public.commercial_opportunity_source
    with (security_invoker = true) as
    select %s
      from public.marketing_opportunities o
      left join public.commercial_opportunity_values s
        on s.company_id = o.company_id and s.opportunity_id = o.id
  $v$, cols);
end
$f$;

revoke all on function private.rigenera_vista_commercial_opportunity_source() from public, anon, authenticated;

select private.rigenera_vista_commercial_opportunity_source();

-- Riallineamento automatico: mai bloccare il DDL se qualcosa va storto.
create or replace function private.evt_riallinea_vista_opportunita()
returns event_trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $f$
declare r record;
begin
  for r in select * from pg_event_trigger_ddl_commands()
            where object_identity = 'public.marketing_opportunities' loop
    begin
      perform private.rigenera_vista_commercial_opportunity_source();
    exception when others then
      raise warning 'commercial_opportunity_source non riallineata: %', sqlerrm;
    end;
    exit;
  end loop;
end
$f$;

revoke all on function private.evt_riallinea_vista_opportunita() from public, anon, authenticated;

drop event trigger if exists riallinea_vista_opportunita;
create event trigger riallinea_vista_opportunita
  on ddl_command_end when tag in ('ALTER TABLE')
  execute function private.evt_riallinea_vista_opportunita();
