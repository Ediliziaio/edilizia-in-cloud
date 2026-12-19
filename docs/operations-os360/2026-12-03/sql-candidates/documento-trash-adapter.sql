-- CANDIDATO LOCALE OS360 B02. Fuori da supabase/migrations intenzionalmente.
-- Non pronto per produzione: richiede replay storico completo e revisione delle
-- policy native installate. Nessuna tabella cliente viene bonificata/backfillata.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
DO $adapter$
DECLARE
 entry_id regprocedure:=to_regprocedure('public.documento_elimina_bozza(uuid)');
 pred_id regprocedure:=to_regprocedure('public.documento_fattura_mai_uscita(public.documenti_fiscali)');
 entry record; raw_doc record; inv_doc record; raw_pred record; guard_pred record; inv_pred record;
 parts text[]; suffix text; reg_count int; reg_kind text; doc_oid oid; inv_oid oid;
 original_call text:='public.documento_fattura_mai_uscita(v_doc)';
 patched_call text; expected_body text; helper_definition text;
 proxy_body text:='BEGIN RETURN private.documento_elimina_bozza_autorizzata(p_documento_id); END;';
 source_hash constant text:='9ed3378d3f2c6092f76d850f6b5c6743';
 helper_body text:=$body$
DECLARE documento public.documenti_fiscali%rowtype;
BEGIN
 IF coalesce(current_setting('role',true),'')<>'authenticated' OR auth.uid() IS NULL
    OR public.utente_bloccato() IS TRUE OR public.utente_e_cliente_esterno() IS TRUE THEN
  RAISE EXCEPTION 'Documento non disponibile con i permessi correnti' USING ERRCODE='42501';
 END IF;
 SELECT * INTO documento FROM public.documenti_fiscali WHERE id=p_documento_id FOR UPDATE;
 IF NOT FOUND OR documento.company_id IS DISTINCT FROM public.get_my_company_id()
    OR public.user_can_access_company(documento.company_id) IS NOT TRUE
    OR public.utente_sola_lettura(documento.company_id) IS TRUE
    OR public.puo_gestire_documento_fiscale(documento.company_id,documento.tipo) IS NOT TRUE
    OR public.commercial_row_access(documento.company_id,to_jsonb(documento),'delete') IS NOT TRUE
    OR public.commercial_row_access(documento.company_id,to_jsonb(documento),'view_values') IS NOT TRUE
    OR public.commercial_ancestor_access(documento.company_id,to_jsonb(documento),'delete') IS NOT TRUE
    OR public.commercial_ancestor_access(documento.company_id,to_jsonb(documento),'view_values') IS NOT TRUE THEN
  RAISE EXCEPTION 'Documento non disponibile con i permessi correnti' USING ERRCODE='42501';
 END IF;
 RETURN __NATIVE_DOCUMENTO__(p_documento_id);
END;
$body$;
BEGIN
 IF entry_id IS NULL OR pred_id IS NULL THEN RAISE EXCEPTION 'Ingresso fiscale mancante' USING ERRCODE='55000';END IF;
 SELECT * INTO STRICT entry FROM pg_proc WHERE oid=entry_id;
 -- Il replay precedente al factory non ha questa regressione. Non trasformarlo.
 IF entry.prosecdef THEN
  IF md5(entry.prosrc)<>source_hash THEN RAISE EXCEPTION 'Cestino fiscale diretto non riconosciuto' USING ERRCODE='55000';END IF;
  RETURN;
 END IF;
 IF to_regclass('private.commercial_rpc_versions') IS NULL THEN RAISE EXCEPTION 'Registro RPC mancante' USING ERRCODE='55000';END IF;
 SELECT count(*),min(implementation) INTO reg_count,reg_kind FROM private.commercial_rpc_versions
 WHERE signature IN ('documento_elimina_bozza(uuid)','public.documento_elimina_bozza(uuid)');
 IF reg_count<>1 OR reg_kind<>'conditional_invoker' THEN RAISE EXCEPTION 'Registro cestino fiscale inatteso' USING ERRCODE='55000';END IF;
 -- Helper canonico verifica owner/firma/ACL e deleghe per l'ingresso UUID.
 SELECT funzione::oid INTO STRICT doc_oid FROM private.fattura_rpc_implementazioni(entry_id) WHERE NOT ristretta;
 SELECT funzione::oid INTO STRICT inv_oid FROM private.fattura_rpc_implementazioni(entry_id) WHERE ristretta;
 SELECT p.*,format('%I.%I',n.nspname,p.proname) fullname INTO STRICT raw_doc
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid=doc_oid;
 SELECT * INTO STRICT inv_doc FROM pg_proc WHERE oid=inv_oid;
 -- Il tipo composito nel registro storico è senza schema: non usare il resolver
 -- generico con search_path vuoto per questa sola firma.
 SELECT array_agg(DISTINCT m[1]) INTO parts FROM regexp_matches((SELECT prosrc FROM pg_proc WHERE oid=pred_id),'public[.]commercial_guard_rpc_([0-9]+)[(]','g')m;
 IF cardinality(parts) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Predicato fiscale ambiguo' USING ERRCODE='55000';END IF;
 suffix:=parts[1];
 SELECT p.*,format('%I.%I',n.nspname,p.proname) fullname INTO STRICT raw_pred
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE p.oid=to_regprocedure(format('private.commercial_raw_rpc_%s(public.documenti_fiscali)',suffix));
 SELECT * INTO STRICT guard_pred FROM pg_proc WHERE oid=to_regprocedure(format('public.commercial_guard_rpc_%s(public.documenti_fiscali)',suffix));
 SELECT * INTO STRICT inv_pred FROM pg_proc WHERE oid=to_regprocedure(format('private.commercial_rls_rpc_%s(public.documenti_fiscali)',suffix));
 IF NOT raw_pred.prosecdef OR inv_pred.prosecdef OR NOT guard_pred.prosecdef
    OR raw_pred.proowner<>entry.proowner OR inv_pred.proowner<>entry.proowner OR guard_pred.proowner<>entry.proowner
    OR inv_pred.prosrc<>raw_pred.prosrc OR md5(raw_pred.prosrc)<>'e7d5793224f32c4f1ca6a923f89a531a'
    OR position('private.commercial_rpc_assert_legacy(' IN guard_pred.prosrc)=0
    OR position(format('private.commercial_raw_rpc_%s(',suffix) IN guard_pred.prosrc)=0
    OR EXISTS(SELECT FROM aclexplode(coalesce(raw_pred.proacl,acldefault('f',raw_pred.proowner)))a WHERE privilege_type='EXECUTE' AND grantee<>raw_pred.proowner)
 THEN RAISE EXCEPTION 'Confine del predicato fiscale inatteso' USING ERRCODE='55000';END IF;
 patched_call:=raw_pred.fullname||'(v_doc)';
 expected_body:=replace(raw_doc.prosrc,patched_call,original_call);
 IF md5(expected_body)<>source_hash OR (md5(raw_doc.prosrc)<>source_hash AND position(patched_call IN raw_doc.prosrc)=0)
    OR (md5(inv_doc.prosrc)<>source_hash AND inv_doc.prosrc<>proxy_body)
 THEN RAISE EXCEPTION 'Corpo cestino fiscale non riconosciuto' USING ERRCODE='55000';END IF;
 -- Il ramo nativo rimane privato e applica tutti i vincoli fiscali originali;
 -- il solo predicato interno legge le prove private sotto l'owner già previsto.
 IF md5(raw_doc.prosrc)=source_hash THEN
  EXECUTE replace(pg_get_functiondef(raw_doc.oid),original_call,patched_call);
 END IF;
 helper_body:=replace(helper_body,'__NATIVE_DOCUMENTO__',raw_doc.fullname);
 helper_definition:=format('CREATE OR REPLACE FUNCTION private.documento_elimina_bozza_autorizzata(p_documento_id uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='''' AS %L',helper_body);
 IF to_regprocedure('private.documento_elimina_bozza_autorizzata(uuid)') IS NOT NULL AND
   EXISTS(SELECT FROM pg_proc WHERE oid=to_regprocedure('private.documento_elimina_bozza_autorizzata(uuid)') AND (prosrc<>helper_body OR proowner<>entry.proowner)) THEN
  RAISE EXCEPTION 'Adapter fiscale esistente non riconosciuto' USING ERRCODE='55000';
 END IF;
 EXECUTE helper_definition;
 EXECUTE format('ALTER FUNCTION private.documento_elimina_bozza_autorizzata(uuid) OWNER TO %I',pg_get_userbyid(entry.proowner));
 REVOKE ALL ON FUNCTION private.documento_elimina_bozza_autorizzata(uuid) FROM PUBLIC,anon,service_role;
 GRANT EXECUTE ON FUNCTION private.documento_elimina_bozza_autorizzata(uuid) TO authenticated;
 -- L'ingresso pubblico e la sua delega restano INVOKER. Nessun grant tabelle.
 EXECUTE replace(pg_get_functiondef(inv_doc.oid),inv_doc.prosrc,proxy_body);
 IF EXISTS(SELECT FROM pg_proc WHERE oid=entry_id AND (prosecdef OR proacl IS DISTINCT FROM entry.proacl OR proowner<>entry.proowner OR proconfig IS DISTINCT FROM entry.proconfig)) THEN
  RAISE EXCEPTION 'Contratto ingresso fiscale alterato' USING ERRCODE='55000';
 END IF;
END $adapter$;
COMMIT;
