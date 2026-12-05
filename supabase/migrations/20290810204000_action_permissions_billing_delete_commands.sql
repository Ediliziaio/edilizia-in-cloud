-- Draft removal8 and issued-but-never-delivered annulment3 are separate.
-- Fiscal state, evidence and full-series counter rules retain their native SQL.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE ROLE eic_billing_delete_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT authenticated TO eic_billing_delete_executor;
GRANT USAGE ON SCHEMA public,private TO eic_billing_delete_executor;
CREATE FUNCTION private.authorization_billing_remove_manage(c uuid,t text,s text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF t='ddt' THEN RETURN public.puo_gestire_documento_fiscale(c,t);END IF;
 RETURN private.authorization_billing_allowed(private.authorization_build_snapshot(auth.uid(),c),c,
  CASE WHEN s='bozza' THEN 'can_view_billing.8' ELSE 'can_view_billing.3' END,public.puo_gestire_documento_fiscale(c,t));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_remove_manage(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_remove_manage(uuid,text,text) TO eic_billing_delete_executor,eic_billing_edit_executor;
DO $never_delivered$
DECLARE target regprocedure;body text;definition text;copied boolean:=false;
BEGIN
 FOR target IN SELECT funzione FROM private.fattura_rpc_implementazioni('public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure) LOOP
  SELECT prosrc INTO body FROM pg_proc WHERE oid=target AND prosecdef;
  IF body IS NULL THEN CONTINUE;END IF;
  -- Canonical history can retain this exact public DEFINER predicate.
  -- Its existing public ACL is preserved; only a private raw must be closed.
  IF md5(body)<>'e7d5793224f32c4f1ca6a923f89a531a'
   OR(target<>'public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure AND has_function_privilege('authenticated',target,'EXECUTE')) THEN
   RAISE EXCEPTION 'Fiscal evidence predicate drift: %',md5(body) USING ERRCODE='55000';END IF;
  definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_billing_never_delivered_native');
  EXECUTE definition;
  REVOKE ALL ON FUNCTION private.authorization_billing_never_delivered_native(public.documenti_fiscali) FROM PUBLIC,anon,authenticated,service_role;
  GRANT EXECUTE ON FUNCTION private.authorization_billing_never_delivered_native(public.documenti_fiscali) TO eic_billing_delete_executor,eic_billing_edit_executor;
  copied:=true;
 END LOOP;
 IF NOT copied THEN RAISE EXCEPTION 'Fiscal evidence owner predicate missing' USING ERRCODE='55000';END IF;
END $never_delivered$;
DO $commands$
DECLARE target regprocedure;body text;definition text;copy_definition text;acl aclitem[];owner oid;mode boolean;copied boolean;spec record;
 counter_sql text;links_sql text;start_at integer;end_at integer;
 old text:='public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo)';
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('public.documento_elimina_bozza(uuid)','9ed3378d3f2c6092f76d850f6b5c6743','authorization_billing_remove_native'),
  ('public.documento_ripristina(uuid)','22905c640ab4940b9f3712fb91d09a85','authorization_billing_restore_native')
 ) x(signature,fingerprint,new_name) LOOP
  copied:=false;
  FOR target IN SELECT funzione FROM private.fattura_rpc_implementazioni(spec.signature::regprocedure) LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   IF md5(body) IS DISTINCT FROM spec.fingerprint OR strpos(body,old)=0 THEN
    RAISE EXCEPTION 'Fiscal removal/restore native drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
   definition:=replace(pg_get_functiondef(target),old,
    '(CASE WHEN v_doc.tipo=''ddt'' THEN true ELSE public.authorization_billing_write_check(v_doc.company_id,'||
    CASE WHEN spec.new_name='authorization_billing_remove_native' THEN 'CASE WHEN v_doc.stato=''bozza'' THEN ''can_view_billing.8'' ELSE ''can_view_billing.3'' END' ELSE '''can_view_billing.3''' END||
    ') END AND '||old||')');
   EXECUTE definition;
   IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN
    RAISE EXCEPTION 'Fiscal removal/restore original privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode OR target=spec.signature::regprocedure THEN
    definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
    -- A direct historical definer is copied into the same restricted invoker
    -- used by the wrapped path; original owner/mode/ACL remain unchanged.
    IF mode THEN definition:=regexp_replace(definition,'\mSECURITY[[:space:]]+DEFINER\M','SECURITY INVOKER','i');END IF;
    IF spec.new_name='authorization_billing_remove_native' THEN
     -- Copy only the exact numeric counter block and evidence-existence test.
     -- They see the complete source graph without returning any invoice DTO.
     start_at:=strpos(body,'    select * into v_ana from public.anagrafica_azienda');
     end_at:=strpos(body,E'  else\n    update public.documenti_fiscali');
     IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Fiscal native counter block missing' USING ERRCODE='55000';END IF;
     counter_sql:=substr(body,start_at,end_at-start_at);
     EXECUTE 'CREATE FUNCTION private.authorization_billing_release_number_native(v_doc public.documenti_fiscali) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='''' AS $counter$ DECLARE '
      ||'c_serie_ft constant text[]:=array[''fattura'',''fattura_pa'',''nota_debito'',''autofattura'',''fattura_riepilogativa'',''reverse_charge_interno'',''integrazione_servizi_estero'',''integrazione_beni_ue'',''integrazione_beni_extra_ue'']; '
      ||'v_ana public.anagrafica_azienda%rowtype;v_serie text[];v_massimo integer;v_liberato boolean:=false; BEGIN '
      ||counter_sql||' RETURN v_liberato;END $counter$';
     REVOKE ALL ON FUNCTION private.authorization_billing_release_number_native(public.documenti_fiscali) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_release_number_native(public.documenti_fiscali) TO eic_billing_delete_executor,eic_billing_edit_executor;
     definition:=replace(definition,counter_sql,'    v_liberato:=private.authorization_billing_release_number_native(v_doc);'||E'\n');
     start_at:=strpos(body,'    if exists (select 1 from public.movimenti_cassa_native');
     end_at:=strpos(body,E' then\n      raise exception');
     IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Fiscal native financial evidence block missing' USING ERRCODE='55000';END IF;
     links_sql:=substr(body,start_at+7,end_at-start_at-7);
     EXECUTE 'CREATE FUNCTION private.authorization_billing_annul_links_native(_document uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='''' AS $links$ SELECT '
      ||replace(links_sql,'v_doc.id','_document')||' $links$';
     REVOKE ALL ON FUNCTION private.authorization_billing_annul_links_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_annul_links_native(uuid) TO eic_billing_delete_executor,eic_billing_edit_executor;
     definition:=replace(definition,substr(body,start_at,end_at-start_at),'    if private.authorization_billing_annul_links_native(v_doc.id)');
     definition:=replace(definition,'public.documento_fattura_mai_uscita(v_doc)','private.authorization_billing_never_delivered_native(v_doc)');
     definition:=replace(definition,old,'private.authorization_billing_remove_manage(v_doc.company_id,v_doc.tipo,v_doc.stato)');
     EXECUTE definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_remove_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_remove_native(uuid) TO eic_billing_delete_executor,eic_billing_edit_executor;
    ELSE
     definition:=replace(definition,old,'private.authorization_billing_edit_manage(v_doc.company_id,v_doc.tipo)');
     EXECUTE definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_restore_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_restore_native(uuid) TO eic_billing_edit_executor;
    END IF;
    copied:=true;
   END IF;
  END LOOP;
  IF NOT copied THEN RAISE EXCEPTION 'Fiscal removal/restore invoker missing' USING ERRCODE='55000';END IF;
 END LOOP;
END $commands$;
CREATE POLICY authorization_billing_positive_delete ON public.documenti_fiscali FOR UPDATE TO eic_billing_delete_executor
 USING(tipo<>'ddt' AND(stato='bozza' OR(stato='annullata' AND deleted_at IS NOT NULL)) AND company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.8'->>'granted')::boolean,false)
  AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'))
 WITH CHECK(tipo<>'ddt' AND stato='annullata' AND deleted_at IS NOT NULL AND company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.8'->>'granted')::boolean,false)
  AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'));
CREATE FUNCTION public.authorization_billing_delete_draft(c uuid,d uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.8');
 SELECT * INTO doc FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND OR doc.tipo='ddt' THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 IF doc.stato='annullata' AND doc.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('id',d,'already_deleted',true);END IF;
 IF doc.stato<>'bozza' OR doc.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Only drafts can be deleted with this action' USING ERRCODE='42501';END IF;
 RETURN private.authorization_billing_remove_native(d);
END $fn$;
CREATE FUNCTION public.authorization_billing_annul_issued(c uuid,d uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');
 SELECT * INTO doc FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND OR doc.tipo='ddt' OR doc.stato='bozza' THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 RETURN private.authorization_billing_remove_native(d);
END $fn$;
CREATE FUNCTION public.authorization_billing_restore(c uuid,d uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');
 PERFORM 1 FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND tipo<>'ddt' AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 RETURN private.authorization_billing_restore_native(d);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_delete_executor,eic_billing_edit_executor;
ALTER FUNCTION public.authorization_billing_delete_draft(uuid,uuid) OWNER TO eic_billing_delete_executor;
ALTER FUNCTION public.authorization_billing_annul_issued(uuid,uuid) OWNER TO eic_billing_edit_executor;
ALTER FUNCTION public.authorization_billing_restore(uuid,uuid) OWNER TO eic_billing_edit_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_delete_executor,eic_billing_edit_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_delete_draft(uuid,uuid),public.authorization_billing_annul_issued(uuid,uuid),public.authorization_billing_restore(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_delete_draft(uuid,uuid),public.authorization_billing_annul_issued(uuid,uuid),public.authorization_billing_restore(uuid,uuid) TO authenticated;
CREATE POLICY authorization_billing_delete ON public.documenti_fiscali AS RESTRICTIVE FOR DELETE TO authenticated
 USING(tipo='ddt' OR public.authorization_billing_write_check(company_id,'can_view_billing.8'));
-- Classify the real state transition, including old RPCs and raw REST. Native
-- financial callbacks that change only paid balances keep their own authority.
CREATE FUNCTION private.authorization_billing_state_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF TG_OP='DELETE' THEN
  IF auth.uid() IS NOT NULL AND OLD.tipo<>'ddt' AND(public.authorization_billing_context()?OLD.company_id::text) THEN
   PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.8');
  END IF;
  RETURN OLD;
 END IF;
 IF auth.uid() IS NULL OR(OLD.tipo='ddt' AND NEW.tipo='ddt') OR NOT(public.authorization_billing_context()?OLD.company_id::text) THEN RETURN NEW;END IF;
 IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,CASE WHEN OLD.stato='bozza' THEN 'can_view_billing.8' ELSE 'can_view_billing.3' END);
 ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.3');
 ELSIF OLD.stato='bozza' AND NEW.stato='emessa' THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.4');
 ELSIF NEW.stato='in_invio' AND OLD.stato IS DISTINCT FROM NEW.stato THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.5');
 ELSIF OLD.stato='in_invio' AND NEW.stato=ANY(ARRAY['emessa','rifiutata']) THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.6');
 ELSIF NEW.stato='annullata' AND OLD.stato IS DISTINCT FROM NEW.stato THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,CASE WHEN OLD.stato='bozza' AND OLD.tipo<>ALL(ARRAY['proforma','preventivo']) THEN 'can_view_billing.8' ELSE 'can_view_billing.3' END);
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_state_row() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_billing_state BEFORE UPDATE OR DELETE ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION private.authorization_billing_state_row();
DO $content_guard$
DECLARE target regprocedure:='private.authorization_billing_content_row()'::regprocedure;definition text;
 old text:='IF content_changed AND current_user<>''eic_billing_emit_executor'' THEN';
BEGIN
 definition:=pg_get_functiondef(target);
 IF strpos(definition,old)=0 THEN RAISE EXCEPTION 'Fiscal content guard drift' USING ERRCODE='55000';END IF;
 definition:=replace(definition,old,'IF content_changed AND current_user<>''eic_billing_emit_executor'' AND NOT(current_user=''eic_billing_delete_executor'' AND OLD.stato=''bozza'' AND NEW.stato=''annullata'' AND NEW.deleted_at IS NOT NULL) THEN');
 EXECUTE definition;
END $content_guard$;
COMMIT;
