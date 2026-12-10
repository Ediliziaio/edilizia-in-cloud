-- Il registro delle sincronizzazioni di fatturazione, leggibile dal super admin.
--
-- Perché (01/12/2026): la scheda azienda dell'area superadmin mostra ora lo
-- stato del collegamento di fatturazione elettronica (ITALA/Fatture in Cloud),
-- i giri automatici e le richieste massive al cassetto fiscale. billing_sync_log
-- aveva una sola regola di lettura, «l'azienda del mio profilo»: dall'area
-- superadmin il registro di un'altra azienda risultava vuoto, senza dirlo.
-- billing_integrations il super admin la legge già (billing_integrations_admin_select).

drop policy if exists "billing_sync_log_super_admin_select" on public.billing_sync_log;
create policy "billing_sync_log_super_admin_select"
  on public.billing_sync_log
  for select
  using (has_role((select auth.uid()), 'super_admin'::app_role));
