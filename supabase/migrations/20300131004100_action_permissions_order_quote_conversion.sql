-- Convert an accepted quote with independent creation authority. Native quote
-- version/family/duplicate/item/VAT/phase checks remain in the copied body.
-- The original public dispatcher and its native implementations are unchanged.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_orders_assert_quote(_company uuid,_quote uuid,_quote_data jsonb,_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_orders_assert_create(_company,_data);
 IF (_quote_data->>'company_id')::uuid IS DISTINCT FROM _company
  OR (_quote_data->>'id')::uuid IS DISTINCT FROM _quote THEN
  RAISE EXCEPTION 'Preventivo non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 IF private.commercial_rpc_restricted(_company,ARRAY[_quote])
  AND(public.commercial_document_access(_company,'quotes',_quote,'view') IS NOT TRUE
   OR public.commercial_document_access(_company,'quotes',_quote,'edit') IS NOT TRUE) THEN
  RAISE EXCEPTION 'Preventivo non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 IF public.commercial_row_access(_company,_quote_data,'view') IS NOT TRUE
  OR public.commercial_ancestor_access(_company,_quote_data,'view') IS NOT TRUE
  OR public.commercial_row_access(_company,_quote_data,'edit') IS NOT TRUE
  OR public.commercial_ancestor_access(_company,_quote_data,'edit') IS NOT TRUE THEN
  RAISE EXCEPTION 'Origine del preventivo non accessibile.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_assert_quote(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- A separate owner-only initializer accepts quote snapshots. Direct ordinary
-- creation never accepts quote provenance from client-supplied JSON.
DO $initializer$
DECLARE native record;definition text;patched text;
 old_columns text:='    company_id, customer_id, order_code, description,';
 old_values text:='    v_company_id,'||chr(10)||'    (p_order_data->>''customer_id'')::uuid,';
 new_columns text:='    quote_id, quote_number, client_name, client_email, client_phone, client_company, client_address, tipo_lavoro, opportunity_id,'||chr(10)||'    company_id, customer_id, order_code, description,';
 new_values text:='    nullif(p_order_data->>''quote_id'','''')::uuid,p_order_data->>''quote_number'',p_order_data->>''client_name'','||chr(10)||
  '    p_order_data->>''client_email'',p_order_data->>''client_phone'',p_order_data->>''client_company'',p_order_data->>''client_address'','||chr(10)||
  '    p_order_data->>''tipo_lavoro'',nullif(p_order_data->>''opportunity_id'','''')::uuid,'||chr(10)||
  '    v_company_id,'||chr(10)||'    (p_order_data->>''customer_id'')::uuid,';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO native
 FROM pg_proc p WHERE p.oid='private.authorization_order_create_native(jsonb,jsonb,jsonb,uuid,jsonb)'::regprocedure AND p.prosecdef;
 IF native.prosrc IS NULL OR md5(native.prosrc)<>'497c9fdb7c54812e0c2a3ddc705be462'
  OR (length(native.prosrc)-length(replace(native.prosrc,old_columns,'')))/length(old_columns)<>1
  OR (length(native.prosrc)-length(replace(native.prosrc,old_values,'')))/length(old_values)<>1 THEN
  RAISE EXCEPTION 'Inizializzazione nativa da preventivo cambiata.';END IF;
 patched:=replace(replace(native.prosrc,old_columns,new_columns),old_values,new_values);
 definition:=replace(native.definition,'FUNCTION private.authorization_order_create_native(',
  'FUNCTION private.authorization_order_quote_create_native(');
 IF definition=native.definition THEN RAISE EXCEPTION 'Firma inizializzazione preventivo cambiata.';END IF;
 EXECUTE replace(definition,native.prosrc,patched);
END $initializer$;
REVOKE ALL ON FUNCTION private.authorization_order_quote_create_native(jsonb,jsonb,jsonb,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $conversion$
DECLARE entry_oid oid:=to_regprocedure('public.crea_commessa_preventivo_atomic(uuid,jsonb,jsonb,jsonb,jsonb,integer)');
 native record;definition text;patched text;old_check text;start_at integer;end_at integer;
 old_create text:='v_result := public.create_order_atomic(';
 old_data text:='p_order_data || jsonb_build_object(''total_amount'',v_net,''vat_rate'',v_vat)';
 new_data text:='p_order_data || jsonb_build_object(''total_amount'',v_net,''vat_rate'',v_vat,''quote_id'',q.id,''quote_number'',q.quote_number,'||
  '''client_name'',q.client_name,''client_email'',q.client_email,''client_phone'',q.client_phone,''client_company'',q.client_company,''client_address'',q.client_address,'||
  '''indirizzo_lavori'',coalesce(nullif(p_order_data->>''indirizzo_lavori'',''''),q.indirizzo_lavori),''tipo_lavoro'',q.tipo_lavoro,''opportunity_id'',q.opportunity_id)';
BEGIN
 SELECT p.prosrc,p.proname,pg_get_functiondef(p.oid) AS definition INTO native
 FROM pg_proc p WHERE p.pronamespace='private'::regnamespace AND p.proname='commercial_raw_rpc_'||entry_oid::text AND p.prosecdef;
 IF native.prosrc IS NULL OR md5(native.prosrc)<>ALL(ARRAY['a462163d3e751323e6ebabcd7718a3d6','cc125fbd3d88f099d236f84cc6001817']) THEN
  RAISE EXCEPTION 'Sorgente nativa conversione preventivo cambiata.';END IF;
 start_at:=position('  if public.has_permission_for_company(auth.uid(), ''can_edit_orders'', q.company_id) is not true then' IN native.prosrc);
 end_at:=position('  v_computo :=' IN native.prosrc);
 IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Controllo conversione preventivo cambiato.';END IF;
 old_check:=substring(native.prosrc FROM start_at FOR end_at-start_at);
 patched:=replace(native.prosrc,old_check,'  perform private.authorization_orders_assert_quote(q.company_id,q.id,to_jsonb(q),p_order_data);'||chr(10));
 start_at:=position('  update public.orders set quote_id=q.id' IN patched);
 end_at:=position('  v_senza_sconto :=' IN patched);
 IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Aggancio iniziale preventivo cambiato.';END IF;
 -- Move this exact native snapshot into the INSERT. A creation-only user
 -- does not need general editing to attach the source just created from.
 patched:=overlay(patched placing '' FROM start_at FOR end_at-start_at);
 IF (length(patched)-length(replace(patched,old_create,'')))/length(old_create)<>1
  OR (length(patched)-length(replace(patched,old_data,'')))/length(old_data)<>1 THEN
  RAISE EXCEPTION 'Creazione interna da preventivo cambiata.';END IF;
 patched:=replace(replace(patched,old_create,'v_result := private.authorization_order_quote_create_native('),old_data,new_data);
 definition:=replace(native.definition,'FUNCTION private.'||native.proname||'(',
  'FUNCTION private.authorization_order_from_quote_native(');
 IF definition=native.definition THEN RAISE EXCEPTION 'Firma conversione preventivo cambiata.';END IF;
 EXECUTE replace(definition,native.prosrc,patched);
END $conversion$;
REVOKE ALL ON FUNCTION private.authorization_order_from_quote_native(uuid,jsonb,jsonb,jsonb,jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_order_from_quote(_company uuid,_quote uuid,_quote_version integer,_data jsonb,
 _items jsonb DEFAULT '[]',_salesperson jsonb DEFAULT NULL,_installments jsonb DEFAULT '[]')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE result jsonb;created uuid;actual_version integer;
BEGIN
 IF _quote_version IS NULL OR _quote_version<0 OR jsonb_typeof(_items) IS DISTINCT FROM 'array'
  OR jsonb_typeof(_installments) IS DISTINCT FROM 'array'
  OR (_salesperson IS NOT NULL AND jsonb_typeof(_salesperson)<>'object') THEN
  RAISE EXCEPTION 'Versione e dati del preventivo obbligatori.' USING ERRCODE='22023';END IF;
 PERFORM private.authorization_orders_assert_create(_company,_data);
 IF NOT EXISTS(SELECT 1 FROM public.quotes WHERE id=_quote AND company_id=_company) THEN
  RAISE EXCEPTION 'Preventivo non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 result:=private.authorization_order_from_quote_native(_quote,_data,_items,_salesperson,_installments,_quote_version);
 created:=(result->>'id')::uuid;
 SELECT version INTO actual_version FROM public.orders WHERE id=created AND company_id=_company
  AND created_by=auth.uid() AND quote_id=_quote AND deleted_at IS NULL;
 IF actual_version IS NULL OR result->>'success' IS DISTINCT FROM 'true' THEN
  RAISE EXCEPTION 'La conversione del preventivo non è stata confermata.' USING ERRCODE='PT409';END IF;
 RETURN jsonb_build_object('company_id',_company,'order_id',created,'quote_id',_quote,'version',actual_version,'success',true,
  'phases_created',(result->>'lavorazioni')::integer);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_order_from_quote(uuid,uuid,integer,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_order_from_quote(uuid,uuid,integer,jsonb,jsonb,jsonb,jsonb) TO authenticated,service_role;
COMMIT;
