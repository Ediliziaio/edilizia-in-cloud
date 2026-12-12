-- Three SMS capabilities. Existing tenant/commercial policies remain native.
-- No binding, provider activation, wallet or user data is changed.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_sms_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;read_snapshot jsonb;s record;n integer;action text;rule jsonb;allowed boolean;granted boolean;read_granted boolean;decisions jsonb;result jsonb:='{}';
BEGIN
 IF _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions p
 CROSS JOIN LATERAL jsonb_each(coalesce(p.action_permissions->'actions','{}'))r
 WHERE p.user_id=_actor AND(_company IS NULL OR p.company_id=_company)
 AND r.key IN('can_view_sms_marketing.1','can_view_sms_marketing.2','can_view_sms_marketing.3')AND r.value->>'decision'IS DISTINCT FROM'inherit')THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 FOR s IN SELECT p.company_id FROM public.staff_permissions p WHERE p.user_id=_actor AND(_company IS NULL OR p.company_id=_company)LOOP
 decisions:='{}';
 FOR n IN 1..3 LOOP
 action:='can_view_sms_marketing.'||n;rule:=snapshot->'companies'->s.company_id::text->'policy'->'actions'->action;
 allowed:=public.authorization_allowed(snapshot,action,s.company_id,true,CASE WHEN rule->>'decision'='allow'THEN private.authorization_sedi_grant_eligible(s.company_id,_actor,rule->>'scope')ELSE true END,true,_actor);
 granted:=allowed AND rule->>'decision'='allow'AND NOT private.authorization_target_is_administrator(s.company_id,_actor);read_granted:=granted;
 IF n IN(1,2)AND rule->>'decision'='allow'THEN
 -- Source consultation survives read-only; the mutation snapshot is unchanged.
 read_snapshot:=jsonb_set(snapshot,ARRAY['actions',action,'read_only_blocked'],'false');
 read_granted:=public.authorization_allowed(read_snapshot,action,s.company_id,true,private.authorization_sedi_grant_eligible(s.company_id,_actor,rule->>'scope'),true,_actor);
 END IF;
 decisions:=decisions||jsonb_build_object(action,jsonb_build_object('allowed',allowed,'granted',coalesce(granted,false),'read_granted',coalesce(read_granted,false)));
 END LOOP;result:=result||jsonb_build_object(s.company_id,decisions);END LOOP;RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sms_context(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_sms_read_context()RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_sms_context(private.authorization_request_actor(),NULL);$fn$;
REVOKE ALL ON FUNCTION public.authorization_sms_read_context()FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sms_read_context()TO authenticated;
CREATE FUNCTION public.authorization_sms_overlay(_context jsonb,_company uuid,_action text)RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'allowed')::boolean,true);$fn$;
CREATE FUNCTION public.authorization_sms_granted(_context jsonb,_company uuid,_action text)RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'granted')::boolean,false);$fn$;
REVOKE ALL ON FUNCTION public.authorization_sms_overlay(jsonb,uuid,text),public.authorization_sms_granted(jsonb,uuid,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sms_overlay(jsonb,uuid,text),public.authorization_sms_granted(jsonb,uuid,text)TO authenticated;
-- Preparation reads retain native membership even when the mutation is denied.
DO $policies$
DECLARE t text;op text;expr text;
BEGIN
 FOREACH t IN ARRAY ARRAY['sms_campaigns','sms_contacts','sms_templates']LOOP
 FOREACH op IN ARRAY ARRAY['INSERT','UPDATE','DELETE']LOOP
 expr:='public.authorization_sms_overlay((SELECT public.authorization_sms_read_context()),company_id,''can_view_sms_marketing.1'')';
 IF t='sms_campaigns'AND op='UPDATE'THEN expr:='('||expr||'OR public.authorization_sms_overlay((SELECT public.authorization_sms_read_context()),company_id,''can_view_sms_marketing.2''))';END IF;
 EXECUTE format('CREATE POLICY authorization_sms_%s ON public.%I AS RESTRICTIVE FOR %s TO authenticated %s',lower(op),t,op,CASE op WHEN'INSERT'THEN'WITH CHECK('||expr||')'WHEN'DELETE'THEN'USING('||expr||')'ELSE'USING('||expr||')WITH CHECK('||expr||')'END);
 END LOOP;END LOOP;
 FOREACH t IN ARRAY ARRAY['sms_log','sms_logs','sms_messages']LOOP
 EXECUTE format('CREATE POLICY authorization_sms_receipts ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(public.authorization_sms_overlay((SELECT public.authorization_sms_read_context()),company_id,''can_view_sms_marketing.3''))',t);
 END LOOP;
END $policies$;
-- Serialize action-dependent commands with the existing permission writer.
CREATE FUNCTION private.authorization_sms_write_context(_actor uuid,_company uuid)RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$ BEGIN
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=_actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=_actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=_actor AND company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=_actor AND company_id=_company FOR SHARE;
 RETURN private.authorization_sms_context(_actor,_company);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sms_write_context(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_sms_definition_guard()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();context jsonb;company uuid;definition_changed boolean;state_changed boolean;positive boolean;
BEGIN
 IF actor IS NULL OR current_setting('role',true)IS DISTINCT FROM'authenticated'THEN RETURN CASE WHEN TG_OP='DELETE'THEN OLD ELSE NEW END;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions p CROSS JOIN LATERAL jsonb_each(coalesce(p.action_permissions->'actions','{}'))r WHERE p.user_id=actor AND r.key IN('can_view_sms_marketing.1','can_view_sms_marketing.2','can_view_sms_marketing.3')AND r.value->>'decision'IS DISTINCT FROM'inherit')THEN RETURN CASE WHEN TG_OP='DELETE'THEN OLD ELSE NEW END;END IF;
 company:=CASE WHEN TG_OP='DELETE'THEN OLD.company_id ELSE NEW.company_id END;
 context:=private.authorization_sms_write_context(actor,company);
 IF context='{}'::jsonb THEN RETURN CASE WHEN TG_OP='DELETE'THEN OLD ELSE NEW END;END IF;
 IF TG_OP='UPDATE'AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN RAISE EXCEPTION'SMS tenant immutable'USING ERRCODE='42501';END IF;
 IF TG_TABLE_NAME='sms_campaigns'THEN
 IF TG_OP='UPDATE'THEN
 definition_changed:=(to_jsonb(NEW)-ARRAY['stato','updated_at'])IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['stato','updated_at']);state_changed:=NEW.stato IS DISTINCT FROM OLD.stato;
 ELSE definition_changed:=true;state_changed:=TG_OP='DELETE'AND OLD.stato='in_corso';END IF;
 IF definition_changed AND NOT public.authorization_sms_overlay(context,company,'can_view_sms_marketing.1')OR state_changed AND NOT public.authorization_sms_overlay(context,company,'can_view_sms_marketing.2')THEN RAISE EXCEPTION'SMS action denied'USING ERRCODE='42501';END IF;
 positive:=(public.authorization_sms_granted(context,company,'can_view_sms_marketing.1')OR public.authorization_sms_granted(context,company,'can_view_sms_marketing.2'))AND NOT private.authorization_target_is_administrator(company,actor);
 IF positive THEN
 IF company IS DISTINCT FROM public.get_effective_company_id()THEN RAISE EXCEPTION'SMS company denied'USING ERRCODE='42501';END IF;
 IF TG_OP='INSERT'THEN
 IF NEW.stato NOT IN('bozza','pianificata')OR NEW.inviati<>0 OR NEW.consegnati<>0 OR NEW.errori<>0 OR NEW.totale_destinatari<>0 OR NEW.costo_totale<>0 OR NEW.costo_totale_cliente<>0 OR NEW.costo_per_sms_snapshot<>0 OR NEW.costo_totale_wholesale<>0 THEN RAISE EXCEPTION'SMS result immutable'USING ERRCODE='42501';END IF;
 ELSIF TG_OP='UPDATE'THEN
 IF (to_jsonb(NEW)-ARRAY['nome','messaggio','mittente','tipo','programmata_per','filtro_tags','parti_sms','stato','updated_at'])IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['nome','messaggio','mittente','tipo','programmata_per','filtro_tags','parti_sms','stato','updated_at'])
 OR definition_changed AND OLD.stato NOT IN('bozza','pianificata')OR state_changed AND NOT(OLD.stato IN('bozza','pianificata','in_corso')AND NEW.stato='annullata')THEN RAISE EXCEPTION'SMS state denied'USING ERRCODE='42501';END IF;
 END IF;END IF;
 ELSE
 IF NOT public.authorization_sms_overlay(context,company,'can_view_sms_marketing.1')THEN RAISE EXCEPTION'SMS preparation denied'USING ERRCODE='42501';END IF;
 END IF;
 RETURN CASE WHEN TG_OP='DELETE'THEN OLD ELSE NEW END;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sms_definition_guard()FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_sms_definition BEFORE INSERT OR UPDATE OR DELETE ON public.sms_campaigns FOR EACH ROW EXECUTE FUNCTION private.authorization_sms_definition_guard();
CREATE TRIGGER authorization_sms_preparation BEFORE INSERT OR UPDATE OR DELETE ON public.sms_contacts FOR EACH ROW EXECUTE FUNCTION private.authorization_sms_definition_guard();
CREATE TRIGGER authorization_sms_preparation BEFORE INSERT OR UPDATE OR DELETE ON public.sms_templates FOR EACH ROW EXECUTE FUNCTION private.authorization_sms_definition_guard();
-- New receipt grants have finite columns; provider responses and wholesale cost
-- remain behind the original table RLS. Company, campaign and commercial source
-- are verified together, including active secondary-company access.
CREATE FUNCTION public.authorization_sms_campaign_receipts(_company uuid,_campaign uuid)
RETURNS TABLE(id uuid,campagna_id uuid,company_id uuid,contatto_id uuid,telefono text,messaggio text,stato text,provider_message_id text,costo_cliente numeric,errore_dettaglio text,inviato_at timestamptz,consegnato_at timestamptz,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT l.id,l.campagna_id,l.company_id,l.contatto_id,l.telefono,l.messaggio,l.stato,l.provider_message_id,l.costo_cliente,l.errore_dettaglio,l.inviato_at,l.consegnato_at,l.created_at
 FROM public.sms_log l JOIN public.sms_campaigns c ON c.id=l.campagna_id AND c.company_id=l.company_id
 WHERE l.company_id=_company AND l.campagna_id=_campaign AND _company=public.get_effective_company_id()
 AND public.authorization_sms_granted((SELECT public.authorization_sms_read_context()),_company,'can_view_sms_marketing.3')
 AND private.authorization_sedi_grant_eligible(_company,auth.uid(),'company')AND private.commercial_resource_fence(c.company_id,'campaign',c.id,'view')
 AND(l.contatto_id IS NULL OR EXISTS(SELECT 1 FROM public.sms_contacts sc WHERE sc.id=l.contatto_id AND sc.company_id=l.company_id))ORDER BY l.created_at DESC LIMIT 1000;$fn$;
REVOKE ALL ON FUNCTION public.authorization_sms_campaign_receipts(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sms_campaign_receipts(uuid,uuid)TO authenticated;
CREATE FUNCTION public.authorization_sms_message_receipts(_company uuid,_page integer DEFAULT 1,_filters jsonb DEFAULT'{}')
RETURNS TABLE(message jsonb,total_count bigint)LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 WITH source AS(SELECT m.* FROM public.sms_messages m WHERE m.company_id=_company AND _company=public.get_effective_company_id()
 AND public.authorization_sms_granted((SELECT public.authorization_sms_read_context()),_company,'can_view_sms_marketing.3')AND private.authorization_sedi_grant_eligible(_company,auth.uid(),'company')
 AND private.commercial_message_self_allowed(m.company_id,to_jsonb(m),'view')
 AND(coalesce(_filters->>'status','')=''OR m.status=_filters->>'status')AND(coalesce(_filters->>'direction','')=''OR m.direction=_filters->>'direction')
 AND(coalesce(_filters->>'dateFrom','')=''OR m.created_at>=(_filters->>'dateFrom')::timestamptz)AND(coalesce(_filters->>'dateTo','')=''OR m.created_at<=(_filters->>'dateTo')::timestamptz)
 AND(coalesce(_filters->>'search','')=''OR m.to_number ILIKE'%'||(_filters->>'search')||'%'OR m.from_number ILIKE'%'||(_filters->>'search')||'%'OR m.body ILIKE'%'||(_filters->>'search')||'%'))
 SELECT jsonb_build_object('id',s.id,'company_id',s.company_id,'direction',s.direction,'status',s.status,'to_number',s.to_number,'from_number',s.from_number,'body',s.body,'telnyx_id',s.telnyx_id,'trigger_type',s.trigger_type,'trigger_ref',s.trigger_ref,'trigger_entity',s.trigger_entity,'error_message',s.error_message,'sent_at',s.sent_at,'delivered_at',s.delivered_at,'received_at',s.received_at,'created_by',s.created_by,'created_at',s.created_at,'updated_at',s.updated_at),count(*)OVER()FROM source s ORDER BY s.created_at DESC LIMIT 30 OFFSET(greatest(1,least(_page,100000))-1)*30;
$fn$;
REVOKE ALL ON FUNCTION public.authorization_sms_message_receipts(uuid,integer,jsonb)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sms_message_receipts(uuid,integer,jsonb)TO authenticated;
DO $capacity$DECLARE n integer;BEGIN FOR n IN 1..3 LOOP
 EXECUTE format($def$CREATE FUNCTION private.authorization_sms_%s_capacity(_company uuid,_scope text)RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''AS $body$ SELECT jsonb_build_object('domain_allowed',private.authorization_sedi_grant_eligible(_company,auth.uid(),_scope)%s,'legacy_allowed',private.authorization_target_is_administrator(_company,auth.uid())OR public.has_permission_for_company(auth.uid(),'can_view_sms_marketing',_company));$body$;$def$,n,CASE WHEN n IN(1,2)THEN'AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND s.company_id=_company),false)'ELSE''END);
 EXECUTE format('REVOKE ALL ON FUNCTION private.authorization_sms_%s_capacity(uuid,text)FROM PUBLIC,anon,authenticated,service_role',n);
 END LOOP;END $capacity$;
COMMIT;
