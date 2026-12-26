-- Complete initial phases/dates and PA references inside the same creation
-- transaction. Private initializers cannot edit an existing order later.
-- Native phase validation, business callbacks and PA constraints are retained.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $phase_native$
DECLARE entry_oid oid:=to_regprocedure('public.aggiungi_fasi_commessa(uuid,jsonb)');native record;definition text;patched text;
 anchor text:='or not public.has_permission_for_company(auth.uid(), ''can_edit_orders'', v_azienda)';
BEGIN
 SELECT p.oid,p.proname,p.pronamespace,p.prosrc,p.prosecdef,pg_get_functiondef(p.oid) AS definition INTO native
 FROM pg_proc p WHERE p.oid=coalesce(
  (SELECT n.oid FROM pg_proc n WHERE n.pronamespace='private'::regnamespace AND n.proname='commercial_raw_rpc_'||entry_oid::text),entry_oid);
 IF native.oid IS NULL OR NOT native.prosecdef OR md5(native.prosrc)<>'a6eb4547d8703e4fc4c6bb1910c14e9f'
  OR (length(native.prosrc)-length(replace(native.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Sorgente nativa delle fasi iniziali cambiata.';END IF;
 patched:=replace(native.prosrc,anchor,
  'or not exists(select 1 from public.orders o where o.id=p_order_id and o.company_id=v_azienda and o.created_by=auth.uid() and o.deleted_at is null)');
 definition:=replace(native.definition,'FUNCTION '||native.pronamespace::regnamespace::text||'.'||native.proname||'(',
  'FUNCTION private.authorization_order_initial_phases_native(');
 IF definition=native.definition THEN RAISE EXCEPTION 'Firma nativa delle fasi iniziali cambiata.';END IF;
 EXECUTE replace(definition,native.prosrc,patched);
END $phase_native$;
REVOKE ALL ON FUNCTION private.authorization_order_initial_phases_native(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Keep the flag in the INSERT: the native PA child callback has no later
-- header update to perform on behalf of a creation-only account.
DO $initial_flag$
DECLARE native record;patched text;sig text;expected text;
 anchor_columns text:='    sede_id, destination_warehouse_id, indirizzo_lavori, workflow_kind,';
 anchor_values text:=$anchor$    nullif(p_order_data->>'sede_id','')::uuid, nullif(p_order_data->>'destination_warehouse_id','')::uuid,$anchor$;
BEGIN
 FOREACH sig IN ARRAY ARRAY['private.authorization_order_create_native(jsonb,jsonb,jsonb,uuid,jsonb)',
  'private.authorization_order_quote_create_native(jsonb,jsonb,jsonb,uuid,jsonb)'] LOOP
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO native FROM pg_proc p
 WHERE p.oid=sig::regprocedure AND p.prosecdef;
 expected:=CASE WHEN sig LIKE 'private.authorization_order_create_native(%' THEN '497c9fdb7c54812e0c2a3ddc705be462' ELSE 'dcf382df4230e8307ef7c4340d689324' END;
 IF md5(native.prosrc) IS DISTINCT FROM expected
  OR (length(native.prosrc)-length(replace(native.prosrc,anchor_columns,'')))/length(anchor_columns)<>1
  OR (length(native.prosrc)-length(replace(native.prosrc,anchor_values,'')))/length(anchor_values)<>1 THEN
  RAISE EXCEPTION 'Inserimento iniziale della commessa cambiato: %, %.',sig,md5(native.prosrc);END IF;
 patched:=replace(native.prosrc,anchor_columns,'    riferimenti_pa_attivi,'||chr(10)||anchor_columns);
 patched:=replace(patched,anchor_values,
  '    coalesce((p_order_data->>''riferimenti_pa_attivi'')::boolean,false) OR coalesce(jsonb_array_length(p_order_data->''initial_pa''),0)>0,'||chr(10)||anchor_values);
 EXECUTE replace(native.definition,native.prosrc,patched);
 END LOOP;
END $initial_flag$;

CREATE FUNCTION private.authorization_order_initial_setup(_company uuid,_order uuid,_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();line jsonb;created public.orders;source_row jsonb;
BEGIN
 SELECT * INTO created FROM public.orders WHERE id=_order AND company_id=_company AND created_by=actor AND deleted_at IS NULL FOR UPDATE;
 IF actor IS NULL OR NOT FOUND THEN RAISE EXCEPTION 'Inizializzazione della commessa non confermata.' USING ERRCODE='42501';END IF;
 IF _data ? 'initial_phases' AND _data->'initial_phases'<>'[]'::jsonb THEN
  -- This exact native body still checks visibility, active membership, phase
  -- values, amount rights and dates; only its coarse edit check is replaced.
  PERFORM private.authorization_order_initial_phases_native(_order,_data->'initial_phases');
 END IF;
 IF _data ? 'initial_pa' THEN
  IF jsonb_typeof(_data->'initial_pa') IS DISTINCT FROM 'array' OR jsonb_array_length(_data->'initial_pa')>100 THEN
   RAISE EXCEPTION 'Riferimenti PA iniziali non validi.' USING ERRCODE='22023';END IF;
  FOR line IN SELECT value FROM jsonb_array_elements(_data->'initial_pa') LOOP
   IF jsonb_typeof(line) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(line) k
    WHERE k<>ALL(ARRAY['tipo','numero','data','cig','cig_non_dovuto','cig_motivo_esclusione','cup','cup_non_dovuto',
     'lotto','determina','impegno_spesa','ufficio_id','codice_univoco_ufficio','note_fatturazione','ordinamento','fonte','fonte_id'])) THEN
    RAISE EXCEPTION 'Riferimento PA iniziale non valido.' USING ERRCODE='22023';END IF;
   IF coalesce(line->>'fonte','manuale')<>'manuale' THEN
    source_row:=NULL;
    IF line->>'fonte'='contratto_generale' THEN
     SELECT to_jsonb(c) INTO source_row FROM public.generale_contratti c
      WHERE c.generale_id=nullif(line->>'fonte_id','')::uuid AND c.company_id=_company;
    ELSIF line->>'fonte'='computo' THEN
     SELECT to_jsonb(c) INTO source_row FROM public.computo_uploads c
      WHERE c.id=nullif(line->>'fonte_id','')::uuid AND c.company_id=_company;
    END IF;
    IF source_row IS NULL OR public.commercial_row_access(_company,source_row,'view') IS NOT TRUE
     OR public.commercial_ancestor_access(_company,source_row,'view') IS NOT TRUE THEN
     RAISE EXCEPTION 'Fonte PA non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
   ELSIF nullif(line->>'fonte_id','') IS NOT NULL THEN
    RAISE EXCEPTION 'Fonte PA iniziale non valida.' USING ERRCODE='22023';
   END IF;
  END LOOP;
  INSERT INTO public.order_riferimenti_pa(company_id,order_id,tipo,numero,data,cig,cig_non_dovuto,cig_motivo_esclusione,
   cup,cup_non_dovuto,lotto,determina,impegno_spesa,ufficio_id,codice_univoco_ufficio,note_fatturazione,ordinamento,fonte,fonte_id,created_by)
  SELECT _company,_order,coalesce(nullif(value->>'tipo',''),'contratto'),value->>'numero',nullif(value->>'data','')::date,
   value->>'cig',coalesce((value->>'cig_non_dovuto')::boolean,false),value->>'cig_motivo_esclusione',
   value->>'cup',coalesce((value->>'cup_non_dovuto')::boolean,false),value->>'lotto',value->>'determina',value->>'impegno_spesa',
   nullif(value->>'ufficio_id','')::uuid,value->>'codice_univoco_ufficio',value->>'note_fatturazione',(ordinality-1)::integer,coalesce(value->>'fonte','manuale'),nullif(value->>'fonte_id','')::uuid,actor
  FROM jsonb_array_elements(_data->'initial_pa') WITH ORDINALITY;
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_initial_setup(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $links$
DECLARE original record;patched text;anchor text:=' IF _data ? ''bonus_lines'' THEN';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
 WHERE p.oid='private.authorization_order_initial_links(uuid,uuid,jsonb,uuid)'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM 'f7ad52380854e5a8b6c8649400092554'
  OR (length(original.prosrc)-length(replace(original.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Inizializzazione nativa della commessa cambiata.';END IF;
 patched:=replace(original.prosrc,anchor,' PERFORM private.authorization_order_initial_setup(_company,_order,_data);'||chr(10)||anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
END $links$;
COMMIT;
