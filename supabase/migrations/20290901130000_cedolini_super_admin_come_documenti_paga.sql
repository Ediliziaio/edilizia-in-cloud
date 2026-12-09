-- Il super admin che guarda un'azienda vede e gestisce i cedolini come già fa con i documenti paga
-- (paghe_documenti_admin): prima la regola pretendeva anche il suo profilo in quell'azienda.
drop policy if exists cedolini_super_admin_all on public.hr_cedolini;
create policy cedolini_super_admin_all on public.hr_cedolini
  for all to authenticated
  using ((select public.has_role(auth.uid(), 'super_admin'::public.app_role)))
  with check ((select public.has_role(auth.uid(), 'super_admin'::public.app_role)));
