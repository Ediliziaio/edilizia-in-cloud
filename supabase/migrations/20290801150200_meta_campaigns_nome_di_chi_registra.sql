CREATE OR REPLACE FUNCTION public.log_meta_campaign_action()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_action TEXT;
  v_user_name TEXT;
  v_changes JSONB := '{}'::jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'created';
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      v_action := CASE NEW.status
        WHEN 'published' THEN 'published'
        WHEN 'active' THEN 'activated'
        WHEN 'paused' THEN 'paused'
        WHEN 'archived' THEN 'archived'
        WHEN 'review' THEN 'submitted_for_approval'
        WHEN 'error' THEN 'errored'
        ELSE 'status_changed'
      END;
      v_changes := jsonb_build_object('status', jsonb_build_object('old', OLD.status, 'new', NEW.status));
    ELSE
      RETURN NEW;
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  SELECT nullif(trim(concat_ws(' ', first_name, last_name)), '')
    INTO v_user_name
    FROM public.profiles WHERE id = auth.uid() LIMIT 1;

  INSERT INTO public.ad_audit_log (
    company_id, entity_type, entity_id, entity_name,
    action, performed_by, performed_by_name, is_automatic, changes
  )
  VALUES (
    NEW.company_id, 'meta_campaign', NEW.id, NEW.name,
    v_action, auth.uid(), v_user_name,
    auth.uid() IS NULL, v_changes
  );

  RETURN NEW;
END;
$function$;