BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
-- Percorso privato riservato al riconoscimento automatico. I wrapper delle
-- operazioni interattive e i loro controlli di visibilità restano invariati.
DO $patch$
DECLARE
  ingresso regprocedure := 'public.bolletta_registra(uuid,jsonb)'::regprocedure;
  costo record; collegamento record; originale record; suffisso text; d text;
BEGIN
  SELECT * INTO STRICT originale FROM pg_proc WHERE oid=ingresso;
  IF NOT originale.prosecdef OR has_function_privilege('authenticated',ingresso,'EXECUTE')
     OR has_function_privilege('anon',ingresso,'EXECUTE') THEN
    RAISE EXCEPTION 'Confine del riconoscimento bollette inatteso';
  END IF;
  SELECT (regexp_match(prosrc,'public[.]commercial_guard_rpc_([0-9]+)[(]'))[1]
    INTO suffisso FROM pg_proc WHERE oid='public.bolletta_applica_costo(uuid,text)'::regprocedure;
  SELECT * INTO STRICT costo FROM pg_proc
    WHERE oid=to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,text)',suffisso));
  SELECT (regexp_match(prosrc,'public[.]commercial_guard_rpc_([0-9]+)[(]'))[1]
    INTO suffisso FROM pg_proc WHERE oid='public.acquisti_collegamento_registra(uuid,text,uuid,text,text,uuid,text,text,text,jsonb,jsonb,numeric,text,numeric,integer,boolean,text)'::regprocedure;
  SELECT * INTO STRICT collegamento FROM pg_proc
    WHERE oid=to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,text,uuid,text,text,uuid,text,text,text,jsonb,jsonb,numeric,text,numeric,integer,boolean,text)',suffisso));
  IF md5(costo.prosrc)<>'6e71a92a774fdc1f7e113ca971614733'
    OR md5(collegamento.prosrc)<>'560e58019ee6e6fdf74fdd94a5871e84'
    OR NOT costo.prosecdef OR NOT collegamento.prosecdef
    OR costo.proowner<>originale.proowner OR collegamento.proowner<>originale.proowner THEN
    RAISE EXCEPTION 'Implementazione bollette diversa da quella verificata';
  END IF;
  d:=replace(pg_get_functiondef(costo.oid),'private.'||costo.proname||'(', 'private.bolletta_applica_costo_server(');
  d:=replace(d,'public.acquisti_collegamento_registra(', 'private.'||collegamento.proname||'(');
  d:=replace(d, E'BEGIN\n', E'BEGIN\n  IF coalesce(current_setting(''role'',true),'''')<>''service_role'' OR coalesce(auth.jwt()->>''role'','''')<>''service_role'' THEN RAISE EXCEPTION ''Operazione riservata al servizio bollette'' USING ERRCODE=''42501''; END IF;\n');
  EXECUTE d;
  EXECUTE format('ALTER FUNCTION private.bolletta_applica_costo_server(uuid,text) OWNER TO %I',pg_get_userbyid(originale.proowner));
  REVOKE ALL ON FUNCTION private.bolletta_applica_costo_server(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
  IF position('public.bolletta_applica_costo(v_b, ''automatico'')' IN originale.prosrc)>0 THEN
    EXECUTE replace(pg_get_functiondef(ingresso),'public.bolletta_applica_costo(v_b, ''automatico'')','private.bolletta_applica_costo_server(v_b, ''automatico'')');
  ELSIF position('private.bolletta_applica_costo_server(v_b, ''automatico'')' IN originale.prosrc)=0 THEN
    RAISE EXCEPTION 'Chiamata al costo della bolletta non riconosciuta';
  END IF;
END $patch$;
COMMIT;
