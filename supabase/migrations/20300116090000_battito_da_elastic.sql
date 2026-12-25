-- Gli avvisi «Edilizia in Cloud non risponde» e «Integrazione …: controlli
-- falliti» escono da Elastic Email (23/12/2026).
--
-- Da Resend devono uscire solo le email di accesso (codici, inviti, password):
-- vedi supabase/functions/_shared/canaleEmail.ts. Questa funzione spediva dal
-- database, senza passare da quel codice, ed era rimasta su Resend.
--
-- La chiave di Elastic sta tra i segreti delle edge function, non nel Vault:
-- l'invio lo fa ops-canarino, modo «avviso», che non legge niente dal database
-- (il primo di questi avvisi parte proprio quando il database non risponde).
-- Va applicata DOPO la pubblicazione di quella funzione: una versione che non
-- conosce il modo risponde 400 e l'avviso si perde.
--
-- Il permesso di eseguirla era rimasto ad `authenticated`: con destinatari,
-- oggetto e testo liberi, qualunque utente collegato poteva spedire email a
-- nome della piattaforma. La chiamano solo battito_avvisa e integrazioni_avvisa,
-- attraverso funzioni che girano da proprietario.

CREATE OR REPLACE FUNCTION public.battito_invia_email(p_destinatari text[], p_oggetto text, p_html text)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'net'
AS $function$
DECLARE
  v_segreto text;
  v_dominio text;
  v_id      bigint;
BEGIN
  IF p_destinatari IS NULL OR array_length(p_destinatari, 1) IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret INTO v_segreto
    FROM vault.decrypted_secrets WHERE name = 'silvio_internal_cron_secret' LIMIT 1;
  IF v_segreto IS NULL THEN
    RAISE WARNING 'Battito: manca silvio_internal_cron_secret nel Vault, avviso non inviato';
    RETURN NULL;
  END IF;

  v_dominio := nullif(public.impostazione_piattaforma('email_marketing_fallback_subdomain'), '');

  SELECT net.http_post(
    url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/ops-canarino',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_segreto),
    body := jsonb_build_object(
      'modo', 'avviso',
      'oggetto', p_oggetto,
      'html', p_html,
      'destinatari', to_jsonb(p_destinatari),
      'da', 'EdiliziaInCloud <noreply@' || v_dominio || '>'),
    timeout_milliseconds := 15000
  ) INTO v_id;
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.battito_invia_email(text[], text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.battito_invia_email(text[], text, text) TO service_role;
