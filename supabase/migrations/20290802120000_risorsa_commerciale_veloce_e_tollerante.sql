SET LOCAL lock_timeout = '5s';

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
    IF EXISTS(SELECT 1 FROM public.marketing_pipelines WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.marketing_pipelines WHERE id=p_id);
  END IF;
  IF p_type='calendar' THEN
    IF EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id=p_id);
  END IF;
  IF p_type='automation' THEN
    IF EXISTS(SELECT 1 FROM public.automation_flows WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.automation_flows WHERE id=p_id);
  END IF;
  IF p_type='campaign' THEN
    IF EXISTS(SELECT 1 FROM public.meta_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.email_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.sms_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.google_ads_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.ai_campaigns_v2 WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.internal_outbound_campaigns WHERE id=p_id AND company_id=p_company)
    THEN RETURN true; END IF;
    RETURN NOT (EXISTS(SELECT 1 FROM public.meta_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.email_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.sms_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.google_ads_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.ai_campaigns_v2 WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.internal_outbound_campaigns WHERE id=p_id));
  END IF;
  RETURN false;
END
$fn$;