-- LOCAL CANDIDATE. A narrow, read-only identity probe executes under the real authenticated RLS role.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION private.operations_approval_source_visible(p_company uuid,p_kind text,p_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;visible boolean:=false;
BEGIN
 IF auth.uid() IS NULL OR p_company IS NULL OR p_id IS NULL OR p_company IS DISTINCT FROM public.get_effective_company_id() THEN RETURN false;END IF;
 tab:=CASE p_kind WHEN 'contact' THEN 'marketing_contacts' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'task' THEN 'tasks' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NULL THEN RETURN false;END IF;
 EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1 AND company_id=$2)',tab) INTO visible USING p_id,p_company;
 RETURN coalesce(visible,false);
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
ALTER FUNCTION private.operations_approval_source_visible(uuid,text,uuid) OWNER TO authenticated;
REVOKE ALL ON FUNCTION private.operations_approval_source_visible(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
DO $patch$
DECLARE definition text;marker text:=' scope_result:=private.commercial_record_scope';
BEGIN
 definition:=pg_get_functiondef('private.operations_approval_current_preview(private.operations_approval_receipts)'::regprocedure);
 IF strpos(definition,'private.operations_approval_source_visible(q.company_id,q.entity_type,private.commercial_uuid(q.entity_id))')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Current preview source changed: review RLS probe placement' USING ERRCODE='55000';END IF;
 EXECUTE replace(definition,marker,E' IF NOT private.operations_approval_source_visible(q.company_id,q.entity_type,private.commercial_uuid(q.entity_id)) THEN RETURN NULL;END IF;\n'||marker);
END $patch$;
