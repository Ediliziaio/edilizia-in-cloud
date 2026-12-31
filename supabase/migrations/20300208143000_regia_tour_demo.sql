-- Una sola prenotazione gratuita per ambiente Demo, anche con due schede aperte.
alter table public.planimetria_clip_cinema
  drop constraint if exists planimetria_clip_cinema_modello_check,
  add constraint planimetria_clip_cinema_modello_check
    check (modello in ('seedance-2.6','seedance-2.6-flash','seedance-2.6-foto') or
       (modello in ('seedance-2.6-l1','seedance-2.6-l2','seedance-2.6-l3')
        and company_id='d2000000-0000-4000-a000-000000000002' and crediti=0
        and pianta='569bf876-4c71-44d1-bc69-e4a6db283159' and versione=7));
