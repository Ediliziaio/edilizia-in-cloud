BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
-- Solo il servizio di backup può usare il catalogo completo. I percorsi
-- interattivi mantengono esattamente i controlli commerciali esistenti.
DO $patch$
DECLARE item record; ingresso regprocedure; originale record; raw record;
  suffisso text; branch text; corpo text; risultato text; argomenti text;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('admin_tabelle_con_dati','uuid','backup_tabelle_server','d3c6e305bbe306af9db94e68dbff20db','4626dc5b0dde23c5e9f8491b71397960',true),
  ('admin_esporta_blocco','uuid,text,text,integer','backup_blocco_server','00688f3e11906d64b38fb058155cc142','01b277d915805f7a957be34550db01e2',false)
 ) AS v(nome,tipi,adattatore,raw_hash,wrapper_hash,insieme) LOOP
  ingresso:=to_regprocedure(format('public.%I(%s)',item.nome,item.tipi));
  SELECT * INTO STRICT originale FROM pg_proc WHERE oid=ingresso;
  SELECT (regexp_match(originale.prosrc,'public[.]commercial_guard_rpc_([0-9]+)[(]'))[1] INTO suffisso;
  SELECT * INTO STRICT raw FROM pg_proc WHERE oid=to_regprocedure(format('private.commercial_raw_rpc_%s(%s)',suffisso,item.tipi));
  IF originale.prosecdef OR NOT raw.prosecdef OR raw.proowner<>originale.proowner OR md5(raw.prosrc)<>item.raw_hash THEN
   RAISE EXCEPTION 'Implementazione backup inattesa: %',item.nome;
  END IF;
  argomenti:=CASE WHEN item.insieme THEN '$1' ELSE '$1,$2,$3,$4' END;
  branch:=format(' IF current_user=''service_role'' AND coalesce(current_setting(''role'',true),'''')=''service_role'' AND coalesce(auth.jwt()->>''role'','''')=''service_role'' THEN %s private.%I(%s);%s END IF;',
    CASE WHEN item.insieme THEN 'RETURN QUERY SELECT * FROM' ELSE 'RETURN' END,item.adattatore,argomenti,CASE WHEN item.insieme THEN 'RETURN;' ELSE '' END);
  corpo:=replace(originale.prosrc,branch,'');
  IF md5(regexp_replace(corpo,'rpc_[0-9]+','rpc_OID','g'))<>item.wrapper_hash THEN
   RAISE EXCEPTION 'Confine interattivo backup modificato: %',item.nome;
  END IF;
  risultato:=CASE WHEN item.insieme THEN 'TABLE(tabella text,righe bigint)' ELSE 'jsonb' END;
  EXECUTE format('CREATE OR REPLACE FUNCTION private.%I(%s) RETURNS %s LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='''' AS $server$ BEGIN
   IF coalesce(current_setting(''role'',true),'''')<>''service_role'' OR coalesce(auth.jwt()->>''role'','''')<>''service_role'' THEN RAISE EXCEPTION ''Operazione riservata al servizio backup'' USING ERRCODE=''42501''; END IF;
   %s private.%I(%s); END $server$',item.adattatore,item.tipi,risultato,
   CASE WHEN item.insieme THEN 'RETURN QUERY SELECT * FROM' ELSE 'RETURN' END,raw.proname,argomenti);
  EXECUTE format('ALTER FUNCTION private.%I(%s) OWNER TO %I',item.adattatore,item.tipi,pg_get_userbyid(originale.proowner));
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',item.adattatore,item.tipi);
  EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(%s) TO service_role',item.adattatore,item.tipi);
  corpo:=regexp_replace(corpo,'^([[:space:]]*BEGIN)',E'\\1'||branch,'i');
  EXECUTE replace(pg_get_functiondef(ingresso),originale.prosrc,corpo);
 END LOOP;
END $patch$;
COMMIT;
