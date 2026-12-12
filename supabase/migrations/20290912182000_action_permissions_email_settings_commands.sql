-- Semantic sender/DNS grants. Direct table writes retain every native policy.
-- Registry metadata is not activated here.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_email_settings_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope IN('legacy','company')
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false))
 AND CASE WHEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
  AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
 THEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
  AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())
  AND m.access_role::text IN('company_admin','company_staff','salesperson','call_center'))
 ELSE EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=_actor
  AND(r.role::text='super_admin' OR(p.company_id=_company AND r.role::text IN('company_admin','company_staff','salesperson','call_center')))) END;
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_settings_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_email_settings_allowed(_company uuid,_actor uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE legacy boolean;snapshot jsonb;rule jsonb;domain boolean;
BEGIN
 IF _actor IS NULL OR _company IS NULL OR _action NOT IN('email_caselle.4','email_caselle.5')
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=_actor AND NOT is_blocked) THEN RETURN false;END IF;
 legacy:=private.authorization_target_is_administrator(_company,_actor)
  OR(public.has_permission_for_company(_actor,'can_view_marketing_email',_company)
   AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company),false));
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company
  AND s.action_permissions->'actions'->_action->>'decision' IS DISTINCT FROM 'inherit'
  AND s.action_permissions->'actions' ? _action) THEN RETURN coalesce(legacy,false);END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 rule:=snapshot->'companies'->_company::text->'policy'->'actions'->_action;
 domain:=CASE WHEN rule->>'decision'='allow'
  THEN private.authorization_email_settings_eligible(_company,_actor,rule->>'scope') ELSE true END;
 RETURN public.authorization_allowed(snapshot,_action,_company,legacy,domain,true,NULL);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_settings_allowed(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_email_settings_check(_company uuid,_actor uuid,_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_settings_allowed(_company,_actor,_action); $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_settings_check(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_settings_check(uuid,uuid,text) TO service_role;

CREATE FUNCTION public.authorization_email_preferences_save(_company uuid,_patch jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();saved public.company_email_preferences;entry public.company_email_preferences;selected_domain uuid;
BEGIN
 IF NOT public.user_can_access_company(_company) OR public.utente_e_cliente_esterno() THEN
  RAISE EXCEPTION 'Email sender company unavailable' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_email_write_context(_company);
 IF NOT private.authorization_email_settings_allowed(_company,actor,'email_caselle.4') THEN
  RAISE EXCEPTION 'Email sender operation denied' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(_patch) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(_patch)k WHERE k<>ALL(ARRAY[
  'logo_url','primary_color','secondary_color','footer_text','footer_show_powered_by','sender_name','sender_prefix',
  'reply_to_email','transactional_domain_id','marketing_domain_id','unsubscribe_footer_html'])) THEN
  RAISE EXCEPTION 'Invalid email sender fields' USING ERRCODE='22023';END IF;
 SELECT * INTO saved FROM public.company_email_preferences WHERE company_id=_company FOR UPDATE;
 entry:=jsonb_populate_record(NULL::public.company_email_preferences,
  jsonb_build_object('company_id',_company,'primary_color','#1E3A5F','secondary_color','#F97316',
   'footer_show_powered_by',true,'sender_prefix','no-reply','reply_to_email','')
  ||CASE WHEN saved.company_id IS NULL THEN '{}'::jsonb ELSE to_jsonb(saved) END||_patch||jsonb_build_object('company_id',_company));
 IF entry.primary_color !~ '^#[0-9A-Fa-f]{6}$' OR entry.secondary_color !~ '^#[0-9A-Fa-f]{6}$'
  OR entry.sender_prefix !~ '^[a-z0-9._-]{1,30}$' OR entry.reply_to_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  OR coalesce(entry.logo_url,'')<>'' AND entry.logo_url !~* '^https://.+'
  OR coalesce(btrim(entry.unsubscribe_footer_html),'')<>'' AND strpos(entry.unsubscribe_footer_html,'{{unsubscribe_url}}')=0 THEN
  RAISE EXCEPTION 'Invalid email sender values' USING ERRCODE='22023';END IF;
 FOREACH selected_domain IN ARRAY ARRAY[entry.transactional_domain_id,entry.marketing_domain_id] LOOP
  IF selected_domain IS NOT NULL THEN
   PERFORM 1 FROM public.company_email_domains d WHERE d.id=selected_domain AND d.company_id=_company FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Email domain unavailable' USING ERRCODE='42501';END IF;
  END IF;
 END LOOP;
 INSERT INTO public.company_email_preferences(company_id,logo_url,primary_color,secondary_color,footer_text,footer_show_powered_by,
  sender_name,sender_prefix,reply_to_email,transactional_domain_id,marketing_domain_id,unsubscribe_footer_html)
 VALUES(_company,entry.logo_url,upper(entry.primary_color),upper(entry.secondary_color),entry.footer_text,entry.footer_show_powered_by,
  entry.sender_name,entry.sender_prefix,entry.reply_to_email,entry.transactional_domain_id,entry.marketing_domain_id,entry.unsubscribe_footer_html)
 ON CONFLICT(company_id)DO UPDATE SET logo_url=excluded.logo_url,primary_color=excluded.primary_color,
  secondary_color=excluded.secondary_color,footer_text=excluded.footer_text,footer_show_powered_by=excluded.footer_show_powered_by,
  sender_name=excluded.sender_name,sender_prefix=excluded.sender_prefix,reply_to_email=excluded.reply_to_email,
  transactional_domain_id=excluded.transactional_domain_id,marketing_domain_id=excluded.marketing_domain_id,
  unsubscribe_footer_html=excluded.unsubscribe_footer_html;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_preferences_save(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_preferences_save(uuid,jsonb) TO authenticated;

CREATE FUNCTION private.authorization_email_sender_delegation_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('domain_allowed',private.authorization_email_settings_eligible(_company,auth.uid(),_scope)
   AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=auth.uid() AND s.company_id=_company),false),
  'legacy_allowed',private.authorization_target_is_administrator(_company,auth.uid())
   OR public.has_permission_for_company(auth.uid(),'can_view_marketing_email',_company));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_sender_delegation_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_dns_delegation_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_sender_delegation_capacity(_company,_scope); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_dns_delegation_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
