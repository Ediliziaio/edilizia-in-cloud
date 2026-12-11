BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
-- Solo il rapporto automatico usa il percorso servizio già previsto. I percorsi
-- interattivi mantengono esattamente i controlli commerciali esistenti.
-- Il replay storico include anche la colonna channel nella proiezione CRM,
-- non usata dal rapporto. Entrambi i corpi sono verificati, non riscritti.
DO $patch$
DECLARE item record; ingresso regprocedure; originale record; raw record;
  suffisso text; branch text; corpo text; risultato text; argomenti text;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('mkt_rapporto_mattino','date','mkt_rapporto_mattino_server','b5a3140e72620b3fa67dc0caa54738ce','2ff58724f6ff3267a1f8f59876ffef76',false)
 ) AS v(nome,tipi,adattatore,raw_hash,wrapper_hash,insieme) LOOP
  ingresso:=to_regprocedure(format('public.%I(%s)',item.nome,item.tipi));
  SELECT * INTO STRICT originale FROM pg_proc WHERE oid=ingresso;
  SELECT (regexp_match(originale.prosrc,'public[.]commercial_guard_rpc_([0-9]+)[(]'))[1] INTO suffisso;
  SELECT * INTO STRICT raw FROM pg_proc WHERE oid=to_regprocedure(format('private.commercial_raw_rpc_%s(%s)',suffisso,item.tipi));
  IF originale.prosecdef OR NOT raw.prosecdef OR raw.proowner<>originale.proowner OR md5(raw.prosrc) NOT IN(item.raw_hash,'ae9ee06f1058ec7c53ddb79e2ac364de') THEN
   RAISE EXCEPTION 'Implementazione rapporto automatico inattesa: %',item.nome;
  END IF;
  argomenti:='$1';
  branch:=format(' IF current_user=''service_role'' AND coalesce(current_setting(''role'',true),'''')=''service_role'' AND coalesce(auth.jwt()->>''role'','''')=''service_role'' THEN %s private.%I(%s);%s END IF;',
    CASE WHEN item.insieme THEN 'RETURN QUERY SELECT * FROM' ELSE 'RETURN' END,item.adattatore,argomenti,CASE WHEN item.insieme THEN 'RETURN;' ELSE '' END);
  corpo:=replace(originale.prosrc,branch,'');
  IF md5(regexp_replace(corpo,'rpc_[0-9]+','rpc_OID','g'))<>item.wrapper_hash THEN
   RAISE EXCEPTION 'Confine interattivo rapporto automatico modificato: %',item.nome;
  END IF;
  risultato:=CASE WHEN item.insieme THEN 'TABLE(tabella text,righe bigint)' ELSE 'jsonb' END;
  EXECUTE format('CREATE OR REPLACE FUNCTION private.%I(%s) RETURNS %s LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='''' AS $server$ BEGIN
   IF coalesce(current_setting(''role'',true),'''')<>''service_role'' OR coalesce(auth.jwt()->>''role'','''')<>''service_role'' THEN RAISE EXCEPTION ''Operazione riservata al servizio rapporto automatico'' USING ERRCODE=''42501''; END IF;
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
