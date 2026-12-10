-- La ricevuta UniLav è un documento che il consulente manda insieme alle paghe e
-- che appartiene al fascicolo del lavoratore: finora il caricamento buste paga
-- poteva salvarla solo come «altro». Il vincolo elenca i tipi uno per uno, quindi
-- va riscritto per intero.
alter table public.hr_paghe_documenti drop constraint if exists hr_paghe_documenti_tipo_check;

alter table public.hr_paghe_documenti
  add constraint hr_paghe_documenti_tipo_check
  check (tipo = any (array['cedolino','presenze','riepilogo','cu','f24','cassa_edile','unilav','altro']));
