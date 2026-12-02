CREATE OR REPLACE FUNCTION private.commercial_actor_scope_allowed(p_actor_id uuid, p_company_id uuid, p_pipeline_id uuid, p_calendar_id uuid, p_opportunity_id uuid, p_action text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF p_company_id IS NOT NULL AND NOT private.commercial_member(p_actor_id,p_company_id) THEN RETURN false;END IF;
 -- Una riga appena inserita nello stesso comando non è ancora nello snapshot di questa
 -- funzione STABLE: non la si tratta come «inesistente, quindi vietata», altrimenti ogni
 -- INSERT ... RETURNING viene rifiutato. Si vieta solo l'id che esiste ed è di un'altra azienda.
 IF p_opportunity_id IS NOT NULL
    AND EXISTS(SELECT 1 FROM public.marketing_opportunities WHERE id=p_opportunity_id)
    AND NOT EXISTS(SELECT 1 FROM public.marketing_opportunities WHERE id=p_opportunity_id AND company_id=p_company_id)
 THEN RETURN false;END IF;
 IF p_pipeline_id IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'pipeline',p_pipeline_id) THEN RETURN false;END IF;
 IF p_calendar_id IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'calendar',p_calendar_id) THEN RETURN false;END IF;
 IF p_opportunity_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.commercial_resource_policies p JOIN public.marketing_opportunities o ON o.pipeline_id=p.resource_id AND o.company_id=p.company_id WHERE o.id=p_opportunity_id AND p.resource_type='pipeline') AND NOT private.commercial_opportunity_visible(p_actor_id,p_company_id,p_opportunity_id) THEN RETURN false;END IF;
 IF p_pipeline_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='pipeline' AND resource_id=p_pipeline_id) AND NOT coalesce((private.commercial_decision(p_actor_id,p_company_id,'pipeline',p_pipeline_id,CASE WHEN p_action='view' THEN 'view_opportunities' ELSE p_action END)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 IF p_calendar_id IS NOT NULL AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='calendar' AND resource_id=p_calendar_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=p_calendar_id AND to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb)) AND NOT coalesce((private.commercial_decision(p_actor_id,p_company_id,'calendar',p_calendar_id,p_action)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 RETURN true;
END $function$;
