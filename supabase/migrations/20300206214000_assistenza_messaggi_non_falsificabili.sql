-- S-01 (audit di Silvio, 31/12/2026).
--
-- La regola «Company admins can manage their support messages» era FOR ALL con la sola condizione
-- ruolo + azienda: un amministratore di azienda poteva scrivere un messaggio firmato dal team
-- (sender_role = 'super_admin'), modificare le risposte ricevute e cancellarle.
--
-- Da qui: l'azienda legge la propria conversazione e aggiunge messaggi a proprio nome, basta.
-- Le schermate aziendali fanno già solo questo. Team di piattaforma e super admin hanno regole
-- proprie, che non cambiano.
SET LOCAL lock_timeout = '3s';

DROP POLICY IF EXISTS "Company admins can manage their support messages" ON public.support_messages;

DROP POLICY IF EXISTS assistenza_azienda_legge ON public.support_messages;
CREATE POLICY assistenza_azienda_legge ON public.support_messages
  FOR SELECT TO authenticated
  USING (
    public.has_role((SELECT auth.uid()), 'company_admin'::public.app_role)
    AND company_id = public.get_user_company_id((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS assistenza_azienda_scrive ON public.support_messages;
CREATE POLICY assistenza_azienda_scrive ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role((SELECT auth.uid()), 'company_admin'::public.app_role)
    AND company_id = public.get_user_company_id((SELECT auth.uid()))
    AND sender_id = (SELECT auth.uid())
    AND sender_role = 'company'
    -- L'ora la mette il database: un messaggio retrodatato falserebbe la conversazione.
    AND created_at = now()
  );
