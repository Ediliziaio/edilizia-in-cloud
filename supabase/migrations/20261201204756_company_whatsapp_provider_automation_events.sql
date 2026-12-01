-- Provider-specific events coexist with legacy WhatsApp events. Never rewrite a flow.
CREATE TABLE public.company_whatsapp_automation_event_keys (
 company_id uuid NOT NULL,
 provider text NOT NULL CHECK(provider IN ('meta','openwa')),
 message_id uuid NOT NULL,
 trigger_event text NOT NULL,
 event_id uuid NOT NULL DEFAULT gen_random_uuid(),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,provider,message_id,trigger_event)
);
ALTER TABLE public.company_whatsapp_automation_event_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_whatsapp_automation_event_keys FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.company_whatsapp_automation_event_keys TO service_role;
CREATE POLICY service_only ON public.company_whatsapp_automation_event_keys TO service_role USING(true) WITH CHECK(true);

CREATE FUNCTION public.company_whatsapp_provider_automation_event()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
 provider_name text; event_name text; event_key uuid; message_record jsonb;
 session_key text; message_text text; sender text; recipient text; opted_out boolean; owner_matches boolean;
BEGIN
 message_record:=to_jsonb(NEW);
 IF NEW.contact_id IS NULL OR NOT EXISTS(SELECT 1 FROM marketing_contacts c WHERE c.id=NEW.contact_id AND c.company_id=NEW.company_id) THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='company_openwa_messages' THEN
  provider_name:='openwa';
  IF NEW.chat_id !~ '^[0-9]+@c[.]us$' THEN RETURN NEW; END IF;
  IF NOT EXISTS(SELECT 1 FROM company_openwa_sessions s JOIN company_openwa_access a ON a.company_id=s.company_id JOIN companies c ON c.id=s.company_id
   WHERE s.id=NEW.session_id AND s.company_id=NEW.company_id AND s.identity_verified AND s.revoked_at IS NULL AND NOT s.revocation_pending
    AND a.enabled AND NOT a.suspended AND c.status IN ('active','trial','free')) THEN RETURN NEW; END IF;
  IF NEW.direction='inbound' AND NEW.status='received' THEN event_name:='company_whatsapp_locale_message_received';
  ELSIF NEW.direction='outbound' AND NEW.status IN ('sent','delivered','read') THEN event_name:='company_whatsapp_locale_message_sent';
  ELSE RETURN NEW; END IF;
  session_key:=NEW.session_id::text; message_text:=NEW.body; sender:=CASE WHEN NEW.direction='inbound' THEN NEW.chat_id ELSE NULL END;
  recipient:=CASE WHEN NEW.direction='outbound' THEN NEW.chat_id ELSE NULL END;
  opted_out:=public.company_openwa_is_suppressed(NEW.company_id,regexp_replace(NEW.chat_id,'[^0-9]','','g'));
 ELSE
  provider_name:='meta';
  IF message_record->>'wa_number_id' IS NOT NULL THEN
   IF to_regclass('public.ai_whatsapp_numbers') IS NULL THEN RETURN NEW; END IF;
   EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.ai_whatsapp_numbers WHERE id=$1::uuid AND company_id=$2::uuid)' INTO owner_matches USING message_record->>'wa_number_id',NEW.company_id;
   IF NOT owner_matches THEN RETURN NEW; END IF;
  ELSIF message_record->>'session_id' IS NULL THEN RETURN NEW;
  END IF;
  IF message_record->>'session_id' IS NOT NULL THEN
   IF to_regclass('public.whatsapp_sessions') IS NULL THEN RETURN NEW; END IF;
   EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.whatsapp_sessions WHERE id=$1::uuid AND company_id=$2::uuid)' INTO owner_matches USING message_record->>'session_id',NEW.company_id;
   IF NOT owner_matches THEN RETURN NEW; END IF;
  END IF;
  IF NEW.direction='inbound' THEN event_name:='company_whatsapp_meta_message_received';
  ELSIF NEW.direction='outbound' AND message_record->>'delivery_status' IN ('sent','delivered','read') THEN event_name:='company_whatsapp_meta_message_sent';
  ELSE RETURN NEW; END IF;
  session_key:=coalesce(message_record->>'wa_number_id',message_record->>'session_id');
  message_text:=message_record->>'content_text';sender:=message_record->>'from_phone';recipient:=message_record->>'to_phone';
  SELECT coalesce(c.optout_whatsapp,false) INTO opted_out FROM marketing_contacts c WHERE c.id=NEW.contact_id AND c.company_id=NEW.company_id;
 END IF;
 INSERT INTO company_whatsapp_automation_event_keys(company_id,provider,message_id,trigger_event)
 VALUES(NEW.company_id,provider_name,NEW.id,event_name) ON CONFLICT DO NOTHING RETURNING event_id INTO event_key;
 IF event_key IS NULL THEN RETURN NEW; END IF;
 INSERT INTO automation_trigger_events(id,company_id,trigger_event,entity_id,entity_type,payload)
 VALUES(event_key,NEW.company_id,event_name,NEW.contact_id::text,'contact',jsonb_build_object(
  'provider',provider_name,'channel',CASE WHEN provider_name='openwa' THEN 'company_whatsapp_locale' ELSE 'whatsapp_meta' END,
  'message_id',NEW.id,'session_id',session_key,'wa_number_id',CASE WHEN provider_name='meta' THEN session_key ELSE NULL END,
  'from',sender,'to',recipient,'message',message_text,'optout',coalesce(opted_out,false),
  'messaggio',jsonb_build_object('id',NEW.id,'testo',message_text,'mittente',sender),
  'contatto',jsonb_build_object('id',NEW.contact_id)));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.company_whatsapp_provider_automation_event() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_whatsapp_provider_automation_event() TO service_role;
-- Ensure Meta event columns exist during chronological migration replay.
ALTER TABLE IF EXISTS public.whatsapp_messages
 ADD COLUMN IF NOT EXISTS contact_id uuid,
 ADD COLUMN IF NOT EXISTS delivery_status text;

CREATE TRIGGER company_openwa_provider_automation_event AFTER INSERT OR UPDATE OF status,contact_id ON public.company_openwa_messages
 FOR EACH ROW EXECUTE FUNCTION public.company_whatsapp_provider_automation_event();
DO $$ BEGIN
 IF to_regclass('public.whatsapp_messages') IS NOT NULL THEN
  EXECUTE 'CREATE TRIGGER whatsapp_meta_provider_automation_event AFTER INSERT OR UPDATE OF delivery_status,contact_id ON public.whatsapp_messages FOR EACH ROW EXECUTE FUNCTION public.company_whatsapp_provider_automation_event()';
 END IF;
END $$;

-- Retention must redact derived payloads in the same transaction as the original.
-- Keep opaque keys so late receipt retries cannot recreate an already purged event.
CREATE FUNCTION public.company_whatsapp_redact_provider_events()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE provider_name text;
BEGIN
 provider_name:=CASE WHEN TG_TABLE_NAME='company_openwa_messages' THEN 'openwa' ELSE 'meta' END;
 UPDATE automation_trigger_events e SET payload=jsonb_build_object('provider',provider_name,'message_id',OLD.id,'redacted',true),processed=true
 FROM company_whatsapp_automation_event_keys k
 WHERE k.company_id=OLD.company_id AND k.provider=provider_name AND k.message_id=OLD.id AND e.id=k.event_id AND e.company_id=k.company_id;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.company_whatsapp_redact_provider_events() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_whatsapp_redact_provider_events() TO service_role;
CREATE TRIGGER company_openwa_redact_provider_events AFTER DELETE ON public.company_openwa_messages
 FOR EACH ROW EXECUTE FUNCTION public.company_whatsapp_redact_provider_events();
DO $$ BEGIN
 IF to_regclass('public.whatsapp_messages') IS NOT NULL THEN
  EXECUTE 'CREATE TRIGGER whatsapp_meta_redact_provider_events AFTER DELETE ON public.whatsapp_messages FOR EACH ROW EXECUTE FUNCTION public.company_whatsapp_redact_provider_events()';
 END IF;
END $$;

-- Redact automation history derived from the same message as well.
CREATE OR REPLACE FUNCTION public.company_whatsapp_redact_provider_events()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE provider_name text; opaque jsonb; run_ids uuid[]:=ARRAY[]::uuid[];
BEGIN
 provider_name:=CASE WHEN TG_TABLE_NAME='company_openwa_messages' THEN 'openwa' ELSE 'meta' END;
 opaque:=jsonb_build_object('provider',provider_name,'message_id',OLD.id,'redacted',true);
 UPDATE automation_trigger_events e SET payload=opaque,processed=true FROM company_whatsapp_automation_event_keys k
 WHERE k.company_id=OLD.company_id AND k.provider=provider_name AND k.message_id=OLD.id AND e.id=k.event_id AND e.company_id=k.company_id;
 IF to_regclass('public.flow_execution_runs') IS NOT NULL THEN
  EXECUTE 'SELECT coalesce(array_agg(DISTINCT enrollment_id) FILTER(WHERE enrollment_id IS NOT NULL),ARRAY[]::uuid[]) FROM public.flow_execution_runs WHERE company_id=$1 AND trigger_data->''payload''->>''message_id''=$2 AND trigger_data->''payload''->>''provider''=$3'
   INTO run_ids USING OLD.company_id,OLD.id::text,provider_name;
  EXECUTE 'UPDATE public.flow_execution_runs SET trigger_data=jsonb_build_object(''payload'',$1) WHERE company_id=$2 AND trigger_data->''payload''->>''message_id''=$3 AND trigger_data->''payload''->>''provider''=$4' USING opaque,OLD.company_id,OLD.id::text,provider_name;
 END IF;
 IF to_regclass('public.automation_queue') IS NOT NULL THEN
  EXECUTE 'UPDATE public.automation_queue SET context_json=jsonb_build_object(''payload'',$1),status=CASE WHEN status IN(''pending'',''processing'',''waiting'') THEN ''cancelled'' ELSE status END WHERE company_id=$2 AND ((context_json->''payload''->>''message_id''=$3 AND context_json->''payload''->>''provider''=$4) OR enrollment_id=ANY($5))' USING opaque,OLD.company_id,OLD.id::text,provider_name,run_ids;
 END IF;
 IF to_regclass('public.automation_enrollments') IS NOT NULL AND cardinality(run_ids)>0 THEN
  EXECUTE 'UPDATE public.automation_enrollments SET status=''canceled'' WHERE company_id=$1 AND id=ANY($2) AND status IN(''active'',''waiting'',''paused'')' USING OLD.company_id,run_ids;
 END IF;
 IF to_regclass('public.automation_execution_log') IS NOT NULL THEN
  EXECUTE 'UPDATE public.automation_execution_log SET input_json=jsonb_build_object(''payload'',$1),output_json=''{}''::jsonb WHERE company_id=$2 AND ((input_json->''payload''->>''message_id''=$3 AND input_json->''payload''->>''provider''=$4) OR enrollment_id=ANY($5))' USING opaque,OLD.company_id,OLD.id::text,provider_name,run_ids;
 END IF;
 RETURN OLD;
END $$;

-- A worker that had already read an event cannot recreate its erased payload.
CREATE FUNCTION public.company_whatsapp_guard_automation_payload()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE doc jsonb; payload jsonb; source_id text; source_provider text; present boolean; opaque jsonb; locked_source uuid;
BEGIN
 doc:=to_jsonb(NEW);
 payload:=CASE TG_TABLE_NAME WHEN 'automation_queue' THEN doc->'context_json'->'payload' WHEN 'flow_execution_runs' THEN doc->'trigger_data'->'payload' ELSE doc->'input_json'->'payload' END;
 IF (payload IS NULL OR payload->>'message_id' IS NULL) AND TG_TABLE_NAME='automation_execution_log' AND to_regclass('public.flow_execution_runs') IS NOT NULL THEN
  EXECUTE 'SELECT trigger_data->''payload'' FROM public.flow_execution_runs WHERE enrollment_id=$1::uuid AND company_id=$2::uuid ORDER BY started_at DESC LIMIT 1' INTO payload USING doc->>'enrollment_id',doc->>'company_id';
 END IF;
 source_id:=payload->>'message_id';source_provider:=payload->>'provider';
 IF source_provider IS NULL OR source_provider NOT IN('meta','openwa') OR source_id IS NULL OR source_id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NEW; END IF;
 IF source_provider='openwa' THEN SELECT id INTO locked_source FROM company_openwa_messages WHERE id=source_id::uuid AND company_id=NEW.company_id FOR KEY SHARE; present:=locked_source IS NOT NULL;
 ELSIF to_regclass('public.whatsapp_messages') IS NOT NULL THEN EXECUTE 'SELECT id FROM public.whatsapp_messages WHERE id=$1::uuid AND company_id=$2::uuid FOR KEY SHARE' INTO locked_source USING source_id,NEW.company_id;present:=locked_source IS NOT NULL;
 ELSE present:=false; END IF;
 IF present THEN RETURN NEW; END IF;
 opaque:=jsonb_build_object('provider',source_provider,'message_id',source_id,'redacted',true);
 IF TG_TABLE_NAME='automation_queue' THEN NEW:=jsonb_populate_record(NEW,jsonb_build_object('context_json',jsonb_build_object('payload',opaque),'status',CASE WHEN doc->>'status' IN('pending','processing','waiting') THEN 'cancelled' ELSE doc->>'status' END));
 ELSIF TG_TABLE_NAME='flow_execution_runs' THEN NEW:=jsonb_populate_record(NEW,jsonb_build_object('trigger_data',jsonb_build_object('payload',opaque),'status',CASE WHEN doc->>'status'='running' THEN 'error' ELSE doc->>'status' END));
 ELSE NEW:=jsonb_populate_record(NEW,jsonb_build_object('input_json',jsonb_build_object('payload',opaque),'output_json','{}'::jsonb)); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.company_whatsapp_guard_automation_payload() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_whatsapp_guard_automation_payload() TO service_role;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['automation_queue','flow_execution_runs','automation_execution_log'] LOOP
  IF to_regclass('public.'||t) IS NOT NULL THEN EXECUTE format('CREATE TRIGGER company_whatsapp_guard_payload BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.company_whatsapp_guard_automation_payload()',t); END IF;
 END LOOP;
END $$;
