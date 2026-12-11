BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
CREATE OR REPLACE FUNCTION public.ops_backup_mancanti(p_giorni integer DEFAULT 8)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
  WITH ultimi AS MATERIALIZED (
    SELECT split_part(o.name,'/',1) AS azienda_id, max(o.created_at) AS ultimo
    FROM storage.objects o
    WHERE o.bucket_id='company-exports'
      AND o.name ~ '^[^/]+/\d{4}-\d{2}-\d{2}(-backup\.json|(-\d{9}-[0-9a-f-]{36})?/indice\.json)$'
    GROUP BY split_part(o.name,'/',1)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'azienda',c.name,'ultimo_backup',u.ultimo::date,
    'giorni_senza',CASE WHEN u.ultimo IS NULL THEN NULL ELSE current_date-u.ultimo::date END,
    'nota',CASE WHEN u.ultimo IS NULL THEN 'mai salvata' ELSE 'l''ultima copia è vecchia' END
  ) ORDER BY u.ultimo NULLS FIRST),'[]'::jsonb)
  FROM public.companies c LEFT JOIN ultimi u ON u.azienda_id=c.id::text
  WHERE c.deleted_at IS NULL
    AND c.created_at < now()-make_interval(days=>greatest(p_giorni,1))
    AND (u.ultimo IS NULL OR u.ultimo < now()-make_interval(days=>greatest(p_giorni,1)));
$function$;
REVOKE ALL ON FUNCTION public.ops_backup_mancanti(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ops_backup_mancanti(integer) TO service_role;
COMMIT;
