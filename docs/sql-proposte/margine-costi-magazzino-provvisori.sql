-- Proposta locale: la colonna storica include anche gli scarichi a costo provvisorio.
-- Mantiene invariati firma, privilegi e protezioni della proiezione economica.
do $migration$
declare
  definizione text;
  aggiornata text;
  espressione constant text := 'COALESCE\((wm\.)?unit_cost,\s*\(?0\)?::numeric\)\s*<=\s*\(?0\)?::numeric';
  corrispondenze integer;
  gia_aggiornata integer;
begin
  if to_regclass('private.office_order_economics_base') is null then
    raise exception 'Vista economica privata assente: aggiornamento non applicato';
  end if;
  definizione := pg_get_viewdef('private.office_order_economics_base'::regclass, true);
  select count(*) into corrispondenze from regexp_matches(definizione, espressione, 'gi');
  if corrispondenze <> 1 then
    raise exception 'Conteggio costi magazzino inatteso (%): aggiornamento non applicato', corrispondenze;
  end if;
  select count(*) into gia_aggiornata from regexp_matches(definizione, espressione || '\s+OR\s+COALESCE\((wm\.)?costo_provvisorio,\s*false\)', 'gi');
  if gia_aggiornata = 1 then return; end if;
  aggiornata := regexp_replace(definizione, espressione,
    '(\& OR COALESCE(wm.costo_provvisorio, false))', 'i');
  execute 'create or replace view private.office_order_economics_base as ' || aggiornata;
end
$migration$;
