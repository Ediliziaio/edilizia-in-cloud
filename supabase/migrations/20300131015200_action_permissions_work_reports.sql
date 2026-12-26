-- Giornale and the existing own-report lifecycle. Core workflow, native RLS,
-- approval/cost/quantity callbacks and inherited capabilities stay authoritative.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_work_report_own_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope='own' AND private.authorization_sedi_eligible(_company,_actor,'company')
 AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=_actor),false)
 AND EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=_actor AND p.company_id=_company
  AND r.role::text IN('employee','subcontractor','company_admin','company_staff','super_admin')
  UNION ALL SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company AND m.status='active'
  AND(m.expires_at IS NULL OR m.expires_at>now()) AND m.access_role::text IN('employee','subcontractor','company_admin','company_staff'));
$fn$;
CREATE FUNCTION private.authorization_work_report_office_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company')

 AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=_actor),false)
 AND(private.authorization_target_is_administrator(_company,_actor)
  OR EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=_actor AND p.company_id=_company AND r.role::text='company_staff')
  OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company AND m.status='active'
   AND(m.expires_at IS NULL OR m.expires_at>now()) AND m.access_role::text='company_staff'));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_work_report_own_eligible(uuid,uuid,text),private.authorization_work_report_office_eligible(uuid,uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure WHERE action_id='can_view_giornale_lavori.1';
UPDATE private.authorization_actions SET scope_options=ARRAY['own'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_work_report_own_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_view_giornale_lavori.2','can_view_giornale_lavori.3','can_view_giornale_lavori.4']);
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_sedi_eligible(uuid,uuid,text)'::regprocedure WHERE action_id='can_view_giornale_lavori.5';
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_work_report_office_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_view_giornale_lavori.6','can_view_giornale_lavori.7','can_view_giornale_lavori.8','can_view_giornale_lavori.9']);

CREATE FUNCTION private.authorization_work_reports_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry record;companies jsonb:='{}';snapshot jsonb;
BEGIN
 IF _actor IS NULL THEN RETURN NULL;END IF;
 FOR entry IN SELECT s.company_id,s.action_permissions->'actions' AS policy FROM public.staff_permissions s
  WHERE s.user_id=_actor AND(_company IS NULL OR s.company_id=_company)
  AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
  AND EXISTS(SELECT 1 FROM jsonb_each(coalesce(s.action_permissions->'actions','{}'))r
   WHERE r.key=ANY(ARRAY['can_view_giornale_lavori.1','can_view_giornale_lavori.2','can_view_giornale_lavori.3','can_view_giornale_lavori.4',
    'can_view_giornale_lavori.5','can_view_giornale_lavori.6','can_view_giornale_lavori.7','can_view_giornale_lavori.8','can_view_giornale_lavori.9']) AND r.value->>'decision'<>'inherit') LOOP
  companies:=companies||jsonb_build_object(entry.company_id::text,jsonb_build_object('policy',entry.policy,
   'own_eligible',private.authorization_work_report_own_eligible(entry.company_id,_actor,'own'),
   'read_eligible',private.authorization_sedi_eligible(entry.company_id,_actor,'company'),
   'journal_eligible',private.authorization_sedi_grant_eligible(entry.company_id,_actor,'company'),
   'office_eligible',private.authorization_work_report_office_eligible(entry.company_id,_actor,'company')));
 END LOOP;
 IF companies='{}' THEN RETURN NULL;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 RETURN jsonb_build_object('actor',_actor,'snapshot',snapshot,'companies',companies);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_work_reports_context(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_work_reports_read_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_work_reports_context(private.authorization_request_actor(),NULL) $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_reports_read_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_reports_read_context() TO authenticated,service_role;

CREATE FUNCTION public.authorization_work_report_allowed(_context jsonb,_company uuid,_order uuid,_author uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry jsonb:=_context->'companies'->_company::text;rule jsonb;actor uuid:=(_context->>'actor')::uuid;domain boolean;
BEGIN
 IF _action<>ALL(ARRAY['can_view_giornale_lavori.1','can_view_giornale_lavori.2','can_view_giornale_lavori.3','can_view_giornale_lavori.4',
  'can_view_giornale_lavori.5','can_view_giornale_lavori.6','can_view_giornale_lavori.7','can_view_giornale_lavori.8','can_view_giornale_lavori.9']) THEN RETURN false;END IF;
 -- Restrictive overlay only. A NULL/inherited context preserves the exact
 -- original RLS/workflow alternative, rather than inventing a coarse fallback.
 IF entry IS NULL THEN RETURN true;END IF;
 IF(_action IN('can_view_giornale_lavori.6','can_view_giornale_lavori.7') OR(_action IN('can_view_giornale_lavori.8','can_view_giornale_lavori.9') AND _author IS DISTINCT FROM actor))
  AND entry->'policy'->'can_view_giornale_lavori.5'->>'decision'='deny' THEN RETURN false;END IF;
 rule:=entry->'policy'->_action;
 IF coalesce(rule->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 domain:=CASE
  WHEN _action='can_view_giornale_lavori.1' THEN coalesce((entry->>'journal_eligible')::boolean,false)
  WHEN _action IN('can_view_giornale_lavori.2','can_view_giornale_lavori.3','can_view_giornale_lavori.4') THEN _author=actor AND coalesce((entry->>'own_eligible')::boolean,false)
  WHEN _action='can_view_giornale_lavori.5' THEN coalesce((entry->>'read_eligible')::boolean,false)
  ELSE coalesce((entry->>'office_eligible')::boolean,false) AND(_action NOT IN('can_view_giornale_lavori.6','can_view_giornale_lavori.7') OR _author IS DISTINCT FROM actor) END;
 RETURN public.authorization_allowed(_context->'snapshot',_action,_company,true,domain,true,_author);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_report_allowed(jsonb,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_report_allowed(jsonb,uuid,uuid,uuid,text) TO authenticated,service_role;

CREATE FUNCTION private.authorization_work_report_assert(actor uuid,_before public.campo_rapportini,_after public.campo_rapportini,_operation text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE policy jsonb;context jsonb;needed text[]:='{}';action text;content_changed boolean;
BEGIN
 IF actor IS NULL OR private.authorization_target_is_administrator(_after.company_id,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_after.company_id;
 IF policy IS NULL THEN RETURN;END IF;
 IF _operation='UPDATE' THEN
  SELECT EXISTS(SELECT 1 FROM unnest(ARRAY['company_id','order_id','user_id','data_lavoro','role_type',
   'descrizione_lavori','note','meteo','ore_lavorate','ore_straordinario','presenze','fasi_lavorate','materiali_usati','mezzi_usati',
   'foto_urls','campi_extra','percentuale_avanzamento','lavoro_completato','firma_cliente_url','firma_cliente_nome','firma_operaio_url',
   'ufficio_employee_id','ufficio_created_by'])field WHERE to_jsonb(_after)->field IS DISTINCT FROM to_jsonb(_before)->field) INTO content_changed;
 END IF;
 IF _operation='INSERT' THEN
  IF _after.user_id=actor THEN
   needed:=ARRAY['can_view_giornale_lavori.2'];
   IF _after.stato='inviato' THEN needed:=needed||ARRAY['can_view_giornale_lavori.4'];END IF;
  END IF;
  IF coalesce(_after.approvato,false) OR _after.stato='approvato' THEN needed:=needed||ARRAY['can_view_giornale_lavori.6'];END IF;
 ELSE
  IF(_after.approvato OR _after.stato='approvato') AND(_after.approvato IS DISTINCT FROM _before.approvato OR _after.stato IS DISTINCT FROM _before.stato) THEN
   needed:=needed||ARRAY['can_view_giornale_lavori.6'];
  ELSIF _after.annullato_at IS DISTINCT FROM _before.annullato_at AND _after.annullato_at IS NOT NULL THEN needed:=needed||ARRAY['can_view_giornale_lavori.8'];
  ELSIF _after.stato='rifiutato' AND _after.annullato_at IS NOT DISTINCT FROM _before.annullato_at AND coalesce(_before.stato,CASE WHEN _before.approvato THEN 'approvato' ELSE 'inviato' END)='inviato' THEN needed:=needed||ARRAY['can_view_giornale_lavori.7'];
  -- Aggiunte di chi l'ha scritto a un rapportino inviato e non ancora approvato (WhatsApp,
  -- main 07/12/2026): restano inviate, come modificare la propria bozza e rinviarla.
  ELSIF _before.user_id=actor AND _before.stato='inviato' AND _after.stato='inviato' AND NOT coalesce(_after.approvato,false) THEN
   IF content_changed THEN needed:=needed||ARRAY['can_view_giornale_lavori.3','can_view_giornale_lavori.4'];END IF;
  ELSIF _before.user_id=actor AND _before.stato IN('bozza','rifiutato') THEN
   IF content_changed THEN needed:=needed||ARRAY['can_view_giornale_lavori.3'];END IF;
   IF _after.stato='inviato' AND _after.stato IS DISTINCT FROM _before.stato THEN needed:=needed||ARRAY['can_view_giornale_lavori.4'];END IF;
  END IF;
  IF content_changed AND NOT(_before.user_id=actor AND(_before.stato IN('bozza','rifiutato')
   OR _before.stato='inviato' AND _after.stato='inviato' AND NOT coalesce(_after.approvato,false))) THEN
   needed:=needed||ARRAY['can_view_giornale_lavori.9'];END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM unnest(needed)a WHERE coalesce(policy->a->>'decision','inherit')<>'inherit')
  AND NOT coalesce(needed&&ARRAY['can_view_giornale_lavori.6','can_view_giornale_lavori.7','can_view_giornale_lavori.8','can_view_giornale_lavori.9'] AND policy->'can_view_giornale_lavori.5'->>'decision'='deny',false) THEN RETURN;END IF;
 PERFORM private.authorization_orders_lock(_after.company_id,actor);
 context:=private.authorization_work_reports_context(actor,_after.company_id);
 FOREACH action IN ARRAY needed LOOP
  IF NOT public.authorization_work_report_allowed(context,_after.company_id,_after.order_id,_after.user_id,action) THEN
   RAISE EXCEPTION 'Operazione sul rapportino non autorizzata.' USING ERRCODE='42501';END IF;
 END LOOP;
 IF 'can_view_giornale_lavori.7'=ANY(needed)
  AND context->'companies'->_after.company_id::text->'policy'->'can_view_giornale_lavori.7'->>'decision'='allow'
  AND nullif(btrim(_after.motivo_rifiuto),'') IS NULL THEN
  RAISE EXCEPTION 'Indica il motivo del rifiuto del rapportino.' USING ERRCODE='22023';END IF;
 RETURN;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_work_report_assert(uuid,public.campo_rapportini,public.campo_rapportini,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_work_report_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_work_report_assert(private.authorization_request_actor(),
  CASE WHEN TG_OP='UPDATE' THEN OLD ELSE NULL::public.campo_rapportini END,NEW,TG_OP);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_work_report_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER aa_authorization_work_report_intent BEFORE INSERT OR UPDATE ON public.campo_rapportini
 FOR EACH ROW EXECUTE FUNCTION private.authorization_work_report_guard();

CREATE FUNCTION private.authorization_work_reports_validate_policy()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE dependent text;changed boolean:=TG_OP='INSERT';
BEGIN
 IF NEW.action_permissions->'actions'->'can_view_giornale_lavori.5'->>'decision' IS DISTINCT FROM 'deny' THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND NEW.action_permissions->'actions'->'can_view_giornale_lavori.5'
  IS DISTINCT FROM OLD.action_permissions->'actions'->'can_view_giornale_lavori.5' THEN changed:=true;END IF;
 FOREACH dependent IN ARRAY ARRAY['can_view_giornale_lavori.6','can_view_giornale_lavori.7'] LOOP
  IF NEW.action_permissions->'actions'->dependent->>'decision'='allow'
   AND(changed OR(TG_OP='UPDATE' AND NEW.action_permissions->'actions'->dependent IS DISTINCT FROM OLD.action_permissions->'actions'->dependent)) THEN
   RAISE EXCEPTION 'Consenti la consultazione dei rapportini altrui prima di approvarli o rifiutarli.' USING ERRCODE='22023';END IF;
 END LOOP;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_work_reports_validate_policy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_work_reports_validate_policy AFTER INSERT OR UPDATE ON public.staff_permissions
 FOR EACH ROW EXECUTE FUNCTION private.authorization_work_reports_validate_policy();

-- Native source/financial policies remain installed and authoritative. This
-- predicate gates full report documents; owner/financial callbacks do not lose
-- their separate source primitive under a module-level consultation denial.
CREATE POLICY authorization_work_report_consultation ON public.campo_rapportini AS RESTRICTIVE FOR SELECT TO authenticated
 USING(user_id=(SELECT auth.uid()) OR public.authorization_work_report_allowed((SELECT public.authorization_work_reports_read_context()),
  company_id,order_id,user_id,'can_view_giornale_lavori.5'));
CREATE POLICY authorization_work_diary_consultation ON public.giornale_lavori AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_work_report_allowed((SELECT public.authorization_work_reports_read_context()),
  company_id,order_id,NULL,'can_view_giornale_lavori.1'));
-- Binding readiness stays false until projections, edges, offline/WhatsApp,
-- native workflow, UI and actual administration grants pass their contracts.
COMMIT;
