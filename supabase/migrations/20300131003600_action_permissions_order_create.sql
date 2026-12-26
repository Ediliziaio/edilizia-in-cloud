-- Independent ordinary creation retains the native business transaction. No
-- global permission, native dispatcher, callback or financial guard is changed.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_orders_assert_create(_company uuid,_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;ref uuid;
BEGIN
 IF actor IS NULL OR _company IS NULL OR jsonb_typeof(_data) IS DISTINCT FROM 'object'
  OR (_data->>'company_id')::uuid IS DISTINCT FROM _company THEN
  RAISE EXCEPTION 'Creazione commessa non autorizzata.' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_orders_lock(_company,actor);
 snapshot:=private.authorization_orders_snapshot(_company,actor);
 IF NOT private.authorization_order_allowed(snapshot,_company,'can_view_orders.2') THEN
  RAISE EXCEPTION 'Creazione commessa non autorizzata.' USING ERRCODE='42501';END IF;
 IF public.commercial_row_access(_company,_data,'create') IS NOT TRUE
  OR public.commercial_ancestor_access(_company,_data,'create') IS NOT TRUE THEN
  RAISE EXCEPTION 'Origine della commessa non accessibile.' USING ERRCODE='42501';END IF;
 -- These references are initial data, never a grant to browse personnel,
 -- customers or warehouses from another company.
 ref:=nullif(_data->>'customer_id','')::uuid;
 IF ref IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=ref AND company_id=_company) THEN
  RAISE EXCEPTION 'Cliente non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 ref:=nullif(_data->>'assigned_to','')::uuid;
 IF ref IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=ref AND NOT coalesce(p.is_blocked,false)
  AND(p.company_id=_company OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=ref AND m.company_id=_company
   AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())))) THEN
  RAISE EXCEPTION 'Responsabile non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 ref:=nullif(_data->>'sede_id','')::uuid;
 IF ref IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sedi WHERE id=ref AND company_id=_company) THEN
  RAISE EXCEPTION 'Sede non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 ref:=nullif(_data->>'destination_warehouse_id','')::uuid;
 IF ref IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.warehouses WHERE id=ref AND company_id=_company) THEN
  RAISE EXCEPTION 'Magazzino non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 IF _data->>'workflow_kind' IS NOT NULL AND _data->>'workflow_kind' NOT IN ('commessa','contratto') THEN
  RAISE EXCEPTION 'Organizzazione della commessa non valida.' USING ERRCODE='22023';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_assert_create(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $native$
DECLARE entry_oid oid:=to_regprocedure('public.create_order_atomic(jsonb,jsonb,jsonb,uuid,jsonb)');native record;definition text;patched text;old_check text;start_at integer;end_at integer;
BEGIN
 SELECT p.oid,p.proname,p.prosrc,p.prosecdef,p.prokind,p.prorettype,pg_get_functiondef(p.oid) AS definition INTO native
 FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND p.proname='commercial_raw_rpc_'||entry_oid::text;
 IF native.oid IS NULL OR NOT native.prosecdef OR native.prokind<>'f' OR native.prorettype<>'jsonb'::regtype
  OR md5(native.prosrc)<>'262b896f418788420a6f0ec2febf6c46' THEN
  RAISE EXCEPTION 'Sorgente nativa della creazione commessa cambiata.';END IF;
 start_at:=position('  -- L''accesso secondario' IN native.prosrc);
 end_at:=position('  -- La stessa RPC' IN native.prosrc);
 IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Confine nativo della creazione commessa cambiato.';END IF;
 old_check:=substring(native.prosrc FROM start_at FOR end_at-start_at);
 IF position('can_edit_orders' IN old_check)=0
  OR position('public.multi_company_access' IN old_check)=0 THEN
  RAISE EXCEPTION 'Controllo nativo della creazione commessa cambiato.';END IF;
 patched:=replace(native.prosrc,old_check,
  '  PERFORM private.authorization_orders_assert_create(v_company_id,p_order_data);'||chr(10)||chr(10));
 -- Add the four initial header fields to the native INSERT. This avoids a
 -- later general UPDATE for a person who has creation permission only.
 IF position('    company_id, customer_id, order_code, description,' IN patched)=0
  OR position('    v_company_id,'||chr(10)||'    (p_order_data->>''customer_id'')::uuid,' IN patched)=0 THEN
  RAISE EXCEPTION 'Inserimento nativo della commessa cambiato.';END IF;
 patched:=replace(patched,'    company_id, customer_id, order_code, description,',
  '    sede_id, destination_warehouse_id, indirizzo_lavori, workflow_kind,'||chr(10)||'    company_id, customer_id, order_code, description,');
 patched:=replace(patched,'    v_company_id,'||chr(10)||'    (p_order_data->>''customer_id'')::uuid,',
  '    nullif(p_order_data->>''sede_id'','''')::uuid, nullif(p_order_data->>''destination_warehouse_id'','''')::uuid,'||chr(10)||
  '    nullif(p_order_data->>''indirizzo_lavori'',''''), coalesce(nullif(p_order_data->>''workflow_kind'',''''),''commessa''),'||chr(10)||
  '    v_company_id,'||chr(10)||'    (p_order_data->>''customer_id'')::uuid,');
 definition:=replace(native.definition,'FUNCTION private.'||native.proname||'(','FUNCTION private.authorization_order_create_native(');
 IF definition=native.definition THEN RAISE EXCEPTION 'Firma nativa della creazione commessa cambiata.';END IF;
 EXECUTE replace(definition,native.prosrc,patched);
END $native$;
REVOKE ALL ON FUNCTION private.authorization_order_create_native(jsonb,jsonb,jsonb,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_order_create(_company uuid,_data jsonb,_items jsonb DEFAULT '[]',_salesperson jsonb DEFAULT NULL,_installments jsonb DEFAULT '[]')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE result jsonb;created uuid;actual_version integer;
BEGIN
 IF jsonb_typeof(_items) IS DISTINCT FROM 'array' OR jsonb_typeof(_installments) IS DISTINCT FROM 'array'
  OR (_salesperson IS NOT NULL AND jsonb_typeof(_salesperson)<>'object') THEN
  RAISE EXCEPTION 'Dati della creazione commessa non validi.' USING ERRCODE='22023';END IF;
 PERFORM private.authorization_orders_assert_create(_company,_data);
 result:=private.authorization_order_create_native(_data,_items,_salesperson,auth.uid(),_installments);
 created:=(result->>'id')::uuid;
 SELECT version INTO actual_version FROM public.orders WHERE id=created AND company_id=_company AND created_by=auth.uid() AND deleted_at IS NULL;
 IF actual_version IS NULL OR result->>'success' IS DISTINCT FROM 'true' THEN
  RAISE EXCEPTION 'La creazione della commessa non è stata confermata.' USING ERRCODE='PT409';END IF;
 RETURN jsonb_build_object('company_id',_company,'order_id',created,'version',actual_version,'success',true);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_order_create(uuid,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_order_create(uuid,jsonb,jsonb,jsonb,jsonb) TO authenticated,service_role;
COMMIT;
