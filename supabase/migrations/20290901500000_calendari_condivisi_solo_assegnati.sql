-- Un commerciale con "solo assegnati" può leggere i calendari che un admin
-- condivide esplicitamente con lui, senza aprire gli altri appuntamenti.
CREATE OR REPLACE FUNCTION public.marketing_shared_calendar_ids(p_company_id uuid)
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(array_agg(p.resource_id), ARRAY[]::uuid[])
  FROM public.commercial_resource_policies p
  JOIN public.commercial_resource_grants g
    ON g.company_id = p.company_id
   AND g.resource_type = p.resource_type
   AND g.resource_id = p.resource_id
  WHERE p.company_id = p_company_id
    AND p.resource_type = 'calendar'
    AND p.mode = 'users'
    AND g.subject_type = 'user'
    AND g.subject_id = auth.uid()
    AND g.effect = 'allow'
    AND 'view' = ANY(g.actions)
    AND private.commercial_member(auth.uid(), p_company_id)
    AND private.commercial_feature_enabled(p_company_id, 'crm_private_calendars')
    AND coalesce((private.commercial_decision(auth.uid(), p_company_id, 'calendar', p.resource_id, 'view')->>'allowed')::boolean, false)
$$;

REVOKE ALL ON FUNCTION public.marketing_shared_calendar_ids(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.marketing_shared_calendar_ids(uuid) TO authenticated;

CREATE POLICY marketing_shared_calendar_read ON public.marketing_calendars
  FOR SELECT TO authenticated
  USING (
    id = ANY(public.marketing_shared_calendar_ids(company_id))
    AND public.has_permission_for_company(auth.uid(), 'can_view_marketing_appointments', company_id)
  );

CREATE POLICY marketing_shared_appointment_read ON public.appointments
  FOR SELECT TO authenticated
  USING (
    calendar_id = ANY(public.marketing_shared_calendar_ids(company_id))
    AND public.has_permission_for_company(auth.uid(), 'can_view_marketing_appointments', company_id)
  );
