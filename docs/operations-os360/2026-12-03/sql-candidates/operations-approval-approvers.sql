-- LOCAL CANDIDATE. Flow-scoped minimal approver directory; no profile grants.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION public.operations_approval_approvers(p_company uuid,p_flow uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate record;items jsonb:='[]';snapshot jsonb;count integer:=0;
BEGIN
 IF private.operations_approval_session() IS NULL OR NOT private.commercial_member(auth.uid(),p_company)
 OR NOT public.commercial_flow_visible(p_company,p_flow,'manage_automations')
 OR NOT EXISTS(SELECT 1 FROM public.automation_flows f WHERE f.id=p_flow AND f.company_id=p_company AND f.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'Approver directory denied' USING ERRCODE='42501';
 END IF;
 -- Eligibility, not a consent: recipient/source scope is rechecked for each real proposal.
 -- Omit saved whitelist and separate-author restriction so users can configure both;
 -- those restrictions are enforced on the frozen approval snapshot at decision time.
 snapshot:=jsonb_build_object('flow_id',p_flow,'actor_id',private.commercial_flow_actor(p_company,p_flow),
  'policy',jsonb_build_object('mode','approval'),'fence',jsonb_build_object('scope','{}'::jsonb));
 FOR candidate IN SELECT p.id,btrim(concat_ws(' ',p.first_name,p.last_name)) AS name FROM public.profiles p
 WHERE NOT coalesce(p.is_blocked,false) AND (p.company_id=p_company
 OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p.id AND m.company_id=p_company AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
 OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role::text='super_admin'))
 AND private.operations_approver_allowed(p.id,p_company,snapshot)
 AND private.commercial_config_targets_allowed(p.id,p_company,jsonb_build_object('flow_id',p_flow))
 ORDER BY lower(btrim(concat_ws(' ',p.first_name,p.last_name))),p.id LIMIT 201 LOOP
  count:=count+1;IF count>200 THEN RAISE EXCEPTION 'Approver directory too large; no partial selection';END IF;
  items:=items||jsonb_build_array(jsonb_build_object('id',candidate.id,'name',coalesce(nullif(candidate.name,''),'Amministratore aziendale')));
 END LOOP;
 RETURN jsonb_build_object('schema_version',1,'approvers',items);
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_approvers(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_approvers(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.operations_approval_capabilities(p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF private.operations_approval_session() IS NULL OR NOT private.commercial_member(auth.uid(),p_company) THEN RAISE EXCEPTION 'Company denied' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('schema_version',2,'preview_schema_version',1,'approver_selection_schema_version',1,
  'modes',jsonb_build_array('manual','proposal','approval'),'actions',jsonb_build_array('crea_task','invia_whatsapp'));
END $$;
REVOKE ALL ON FUNCTION public.operations_approval_capabilities(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.operations_approval_capabilities(uuid) TO authenticated;

-- Preserve source-RLS checks installed by the decision-source companion.
DO $patch$
DECLARE definition text;marker text:=' IF ids IS NOT NULL AND (jsonb_typeof(ids)<>''array'' OR jsonb_array_length(ids)>20 OR (jsonb_array_length(ids)>0 AND NOT ids? p_actor::text)) THEN RETURN false;END IF;';replacement text;
BEGIN
 definition:=pg_get_functiondef('private.operations_approver_allowed(uuid,uuid,jsonb)'::regprocedure);
 IF strpos(definition,'Canonical UUID approver whitelist')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Approver whitelist changed: review canonical UUID validation placement' USING ERRCODE='55000';END IF;
 replacement:=$body$ -- Canonical UUID approver whitelist. Preserve explicit restrictions; malformed lists fail closed.
 IF ids IS NOT NULL THEN
  IF jsonb_typeof(ids) IS DISTINCT FROM 'array' THEN RETURN false;END IF;
  IF jsonb_array_length(ids)>20 THEN RETURN false;END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(ids) x WHERE jsonb_typeof(x) IS DISTINCT FROM 'string' OR (x#>>'{}')!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') THEN RETURN false;END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(ids))<>(SELECT count(DISTINCT lower(x#>>'{}')) FROM jsonb_array_elements(ids) x) THEN RETURN false;END IF;
  IF jsonb_array_length(ids)>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(ids) x WHERE lower(x#>>'{}')=p_actor::text) THEN RETURN false;END IF;
 END IF;$body$;
 EXECUTE replace(definition,marker,replacement);
END $patch$;
