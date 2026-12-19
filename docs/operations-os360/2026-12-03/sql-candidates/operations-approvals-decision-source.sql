-- LOCAL CANDIDATE. Queue provenance is resolved privately under the native authority;
-- only a boolean row probe runs as authenticated, with current RLS and no extra grants.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION private.operations_approval_actor_row_visible(p_actor uuid,p_company uuid,p_kind text,p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;visible boolean:=false;
 prior_claims text:=current_setting('request.jwt.claims',true);prior_sub text:=current_setting('request.jwt.claim.sub',true);
 -- PostgREST uses the JSON claims GUC; never leave an empty legacy role override
 -- that would shadow auth.role() in existing native guards on this connection.
 prior_role text:=coalesce(nullif(current_setting('request.jwt.claim.role',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role');prior_headers text:=current_setting('request.headers',true);
BEGIN
 IF p_actor IS NULL OR p_company IS NULL OR p_id IS NULL THEN RETURN false;END IF;
 tab:=CASE p_kind WHEN 'contact' THEN 'marketing_contacts' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'task' THEN 'tasks' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NULL THEN RETURN false;END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated')::text,true);
 PERFORM set_config('request.jwt.claim.sub',p_actor::text,true);PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.headers',jsonb_build_object('x-azienda-scheda',p_company)::text,true);
 EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1 AND company_id=$2)',tab) INTO visible USING p_id,p_company;
 PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 PERFORM set_config('request.jwt.claim.role',coalesce(prior_role,''),true);PERFORM set_config('request.headers',coalesce(prior_headers,''),true);
 RETURN coalesce(visible,false);
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 PERFORM set_config('request.jwt.claim.role',coalesce(prior_role,''),true);PERFORM set_config('request.headers',coalesce(prior_headers,''),true);
 RETURN false;
END $$;
ALTER FUNCTION private.operations_approval_actor_row_visible(uuid,uuid,text,uuid) OWNER TO authenticated;
REVOKE ALL ON FUNCTION private.operations_approval_actor_row_visible(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.operations_approval_actor_source_visible(p_actor uuid,p_company uuid,p_snapshot jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE kind text;source_id uuid;
BEGIN
 IF p_actor IS NULL OR p_company IS NULL OR p_snapshot->>'company_id' IS DISTINCT FROM p_company::text THEN RETURN false;END IF;
 source_id:=private.commercial_uuid(p_snapshot->'source'->>'id');
 SELECT q.entity_type INTO kind FROM public.automation_queue q WHERE q.id=private.commercial_uuid(p_snapshot->>'queue_id') AND q.company_id=p_company AND q.entity_id=source_id::text AND q.flow_id=private.commercial_uuid(p_snapshot->>'flow_id');
 IF kind IS NULL OR source_id IS NULL THEN RETURN false;END IF;
 RETURN private.operations_approval_actor_row_visible(p_actor,p_company,kind,source_id);
END $$;
DO $owner$ DECLARE native_owner text;BEGIN
 SELECT pg_get_userbyid(proowner) INTO native_owner FROM pg_proc WHERE oid='private.operations_approver_allowed(uuid,uuid,jsonb)'::regprocedure;
 EXECUTE format('ALTER FUNCTION private.operations_approval_actor_source_visible(uuid,uuid,jsonb) OWNER TO %I',native_owner);
END $owner$;
REVOKE ALL ON FUNCTION private.operations_approval_actor_source_visible(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- Keep configuration-only directory eligibility separate from a real queue-bound decision.
-- Every persisted receipt carries queue_id; the shared predicate is called by decision,
-- prepare (approved receipt), claim and final verify, so revocation blocks each stage.
DO $patch$
DECLARE definition text;marker text:=' IF policy->>''mode'' IN(''manual'',''proposal'') THEN';
BEGIN
 definition:=pg_get_functiondef('private.operations_approver_allowed(uuid,uuid,jsonb)'::regprocedure);
 IF strpos(definition,'private.operations_approval_actor_source_visible')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Approver predicate changed: review source authorization placement' USING ERRCODE='55000';END IF;
 EXECUTE replace(definition,marker,E' IF p_snapshot?''queue_id'' AND NOT private.operations_approval_actor_source_visible(p_actor,p_company,p_snapshot) THEN RETURN false;END IF;\n'||marker);
END $patch$;
