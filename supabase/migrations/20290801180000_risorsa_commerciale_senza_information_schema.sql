-- `private.commercial_resource_exists` e' chiamata PER RIGA dalla regola restrittiva
-- `commercial_opportunity_access` su marketing_opportunities
-- (commercial_scope_access -> commercial_actor_scope_allowed -> qui). A ogni chiamata
-- interrogava `information_schema.columns` (vista costosa) e poi eseguiva una EXECUTE
-- dinamica, che non viene mai messa in piano. Su BeMade S.r.l., 25.610 opportunita':
-- 0,17 ms per riga solo per questa funzione, 0,32 ms per riga per l'intero controllo,
-- cioe' 9,5 s per leggere la tabella — oltre gli 8 s di statement_timeout. Il 02/12/2026
-- fra le 15:26 e le 15:37 la pagina Opportunita' ha risposto 18 volte HTTP 500
-- (`opportunita_riepilogo`, `opportunita_etichette`).
--
-- Stesse tabelle, stesso ordine, stesso esito: solo query statiche, che il piano se lo
-- tengono. Tutte e nove le tabelle esistono e hanno company_id (verificato il 02/12).
-- Misurato: 3.000 righe da 518 a 40 ms, zero differenze sul risultato; la lettura delle
-- 25.610 opportunita' di BeMade da 9.518 a 2.719 ms e le due RPC della pagina da oltre
-- 8.000 (timeout) a 2.655 e 2.740 ms.

create or replace function private.commercial_resource_exists(p_company uuid, p_type text, p_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $fn$
BEGIN
  IF p_company IS NULL OR p_id IS NULL THEN RETURN false; END IF;
  IF p_type='report' THEN
    RETURN p_id=p_company AND EXISTS(SELECT 1 FROM public.companies WHERE id=p_company);
  END IF;
  IF p_type='pipeline' THEN
    RETURN EXISTS(SELECT 1 FROM public.marketing_pipelines WHERE id=p_id AND company_id=p_company);
  END IF;
  IF p_type='calendar' THEN
    RETURN EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id=p_id AND company_id=p_company);
  END IF;
  IF p_type='automation' THEN
    RETURN EXISTS(SELECT 1 FROM public.automation_flows WHERE id=p_id AND company_id=p_company);
  END IF;
  IF p_type='campaign' THEN
    RETURN EXISTS(SELECT 1 FROM public.meta_campaigns WHERE id=p_id AND company_id=p_company)
        OR EXISTS(SELECT 1 FROM public.email_campaigns WHERE id=p_id AND company_id=p_company)
        OR EXISTS(SELECT 1 FROM public.sms_campaigns WHERE id=p_id AND company_id=p_company)
        OR EXISTS(SELECT 1 FROM public.google_ads_campaigns WHERE id=p_id AND company_id=p_company)
        OR EXISTS(SELECT 1 FROM public.ai_campaigns_v2 WHERE id=p_id AND company_id=p_company)
        OR EXISTS(SELECT 1 FROM public.internal_outbound_campaigns WHERE id=p_id AND company_id=p_company);
  END IF;
  RETURN false;
END
$fn$;
