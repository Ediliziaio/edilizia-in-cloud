BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
CREATE OR REPLACE FUNCTION public.admin_consumi_aziende(p_giorni integer DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_dal timestamptz; v_ora timestamptz:=now(); v_righe jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(),'super_admin'::public.app_role),false)
    OR coalesce(public.utente_bloccato(),true) THEN
   RAISE EXCEPTION 'Accesso riservato al superadmin' USING ERRCODE='42501';
 END IF;
 IF p_giorni IS NULL OR p_giorni NOT IN (1,7) THEN RAISE EXCEPTION 'Periodo non valido' USING ERRCODE='22023'; END IF;
 v_dal:=v_ora-make_interval(days=>p_giorni);
 WITH ai AS (
   SELECT company_id,created_at,status, duration_ms,cost_real_eur,
     coalesce(tokens_in,0)::bigint+coalesce(tokens_out,0)::bigint AS tokens FROM public.ai_call_ledger
     WHERE created_at>=v_dal AND created_at<v_ora
   UNION ALL
   SELECT company_id,ts,CASE WHEN ok THEN 'success' ELSE 'error' END,latency_ms,cost_real_eur,
     coalesce(tokens_prompt,0)::bigint+coalesce(tokens_completion,0)::bigint FROM public.ai_model_usage_log
     WHERE ts>=v_dal AND ts<v_ora
 ), misure AS (
   SELECT company_id,'AI'::text fonte,count(*) operazioni,
     count(*) FILTER(WHERE status IN ('error','timeout','failed')) errori,
     avg(duration_ms) durata_media_ms,sum(cost_real_eur) costo_eur,sum(tokens) tokens
   FROM ai GROUP BY company_id
   UNION ALL
   SELECT company_id,'API integrazioni',count(*),count(*) FILTER(WHERE status_code>=400),
     avg(response_time_ms),NULL::numeric,NULL::numeric FROM public.api_usage_log
     WHERE created_at>=v_dal AND created_at<v_ora GROUP BY company_id
   UNION ALL
   SELECT company_id,'Automazioni',count(*),count(*) FILTER(WHERE status IN ('error','failed','timeout')),
     NULL::numeric,NULL::numeric,NULL::numeric FROM public.automation_execution_log
     WHERE created_at>=v_dal AND created_at<v_ora GROUP BY company_id
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('company_id',m.company_id,
   'azienda',coalesce(c.name,CASE WHEN m.company_id IS NULL THEN 'Non attribuita' ELSE 'Azienda rimossa' END),
   'fonte',m.fonte,'operazioni',m.operazioni,'errori',m.errori,
   'durata_media_ms',m.durata_media_ms,'costo_eur',m.costo_eur,'tokens',m.tokens)
   ORDER BY m.operazioni DESC),'[]'::jsonb) INTO v_righe
 FROM misure m LEFT JOIN public.companies c ON c.id=m.company_id;
 RETURN jsonb_build_object('dal',v_dal,'al',v_ora,'righe',v_righe);
END $function$;
REVOKE ALL ON FUNCTION public.admin_consumi_aziende(integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.admin_consumi_aziende(integer) TO authenticated;
COMMIT;
