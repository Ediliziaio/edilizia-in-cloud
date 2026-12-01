-- A late contact association must not turn an old message into a new reply.
CREATE FUNCTION public.company_whatsapp_event_source_time()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE source_time timestamptz; message_id uuid; source_provider text; direction_name text;
BEGIN
 IF NEW.trigger_event NOT IN('company_whatsapp_locale_message_received','company_whatsapp_locale_message_sent','company_whatsapp_meta_message_received','company_whatsapp_meta_message_sent') OR coalesce(NEW.payload->'redacted'='true'::jsonb,false) THEN RETURN NEW; END IF;
 IF coalesce(NEW.payload->>'message_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
 message_id:=(NEW.payload->>'message_id')::uuid;
 source_provider:=CASE WHEN NEW.trigger_event LIKE 'company_whatsapp_locale_%' THEN 'openwa' ELSE 'meta' END;
 IF NEW.payload->>'provider' IS DISTINCT FROM source_provider THEN RETURN NULL; END IF;
 direction_name:=CASE WHEN NEW.trigger_event LIKE '%_received' THEN 'inbound' ELSE 'outbound' END;
 IF source_provider='openwa' THEN
  SELECT m.created_at INTO source_time FROM company_openwa_messages m WHERE m.id=message_id AND m.company_id=NEW.company_id AND m.direction=direction_name FOR KEY SHARE;
 ELSIF to_regclass('public.whatsapp_messages') IS NOT NULL THEN
  EXECUTE 'SELECT created_at FROM public.whatsapp_messages WHERE id=$1 AND company_id=$2 AND direction=$3 FOR KEY SHARE' INTO source_time USING message_id,NEW.company_id,direction_name;
 END IF;
 IF source_time IS NULL THEN RETURN NULL; END IF;
 NEW.created_at:=source_time;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.company_whatsapp_event_source_time() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_whatsapp_event_source_time() TO service_role;
CREATE TRIGGER company_whatsapp_event_source_time BEFORE INSERT OR UPDATE OF payload,trigger_event ON public.automation_trigger_events FOR EACH ROW EXECUTE FUNCTION public.company_whatsapp_event_source_time();
