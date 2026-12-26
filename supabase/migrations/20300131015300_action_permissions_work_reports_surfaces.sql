-- Finite document projections and the existing diary attachments/edges.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $report_projection$
DECLARE name text;source text;acl aclitem[];owner oid;
BEGIN
 FOREACH name IN ARRAY ARRAY['campo_rapportini_visibili'] LOOP
  SELECT pg_get_viewdef(c.oid,true),c.relacl,c.relowner INTO source,acl,owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=name AND c.relkind='v' AND NOT('security_invoker=true'=ANY(coalesce(c.reloptions,'{}')));
  IF source IS NULL OR strpos(source,'office_visible_order')=0 OR strpos(source,'campo_rapportini')=0 THEN
   RAISE EXCEPTION 'Proiezione nativa rapportini non riconosciuta.';END IF;
  EXECUTE format('CREATE OR REPLACE VIEW public.%I WITH(security_barrier=true) AS SELECT source.* FROM (%s) source WHERE source.user_id=(SELECT auth.uid()) OR public.authorization_work_report_allowed((SELECT public.authorization_work_reports_read_context()),source.company_id,source.order_id,source.user_id,''can_view_giornale_lavori.5'')',name,rtrim(source,';'));
  IF EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('public.'||name) AND(c.relacl IS DISTINCT FROM acl OR c.relowner<>owner)) THEN
   RAISE EXCEPTION 'ACL o proprietario della proiezione rapportini modificati.';END IF;
 END LOOP;
END $report_projection$;

DO $diary_children$
DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['giornale_foto','giornale_annotazioni','giornale_eventi'] LOOP
  EXECUTE format('CREATE POLICY authorization_work_diary_consultation ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(public.authorization_work_report_allowed((SELECT public.authorization_work_reports_read_context()),company_id,NULL,NULL,''can_view_giornale_lavori.1''))',relation);
 END LOOP;
END $diary_children$;

CREATE FUNCTION private.authorization_work_diary_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE row_json jsonb:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 company uuid:=(row_json->>'company_id')::uuid;actor uuid:=private.authorization_request_actor();policy jsonb;context jsonb;
BEGIN
 IF actor IS NULL OR private.authorization_target_is_administrator(company,actor) THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 SELECT s.action_permissions->'actions'->'can_view_giornale_lavori.1' INTO policy FROM public.staff_permissions s WHERE s.company_id=company AND s.user_id=actor;
 IF coalesce(policy->>'decision','inherit')='inherit' THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 PERFORM private.authorization_orders_lock(company,actor);
 context:=private.authorization_work_reports_context(actor,company);
 IF NOT public.authorization_work_report_allowed(context,company,NULL,NULL,'can_view_giornale_lavori.1') THEN
  RAISE EXCEPTION 'Non puoi consultare o modificare questo giornale.' USING ERRCODE='42501';END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_work_diary_guard() FROM PUBLIC,anon,authenticated,service_role;
DO $diary_intent$
DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['giornale_lavori','giornale_foto','giornale_annotazioni','giornale_eventi'] LOOP
  EXECUTE format('CREATE TRIGGER aa_authorization_work_diary_intent BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_work_diary_guard()',relation);
 END LOOP;
END $diary_intent$;

CREATE FUNCTION public.authorization_work_diary_storage_allowed(_context jsonb,_bucket text,_path text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE pieces text[];company uuid;target_order uuid;
BEGIN
 -- Other Campo/libretto/work photos remain in their own native modules.
 IF _bucket<>'foto-cantiere' OR split_part(_path,'/',3)<>'giornale' THEN RETURN true;END IF;
 pieces:=string_to_array(_path,'/');company:=private.commercial_storage_uuid(pieces[1]);
 IF coalesce(_context->'companies'->company::text->'policy'->'can_view_giornale_lavori.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 IF cardinality(pieces)<>4 THEN RETURN false;END IF;
 target_order:=private.commercial_storage_uuid(pieces[2]);
 IF company IS NULL OR target_order IS NULL OR NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=target_order AND o.company_id=company) THEN RETURN false;END IF;
 RETURN public.authorization_work_report_allowed(_context,company,target_order,NULL,'can_view_giornale_lavori.1');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_diary_storage_allowed(jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_diary_storage_allowed(jsonb,text,text) TO authenticated,service_role;
CREATE POLICY authorization_work_diary_storage_select ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_work_diary_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name));
CREATE POLICY authorization_work_diary_storage_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.authorization_work_diary_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name));
CREATE POLICY authorization_work_diary_storage_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.authorization_work_diary_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name))
 WITH CHECK(public.authorization_work_diary_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name));
CREATE POLICY authorization_work_diary_storage_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.authorization_work_diary_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name));

CREATE FUNCTION public.authorization_work_report_storage_allowed(_context jsonb,_bucket text,_path text,_writing boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE pieces text[];company uuid;document uuid;report public.campo_rapportini;policy jsonb;actor uuid:=(_context->>'actor')::uuid;
BEGIN
 IF _bucket<>'campo-rapportini' OR _context IS NULL THEN RETURN true;END IF;
 pieces:=string_to_array(_path,'/');company:=private.commercial_storage_uuid(pieces[1]);
 policy:=_context->'companies'->company::text->'policy';
 IF cardinality(pieces)=3 AND pieces[3]~'^rapportino(-v[0-9]+)?(-[a-zA-Z0-9-]+)?[.]pdf$'
  AND coalesce(policy->'can_view_giornale_lavori.5'->>'decision','inherit')<>'inherit' THEN
  document:=private.commercial_storage_uuid(pieces[2]);
  SELECT r.* INTO report FROM public.campo_rapportini r WHERE r.id=document AND r.company_id=company;
  RETURN FOUND AND(report.user_id=actor OR public.authorization_work_report_allowed(_context,company,report.order_id,report.user_id,'can_view_giornale_lavori.5'));
 END IF;
 -- Only the canonical staged report photos/signatures. Phase photos and all
 -- other Campo documents keep their separate native contracts.
 IF _writing AND cardinality(pieces)=4 AND pieces[3] IN('bozza','firme')
  AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_view_giornale_lavori.2','can_view_giornale_lavori.3'])a
   WHERE coalesce(policy->a->>'decision','inherit')<>'inherit') THEN
  RETURN public.authorization_work_report_allowed(_context,company,NULL,actor,'can_view_giornale_lavori.2')
   OR public.authorization_work_report_allowed(_context,company,NULL,actor,'can_view_giornale_lavori.3');
 END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_report_storage_allowed(jsonb,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_report_storage_allowed(jsonb,text,text,boolean) TO authenticated,service_role;
CREATE POLICY authorization_work_report_storage_select ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_work_report_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name,false));
CREATE POLICY authorization_work_report_storage_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.authorization_work_report_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name,true));
CREATE POLICY authorization_work_report_storage_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.authorization_work_report_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name,true))
 WITH CHECK(public.authorization_work_report_storage_allowed((SELECT public.authorization_work_reports_read_context()),bucket_id,name,true));

CREATE FUNCTION public.authorization_work_diary_service_check(_company uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _actor IS NOT NULL AND private.authorization_target_in_company(_company,_actor)
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false))
 AND public.authorization_work_report_allowed(private.authorization_work_reports_context(_actor,_company),_company,NULL,NULL,'can_view_giornale_lavori.1') $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_diary_service_check(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_diary_service_check(uuid,uuid) TO service_role;

CREATE FUNCTION public.authorization_work_report_preflight(_company uuid,_order uuid,_report uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();context jsonb:=public.authorization_work_reports_read_context();assignment jsonb;
BEGIN
 IF actor IS NULL OR public.utente_bloccato() THEN RAISE EXCEPTION 'Identità del rapportino non verificata.' USING ERRCODE='42501';END IF;
 assignment:=public.authorization_field_report_preflight(_company,_order);
 IF assignment->>'actor' IS DISTINCT FROM actor::text OR assignment->>'company' IS DISTINCT FROM _company::text
 OR assignment->>'order' IS DISTINCT FROM _order::text OR assignment->>'assigned' IS DISTINCT FROM 'true' THEN
  RAISE EXCEPTION 'Assegnazione del rapportino non più disponibile.' USING ERRCODE='42501';END IF;
 IF _report IS NOT NULL THEN
  -- The native masked projection preserves the worker's own receipt even
  -- when office financial RLS hides the physical report row.
  PERFORM 1 FROM public.campo_rapportini_visibili r WHERE r.id=_report AND r.company_id=_company AND r.order_id=_order AND r.user_id=actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rapportino proprio non disponibile.' USING ERRCODE='42501';END IF;
 END IF;
 RETURN jsonb_build_object('actor',actor,'company',_company,'order',_order,'report',_report,
  'create',public.authorization_work_report_allowed(context,_company,_order,actor,'can_view_giornale_lavori.2'),
  'edit',public.authorization_work_report_allowed(context,_company,_order,actor,'can_view_giornale_lavori.3'),
  'send',public.authorization_work_report_allowed(context,_company,_order,actor,'can_view_giornale_lavori.4'));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_report_preflight(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_report_preflight(uuid,uuid,uuid) TO authenticated;
COMMIT;
