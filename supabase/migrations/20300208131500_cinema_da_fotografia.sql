-- Distingue la clip dal render fotografico dalle precedenti prove tra due viste 3D.
alter table public.planimetria_clip_cinema
  drop constraint if exists planimetria_clip_cinema_modello_check,
  add constraint planimetria_clip_cinema_modello_check
    check (modello in ('seedance-2.6','seedance-2.6-flash','seedance-2.6-foto'));
