-- ============================================================================
-- Il riquadro della quadratura non conta le fatture che lo scadenzario non
-- guarda (30/11/2026, seguito di 20290714100000)
--
-- `scadenzario_quadratura` contava «fatture ricevute da registrare» con lo
-- stesso criterio del quarto blocco: senza l'interruttore, su Best Infissi la
-- striscia gialla avrebbe detto «6.770 fatture ricevute da registrare ·
-- 8.045.554 €» a ogni apertura dello scadenzario. Un avviso che nessuno può
-- chiudere è un avviso che si impara a ignorare, e il giorno che indica una
-- cosa vera non lo guarda più nessuno.
--
-- Stesso innesto, stesso interruttore: la voce esiste solo dove le fatture non
-- registrate entrano davvero nello scadenzario.
-- ============================================================================

do $innesto$
declare
  d text;
  ancora constant text := E'      and coalesce(f.netto_a_pagare, f.totale_documento, 0) > 0\n';
  gate constant text := E'      and coalesce(f.netto_a_pagare, f.totale_documento, 0) > 0\n'
    || E'      and exists (select 1 from public.company_acquisti_impostazioni i\n'
    || E'                   where i.company_id = p_company_id\n'
    || E'                     and i.scadenzario_fatture_non_registrate)\n';
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'scadenzario_quadratura';

  if d is null then
    raise exception 'public.scadenzario_quadratura non esiste.';
  end if;

  if position('scadenzario_fatture_non_registrate' in d) > 0 then
    return; -- già innestata
  end if;

  if (length(d) - length(replace(d, ancora, ''))) / length(ancora) <> 1 then
    raise exception 'Punto d''innesto non trovato una volta sola in scadenzario_quadratura.';
  end if;

  execute replace(d, ancora, gate);
end
$innesto$;

do $prova$
begin
  if position('scadenzario_fatture_non_registrate' in (
        select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'scadenzario_quadratura')) = 0 then
    raise exception 'Innesto non riuscito in scadenzario_quadratura.';
  end if;
end
$prova$;
