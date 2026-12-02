-- Feature switches govern new configuration; established ACL protection remains
-- authoritative even when a feature is switched off.
DO $$DECLARE signature regprocedure;body text;marker text;BEGIN
 signature:='public.commercial_save_resource_access(uuid,text,uuid,jsonb)'::regprocedure;
 body:=pg_get_functiondef(signature);
 marker:='IF NOT private.commercial_feature_enabled(p_company_id,''crm_advanced_access'') THEN RAISE EXCEPTION ''Advanced commercial access is disabled'' USING ERRCODE=''42501'';END IF;';
 IF strpos(body,marker)=0 THEN RAISE EXCEPTION 'Resource feature contract changed';END IF;
 EXECUTE replace(body,marker,marker||E'\n IF p_resource_type=''calendar'' AND NOT private.commercial_feature_enabled(p_company_id,''crm_private_calendars'') THEN RAISE EXCEPTION ''Private calendar configuration is disabled'' USING ERRCODE=''42501'';END IF;');
END $$;
DO $$DECLARE signature regprocedure;body text;marker text;BEGIN
 signature:='private.commercial_validate_booking_config()'::regprocedure;body:=pg_get_functiondef(signature);marker:='NEW.booking_settings:=s;';
 IF strpos(body,marker)=0 THEN RAISE EXCEPTION 'Booking feature contract changed';END IF;
 EXECUTE replace(body,marker,marker||E'\n IF NOT private.commercial_feature_enabled(NEW.company_id,''crm_booking_branding'') AND EXISTS(SELECT 1 FROM unnest(ARRAY[''logo_url'',''hero_image_url'']) asset WHERE nullif(s->''branding''->>asset,'''') IS NOT NULL AND (TG_OP=''INSERT'' OR s->''branding''->>asset IS DISTINCT FROM OLD.booking_settings->''branding''->>asset)) THEN RAISE EXCEPTION ''Advanced booking branding is disabled'' USING ERRCODE=''42501'';END IF;');
END $$;
-- Publishing an advanced calendar can make a previously public resource private
-- before its first explicit ACL. Revoke active caches and rendered proofs then,
-- and when the tenant's feature configuration changes.
CREATE FUNCTION private.commercial_configuration_epoch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE current_doc jsonb;previous_doc jsonb;company uuid;feature text;
BEGIN
 IF TG_OP='DELETE' THEN current_doc:=to_jsonb(OLD);ELSE current_doc:=to_jsonb(NEW);END IF;
 IF TG_OP='UPDATE' THEN previous_doc:=to_jsonb(OLD);END IF;
 IF TG_TABLE_NAME='platform_feature_flags' THEN
  feature:=current_doc->>'key';IF feature NOT LIKE 'crm_%' THEN RETURN NULL;END IF;
  IF TG_OP='UPDATE' AND current_doc->'default_value' IS NOT DISTINCT FROM previous_doc->'default_value' THEN RETURN NULL;END IF;
  INSERT INTO public.commercial_access_revisions(company_id,revision) SELECT id,1 FROM public.companies ORDER BY id ON CONFLICT(company_id)DO UPDATE SET revision=public.commercial_access_revisions.revision+1,updated_at=now();RETURN NULL;
 END IF;
 IF TG_TABLE_NAME='company_feature_overrides' AND current_doc->>'feature_key' NOT LIKE 'crm_%' THEN RETURN NULL;END IF;
 IF TG_OP='UPDATE' AND current_doc=previous_doc THEN RETURN NULL;END IF;
 company:=private.commercial_uuid(current_doc->>'company_id');
 IF TG_TABLE_NAME='marketing_calendars' AND TG_OP='UPDATE' AND (current_doc->'booking_settings') IS NOT DISTINCT FROM (previous_doc->'booking_settings') AND (current_doc->'booking_pipeline_id') IS NOT DISTINCT FROM(previous_doc->'booking_pipeline_id') AND (current_doc->'booking_stage_id') IS NOT DISTINCT FROM(previous_doc->'booking_stage_id') AND (current_doc->'booking_sede_id') IS NOT DISTINCT FROM(previous_doc->'booking_sede_id') THEN RETURN NULL;END IF;
 INSERT INTO public.commercial_access_revisions(company_id,revision) SELECT company,1 WHERE company IS NOT NULL ON CONFLICT(company_id)DO UPDATE SET revision=public.commercial_access_revisions.revision+1,updated_at=now();RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.commercial_configuration_epoch() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER commercial_booking_visibility_epoch AFTER UPDATE OF booking_settings,booking_pipeline_id,booking_stage_id,booking_sede_id ON public.marketing_calendars FOR EACH ROW EXECUTE FUNCTION private.commercial_configuration_epoch();
CREATE TRIGGER commercial_tenant_features_epoch AFTER INSERT OR UPDATE OR DELETE ON public.company_feature_overrides FOR EACH ROW EXECUTE FUNCTION private.commercial_configuration_epoch();
CREATE TRIGGER commercial_global_features_epoch AFTER INSERT OR UPDATE OR DELETE ON public.platform_feature_flags FOR EACH ROW EXECUTE FUNCTION private.commercial_configuration_epoch();
