-- PostgREST enables safeupdate: only reset active alerts and retain the same result.
CREATE OR REPLACE FUNCTION public.company_openwa_evaluate_alerts() RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE n integer;
BEGIN
 UPDATE public.company_openwa_alerts SET active=false WHERE active IS TRUE;
 INSERT INTO public.company_openwa_alerts(alert_key,kind,message,active)
 SELECT 'gateway-unavailable','gateway','Il servizio WhatsApp Locale non è raggiungibile',true FROM public.company_openwa_health
 WHERE singleton AND available IS FALSE AND checked_at>now()-interval '5 minutes'
 ON CONFLICT(alert_key) DO UPDATE SET active=true,observed_at=now();
 INSERT INTO public.company_openwa_alerts(alert_key,company_id,kind,message,active)
 SELECT 'session-'||s.id,s.company_id,'session','Sessione WhatsApp da verificare: '||s.state,true
 FROM public.company_openwa_sessions s JOIN public.company_openwa_access a USING(company_id)
 WHERE a.enabled AND NOT a.suspended AND s.revoked_at IS NULL AND (s.state IN('error','banned') OR(s.state='disconnected' AND s.last_connected_at IS NOT NULL))
 ON CONFLICT(alert_key) DO UPDATE SET active=true,message=excluded.message,observed_at=now();
 SELECT count(*) INTO n FROM public.company_openwa_alerts WHERE active;RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_evaluate_alerts() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_evaluate_alerts() TO service_role;
