-- Nessun cambio per pipeline protette. Accetta solo la pipeline pubblica effettiva
-- dell'opportunità già verificata per azienda, contatto e calendario.
DO $patch$
DECLARE
  definition text := pg_get_functiondef('public.commercial_reply_route(uuid,uuid,jsonb)'::regprocedure);
  before_sql text := $before$IF s->>'valid'<>'true' OR private.commercial_uuid(s->'scope'->>'pipeline_id') IS DISTINCT FROM pip THEN RAISE EXCEPTION 'Reply pipeline mismatch';END IF;$before$;
  after_sql text := $after$IF (s->>'valid') IS DISTINCT FROM 'true' OR (
    private.commercial_uuid(s->'scope'->>'pipeline_id') IS DISTINCT FROM pip AND NOT (
      pip IS NOT NULL AND cal IS NOT NULL AND s->'scope'='null'::jsonb
      AND EXISTS (SELECT 1 FROM public.marketing_opportunities o WHERE o.id=opp
        AND o.company_id=p_company_id AND o.contact_id=p_contact_id AND o.pipeline_id=pip)
      AND EXISTS (SELECT 1 FROM public.appointments a WHERE a.company_id=p_company_id
        AND a.contact_id=p_contact_id AND a.calendar_id=cal AND a.opportunity_id=opp)
      AND NOT EXISTS (SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=p_company_id)
      AND NOT EXISTS (SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=p_company_id
        AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb)
    ) IS TRUE
  ) THEN RAISE EXCEPTION 'Reply pipeline mismatch';END IF;$after$;
BEGIN
  IF position(after_sql in definition)>0 THEN RETURN; END IF;
  IF array_length(string_to_array(definition,before_sql),1)<>2 THEN
    RAISE EXCEPTION 'Verificare la versione della funzione di risposta';
  END IF;
  EXECUTE replace(definition,before_sql,after_sql);
END
$patch$;
