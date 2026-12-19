SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='10s';
DO $m$
DECLARE
 f regprocedure:='public.commercial_automation_database(uuid,uuid,text,text,jsonb,jsonb)'::regprocedure;
 impronta text;d text;
 ancora text:=$a$  ELSIF p_operation='select' AND p_table='whatsapp_messages'$a$;
 ramo text:=$b$  ELSIF fast_filter->>'field' IN('id','contact_id','opportunity_id','calendar_id','flow_id','field_id') AND fast_filter->>'op'='in' AND coalesce((fast_filter->>'not')::boolean,false)=false AND jsonb_typeof(fast_filter->'value')='array' THEN
   fast_where:=fast_where||format(' AND r.%I IN(SELECT (jsonb_populate_record(NULL::public.%I,jsonb_build_object(%L,x.value))).%I FROM jsonb_array_elements(%L::jsonb) x)',fast_filter->>'field',p_table,fast_filter->>'field',fast_filter->>'field',(fast_filter->'value')::text);
$b$;
BEGIN
 SELECT md5(prosrc) INTO impronta FROM pg_catalog.pg_proc WHERE oid=f;
 IF impronta='0166af06f834ce5b0d56dc5f4f87566e' THEN RETURN;END IF;
 IF impronta<>'7e92cef14c4b0af0688c0cd4ff60ebb3' THEN RAISE EXCEPTION 'Function contract changed: %',f;END IF;
 d:=pg_get_functiondef(f);
 IF (length(d)-length(replace(d,ancora,'')))/length(ancora)<>1 THEN RAISE EXCEPTION 'Punto di inserimento non univoco';END IF;
 EXECUTE replace(d,ancora,ramo||ancora);
 IF (SELECT md5(prosrc) FROM pg_catalog.pg_proc WHERE oid=f)<>'0166af06f834ce5b0d56dc5f4f87566e' THEN RAISE EXCEPTION 'Corpo inatteso dopo la sostituzione';END IF;
 IF has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('authenticated',f,'EXECUTE') OR NOT has_function_privilege('service_role',f,'EXECUTE') THEN RAISE EXCEPTION 'Permessi inattesi';END IF;
END $m$;
