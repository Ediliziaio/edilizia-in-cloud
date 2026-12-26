-- Personal bulk cleanup uses the caller's real inbox RLS. The global native
-- staff whitelist, existing bulk commands and inherited callers are unchanged.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Corpo: le chiamate senza prefisso di schema (public.x( / private.x( / x( sono la stessa forma).
CREATE OR REPLACE FUNCTION private.authorization_native_unqualified(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(_source,'(public|private)\.([a-z_][a-z0-9_]*)\(','\2(','g')
$function$;
-- Un ramo della funzione _entry vale come verificato se ha una delle impronte riviste, oppure
-- se è il ramo ristretto e coincide, a meno del prefisso delle chiamate, con il corpo ufficiale
-- della stessa funzione che ha una delle impronte riviste. Nient'altro passa.
CREATE OR REPLACE FUNCTION private.authorization_native_branch_reviewed(_routine oid,_entry oid,_hashes text[])
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path=''
AS $function$
 SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc r WHERE r.oid=_routine AND md5(r.prosrc)=ANY(_hashes))
  OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc i
   JOIN pg_catalog.pg_proc w ON w.pronamespace='private'::regnamespace AND w.proname='commercial_raw_rpc_'||_entry::text
    AND w.proargtypes=i.proargtypes AND w.prosecdef AND md5(w.prosrc)=ANY(_hashes)
   WHERE i.oid=_routine AND i.pronamespace='private'::regnamespace AND i.proname='commercial_rls_rpc_'||_entry::text AND NOT i.prosecdef
    AND private.authorization_native_unqualified(i.prosrc)=private.authorization_native_unqualified(w.prosrc))
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_branch_reviewed(oid,oid,text[]) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_email_cleanup_allowed(_company uuid,_write boolean DEFAULT true)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();context jsonb;
BEGIN
 IF actor IS NULL OR _company IS DISTINCT FROM public.get_effective_company_id()
 OR NOT private.authorization_email_settings_eligible(_company,actor,'company')THEN RETURN false;END IF;
 context:=private.authorization_email_context(actor,_company);
 RETURN(coalesce((context->_company::text->'email_operativa.8'->>'granted')::boolean,false)
 OR coalesce((context->_company::text->'email_operativa.11'->>'granted')::boolean,false))
 AND public.authorization_email_overlay(context,_company,'email_operativa.1')
 AND public.authorization_email_overlay(context,_company,'email_operativa.2')
 AND(NOT coalesce(_write,true)OR public.authorization_email_overlay(context,_company,'email_operativa.8'));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_cleanup_allowed(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_cleanup_allowed(uuid,boolean) TO authenticated;
CREATE FUNCTION private.authorization_email_cleanup_guard(_company uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$ BEGIN
 PERFORM private.authorization_email_write_context(_company);
 IF NOT public.authorization_email_cleanup_allowed(_company)THEN RAISE EXCEPTION 'Email cleanup denied' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_cleanup_guard(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_email_cleanup_guard(uuid) TO authenticated;

CREATE FUNCTION public.authorization_email_cleanup_overview(_company uuid)
RETURNS TABLE(categoria text,n bigint) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF NOT public.authorization_email_cleanup_allowed(_company,false)THEN RAISE EXCEPTION 'Email cleanup read denied' USING ERRCODE='42501';END IF;
 RETURN QUERY SELECT coalesce(e.categoria::text,e.ai_category,'altro'),count(*)
 FROM public.email_inbox e WHERE e.company_id=_company AND e.user_id=auth.uid() AND e.is_trashed=false AND e.is_archived=false
 AND e.is_read=false AND e.is_personale=false AND e.is_pec=false GROUP BY 1 ORDER BY 2 DESC;
END;
$fn$;
REVOKE ALL ON FUNCTION public.authorization_email_cleanup_overview(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_cleanup_overview(uuid) TO authenticated;

-- Helpers write only the caller's finite undo record. Even a direct call must
-- prove all persisted mail sources and the state produced by the real update.
CREATE FUNCTION private.authorization_email_cleanup_record(_company uuid,_group text,_ids uuid[])
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE id uuid;actor uuid:=auth.uid();
BEGIN
 PERFORM private.authorization_email_cleanup_guard(_company);
 IF _ids IS NULL OR cardinality(_ids)NOT BETWEEN 1 AND 2000 OR _group IS NULL OR length(_group)>200
 OR(SELECT count(DISTINCT value)FROM unnest(_ids)value)<>cardinality(_ids)
 OR(SELECT count(*)FROM public.email_inbox e WHERE e.id=ANY(_ids) AND e.company_id=_company AND e.user_id=actor
  AND e.is_archived=true AND e.is_read=true AND e.is_trashed=false AND e.is_personale=false AND e.is_pec=false
  AND coalesce(e.categoria::text,e.ai_category,'altro')=_group
  AND private.authorization_email_message_visible(e.company_id,e.id,actor))<>cardinality(_ids)THEN
  RAISE EXCEPTION 'Email cleanup source denied' USING ERRCODE='42501';END IF;
 INSERT INTO public.bonifica_azioni(company_id,gruppo,azione,email_ids,created_by)
 VALUES(_company,_group,'archivia',_ids,actor)RETURNING bonifica_azioni.id INTO id;
 RETURN id;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_cleanup_record(uuid,text,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_email_cleanup_record(uuid,text,uuid[]) TO authenticated;

CREATE FUNCTION public.authorization_email_cleanup_archive(_company uuid,_category text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE ids uuid[];action uuid;
BEGIN
 PERFORM private.authorization_email_cleanup_guard(_company);
 IF _category IS NULL OR length(_category)>200 THEN RAISE EXCEPTION 'Invalid cleanup group' USING ERRCODE='22023';END IF;
 SELECT array_agg(e.id)INTO ids FROM(SELECT id FROM public.email_inbox WHERE company_id=_company AND user_id=auth.uid()
  AND is_trashed=false AND is_archived=false AND is_read=false AND is_personale=false AND is_pec=false
  AND coalesce(categoria::text,ai_category,'altro')=_category ORDER BY received_at,id LIMIT 2000 FOR UPDATE)e;
 IF cardinality(ids)IS NULL OR cardinality(ids)=0 THEN RETURN jsonb_build_object('count',0);END IF;
 UPDATE public.email_inbox SET is_archived=true,is_read=true WHERE id=ANY(ids)AND company_id=_company;
 action:=private.authorization_email_cleanup_record(_company,_category,ids);
 RETURN jsonb_build_object('count',cardinality(ids),'azione_id',action);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_cleanup_archive(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_cleanup_archive(uuid,text) TO authenticated;

CREATE FUNCTION private.authorization_email_cleanup_undo_source(_company uuid,_action uuid,_finish boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry public.bonifica_azioni;actor uuid:=auth.uid();
BEGIN
 PERFORM private.authorization_email_cleanup_guard(_company);
 SELECT * INTO entry FROM public.bonifica_azioni WHERE id=_action AND company_id=_company AND created_by=actor FOR UPDATE;
 IF entry.id IS NULL THEN RAISE EXCEPTION 'Email cleanup record denied' USING ERRCODE='42501';END IF;
 IF NOT entry.annullabile THEN RETURN jsonb_build_object('ids','[]'::jsonb,'count',0,'gia_annullata',true);END IF;
 IF entry.email_ids IS NULL OR cardinality(entry.email_ids)NOT BETWEEN 1 AND 2000 OR(SELECT count(*)FROM public.email_inbox e
  WHERE e.id=ANY(entry.email_ids)AND e.company_id=_company AND e.user_id=actor
  AND private.authorization_email_message_visible(e.company_id,e.id,actor)
  AND(NOT _finish OR e.is_archived=false AND e.is_read=false))<>cardinality(entry.email_ids)THEN
  RAISE EXCEPTION 'Email cleanup undo source denied' USING ERRCODE='42501';END IF;
 IF _finish THEN UPDATE public.bonifica_azioni SET annullabile=false WHERE id=entry.id;END IF;
 RETURN jsonb_build_object('ids',to_jsonb(entry.email_ids),'count',cardinality(entry.email_ids),'annullata',_finish);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_cleanup_undo_source(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_email_cleanup_undo_source(uuid,uuid,boolean) TO authenticated;
CREATE FUNCTION public.authorization_email_cleanup_undo(_company uuid,_action uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE source jsonb;ids uuid[];
BEGIN
 source:=private.authorization_email_cleanup_undo_source(_company,_action,false);
 IF source->>'gia_annullata'='true'THEN RETURN source-'ids';END IF;
 SELECT array_agg(value::uuid)INTO ids FROM jsonb_array_elements_text(source->'ids');
 PERFORM 1 FROM public.email_inbox WHERE id=ANY(ids)AND company_id=_company FOR UPDATE;
 UPDATE public.email_inbox SET is_archived=false,is_read=false WHERE id=ANY(ids)AND company_id=_company;
 RETURN private.authorization_email_cleanup_undo_source(_company,_action,true)-'ids';
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_cleanup_undo(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_cleanup_undo(uuid,uuid) TO authenticated;
-- The native bulk operations also mark messages read. An explicit denial of
-- that existing side effect remains binding on both native factory paths.
CREATE FUNCTION public.authorization_email_cleanup_side_effect_guard(_company uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();context jsonb;
BEGIN
 IF actor IS NULL OR private.authorization_target_is_administrator(_company,actor)
 OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company
  AND s.action_permissions->'actions'->'email_operativa.7'->>'decision'IS DISTINCT FROM 'inherit'
  AND s.action_permissions->'actions'?'email_operativa.7')THEN RETURN;END IF;
 context:=private.authorization_email_write_context(_company);
 IF NOT public.authorization_email_overlay(context,_company,'email_operativa.7')THEN RAISE EXCEPTION 'Email read-flag side effect denied' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_cleanup_side_effect_guard(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_cleanup_side_effect_guard(uuid) TO authenticated,service_role;
DO $native$
DECLARE target record;entry oid;native record;body text;found integer;routes integer;
BEGIN
 FOR target IN SELECT * FROM(VALUES
  ('bonifica_archivia_categoria','e3258b24d0eaceef49dcc029a24a5521,0ddf1fca2474231c0378ba4c3833e996'),('bonifica_annulla','83c4b971c8193ca4aafe419d0a5f28c9')
 )t(name,hash)LOOP
  SELECT min(p.oid::bigint)::oid,count(*)INTO entry,found FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=target.name AND p.pronargs=1;
  IF found<>1 THEN RAISE EXCEPTION 'Native cleanup signature drift: %',target.name USING ERRCODE='55000';END IF;
  routes:=0;
  FOR native IN SELECT p.oid,p.prosrc,p.proacl,p.prosecdef,pg_get_functiondef(p.oid)definition FROM pg_proc p
   WHERE(p.oid=entry AND md5(p.prosrc)=ANY(string_to_array(target.hash,',')))OR(p.pronamespace='private'::regnamespace AND p.proname IN('commercial_raw_rpc_'||entry::text,'commercial_rls_rpc_'||entry::text))
   ORDER BY p.proname DESC LOOP -- prima il ramo ristretto, confrontato col corpo ufficiale intatto
   IF NOT private.authorization_native_branch_reviewed(native.oid,entry,string_to_array(target.hash,',')) THEN RAISE EXCEPTION 'Native cleanup body drift: %',target.name USING ERRCODE='55000';END IF;
   body:=regexp_replace(native.prosrc,'(^|\n)([ \t]*)BEGIN([ \t\r\n])',E'\\1\\2BEGIN PERFORM public.authorization_email_cleanup_side_effect_guard(public.get_effective_company_id());\\3','i');
   IF body=native.prosrc THEN RAISE EXCEPTION 'Native cleanup anchor absent' USING ERRCODE='55000';END IF;
   EXECUTE replace(native.definition,native.prosrc,body);
   IF(SELECT proacl FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.proacl OR(SELECT prosecdef FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.prosecdef THEN RAISE EXCEPTION 'Native cleanup privileges changed' USING ERRCODE='55000';END IF;
   routes:=routes+1;
  END LOOP;
  IF routes NOT IN(1,2) OR routes<>(SELECT CASE WHEN count(*)=2 THEN 2 ELSE 1 END FROM pg_proc x WHERE x.pronamespace='private'::regnamespace AND x.proname IN('commercial_raw_rpc_'||entry::text,'commercial_rls_rpc_'||entry::text)) THEN RAISE EXCEPTION 'Native cleanup routes missing' USING ERRCODE='55000';END IF;
 END LOOP;
END $native$;
COMMIT;
