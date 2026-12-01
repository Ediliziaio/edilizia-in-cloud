-- ============================================================================
-- Le fatture non registrate nello scadenzario diventano una scelta dell'azienda
-- (30/11/2026, seguito di 20290706500000)
--
-- Il quarto blocco di `scadenzario_fonti` fa entrare nello scadenzario ogni
-- fattura ricevuta senza costo, con la data vuota se non ne ha una. Su Impresa
-- Vulcano, che registra i costi, sono 40 fatture per 123.340 €: è esattamente
-- quello che serviva. Su chi NON registra i costi è un disastro, perché «senza
-- costo» non vuol dire «non pagata»:
--
--   Best Infissi    6.770 fatture  8.045.554 €  (6.446.677 € dal 2021 al 2025)
--   Innovasol       4.531 fatture  9.200.750 €  (6.776.989 € dal 2021 al 2025)
--   Scavolo           643 fatture  1.996.489 €
--   Dimora Torino   1.221 fatture    740.180 €
--
-- Sono archivi importati da Fatture in Cloud: fatture pagate anni fa che il
-- ciclo acquisti della piattaforma non ha mai visto. Senza interruttore il
-- titolare apre lo scadenzario e legge otto milioni di debito che non esiste.
--
-- Quindi un interruttore per azienda, spento di default — chi non registra i
-- costi non deve accorgersi di niente — e acceso per chi gestisce gli acquisti
-- qui. La persona lo cambia dalle impostazioni acquisti.
-- ============================================================================

alter table public.company_acquisti_impostazioni
  add column if not exists scadenzario_fatture_non_registrate boolean not null default false;

comment on column public.company_acquisti_impostazioni.scadenzario_fatture_non_registrate is
  'Acceso: le fatture ricevute non ancora registrate a costo entrano nello scadenzario, anche senza scadenza. Spento (default): restano fuori, perché su chi non registra i costi l''archivio intero sarebbe debito aperto.';

-- Acceso dove il ciclo acquisti passa davvero dalla piattaforma.
insert into public.company_acquisti_impostazioni (company_id, scadenzario_fatture_non_registrate)
select c.id, true from public.companies c where c.name = 'Impresa Vulcano S.r.l.'
on conflict (company_id) do update set scadenzario_fatture_non_registrate = true;

-- La condizione si innesta nel quarto blocco di `scadenzario_fonti` invece di
-- ricopiare duecento righe di funzione: una copia che invecchia è peggio di una
-- modifica che si accorge di non aver morso. Se il punto d'innesto non c'è più,
-- questa migrazione si ferma con un errore, invece di lasciare il blocco aperto
-- a tutti senza dirlo.
do $innesto$
declare
  d text;
  ancora constant text := E'      and coalesce(fr.netto_a_pagare, fr.totale_documento, 0) > 0\n';
  gate constant text := E'      and coalesce(fr.netto_a_pagare, fr.totale_documento, 0) > 0\n'
    || E'      and exists (\n'
    || E'        select 1 from public.company_acquisti_impostazioni i\n'
    || E'         where i.company_id = p_company_id\n'
    || E'           and i.scadenzario_fatture_non_registrate)\n';
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'scadenzario_fonti';

  if d is null then
    raise exception 'public.scadenzario_fonti non esiste: applicare prima 20290706500000.';
  end if;

  if position('scadenzario_fatture_non_registrate' in d) > 0 then
    return; -- già innestata
  end if;

  if (length(d) - length(replace(d, ancora, ''))) / length(ancora) <> 1 then
    raise exception 'Punto d''innesto non trovato una volta sola in scadenzario_fonti: innestare a mano.';
  end if;

  execute replace(d, ancora, gate);
end
$innesto$;

do $prova$
begin
  if position('scadenzario_fatture_non_registrate' in (
        select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'scadenzario_fonti')) = 0 then
    raise exception 'Innesto non riuscito: scadenzario_fonti non guarda l''interruttore.';
  end if;
end
$prova$;
