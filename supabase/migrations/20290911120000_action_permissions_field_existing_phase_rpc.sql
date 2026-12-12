-- Close the existing phase-timeline RPC without changing its inherited
-- dispatcher, ACL, invoker mode, service or anonymous branches.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Ingresso: le due forme dello smistamento (ramo ristretto o corpo ufficiale) e gli OID.
CREATE OR REPLACE FUNCTION private.authorization_native_dispatch_shape(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(
  regexp_replace(_source,'private\.commercial_raw_rpc_([0-9]+)\(','private.commercial_rls_rpc_\1(','g'),
  '(commercial_(guard|rls)_rpc_)[0-9]+','\1OID','g')
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_dispatch_shape(text) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.authorization_field_my_phases_override(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE context jsonb:=private.authorization_field_read_context(_order,'trasversale.5.2');
BEGIN
 IF context IS NULL THEN RETURN NULL;END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'nome',f.name,'dal',f.start_date,'al',f.end_date,
  'tu',coalesce((context->'assignment'->>'execution_whole_order')::boolean,false) OR context->'assignment'->'phase_ids' ? f.id::text,
  'squadra',NULL) ORDER BY f.position,f.id)
 FROM public.order_work_phases f WHERE f.order_id=_order AND f.company_id=(context->>'company_id')::uuid
 AND(coalesce((context->'assignment'->>'whole_order')::boolean,false) OR context->'assignment'->'phase_ids' ? f.id::text)),'[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_my_phases_override(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_my_phases_override(uuid) TO authenticated;

DO $guard$
DECLARE reader regprocedure:='public.campo_mie_fasi(uuid)'::regprocedure;body text;normalized text;definition text;patched text;before_acl aclitem[];
 prefix constant text:=' DECLARE eic_authorized_phases jsonb; BEGIN IF current_user=''authenticated'' OR coalesce(current_setting(''role'',true),'''')=''authenticated'' THEN IF auth.uid() IS NOT NULL THEN eic_authorized_phases:=public.authorization_field_my_phases_override($1);IF eic_authorized_phases IS NOT NULL THEN RETURN eic_authorized_phases;END IF;END IF;END IF;';
BEGIN
 SELECT p.prosrc,p.proacl INTO body,before_acl FROM pg_proc p WHERE p.oid=reader AND NOT p.prosecdef
 AND p.prorettype='jsonb'::regtype AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql');
 IF body IS NULL THEN RAISE EXCEPTION 'Unexpected phase reader execution mode';END IF;
 IF strpos(pg_get_functiondef('private.authorization_field_assignment(uuid,uuid,uuid,date)'::regprocedure),'execution_whole_order')=0 THEN
  RAISE EXCEPTION 'Operational execution context must precede the phase RPC';END IF;
 normalized:=private.authorization_native_dispatch_shape(body);
 IF md5(normalized)<>'2458df6c486bc1875d2e19493be4b9a5' THEN
  RAISE EXCEPTION 'Phase reader source changed; review the finite adapter before applying';END IF;
 patched:=regexp_replace(body,'^[[:space:]]*BEGIN',prefix,'i');
 IF patched=body OR strpos(patched,'eic_authorized_phases:=')=0 THEN RAISE EXCEPTION 'Phase reader adapter was not inserted';END IF;
 definition:=pg_get_functiondef(reader);
 IF length(definition)-length(replace(definition,body,''))<>length(body) THEN RAISE EXCEPTION 'Ambiguous phase reader body';END IF;
 EXECUTE replace(definition,body,patched);
 IF (SELECT p.prosecdef OR p.proacl IS DISTINCT FROM before_acl FROM pg_proc p WHERE p.oid=reader) THEN
  RAISE EXCEPTION 'Phase reader mode or ACL changed';END IF;
END;
$guard$;
COMMIT;
