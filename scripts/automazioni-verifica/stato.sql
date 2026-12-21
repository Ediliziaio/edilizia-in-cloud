-- Verifica aggregata e senza dati di contatto. Solo lettura.
WITH flussi AS (
  SELECT id, company_id FROM public.automation_flows
  WHERE status='published' AND deleted_at IS NULL
), coda AS (
  SELECT id,company_id,enrollment_id,status,execute_at,updated_at
  FROM public.automation_queue WHERE status IN ('pending','processing','waiting')
), legami AS (
  SELECT f.company_id, f.id, k, v::uuid AS risorsa
  FROM public.automation_flows f
  CROSS JOIN (VALUES ('calendar_ids'),('pipeline_ids')) AS t(k)
  CROSS JOIN LATERAL jsonb_array_elements_text(f.config_json->'commercial_scope'->k) AS r(v)
  WHERE f.status='published' AND f.deleted_at IS NULL
)
SELECT
  (SELECT count(*) FROM public.companies WHERE deleted_at IS NULL) AS aziende,
  (SELECT count(DISTINCT company_id) FROM flussi) AS aziende_con_flussi,
  (SELECT count(*) FROM flussi) AS pubblicati,
  (SELECT count(*) FROM public.automation_trigger_events
    WHERE NOT processed AND coalesce(next_attempt_at,created_at)<now()-interval '10 minutes') AS eventi_scaduti,
  (SELECT count(*) FROM coda q JOIN public.automation_enrollments e
    ON q.enrollment_id=e.id AND q.company_id=e.company_id
    WHERE q.status='pending' AND e.status='active' AND q.execute_at<now()-interval '10 minutes') AS passi_scaduti,
  (SELECT count(*) FROM coda WHERE status='processing' AND updated_at<now()-interval '1 hour') AS bloccati,
  (SELECT count(*) FROM public.automation_enrollments e WHERE e.status='active'
    AND NOT EXISTS (SELECT FROM coda q WHERE q.enrollment_id=e.id AND q.company_id=e.company_id)) AS attivi_senza_passi,
  (SELECT count(*) FROM public.flow_execution_runs r JOIN public.automation_enrollments e
    ON r.enrollment_id=e.id AND e.company_id=r.company_id AND r.flow_id=e.flow_id
    WHERE r.status='running' AND e.status IN ('completed','removed','canceled')) AS registri_non_chiusi,
  (SELECT count(*) FROM public.automation_nodes n JOIN flussi f ON f.id=n.flow_id AND f.company_id=n.company_id
    WHERE n.config_json->>'itemId'='iscrivi_in_automazione'
    AND NOT EXISTS (SELECT FROM flussi d WHERE d.company_id=n.company_id AND d.id::text=n.config_json->>'flow_id')) AS destinazioni_mancanti,
  (SELECT count(*) FROM legami WHERE NOT private.commercial_flow_scope_allowed(company_id,id,
    jsonb_build_object('pipeline_id',CASE WHEN k='pipeline_ids' THEN risorsa END,
      'calendar_id',CASE WHEN k='calendar_ids' THEN risorsa END,'opportunity_id',null))) AS legami_non_autorizzati,
  (SELECT count(*) FROM public.automation_enrollments WHERE status='paused') AS iscrizioni_in_pausa;
