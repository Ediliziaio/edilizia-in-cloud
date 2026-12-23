-- Le caselle email di tutto il team della piattaforma, per la pagina Integrazioni del superadmin (22/12/2026).
--
-- La regola di lettura di `email_oauth_connections` usa l'azienda del profilo, che il superadmin non ha: vedeva solo
-- le proprie caselle. Allargare la regola gli avrebbe aperto anche le colonne con token e password cifrati, che
-- `authenticated` può leggere: per questo c'è una funzione, che restituisce solo stato e titolare. Niente token,
-- niente password, niente server, niente email ricevute.
CREATE OR REPLACE FUNCTION public.admin_caselle_piattaforma()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  provider text,
  provider_label text,
  email_address text,
  status text,
  last_synced_at timestamptz,
  last_sync_error text,
  consecutive_errors integer,
  emails_fetched_total integer,
  poll_enabled boolean,
  first_name text,
  last_name text,
  email text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin(auth.uid()) OR public.utente_bloccato() THEN
    RAISE EXCEPTION 'Riservato al superadmin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT c.id, c.user_id, c.provider::text, c.provider_label::text, c.email_address::text, c.status::text,
           c.last_synced_at, c.last_sync_error::text, c.consecutive_errors::integer, c.emails_fetched_total::integer,
           c.poll_enabled, p.first_name::text, p.last_name::text, p.email::text
      FROM public.email_oauth_connections c
      LEFT JOIN public.profiles p ON p.id = c.user_id
     WHERE c.company_id = '00000000-0000-0000-0000-000000000001'::uuid
     ORDER BY c.status, c.last_synced_at DESC NULLS LAST;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_caselle_piattaforma() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_caselle_piattaforma() TO authenticated;
