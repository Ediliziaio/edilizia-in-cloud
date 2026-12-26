-- Preserve the existing quantity dispatcher and its native source checks for
-- inherited access. Explicit field rules apply to the old public entry too.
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
DO $guard$
DECLARE reader regprocedure:='public.campo_quantita_sottofasi(uuid)'::regprocedure;
 body text;normalized text;definition text;patched text;before_acl aclitem[];
 matches integer;
 prefix constant text:=' DECLARE eic_authorized_parent jsonb;eic_authorized_quantities jsonb; BEGIN IF current_user=''authenticated'' OR coalesce(current_setting(''role'',true),'''')=''authenticated'' THEN IF auth.uid() IS NOT NULL THEN eic_authorized_parent:=public.authorization_field_phase_override($1);eic_authorized_quantities:=public.authorization_field_quantity_override($1);IF eic_authorized_quantities IS NOT NULL THEN RETURN QUERY SELECT q.subphase_id,q.quantita,q.unita FROM jsonb_to_recordset(eic_authorized_quantities) AS q(subphase_id uuid,quantita numeric,unita text);RETURN;END IF;END IF;END IF;';
BEGIN
 SELECT p.prosrc,p.proacl INTO body,before_acl FROM pg_proc p WHERE p.oid=reader AND NOT p.prosecdef
 AND p.proretset AND p.prorettype='record'::regtype AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql');
 IF body IS NULL THEN RAISE EXCEPTION 'Unexpected quantity reader execution mode';END IF;
 normalized:=private.authorization_native_dispatch_shape(body);
 IF md5(normalized)<>'bde10a68660a5d2702d54afac9712b03' THEN
  RAISE EXCEPTION 'Quantity reader source changed; review the finite adapter before applying';END IF;
 SELECT count(*) INTO matches FROM regexp_matches(body,'RETURN QUERY SELECT \* FROM ((public|private)\.commercial_(guard|rls)_rpc_[0-9]+\(\$1\));','g');
 IF matches<>3 THEN RAISE EXCEPTION 'Unexpected quantity source branches';END IF;
 -- A parent-only positive rule bounds the native result, without inventing
 -- access to children hidden by their original RLS. For NULL parent scope the
 -- exact original quantities are retained, including trusted-service calls.
 patched:=regexp_replace(body,'RETURN QUERY SELECT \* FROM ((public|private)\.commercial_(guard|rls)_rpc_[0-9]+\(\$1\));',
  'IF eic_authorized_parent IS NULL THEN RETURN QUERY SELECT * FROM \1;ELSE RETURN QUERY SELECT legacy.* FROM \1 AS legacy WHERE EXISTS(SELECT 1 FROM public.order_work_subphases AS child WHERE child.id=legacy.subphase_id AND EXISTS(SELECT 1 FROM jsonb_array_elements(eic_authorized_parent) AS parent WHERE parent->>''id''=child.phase_id::text));END IF;','g');
 patched:=regexp_replace(patched,'^[[:space:]]*BEGIN',prefix,'i');
 IF patched=body OR strpos(patched,'eic_authorized_quantities:=')=0 THEN RAISE EXCEPTION 'Quantity adapter was not inserted';END IF;
 definition:=pg_get_functiondef(reader);
 IF length(definition)-length(replace(definition,body,''))<>length(body) THEN RAISE EXCEPTION 'Ambiguous quantity reader body';END IF;
 EXECUTE replace(definition,body,patched);
 IF (SELECT p.prosecdef OR p.proacl IS DISTINCT FROM before_acl FROM pg_proc p WHERE p.oid=reader) THEN
  RAISE EXCEPTION 'Quantity reader mode or ACL changed';END IF;
END;
$guard$;
COMMIT;
