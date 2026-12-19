-- Global inbox uses key order independent of the company-specific queue.
create index platform_support_recent on public.platform_support_threads(updated_at desc, id);

-- Only staff scope depends on the row. For the company branch, first restrict
-- to the current company and evaluate its administrator rights once per query.
alter policy platform_thread_read on public.platform_support_threads using (
  not (select public.utente_bloccato()) and (
    ((select public.admin_ha_uno_di(array['can_manage_tickets'])) and public.admin_azienda_consentita(company_id))
    or (company_id = (select public.get_user_company_id((select auth.uid()))) and (
      (select public.e_amministratore_di(public.get_user_company_id((select auth.uid()))))
      or (select public.has_permission((select auth.uid()),'can_view_tickets'))
    ))
  )
);
