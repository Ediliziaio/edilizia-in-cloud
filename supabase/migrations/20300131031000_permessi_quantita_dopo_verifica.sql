-- La verifica dei saldi di dicembre sostituisce il dispatcher. Conserviamo
-- integralmente il nuovo calcolo anche per le scritture con ambito ristretto.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $reconcile$
DECLARE
 entry pg_proc%ROWTYPE;
 native pg_proc%ROWTYPE;
 definition text;
 patched text;
 marker constant text:=E'begin\n  if p_origine not in';
 route constant text:=$route$begin
  if coalesce(current_setting('role',true),'')='authenticated'
     and private.commercial_rpc_restricted(NULL::uuid,ARRAY[p_order,p_documento]::uuid[]) then
    return private.authorization_native_quantity_write(p_order,p_data,p_origine,p_documento,p_righe);
  end if;
  if p_origine not in$route$;
BEGIN
 SELECT * INTO STRICT entry FROM pg_proc WHERE oid='public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb)'::regprocedure;
 SELECT * INTO STRICT native FROM pg_proc WHERE oid='private.authorization_native_quantity_body(uuid,date,text,uuid,jsonb)'::regprocedure;
 IF NOT entry.prosecdef OR NOT native.prosecdef OR entry.proconfig IS DISTINCT FROM ARRAY['search_path=""']
    OR entry.proargnames IS DISTINCT FROM native.proargnames
    OR md5(entry.prosrc)<>'942b3a7cea470a132280e09a519ae860'
    OR md5(regexp_replace(native.prosrc,'^ {4}-- ── Riga di (fase|sottofase):[^\n]*\n','','gn'))<>'04aca11e1feb6c2dc743ec218d555d23'
    OR has_function_privilege('anon',entry.oid,'EXECUTE')
    OR NOT has_function_privilege('authenticated',entry.oid,'EXECUTE')
    OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r
              WHERE has_function_privilege(r::name,native.oid,'EXECUTE'))
    OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='private.authorization_native_quantity_write(uuid,date,text,uuid,jsonb)'::regprocedure
      AND prosecdef AND proconfig=ARRAY['search_path=""'] AND position('private.authorization_native_quantity_body(' in prosrc)>0)
 THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_DECEMBER_DRIFT'; END IF;
 definition:=pg_get_functiondef(native.oid);
 IF length(definition)-length(replace(definition,native.prosrc,''))<>length(native.prosrc) THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_DECEMBER_BODY'; END IF;
 EXECUTE replace(definition,native.prosrc,entry.prosrc);
 definition:=pg_get_functiondef(entry.oid);
 patched:=replace(entry.prosrc,marker,route);
 IF patched=entry.prosrc OR length(definition)-length(replace(definition,entry.prosrc,''))<>length(entry.prosrc) THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_DECEMBER_ENTRY'; END IF;
 EXECUTE replace(definition,entry.prosrc,patched);
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=entry.oid AND prosrc=patched AND prosecdef
   AND proowner=entry.proowner AND proacl IS NOT DISTINCT FROM entry.proacl AND proconfig=entry.proconfig)
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=native.oid AND prosrc=entry.prosrc AND prosecdef
   AND proowner=native.proowner AND proacl IS NOT DISTINCT FROM native.proacl AND proconfig IS NOT DISTINCT FROM native.proconfig)
 THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_DECEMBER_POST'; END IF;
END;
$reconcile$;
COMMIT;
