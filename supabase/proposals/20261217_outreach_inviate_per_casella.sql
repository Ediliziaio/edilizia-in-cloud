-- PROPOSTA, non applicata. Funzione di sola lettura per la Deliverability.
--
-- Perché: la salute di una casella si giudicava sul NUMERO di rimbalzi e rifiuti,
-- contatori che non scendono mai. Al 17/12/2026 16 caselle erano «attenzione»
-- con l'1,2-3,7% di rimbalzi (pausa automatica all'8%): le Thermodmr solo perché
-- avevano spedito di più. Per il tasso servono le email spedite per casella, e
-- dal browser non si contano (17.062 righe, niente aggregati in PostgREST).
--
-- La pagina la usa se c'è (useInviatePerCasella.ts); finché manca resta il
-- conto assoluto. Applicarla non cambia nient'altro.
--
-- Idempotente. Chiusa ad anon; solo staff di piattaforma, come outreach_recapito_7g.
CREATE OR REPLACE FUNCTION public.outreach_inviate_per_casella(p_company uuid)
RETURNS TABLE (sender_id uuid, inviate bigint)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) AND NOT public.is_platform_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Accesso riservato allo staff di piattaforma' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT q.sender_account_id, count(*)
      FROM public.outreach_send_queue q
     WHERE q.company_id = p_company AND q.status = 'sent' AND q.sender_account_id IS NOT NULL
     GROUP BY q.sender_account_id;
END;
$$;

REVOKE ALL ON FUNCTION public.outreach_inviate_per_casella(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.outreach_inviate_per_casella(uuid) TO authenticated;
