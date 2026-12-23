-- I contatti Meta arrivati alla piattaforma, letti dal superadmin (22/12/2026).
--
-- `integrations`, `meta_assets` e `meta_lead_forms` hanno da settembre la regola «Superadmin: collegamenti Meta della
-- piattaforma»; `integration_webhook_events` no. Il superadmin non ha un'azienda nel profilo, quindi la regola
-- «Users can view own company webhook events» non gli dava nessuna riga: i moduli dei brand risultavano a 0 contatti
-- mentre ne erano arrivati 189.
--
-- Sola lettura, solo le righe della piattaforma. La regola restrittiva `blocco_utente_bloccato` resta.
DROP POLICY IF EXISTS "Superadmin: contatti Meta della piattaforma" ON public.integration_webhook_events;
CREATE POLICY "Superadmin: contatti Meta della piattaforma"
  ON public.integration_webhook_events
  FOR SELECT
  TO authenticated
  USING (
    company_id = '00000000-0000-0000-0000-000000000001'::uuid
    AND (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
  );
