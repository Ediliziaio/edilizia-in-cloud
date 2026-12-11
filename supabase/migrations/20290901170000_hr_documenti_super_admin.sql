-- Il super admin che guarda un'azienda deve poter allegare e leggere i documenti HR (contratti,
-- UniLav) come fa già per i cedolini: la regola esistente chiede il permesso can_edit_persone
-- sull'azienda, che il super admin non ha.
drop policy if exists hr_documenti_super_admin_all on public.hr_documenti;
create policy hr_documenti_super_admin_all on public.hr_documenti for all to authenticated
  using (public.has_role(auth.uid(), 'super_admin'::public.app_role))
  with check (public.has_role(auth.uid(), 'super_admin'::public.app_role));
