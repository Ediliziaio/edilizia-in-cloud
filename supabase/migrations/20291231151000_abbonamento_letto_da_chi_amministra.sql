-- Pagina «Piano abbonamento»: chi amministra più aziende vedeva vuote le fatture e le date del rinnovo, perché le due
-- regole guardavano solo l'azienda del profilo. In più le fatture dell'abbonamento le poteva leggere chiunque avesse
-- un profilo nell'azienda, anche senza nessun ruolo amministrativo. Ora: l'azienda aperta, e solo chi la amministra.
-- Solo lettura: scrive il webhook di Stripe col service role. Il super admin ha già le sue regole.
SET LOCAL lock_timeout = '3s';

DROP POLICY IF EXISTS "company_see_own_invoices" ON public.subscription_invoices;
CREATE POLICY "company_see_own_invoices" ON public.subscription_invoices
  FOR SELECT TO authenticated
  USING (
    company_id = (SELECT public.get_effective_company_id())
    AND (SELECT public.can_manage_company_people((SELECT public.get_effective_company_id())))
  );

DROP POLICY IF EXISTS "Company admins can view their subscriptions" ON public.company_subscriptions;
CREATE POLICY "Company admins can view their subscriptions" ON public.company_subscriptions
  FOR SELECT TO authenticated
  USING (
    company_id = (SELECT public.get_effective_company_id())
    AND (SELECT public.can_manage_company_people((SELECT public.get_effective_company_id())))
  );
