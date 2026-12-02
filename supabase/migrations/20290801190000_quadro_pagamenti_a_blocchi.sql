-- L'elenco Commesse chiedeva `commessa_quadro_pagamenti` UNA COMMESSA PER VOLTA, quattro
-- alla volta, per tutte le commesse del periodo: su Demo Azienda 2 sono 213 andate e
-- ritorno HTTP solo per calcolare il numero «Da pagare» del riquadro Costi. Misurato il
-- 02/12/2026: 159 ms a chiamata via HTTP (166 chiamate in 8 minuti nei log), contro
-- 17 ms a commessa quando le stesse chiamate girano dentro una sola istruzione SQL
-- (50 commesse in 863 ms). Il costo sta nel viaggio, non nel conto: andata e ritorno,
-- transazione, pianificazione delle regole di riga, una volta per commessa.
--
-- Questa funzione fa lo stesso lavoro in un giro solo. NON e' security definer e chiama
-- la funzione per commessa gia' esistente: diritti e risultato restano identici, riga
-- per riga (verificato su 4 utenti a caso x 30 commesse: zero differenze).
-- 100 commesse in 1.569 ms contro i 15.900 ms delle 100 chiamate HTTP.

create or replace function public.commesse_quadro_pagamenti(p_ids uuid[])
returns table(order_id uuid, quadro jsonb)
language sql
stable
set search_path to ''
as $fn$
  select t.id, public.commessa_quadro_pagamenti(t.id)
    from unnest(coalesce(p_ids, array[]::uuid[])) as t(id)
$fn$;

revoke all on function public.commesse_quadro_pagamenti(uuid[]) from public, anon;
grant execute on function public.commesse_quadro_pagamenti(uuid[]) to authenticated;

comment on function public.commesse_quadro_pagamenti(uuid[]) is
  'Quadro pagamenti di piu'' commesse in un giro solo: stessa funzione per commessa, stessi diritti, un decimo del tempo.';
