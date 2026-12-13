-- «Scansiona adesso» nel pannello avvisi di Silvio falliva sempre.
--
-- Ultimo rifiuto rimasto nei log dopo le correzioni del 02/12/2026:
-- «permission denied for function silvio_detect_alerts». Il pannello
-- (`SilvioAlertsPanel.tsx`) chiamava dal browser `silvio_detect_alerts`, che è chiusa al
-- solo service role — giustamente, perché la chiama il giro del mattino
-- (`silvio-daily-briefing`) per tutte le aziende. Il pulsante mostrava quindi l'errore a
-- chiunque lo premesse.
--
-- La porta per l'interfaccia è un involucro con i controlli che usano già le altre RPC del
-- pannello (`silvio_alerts_stats`): `_solo_ufficio()` e `assert_company_access()`. Così
-- `silvio_detect_alerts` resta chiusa e il pulsante funziona solo per chi è dell'ufficio e
-- dell'azienda che sta guardando.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.silvio_rileva_avvisi(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  PERFORM public._solo_ufficio();
  PERFORM public.assert_company_access(p_company_id);
  RETURN public.silvio_detect_alerts(p_company_id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.silvio_rileva_avvisi(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.silvio_rileva_avvisi(uuid) TO authenticated, service_role;
