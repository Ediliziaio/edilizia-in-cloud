-- Keep native pagination/filtering/summary contracts and RLS. Authorized users
-- must not sort/filter/sum a protected satellite value as a fictitious zero.
CREATE FUNCTION public.commercial_can_read_amount(p_company_id uuid,p_opportunity_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE pip uuid;
BEGIN
 SELECT pipeline_id INTO pip FROM public.marketing_opportunities WHERE company_id=p_company_id AND id=p_opportunity_id;IF NOT FOUND THEN RETURN false;END IF;
 IF private.commercial_system_writer() THEN RETURN true;END IF;
 RETURN private.commercial_opportunity_visible(auth.uid(),p_company_id,p_opportunity_id) AND coalesce((private.commercial_decision(auth.uid(),p_company_id,'pipeline',pip,'view_values')->>'allowed')::boolean,false);
END $$;
REVOKE ALL ON FUNCTION public.commercial_can_read_amount(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_can_read_amount(uuid,uuid) TO authenticated,service_role;
GRANT SELECT ON public.commercial_opportunity_values TO authenticated;
CREATE POLICY commercial_authorized_amount ON public.commercial_opportunity_values FOR SELECT TO authenticated USING(public.commercial_can_read_amount(company_id,opportunity_id));
DO $$ DECLARE cols text;BEGIN
 SELECT string_agg(CASE WHEN attname='value' THEN 'coalesce(s.value,o.value) AS value' ELSE format('o.%I',attname) END,',' ORDER BY attnum) INTO cols FROM pg_attribute WHERE attrelid='public.marketing_opportunities'::regclass AND attnum>0 AND NOT attisdropped;
 EXECUTE 'CREATE VIEW public.commercial_opportunity_source WITH(security_invoker=true) AS SELECT '||cols||' FROM public.marketing_opportunities o LEFT JOIN public.commercial_opportunity_values s ON s.company_id=o.company_id AND s.opportunity_id=o.id';
END $$;
REVOKE ALL ON public.commercial_opportunity_source FROM PUBLIC,anon;
GRANT SELECT ON public.commercial_opportunity_source TO authenticated,service_role;
CREATE FUNCTION public.commercial_guard_opportunity_filter(p_pipeline uuid,p_filters jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE company uuid;
BEGIN
 SELECT company_id INTO company FROM public.marketing_pipelines WHERE id=p_pipeline;
 IF NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company AND resource_type='pipeline' AND resource_id=p_pipeline) THEN RETURN true;END IF;
 IF NOT public.commercial_can_access(company,'pipeline',p_pipeline,'view') THEN RETURN false;END IF;
 IF (nullif(btrim(p_filters->>'valore_min'),'') IS NOT NULL OR nullif(btrim(p_filters->>'valore_max'),'') IS NOT NULL OR p_filters->>'__commercial_order'='value') AND NOT public.commercial_can_access(company,'pipeline',p_pipeline,'view_values') THEN RAISE EXCEPTION 'Economic filters are unavailable for this pipeline' USING ERRCODE='42501';END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.commercial_guard_opportunity_filter(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_guard_opportunity_filter(uuid,jsonb) TO authenticated,service_role;
CREATE FUNCTION public.commercial_native_amounts_allowed(p_pipeline uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE company uuid;
BEGIN
 SELECT company_id INTO company FROM public.marketing_pipelines WHERE id=p_pipeline;
 IF NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company AND resource_type='pipeline' AND resource_id=p_pipeline) OR NOT public.commercial_can_access(company,'pipeline',p_pipeline,'view') THEN RETURN true;END IF;
 RETURN public.commercial_can_access(company,'pipeline',p_pipeline,'view_values');
END $$;
REVOKE ALL ON FUNCTION public.commercial_native_amounts_allowed(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_native_amounts_allowed(uuid) TO authenticated,service_role;
DO $$DECLARE signature text;fn regprocedure;body text;patched text;BEGIN
 FOREACH signature IN ARRAY ARRAY['opportunita_filtrate(uuid,jsonb)','opportunita_schede(uuid[])'] LOOP
  fn:=to_regprocedure('public.'||signature);IF fn IS NULL THEN CONTINUE;END IF;body:=pg_get_functiondef(fn);
  IF body ILIKE '%SECURITY DEFINER%' OR body NOT LIKE '%public.marketing_opportunities%' THEN RAISE EXCEPTION 'Unexpected native opportunity read model: %',signature;END IF;
  patched:=replace(body,'public.marketing_opportunities','public.commercial_opportunity_source');
  IF signature='opportunita_filtrate(uuid,jsonb)' THEN
   IF patched NOT LIKE '%where o.pipeline_id = p_pipeline%' THEN RAISE EXCEPTION 'Native filter predicate changed';END IF;
   patched:=replace(patched,'where o.pipeline_id = p_pipeline','where o.pipeline_id = p_pipeline AND public.commercial_guard_opportunity_filter(p_pipeline,p_filtri)');
  END IF;
  EXECUTE patched;
 END LOOP;
 FOREACH signature IN ARRAY ARRAY['opportunita_pagina(uuid,jsonb,uuid,text,text,integer,integer)','opportunita_kanban(uuid,jsonb,uuid[],text,text,integer)'] LOOP
  fn:=to_regprocedure('public.'||signature);IF fn IS NULL THEN CONTINUE;END IF;body:=pg_get_functiondef(fn);
  IF body ILIKE '%SECURITY DEFINER%' THEN RAISE EXCEPTION 'Unexpected elevated native paging model';END IF;
  patched:=regexp_replace(body,'\mBEGIN\M',E'BEGIN\n PERFORM public.commercial_guard_opportunity_filter(p_pipeline,coalesce(p_filtri,\'{}\'::jsonb)||jsonb_build_object(\'__commercial_order\',p_ordine));','i');
  IF patched=body THEN RAISE EXCEPTION 'Native paging guard could not be installed';END IF;EXECUTE patched;
 END LOOP;
 fn:=to_regprocedure('public.opportunita_riepilogo(uuid,jsonb)');IF fn IS NOT NULL THEN
  body:=pg_get_functiondef(fn);IF body NOT LIKE '%return v_riepilogo;%' OR body ILIKE '%SECURITY DEFINER%' THEN RAISE EXCEPTION 'Native summary contract changed';END IF;
  patched:=replace(body,'return v_riepilogo;',E'IF NOT public.commercial_native_amounts_allowed(p_pipeline) THEN\n v_riepilogo:=v_riepilogo||jsonb_build_object(\'valore_pipeline\',NULL,\'valore_ponderato\',NULL,\'valore_vinto\',NULL,\'per_fase\',(SELECT coalesce(jsonb_object_agg(key,value||jsonb_build_object(\'valore\',NULL)),\'{}\') FROM jsonb_each(coalesce(v_riepilogo->\'per_fase\',\'{}\'))));\n END IF;\n return v_riepilogo;');EXECUTE patched;
 END IF;
END $$;
