-- Colore secondario dell'azienda: vuoto = ricavato dal colore del marchio.
--
-- Fino al 21/12/2026 la piattaforma applicava UN solo colore (brand_primary_color).
-- brand_secondary_color esisteva, ma nessuno lo mostrava: 55 aziende su 63 avevano il
-- valore di partenza #3B82F6, mai scelto davvero. Da adesso il secondario diventa il
-- «Colore dei bottoni e delle evidenze» e il tema lo applica: se restasse quel valore,
-- 55 aziende cambierebbero aspetto senza averlo chiesto. Si azzera prima di usarlo.
--
-- Nessun effetto a schermo: oggi il valore non è letto dal tema. Piano completo in
-- docs/piano-colori-azienda-20261221.md.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Le aziende nuove nascono senza secondario (prima: #3B82F6 di serie).
alter table public.companies alter column brand_secondary_color drop default;

update public.companies
   set brand_secondary_color = null
 where brand_secondary_color is not null;

-- Copia usata dalla pagina di accesso e dai domini propri.
update public.company_branding
   set secondary_color = null
 where secondary_color is not null;

comment on column public.companies.brand_secondary_color is
  'Colore dei bottoni e delle evidenze (HEX). NULL = ricavato da brand_primary_color.';
