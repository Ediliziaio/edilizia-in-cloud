-- Add the same resource fence to existing RPC entrypoints. Their native
-- permission checks, invoker/owner dispatch, business code and ACLs stay intact.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $entries$
DECLARE spec record;entry_oid oid;native_oid oid;body text;definition text;patched text;call_sql text;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.change_order_status(uuid,uuid,uuid)',ARRAY['0edd339bed6133859935e25fd1ef58c9','cfdd7e1b67bfb815108a01a743c0ccba'],
   'public.authorization_orders_legacy_fence(NULL,p_order_id,''status'',jsonb_build_object(''current_status_id'',p_new_status_id))'),
  ('public.commessa_salva(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)',ARRAY['3a21f3a707bc958cbe95d436a543de83',
   -- main 20290901280000: sede_id fra i campi salvabili (09/12/2026).
   '08b4bd4b70a37d6cb5411fdbff175824'],
   'public.authorization_orders_legacy_fence(NULL,p_commessa,''save'',p_campi,p_rate IS NOT NULL OR p_bonus IS NOT NULL OR p_voci IS NOT NULL OR p_venditore IS NOT NULL)'),
  ('public.create_order_atomic(jsonb,jsonb,jsonb,uuid,jsonb)',ARRAY['262b896f418788420a6f0ec2febf6c46'],
   'public.authorization_orders_legacy_fence((p_order_data->>''company_id'')::uuid,NULL,''create'')'),
  ('public.crea_commessa_preventivo_atomic(uuid,jsonb,jsonb,jsonb,jsonb,integer)',ARRAY['a462163d3e751323e6ebabcd7718a3d6','cc125fbd3d88f099d236f84cc6001817'],
   'public.authorization_orders_legacy_fence((p_order_data->>''company_id'')::uuid,NULL,''create'')'),
  ('public.set_order_trashed(uuid,uuid,boolean,boolean)',ARRAY['3d1f3d4efc2a9b80f1784b5cecc4335d'],
   'public.authorization_orders_legacy_fence(p_company_id,p_order_id,''trash'')')
 ) x(signature,native_md5,fence) LOOP
  entry_oid:=to_regprocedure(spec.signature);
  IF entry_oid IS NULL THEN RAISE EXCEPTION 'Ingresso commessa non trovato: %',spec.signature;END IF;
  IF (SELECT prosecdef OR prokind<>'f' FROM pg_proc WHERE oid=entry_oid) THEN
   RAISE EXCEPTION 'Privilegi del dispatcher commessa cambiati: %',spec.signature;END IF;
  SELECT oid INTO native_oid FROM pg_proc WHERE pronamespace='private'::regnamespace
   AND proname='commercial_raw_rpc_'||entry_oid::text;
  -- The two reviewed historical variants differ only in comments/formatting.
  -- Preserve the installed native body exactly; any other hash still aborts.
  IF native_oid IS NULL OR (SELECT NOT prosecdef OR prokind<>'f' OR NOT(md5(prosrc)=ANY(spec.native_md5)) FROM pg_proc WHERE oid=native_oid) THEN
   RAISE EXCEPTION 'Sorgente nativa commessa cambiata: %',spec.signature;END IF;
  SELECT prosrc,pg_get_functiondef(oid) INTO body,definition FROM pg_proc WHERE oid=entry_oid;
  -- In produzione (letto il 26/12/2026) lo smistamento di create_order_atomic cerca da sé il proprio oid e chiama le
  -- stesse due funzioni con EXECUTE. Prima si riporta alla forma diretta dei file: stesse condizioni, stesse chiamate.
  IF md5(body)='a65fc9b4340074757cf3440538b0b3d3' THEN
   IF to_regprocedure('public.commercial_guard_rpc_'||entry_oid::text||'(jsonb,jsonb,jsonb,uuid,jsonb)') IS NULL
    OR to_regprocedure('private.commercial_rls_rpc_'||entry_oid::text||'(jsonb,jsonb,jsonb,uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Dispatcher commessa incompleto: %',spec.signature;END IF;
   patched:=replace($direct$
BEGIN
  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN
    RETURN public.commercial_guard_rpc_@OID@($1,$2,$3,$4,$5);
  END IF;
  IF private.commercial_rpc_restricted(
       nullif($1->>'company_id','')::uuid,
       ARRAY[]::uuid[]||ARRAY[$4]::uuid[]
     ) THEN
    IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';
    END IF;
    RETURN private.commercial_rls_rpc_@OID@($1,$2,$3,$4,$5);
  ELSE
    RETURN public.commercial_guard_rpc_@OID@($1,$2,$3,$4,$5);
  END IF;
END
$direct$,'@OID@',entry_oid::text);
   EXECUTE replace(definition,body,patched);
   SELECT prosrc,pg_get_functiondef(oid) INTO body,definition FROM pg_proc WHERE oid=entry_oid;
  END IF;
  call_sql:='PERFORM '||spec.fence||';';
  IF position(call_sql in body)>0 THEN CONTINUE;END IF;
  IF position('commercial_rpc_restricted(' in body)=0
   OR position('public.commercial_guard_rpc_'||entry_oid::text||'(' in body)=0
   -- 20290823151000 può mandare i ristretti al corpo ufficiale: lo smistamento ha una delle due forme.
   OR position('private.commercial_rls_rpc_'||entry_oid::text||'(' in body)=0 AND position('private.commercial_raw_rpc_'||entry_oid::text||'(' in body)=0
   OR body !~* '^[[:space:]]*BEGIN[[:space:]]' THEN
   RAISE EXCEPTION 'Dispatcher commessa cambiato: %',spec.signature;END IF;
  patched:=regexp_replace(body,'^[[:space:]]*BEGIN[[:space:]]','BEGIN '||call_sql||' ','i');
  IF patched=body THEN RAISE EXCEPTION 'Guardia commessa non inserita: %',spec.signature;END IF;
  EXECUTE replace(definition,body,patched);
 END LOOP;
END $entries$;
COMMIT;
