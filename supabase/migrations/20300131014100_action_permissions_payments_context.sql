-- Five finite money actions. Existing source consultation, accounting rules,
-- bank rights, accounts, VAT and idempotence remain separate native gates.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_payments_allowed(s jsonb,c uuid,a text,native boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF a<>ALL(ARRAY['can_manage_payments.1','can_manage_payments.2','can_manage_payments.3','can_manage_payments.4','can_manage_payments.5']) THEN RETURN false;END IF;
 RETURN public.authorization_allowed(s,a,c,coalesce(native,false),coalesce(native,false) OR private.authorization_sedi_write_eligible(c,(s->>'user_id')::uuid,'company'),true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_allowed(jsonb,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_payments_native(c uuid,a text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF auth.uid() IS NULL OR public.user_can_access_company(c) IS NOT TRUE OR public.utente_sola_lettura(c) IS NOT FALSE OR public.utente_bloccato() IS NOT FALSE OR public.utente_e_cliente_esterno() IS NOT FALSE THEN RETURN false;END IF;
 IF a IN('can_manage_payments.1','can_manage_payments.3') THEN RETURN public.puo_incassare_fatture(c);END IF;
 IF a IN('can_manage_payments.2','can_manage_payments.4') THEN
  RETURN(public.puo_vedere_costi(auth.uid(),c) OR public.user_can_write_accountant_company(c))
   AND(a='can_manage_payments.2' OR private.puo_gestire_pagamenti_costi(c,true));
 END IF;
 IF a='can_manage_payments.5' THEN
  RETURN public.has_permission_for_company(auth.uid(),'can_manage_payments',c)
   OR public.has_permission_for_company(auth.uid(),'can_reconcile_bank_transactions',c)
   OR public.user_can_write_accountant_company(c);
 END IF;
 RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_native(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_payments_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();s jsonb;c record;a text;r jsonb:='{}';v jsonb;native boolean;allowed boolean;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions p CROSS JOIN LATERAL jsonb_each(coalesce(p.action_permissions->'actions','{}')) x WHERE p.user_id=actor AND x.key LIKE 'can_manage_payments.%' AND x.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN r;END IF;
 s:=private.authorization_build_snapshot(actor,NULL);
 FOR c IN SELECT key,value FROM jsonb_each(s->'companies') LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_each(coalesce(c.value->'policy'->'actions','{}')) x WHERE x.key LIKE 'can_manage_payments.%' AND x.value->>'decision' IS DISTINCT FROM 'inherit') THEN CONTINUE;END IF;
  v:='{}';FOREACH a IN ARRAY ARRAY['can_manage_payments.1','can_manage_payments.2','can_manage_payments.3','can_manage_payments.4','can_manage_payments.5'] LOOP
   native:=private.authorization_payments_native(c.key::uuid,a);allowed:=private.authorization_payments_allowed(s,c.key::uuid,a,native);
   v:=v||jsonb_build_object(a,jsonb_build_object('allowed',allowed,'native',native,'granted',allowed AND c.value->'policy'->'actions'->a->>'decision'='allow','overridden',coalesce(c.value->'policy'->'actions'->a->>'decision'<>'inherit',false)));
  END LOOP;r:=r||jsonb_build_object(c.key,v);
 END LOOP;RETURN r;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_payments_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_payments_context() TO authenticated,service_role;
CREATE FUNCTION public.authorization_payments_write_check(c uuid,a text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();s jsonb;
BEGIN
 IF a<>ALL(ARRAY['can_manage_payments.1','can_manage_payments.2','can_manage_payments.3','can_manage_payments.4','can_manage_payments.5']) THEN RAISE EXCEPTION 'Unknown payment action' USING ERRCODE='22023';END IF;
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions p CROSS JOIN LATERAL jsonb_each(coalesce(p.action_permissions->'actions','{}')) x WHERE p.user_id=actor AND p.company_id=c AND x.key LIKE 'can_manage_payments.%' AND x.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN true;END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||c::text,0));
 PERFORM 1 FROM public.profiles WHERE id=actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=actor AND company_id=c FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=actor AND company_id=c FOR SHARE;
 s:=private.authorization_build_snapshot(actor,c);
 IF public.utente_sola_lettura(c) OR NOT private.authorization_payments_allowed(s,c,a,private.authorization_payments_native(c,a)) THEN RAISE EXCEPTION 'Payment operation denied' USING ERRCODE='42501';END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_payments_write_check(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_payments_write_check(uuid,text) TO authenticated,service_role;
COMMIT;
