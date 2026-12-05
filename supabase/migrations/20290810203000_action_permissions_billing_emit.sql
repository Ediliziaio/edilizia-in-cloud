-- Finite emission retains native fiscal bodies and source RLS. Only the
-- server-only allocator sees the full numbering series, never invoice DTOs.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE ROLE eic_billing_emit_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT authenticated TO eic_billing_emit_executor;
GRANT USAGE ON SCHEMA public,private TO eic_billing_emit_executor;
CREATE FUNCTION private.authorization_billing_emit_manage(c uuid,t text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF t='ddt' THEN RETURN public.puo_gestire_documento_fiscale(c,t);END IF;
 RETURN private.authorization_billing_allowed(private.authorization_build_snapshot(auth.uid(),c),c,'can_view_billing.4',public.puo_gestire_documento_fiscale(c,t));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_emit_manage(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_manage(uuid,text) TO eic_billing_emit_executor;
-- Copy the exact existing owner-only series allocator. No ACL on that original
-- function or its counter helper changes; callers cannot execute this clone.
DO $allocator$
DECLARE target regprocedure:='public.documento_numero_nella_serie(uuid,text,integer,integer,uuid)'::regprocedure;body text;definition text;owner oid;acl aclitem[];
BEGIN
 SELECT prosrc,proowner,proacl INTO body,owner,acl FROM pg_proc WHERE oid=target AND prosecdef;
 IF md5(body) NOT IN('2abd5ee3268b6241e647751ad3cabf73','79520ef8b0d69ec4b327650858dd1d74') OR has_function_privilege('authenticated',target,'EXECUTE') THEN
  RAISE EXCEPTION 'Fiscal allocator drift: %',md5(body) USING ERRCODE='55000';END IF;
 definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_billing_number_native');EXECUTE definition;
 EXECUTE format('ALTER FUNCTION private.authorization_billing_number_native(uuid,text,integer,integer,uuid) OWNER TO %I',pg_get_userbyid(owner));
 REVOKE ALL ON FUNCTION private.authorization_billing_number_native(uuid,text,integer,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
 GRANT EXECUTE ON FUNCTION private.authorization_billing_number_native(uuid,text,integer,integer,uuid) TO eic_billing_emit_executor,eic_billing_edit_executor;
 IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'Fiscal allocator original privileges changed' USING ERRCODE='55000';END IF;
END $allocator$;
GRANT EXECUTE ON FUNCTION private.authorization_ledger_credit_native(uuid),private.authorization_ledger_credit_sources_native(uuid,uuid) TO eic_billing_emit_executor;
CREATE FUNCTION private.authorization_billing_emit_credit(c uuid,d uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 PERFORM private.authorization_ledger_credit_sources_native(c,d);
 RETURN private.authorization_ledger_credit_native(d);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_emit_credit(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_credit(uuid,uuid) TO eic_billing_emit_executor;
DO $natives$
DECLARE spec record;target regprocedure;body text;definition text;acl aclitem[];owner oid;mode boolean;copy_definition text;copied boolean;
 old text:='if not public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) then';
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('public.documento_emetti(uuid)',ARRAY['29d728009ec2f9c94a215e3831156737','27ecca577ec8543cbc102e160ac52823'],'authorization_billing_emit_native','can_view_billing.4'),
  ('public.documento_assegna_numero(uuid,integer)',ARRAY['744f5c6f7fa6c972e8a2cb2f7bfbd379','b497ab5cb73beb3d4514123f35a5cfe6'],'authorization_billing_assign_native','can_view_billing.3')
 ) x(signature,fingerprints,new_name,action) LOOP
  copied:=false;
  FOR target IN SELECT funzione FROM private.fattura_rpc_implementazioni(spec.signature::regprocedure) LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   IF md5(body)<>ALL(spec.fingerprints) OR body IS NULL OR strpos(body,old)=0 THEN
    RAISE EXCEPTION 'Fiscal emission native drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
   definition:=replace(pg_get_functiondef(target),old,
    'if (v_doc.tipo<>''ddt'' AND NOT public.authorization_billing_write_check(v_doc.company_id,'||quote_literal(spec.action)||')) OR not public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) then');
   EXECUTE definition;
   IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN
    RAISE EXCEPTION 'Fiscal emission native privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode THEN
    definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
    definition:=replace(definition,'public.documento_numero_nella_serie(','private.authorization_billing_number_native(');
    IF spec.action='can_view_billing.4' THEN
     definition:=replace(definition,'public.puo_gestire_documento_fiscale(','private.authorization_billing_emit_manage(');
     definition:=replace(definition,'public.documento_stornato_totale(v_fattura.id)','private.authorization_billing_emit_credit(v_doc.company_id,v_fattura.id)');
     EXECUTE definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_emit_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_native(uuid) TO eic_billing_emit_executor;
    ELSE
     copy_definition:=replace(definition,'authorization_billing_assign_native(','authorization_billing_emit_assign_native(');
     copy_definition:=replace(copy_definition,'can_view_billing.3','can_view_billing.4');
     copy_definition:=replace(copy_definition,'public.puo_gestire_documento_fiscale(','private.authorization_billing_emit_manage(');EXECUTE copy_definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_emit_assign_native(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_assign_native(uuid,integer) TO eic_billing_emit_executor;
     definition:=replace(definition,'public.puo_gestire_documento_fiscale(','private.authorization_billing_edit_manage(');EXECUTE definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_assign_native(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_assign_native(uuid,integer) TO eic_billing_edit_executor;
    END IF;
    copied:=true;
   END IF;
  END LOOP;
  IF NOT copied THEN RAISE EXCEPTION 'Fiscal emission invoker missing' USING ERRCODE='55000';END IF;
 END LOOP;
END $natives$;
-- This helper returns no private invoice fields. Its predicates are the two
-- native chronology checks, applied to the complete series before emission.
CREATE FUNCTION private.authorization_billing_series_check(d uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;ana public.anagrafica_azienda%rowtype;series text[];
 fiscal constant text[]:=ARRAY['fattura','fattura_pa','nota_credito','nota_debito','autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'];
BEGIN
 SELECT * INTO doc FROM public.documenti_fiscali WHERE id=d AND deleted_at IS NULL;
 IF NOT FOUND OR doc.tipo<>ALL(fiscal) THEN RETURN;END IF;
 SELECT * INTO ana FROM public.anagrafica_azienda WHERE company_id=doc.company_id;
 series:=CASE WHEN coalesce(ana.nc_serie_condivisa,false) THEN fiscal WHEN doc.tipo='nota_credito' THEN ARRAY['nota_credito'] ELSE array_remove(fiscal,'nota_credito') END;
 IF EXISTS(SELECT 1 FROM public.documenti_fiscali other WHERE other.company_id=doc.company_id AND other.tipo=ANY(series) AND other.anno=doc.anno AND other.id<>doc.id AND other.deleted_at IS NULL AND other.stato NOT IN('bozza','annullata')
  AND((other.numero_progressivo<doc.numero_progressivo AND other.data_emissione>doc.data_emissione) OR(other.numero_progressivo>doc.numero_progressivo AND other.data_emissione<doc.data_emissione))) THEN
  RAISE EXCEPTION 'La data non rispetta la cronologia della serie fiscale.' USING ERRCODE='22023';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_series_check(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_series_check(uuid) TO eic_billing_emit_executor;
CREATE FUNCTION private.authorization_billing_emit_related(c uuid,d uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT coalesce(array_agg(id ORDER BY id),'{}'::uuid[]) FROM public.documenti_fiscali WHERE company_id=c AND tipo='ddt' AND ddt_fattura_id=d;
$fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_emit_related(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_related(uuid,uuid) TO eic_billing_emit_executor;
DO $dated$
DECLARE target regprocedure;body text;definition text;acl aclitem[];owner oid;
 old text:='or public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) is not true then';
BEGIN
 FOREACH target IN ARRAY ARRAY['public.documento_emetti_in_data(uuid,date)'::regprocedure,'public.documento_emetti_oggi(uuid)'::regprocedure] LOOP
  SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
  IF md5(body) NOT IN('fab755b9a165787bba79fe73d0b28583','3157313ed12aa436b3e2346ababbf432') OR strpos(body,old)=0 THEN
   RAISE EXCEPTION 'Dated fiscal emission drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
  definition:=replace(pg_get_functiondef(target),old,
   'or(v_doc.tipo<>''ddt'' AND NOT public.authorization_billing_write_check(v_doc.company_id,''can_view_billing.4'')) '||old);EXECUTE definition;
  IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner THEN RAISE EXCEPTION 'Dated fiscal emission privileges changed' USING ERRCODE='55000';END IF;
  IF target='public.documento_emetti_in_data(uuid,date)'::regprocedure THEN
   definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_billing_emit_dated_native');
   definition:=replace(definition,'public.puo_gestire_documento_fiscale(','private.authorization_billing_emit_manage(');
   definition:=replace(definition,'return public.documento_emetti(p_documento_id);',
    'PERFORM private.authorization_billing_emit_assign_native(p_documento_id,NULL); PERFORM private.authorization_billing_series_check(p_documento_id); return private.authorization_billing_emit_native(p_documento_id);');EXECUTE definition;
   REVOKE ALL ON FUNCTION private.authorization_billing_emit_dated_native(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
   GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_dated_native(uuid,date) TO eic_billing_emit_executor;
  END IF;
 END LOOP;
END $dated$;
CREATE POLICY authorization_billing_positive_emit ON public.documenti_fiscali FOR UPDATE TO eic_billing_emit_executor
 USING(tipo<>'ddt' AND company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.4'->>'granted')::boolean,false) AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'))
 WITH CHECK(tipo<>'ddt' AND company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.4'->>'granted')::boolean,false) AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'));
CREATE POLICY authorization_billing_emit_counter_lock ON public.anagrafica_azienda FOR UPDATE TO eic_billing_emit_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.4'->>'allowed')::boolean,false))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.4'->>'allowed')::boolean,false));
CREATE FUNCTION public.authorization_billing_emit(c uuid,d uuid,emission_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;related uuid;ids uuid[];
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Fiscal emission denied' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.4');
 SELECT * INTO doc FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND deleted_at IS NULL AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND OR doc.tipo='ddt' THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 ids:=private.authorization_billing_emit_related(c,d);
 IF cardinality(ids)>0 AND NOT public.puo_gestire_documento_fiscale(c,'ddt') THEN RAISE EXCEPTION 'DDT source management required' USING ERRCODE='42501';END IF;
 FOREACH related IN ARRAY ids LOOP
  PERFORM 1 FROM public.documenti_fiscali row WHERE id=related AND company_id=c AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DDT source unavailable' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN private.authorization_billing_emit_dated_native(d,emission_date);
END $fn$;
CREATE FUNCTION public.authorization_billing_assign_number(c uuid,d uuid,progressive integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE result jsonb;version bigint;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Fiscal editing denied' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');
 PERFORM 1 FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND tipo<>'ddt' AND deleted_at IS NULL AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 result:=private.authorization_billing_assign_native(d,progressive);
 SELECT row.version INTO version FROM public.documenti_fiscali row WHERE id=d AND company_id=c;
 RETURN result||jsonb_build_object('version',version);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_emit_executor,eic_billing_edit_executor;
ALTER FUNCTION public.authorization_billing_emit(uuid,uuid,date) OWNER TO eic_billing_emit_executor;
ALTER FUNCTION public.authorization_billing_assign_number(uuid,uuid,integer) OWNER TO eic_billing_edit_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_emit_executor,eic_billing_edit_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_emit(uuid,uuid,date),public.authorization_billing_assign_number(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_emit(uuid,uuid,date),public.authorization_billing_assign_number(uuid,uuid,integer) TO authenticated;
COMMIT;
