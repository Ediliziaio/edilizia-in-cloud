-- Additive, opt-in booking configuration. Legacy calendars retain existing behavior.
SET LOCAL lock_timeout='3s';
CREATE SCHEMA IF NOT EXISTS private;
ALTER TABLE public.sedi ADD COLUMN IF NOT EXISTS booking_capacity integer NOT NULL DEFAULT 1 CHECK(booking_capacity BETWEEN 1 AND 100);
ALTER TABLE public.marketing_calendars
 ADD COLUMN IF NOT EXISTS booking_pipeline_id uuid REFERENCES public.marketing_pipelines(id),
 ADD COLUMN IF NOT EXISTS booking_stage_id uuid REFERENCES public.marketing_pipeline_stages(id),
 ADD COLUMN IF NOT EXISTS booking_sede_id uuid REFERENCES public.sedi(id),
 ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Europe/Rome',
 ADD COLUMN IF NOT EXISTS booking_settings jsonb;
ALTER TABLE public.appointments
 ADD COLUMN IF NOT EXISTS booking_version integer NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS booking_reserved_user_id uuid,
 ADD COLUMN IF NOT EXISTS booking_pending_assignment boolean NOT NULL DEFAULT false;
ALTER TABLE public.google_calendar_event_map ADD COLUMN IF NOT EXISTS connection_id uuid;
ALTER TABLE public.apple_calendar_event_map ADD COLUMN IF NOT EXISTS connection_id uuid;
CREATE INDEX IF NOT EXISTS commercial_booking_calendar_sede ON public.marketing_calendars(company_id,booking_sede_id) WHERE booking_settings IS NOT NULL;
CREATE INDEX IF NOT EXISTS commercial_booking_reserved_person ON public.appointments(company_id,booking_reserved_user_id,appointment_date) WHERE booking_reserved_user_id IS NOT NULL;
CREATE TABLE private.commercial_booking_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),calendar_id uuid NOT NULL REFERENCES public.marketing_calendars(id),
 request_key text NOT NULL CHECK(length(request_key) BETWEEN 16 AND 160),request_digest text NOT NULL,
 appointment_id uuid NOT NULL UNIQUE REFERENCES public.appointments(id) ON DELETE CASCADE,
 token_hash text NOT NULL UNIQUE,token_ciphertext text NOT NULL,token_expires_at timestamptz NOT NULL,
 token_actions text[] NOT NULL DEFAULT ARRAY['view','slots','cancel','reschedule'],
 privacy jsonb NOT NULL DEFAULT '{}',custom_fields jsonb NOT NULL DEFAULT '{}',attribution jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(calendar_id,request_key)
);
CREATE TABLE private.commercial_booking_collisions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),contact_id uuid NOT NULL REFERENCES public.marketing_contacts(id),
 opportunity_id uuid NOT NULL REFERENCES public.marketing_opportunities(id),appointment_id uuid NOT NULL REFERENCES public.appointments(id),
 other_opportunity_ids uuid[] NOT NULL DEFAULT '{}',status text NOT NULL DEFAULT 'open' CHECK(status IN('open','separate','consolidated')),created_at timestamptz NOT NULL DEFAULT now(),resolved_at timestamptz
);
CREATE TABLE private.commercial_booking_effects(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
 booking_version integer NOT NULL,kind text NOT NULL CHECK(kind IN('calendar_sync','customer_confirmation','owner_notification','reminder_24h','reminder_2h') OR kind ~ '^reminder_[0-9]+m$'),
 payload jsonb NOT NULL DEFAULT '{}',status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','processing','done','paused','unknown','cancelled')),
 attempts integer NOT NULL DEFAULT 0,available_at timestamptz NOT NULL DEFAULT now(),lease_token uuid,lease_until timestamptz,last_error text,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(appointment_id,booking_version,kind)
);
CREATE INDEX commercial_booking_effects_due ON private.commercial_booking_effects(available_at,id) WHERE status IN('pending','processing');
CREATE TABLE private.commercial_booking_busy_checks(
 calendar_id uuid NOT NULL REFERENCES public.marketing_calendars(id) ON DELETE CASCADE,booking_date date NOT NULL,
 config_version timestamptz NOT NULL,verified_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,busy jsonb NOT NULL CHECK(jsonb_typeof(busy)='array'),
 PRIMARY KEY(calendar_id,booking_date)
);
CREATE TABLE private.commercial_booking_rate_windows(bucket text NOT NULL,window_start timestamptz NOT NULL,hits integer NOT NULL,PRIMARY KEY(bucket,window_start));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['commercial_booking_requests','commercial_booking_collisions','commercial_booking_effects','commercial_booking_busy_checks','commercial_booking_rate_windows'] LOOP
  EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON private.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT ALL ON private.%I TO service_role',t);
 END LOOP;
END $$;

CREATE FUNCTION private.commercial_validate_booking_config() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s jsonb; k text; item jsonb; n integer;
BEGIN
 IF NEW.booking_settings IS NULL THEN
  IF NEW.booking_pipeline_id IS NOT NULL OR NEW.booking_stage_id IS NOT NULL OR NEW.booking_sede_id IS NOT NULL THEN RAISE EXCEPTION 'Configurazione prenotazioni mancante'; END IF;
  RETURN NEW;
 END IF;
 s:=jsonb_build_object('published',false,'assignment_strategy','round_robin','external_busy_policy','strict','max_advance_days',60,'cancel_notice_minutes',60,'reschedule_notice_minutes',60,'busy_max_age_seconds',120,'attribution_enabled',false,'allow_site_change',false)||NEW.booking_settings;
 NEW.booking_settings:=s;
 IF jsonb_typeof(s)<>'object' OR length(s::text)>50000 OR s->>'version' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Versione configurazione non valida'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.timezone) THEN RAISE EXCEPTION 'Fuso orario non valido'; END IF;
 IF NEW.booking_pipeline_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM marketing_pipelines p WHERE p.id=NEW.booking_pipeline_id AND p.company_id=NEW.company_id) THEN RAISE EXCEPTION 'Pipeline non valida'; END IF;
 IF NEW.booking_stage_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM marketing_pipeline_stages st WHERE st.id=NEW.booking_stage_id AND st.company_id=NEW.company_id AND st.pipeline_id=NEW.booking_pipeline_id) THEN RAISE EXCEPTION 'Fase non valida'; END IF;
 IF NEW.booking_sede_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sedi b WHERE b.id=NEW.booking_sede_id AND b.company_id=NEW.company_id AND b.attiva AND b.tipo='showroom') THEN RAISE EXCEPTION 'Showroom non valido'; END IF;
 FOREACH k IN ARRAY ARRAY['published','attribution_enabled','allow_site_change'] LOOP IF s?k AND jsonb_typeof(s->k)<>'boolean' THEN RAISE EXCEPTION 'Valore booleano non valido'; END IF; END LOOP;
 FOREACH k IN ARRAY ARRAY['capacity','max_advance_days','cancel_notice_minutes','reschedule_notice_minutes','busy_max_age_seconds'] LOOP
  IF s?k AND (jsonb_typeof(s->k)<>'number' OR s->>k !~ '^\d+$') THEN RAISE EXCEPTION 'Limite non valido'; END IF;
 END LOOP;
 IF coalesce((s->>'capacity')::int,1) NOT BETWEEN 1 AND 100 OR coalesce((s->>'max_advance_days')::int,60) NOT BETWEEN 1 AND 365 OR coalesce((s->>'cancel_notice_minutes')::int,60) NOT BETWEEN 0 AND 43200 OR coalesce((s->>'reschedule_notice_minutes')::int,60) NOT BETWEEN 0 AND 43200 OR coalesce((s->>'busy_max_age_seconds')::int,120) NOT BETWEEN 10 AND 300 THEN RAISE EXCEPTION 'Limiti prenotazione non validi'; END IF;
 IF coalesce(s->>'assignment_strategy','round_robin') NOT IN('round_robin','priority','first_available','least_loaded','specific','manual') OR coalesce(s->>'external_busy_policy','strict') NOT IN('strict','cached','internal') THEN RAISE EXCEPTION 'Strategia non valida'; END IF;
 IF s?'control_calendars' AND (jsonb_typeof(s->'control_calendars')<>'array' OR jsonb_array_length(s->'control_calendars')>50) THEN RAISE EXCEPTION 'Calendari controllo non validi'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(coalesce(s->'control_calendars','[]')) LOOP
  IF jsonb_typeof(item)<>'object' OR nullif(item->>'calendar_id','') IS NULL OR NOT EXISTS(SELECT 1 FROM google_calendar_connections g WHERE g.id=(item->>'connection_id')::uuid AND g.company_id=NEW.company_id) THEN RAISE EXCEPTION 'Connessione Google non valida'; END IF;
 END LOOP;
 IF s?'reminders' AND (jsonb_typeof(s->'reminders')<>'array' OR jsonb_array_length(s->'reminders')>20) THEN RAISE EXCEPTION 'Promemoria non validi';END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(coalesce(s->'reminders','[1440,120]')) LOOP IF jsonb_typeof(item)<>'number' OR item::text !~ '^[0-9]+$' OR (item::text)::int NOT BETWEEN 1 AND 525600 THEN RAISE EXCEPTION 'Anticipo promemoria non valido';END IF;END LOOP;
 IF s?'form_fields' AND (jsonb_typeof(s->'form_fields')<>'array' OR jsonb_array_length(s->'form_fields')>20) THEN RAISE EXCEPTION 'Campi pubblici non validi'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(coalesce(s->'form_fields','[]')) LOOP
  IF item->>'key' IS NULL OR item->>'type' IS NULL OR item->>'key' !~ '^[a-z][a-z0-9_]{0,40}$' OR item->>'key' IN('first_name','last_name','email','phone','notes','company_id','owner_id','pipeline_id') OR length(coalesce(item->>'label','')) NOT BETWEEN 1 AND 100 OR item->>'type' NOT IN('text','select','textarea') OR jsonb_typeof(coalesce(item->'required','false'))<>'boolean' THEN RAISE EXCEPTION 'Campo pubblico non valido'; END IF;
  IF item->>'type'='select' AND (jsonb_typeof(item->'options')<>'array' OR jsonb_array_length(item->'options') NOT BETWEEN 1 AND 50) THEN RAISE EXCEPTION 'Opzioni non valide'; END IF;
 END LOOP;
 FOR k IN SELECT value FROM unnest(ARRAY['logo_url','hero_image_url']) value LOOP IF nullif(s->'branding'->>k,'') IS NOT NULL AND s->'branding'->>k !~ '^https?://' THEN RAISE EXCEPTION 'URL branding non valido';END IF;END LOOP;
 IF nullif(s->'privacy'->>'url','') IS NOT NULL AND s->'privacy'->>'url' !~ '^https?://' THEN RAISE EXCEPTION 'URL privacy non valido'; END IF;
 IF nullif(s->'branding'->>'primary_color','') IS NOT NULL AND s->'branding'->>'primary_color' !~ '^#[0-9a-fA-F]{6}$' THEN RAISE EXCEPTION 'Colore non valido';END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(coalesce(s->'form_fields','[]')))<>(SELECT count(DISTINCT value->>'key') FROM jsonb_array_elements(coalesce(s->'form_fields','[]'))) THEN RAISE EXCEPTION 'Campi duplicati'; END IF;
 IF coalesce((s->>'published')::boolean,false) THEN
  IF NOT private.commercial_feature_enabled(NEW.company_id,'crm_self_booking') OR NOT private.commercial_feature_enabled(NEW.company_id,'crm_public_calendars') THEN RAISE EXCEPTION 'Funzionalità prenotazioni non attiva'; END IF;
  IF NEW.owner_id IS NULL AND (NEW.calendar_type<>'team' OR cardinality(NEW.team_calendar_ids)=0) THEN RAISE EXCEPTION 'Scegli almeno un operatore'; END IF;
  IF s->>'attribution_enabled'='true' AND NOT private.commercial_feature_enabled(NEW.company_id,'crm_advanced_attribution') THEN RAISE EXCEPTION 'Attribuzione avanzata non attiva'; END IF;
  IF jsonb_array_length(coalesce(s->'control_calendars','[]'))>1 AND NOT private.commercial_feature_enabled(NEW.company_id,'crm_multiple_google_calendars') THEN RAISE EXCEPTION 'Calendari Google multipli non attivi'; END IF;
  IF NEW.booking_pipeline_id IS NULL OR NEW.booking_stage_id IS NULL OR NEW.booking_sede_id IS NULL OR nullif(NEW.booking_slug,'') IS NULL THEN RAISE EXCEPTION 'Completa pipeline, fase, sede e link'; END IF;
  IF NOT coalesce((s->'privacy'->>'required')::boolean,false) OR length(coalesce(s->'privacy'->>'text',''))<1 OR nullif(s->'privacy'->>'version','') IS NULL THEN RAISE EXCEPTION 'Informativa privacy obbligatoria'; END IF;
 END IF;
 IF s?'site_slug' AND (s->>'site_slug' !~ '^[a-z0-9][a-z0-9-]{0,71}$' OR EXISTS(SELECT 1 FROM marketing_calendars c WHERE c.company_id<>NEW.company_id AND c.booking_settings->>'site_slug'=s->>'site_slug')) THEN RAISE EXCEPTION 'Indirizzo pubblico già utilizzato'; END IF;
 IF s?'capacity' AND NEW.booking_sede_id IS NOT NULL AND (TG_OP='INSERT' OR s->'capacity' IS DISTINCT FROM OLD.booking_settings->'capacity' OR NEW.booking_sede_id IS DISTINCT FROM OLD.booking_sede_id) THEN UPDATE public.sedi SET booking_capacity=(s->>'capacity')::int WHERE id=NEW.booking_sede_id AND company_id=NEW.company_id AND booking_capacity IS DISTINCT FROM (s->>'capacity')::int; END IF;
 NEW.booking_settings:=jsonb_build_object('version',1,'published',false,'capacity',1,'max_advance_days',60,'cancel_notice_minutes',60,'reschedule_notice_minutes',60,'assignment_strategy','round_robin','external_busy_policy','strict','busy_max_age_seconds',120,'control_calendars','[]'::jsonb,'form_fields','[]'::jsonb,'attribution_enabled',false,'allow_site_change',false)||s;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_validate_booking_config() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER commercial_validate_booking_config BEFORE INSERT OR UPDATE ON public.marketing_calendars FOR EACH ROW EXECUTE FUNCTION private.commercial_validate_booking_config();

CREATE FUNCTION public.commercial_booking_rate(p_bucket text,p_limit integer,p_seconds integer) RETURNS boolean LANGUAGE plpgsql SET search_path=private,pg_temp AS $$
DECLARE n integer; w timestamptz;
BEGIN
 IF length(p_bucket)>240 OR p_limit NOT BETWEEN 1 AND 1000 OR p_seconds NOT BETWEEN 1 AND 3600 THEN RAISE EXCEPTION 'Invalid rate configuration'; END IF;
 w:=to_timestamp(floor(extract(epoch FROM clock_timestamp())/p_seconds)*p_seconds);
 INSERT INTO private.commercial_booking_rate_windows(bucket,window_start,hits) VALUES(p_bucket,w,1) ON CONFLICT(bucket,window_start) DO UPDATE SET hits=commercial_booking_rate_windows.hits+1 RETURNING hits INTO n;
 RETURN n<=p_limit;
END $$;
REVOKE ALL ON FUNCTION public.commercial_booking_rate(text,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_booking_rate(text,integer,integer) TO service_role;

CREATE FUNCTION public.commercial_record_booking_busy(p_calendar uuid,p_date date,p_config_version timestamptz,p_busy jsonb) RETURNS void LANGUAGE plpgsql SET search_path=public,private,pg_temp AS $$
DECLARE c public.marketing_calendars; item jsonb;
BEGIN
 SELECT * INTO c FROM marketing_calendars WHERE id=p_calendar AND updated_at=p_config_version AND booking_settings IS NOT NULL;
 IF NOT FOUND OR jsonb_typeof(p_busy)<>'array' OR jsonb_array_length(p_busy)>10000 THEN RAISE EXCEPTION 'Availability snapshot rejected'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_busy) LOOP IF (item->>'start')::timestamptz >= (item->>'end')::timestamptz THEN RAISE EXCEPTION 'Invalid busy interval'; END IF; END LOOP;
 INSERT INTO private.commercial_booking_busy_checks(calendar_id,booking_date,config_version,expires_at,busy) VALUES(c.id,p_date,p_config_version,clock_timestamp()+make_interval(secs=>(c.booking_settings->>'busy_max_age_seconds')::int),p_busy)
 ON CONFLICT(calendar_id,booking_date) DO UPDATE SET config_version=excluded.config_version,verified_at=now(),expires_at=excluded.expires_at,busy=excluded.busy;
END $$;
REVOKE ALL ON FUNCTION public.commercial_record_booking_busy(uuid,date,timestamptz,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_record_booking_busy(uuid,date,timestamptz,jsonb) TO service_role;

CREATE FUNCTION private.commercial_calendar_candidates(p_calendar uuid,p_date date,p_start time,p_exclude uuid default null)
returns table(user_id uuid,member_calendar_id uuid) language sql stable security invoker set search_path=public,private,pg_temp as $$
 with pool as(select *,p_date+p_start as local_start,p_date+p_start+make_interval(mins=>duration_minutes) as local_end from public.marketing_calendars where id=p_calendar and is_active),
 members as(select p.*,m.id as member_id,m.owner_id as member_owner,m.min_notice_minutes as member_notice,m.max_per_day as member_max,
 greatest(coalesce(p.buffer_before_min,0),coalesce(m.buffer_before_min,0)) as before_min,
 greatest(coalesce(p.buffer_after_min,0),coalesce(m.buffer_after_min,0)) as after_min, ids.ord
 from pool p cross join lateral unnest(case when p.calendar_type='team' and cardinality(p.team_calendar_ids)>0 then p.team_calendar_ids else array[p.id] end) with ordinality ids(id,ord)
 join public.marketing_calendars m on m.id=ids.id and m.company_id=p.company_id and m.is_active and (m.id=p.id or m.calendar_type='personal'))
 select m.member_owner,m.member_id from members m left join private.calendar_team_turns t on t.calendar_id=m.id and t.user_id=m.member_owner
 where (m.member_id=m.id or public.has_permission_for_company(m.member_owner,'can_view_calendar',m.company_id)) and m.local_end::date<=p_date+1 and m.local_end<=p_date+time '24:00'
 and ((m.local_start at time zone m.timezone) at time zone m.timezone)=m.local_start and ((m.local_end at time zone m.timezone) at time zone m.timezone)=m.local_end
 and p_date<=(now() at time zone m.timezone)::date+coalesce((m.booking_settings->>'max_advance_days')::int,60) and (m.local_start at time zone m.timezone)>=now()+make_interval(mins=>greatest(coalesce(m.min_notice_minutes,0),coalesce(m.member_notice,0)))
 and (p_exclude is null or exists(select 1 from public.appointments a where a.id=p_exclude and a.company_id=m.company_id))
 and public.calendar_window_available(m.id,p_date,p_start,(case when m.local_end::date>p_date then time '24:00' else m.local_end::time end),true)
 and public.calendar_window_available(m.member_id,p_date,p_start,(case when m.local_end::date>p_date then time '24:00' else m.local_end::time end),false)
 and (m.max_per_day is null or m.max_per_day<=0 or (select count(*) from public.appointments a where a.calendar_id=m.id and a.appointment_date=p_date and a.id is distinct from p_exclude and not coalesce(a.is_blocked_slot,false) and coalesce(a.status,'') not in ('annullato','cancellato','cancelled','disdetto'))<m.max_per_day)
 and (m.member_max is null or m.member_max<=0 or (select count(*) from public.appointments a where coalesce(a.assigned_to,a.booking_reserved_user_id)=m.member_owner and a.company_id=m.company_id and a.appointment_date=p_date and a.id is distinct from p_exclude and not coalesce(a.is_blocked_slot,false) and coalesce(a.status,'') not in ('annullato','cancellato','cancelled','disdetto'))<m.member_max)
 and not exists(select 1 from public.appointments a left join public.marketing_calendars other on other.id=a.calendar_id and other.company_id=a.company_id where a.company_id=m.company_id and a.id is distinct from p_exclude and (coalesce(a.assigned_to,a.booking_reserved_user_id)=m.member_owner or (a.calendar_id=m.id and coalesce(a.assigned_to,a.booking_reserved_user_id) is null)) and coalesce(a.status,'') not in ('annullato','cancellato','cancelled','disdetto')
 and (m.local_start AT TIME ZONE m.timezone)-make_interval(mins=>m.before_min)<((CASE WHEN a.appointment_end_time IS NOT NULL THEN a.appointment_date+a.appointment_end_time ELSE a.appointment_date+a.appointment_time+make_interval(mins=>coalesce(other.duration_minutes,m.duration_minutes)) END) AT TIME ZONE coalesce(other.timezone,'Europe/Rome'))+make_interval(mins=>greatest(m.after_min,coalesce(other.buffer_after_min,0)))
 and (m.local_end AT TIME ZONE m.timezone)+make_interval(mins=>m.after_min)>((a.appointment_date+a.appointment_time) AT TIME ZONE coalesce(other.timezone,'Europe/Rome'))-make_interval(mins=>greatest(m.before_min,coalesce(other.buffer_before_min,0))))
 and not exists(select 1 from public.impegni_interni_persona b where b.user_id=m.member_owner and (p_exclude is null or b.appointment_id is distinct from p_exclude)
 and (m.local_start at time zone m.timezone)-make_interval(mins=>m.before_min)<b.end_at and (m.local_end at time zone m.timezone)+make_interval(mins=>m.after_min)>b.start_at)
 and (exists(select 1 from public.user_calendar_preferences u where u.user_id=m.member_owner and u.block_busy_slots=false) or not exists(select 1 from public.unified_calendar_busy_slots b where b.user_id=m.member_owner
 and not exists(select 1 from public.google_calendar_event_map g where b.provider='google' and g.appointment_id=p_exclude and g.company_id=m.company_id and g.google_event_id=b.external_id)
 and not exists(select 1 from public.apple_calendar_event_map g where b.provider='apple' and g.appointment_id=p_exclude and g.company_id=m.company_id and g.caldav_uid=b.external_id)
 and not exists(select 1 from public.appointment_outlook_links g where b.provider='outlook' and g.appointment_id=p_exclude and g.company_id=m.company_id and g.event_id=b.external_id)
 and (m.local_start at time zone m.timezone)-make_interval(mins=>m.before_min)<b.end_at and (m.local_end at time zone m.timezone)+make_interval(mins=>m.after_min)>b.start_at))
 and (m.member_owner IS NULL OR (public.commercial_service_decision(m.member_owner,m.company_id,'pipeline',m.booking_pipeline_id,'view_opportunities')->>'allowed')::boolean AND (public.commercial_service_decision(m.member_owner,m.company_id,'calendar',m.id,'view')->>'allowed')::boolean)
 order by case when coalesce(m.booking_settings->>'assignment_strategy',m.team_assignment_strategy)='priority' then coalesce((m.team_member_priorities->>m.member_id::text)::int,m.ord) end, t.last_assigned_at nulls first,m.ord,m.member_owner
$$;

REVOKE ALL ON FUNCTION private.commercial_calendar_candidates(uuid,date,time,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_calendar_candidates(uuid,date,time,uuid) TO service_role;
ALTER FUNCTION public.calendar_booking_candidates(uuid,date,time,uuid) RENAME TO calendar_booking_candidates_legacy;
CREATE FUNCTION public.calendar_booking_candidates(p_calendar uuid,p_date date,p_start time,p_exclude uuid DEFAULT NULL)
RETURNS TABLE(user_id uuid,member_calendar_id uuid) LANGUAGE plpgsql STABLE SET search_path=public,private,pg_temp AS $$
DECLARE c public.marketing_calendars; s jsonb; cap integer; proof private.commercial_booking_busy_checks;
BEGIN
 SELECT * INTO c FROM marketing_calendars WHERE id=p_calendar AND is_active;
 IF NOT FOUND THEN RETURN; END IF;
 IF c.booking_settings IS NULL THEN RETURN QUERY SELECT * FROM public.calendar_booking_candidates_legacy(p_calendar,p_date,p_start,p_exclude); RETURN; END IF;
 s:=c.booking_settings;
 IF NOT coalesce((s->>'published')::boolean,false) THEN RETURN; END IF;
 SELECT booking_capacity INTO cap FROM public.sedi WHERE id=c.booking_sede_id AND company_id=c.company_id; IF cap IS NULL THEN RETURN; END IF;
 IF (SELECT count(*) FROM appointments a JOIN marketing_calendars k ON k.id=a.calendar_id AND k.company_id=a.company_id WHERE k.booking_sede_id=c.booking_sede_id AND a.company_id=c.company_id AND a.id IS DISTINCT FROM p_exclude AND coalesce(a.status,'') NOT IN('annullato','cancellato','cancelled','disdetto') AND ((p_date+p_start) AT TIME ZONE c.timezone)-make_interval(mins=>coalesce(c.buffer_before_min,0))<((CASE WHEN a.appointment_end_time IS NOT NULL THEN a.appointment_date+a.appointment_end_time ELSE a.appointment_date+a.appointment_time+make_interval(mins=>k.duration_minutes) END) AT TIME ZONE k.timezone)+make_interval(mins=>coalesce(k.buffer_after_min,0)) AND ((p_date+p_start+make_interval(mins=>c.duration_minutes)) AT TIME ZONE c.timezone)+make_interval(mins=>coalesce(c.buffer_after_min,0))>((a.appointment_date+a.appointment_time) AT TIME ZONE k.timezone)-make_interval(mins=>coalesce(k.buffer_before_min,0)))>=cap THEN RETURN; END IF;
 IF s->>'external_busy_policy'='strict' THEN
  SELECT * INTO proof FROM private.commercial_booking_busy_checks b WHERE b.calendar_id=c.id AND b.booking_date=p_date AND b.config_version=c.updated_at AND b.expires_at>clock_timestamp();
  IF NOT FOUND THEN RETURN; END IF;

 END IF;
 RETURN QUERY SELECT x.user_id,x.member_calendar_id FROM private.commercial_calendar_candidates(p_calendar,p_date,p_start,p_exclude) WITH ORDINALITY x(user_id,member_calendar_id,position)
 WHERE (s->>'assignment_strategy'<>'specific' OR x.user_id=c.owner_id)
 AND (s->>'external_busy_policy'<>'strict' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(proof.busy) b WHERE (nullif(b->>'user_id','') IS NULL OR b->>'user_id'=x.user_id::text) AND ((p_date+p_start) AT TIME ZONE c.timezone)-make_interval(mins=>coalesce(c.buffer_before_min,0))<(b->>'end')::timestamptz AND ((p_date+p_start) AT TIME ZONE c.timezone)+make_interval(mins=>c.duration_minutes+coalesce(c.buffer_after_min,0))>(b->>'start')::timestamptz))
 ORDER BY CASE WHEN s->>'assignment_strategy'='least_loaded' THEN (SELECT count(*) FROM appointments a WHERE a.company_id=c.company_id AND coalesce(a.assigned_to,a.booking_reserved_user_id)=x.user_id AND a.appointment_date=p_date AND a.id IS DISTINCT FROM p_exclude AND coalesce(a.status,'') NOT IN('annullato','cancellato','cancelled','disdetto')) END,
 CASE WHEN s->>'assignment_strategy'='first_available' THEN array_position(c.team_calendar_ids,x.member_calendar_id) END,x.position;
END $$;
REVOKE ALL ON FUNCTION public.calendar_booking_candidates(uuid,date,time,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.calendar_booking_candidates(uuid,date,time,uuid) TO service_role;

CREATE FUNCTION private.commercial_booking_capacity_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,private,pg_temp AS $$
DECLARE c public.marketing_calendars; start_at time; finish_at time;
BEGIN
 IF NEW.calendar_id IS NULL OR coalesce(NEW.status,'') IN('annullato','cancellato','cancelled','disdetto') THEN RETURN NEW; END IF;
 SELECT * INTO c FROM marketing_calendars WHERE id=NEW.calendar_id AND company_id=NEW.company_id;
 IF c.booking_settings IS NULL THEN RETURN NEW; END IF;
 IF NEW.appointment_time IS NULL OR NEW.appointment_date IS NULL OR extract(epoch FROM NEW.appointment_time)+coalesce(c.duration_minutes,30)*60>86400 THEN RAISE EXCEPTION 'Orario prenotazione non valido';END IF;
 finish_at:=CASE WHEN extract(epoch FROM NEW.appointment_time)+coalesce(c.duration_minutes,30)*60=86400 THEN '24:00'::time ELSE NEW.appointment_time+make_interval(mins=>coalesce(c.duration_minutes,30)) END;
 IF NEW.appointment_end_time IS NULL THEN NEW.appointment_end_time:=finish_at;ELSIF NEW.appointment_end_time IS DISTINCT FROM finish_at THEN RAISE EXCEPTION 'Durata diversa dal calendario: scegli un orario valido' USING ERRCODE='23P01';END IF;
 IF TG_OP='UPDATE' AND NEW.booking_version=OLD.booking_version AND (NEW.calendar_id IS DISTINCT FROM OLD.calendar_id OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to OR NEW.booking_reserved_user_id IS DISTINCT FROM OLD.booking_reserved_user_id OR NEW.appointment_date IS DISTINCT FROM OLD.appointment_date OR NEW.appointment_time IS DISTINCT FROM OLD.appointment_time OR NEW.appointment_end_time IS DISTINCT FROM OLD.appointment_end_time) THEN NEW.booking_version:=OLD.booking_version+1;END IF;
 IF TG_OP='UPDATE' AND OLD.booking_pending_assignment AND NEW.assigned_to IS NOT NULL AND NEW.booking_pending_assignment THEN RAISE EXCEPTION 'Use commercial_assign_booking to finalize assignment'; END IF;
 IF TG_OP='UPDATE' AND OLD.assigned_to IS DISTINCT FROM NEW.assigned_to AND auth.uid() IS NOT NULL AND NOT private.commercial_actor_scope_allowed(auth.uid(),NEW.company_id,c.booking_pipeline_id,c.id,NEW.opportunity_id,'assign') THEN RAISE EXCEPTION 'Assignment denied' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('booking-site:'||c.booking_sede_id::text,0));
 IF coalesce(NEW.assigned_to,NEW.booking_reserved_user_id) IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('booking-person:'||coalesce(NEW.assigned_to,NEW.booking_reserved_user_id)::text,0)); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.calendar_booking_candidates(c.id,NEW.appointment_date,NEW.appointment_time,CASE WHEN TG_OP='UPDATE' THEN NEW.id ELSE NULL END) x WHERE x.user_id IS NOT DISTINCT FROM coalesce(NEW.assigned_to,NEW.booking_reserved_user_id)) THEN RAISE EXCEPTION 'Disponibilità cambiata: scegli un altro orario' USING ERRCODE='23P01'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_booking_capacity_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zz_commercial_booking_capacity BEFORE INSERT OR UPDATE OF calendar_id,appointment_date,appointment_time,appointment_end_time,assigned_to,booking_reserved_user_id,status ON public.appointments FOR EACH ROW EXECUTE FUNCTION private.commercial_booking_capacity_guard();
create or replace function public.reserve_calendar_booking(p_calendar_id uuid,p_company_id uuid,p_data date,p_inizio time,p_fine time,p_buffer_prima integer,p_buffer_dopo integer,p_durata_min integer,p_riga jsonb) returns jsonb
language plpgsql security invoker set search_path=public,private,pg_temp as $$
declare c public.marketing_calendars; chosen uuid; member_id uuid; who uuid; existing uuid:=nullif(p_riga->>'appointment_id','')::uuid; result uuid; v_request_key text:=nullif(p_riga->>'request_key','');
begin
 select * into c from public.marketing_calendars where id=p_calendar_id and company_id=p_company_id and is_active for update;
 if not found then raise exception 'Calendario non disponibile per questa azienda'; end if;
 if c.booking_settings is not null then perform pg_advisory_xact_lock(hashtextextended('booking-site:'||c.booking_sede_id::text,0)); end if;
 if v_request_key is not null then
  if length(v_request_key)>160 then raise exception 'Identificatore richiesta non valido'; end if;
  select r.appointment_id into result from private.calendar_booking_requests r join public.appointments a on a.id=r.appointment_id where r.calendar_id=c.id and r.request_key=v_request_key and coalesce(a.status,'') not in ('annullato','cancellato','cancelled','disdetto');
  if found then return jsonb_build_object('id',result,'duplicate',true); end if;
  delete from private.calendar_booking_requests r where r.calendar_id=c.id and r.request_key=v_request_key;
 end if;
 if extract(epoch from (p_fine-p_inizio))<>c.duration_minutes*60 or p_inizio>=p_fine then raise exception 'Durata non valida'; end if;
 -- A shared person/day lock also serializes personal-vs-team and different teams.
 -- Always lock users in UUID order, independently from rotation order.
 for who in select distinct m.owner_id from public.marketing_calendars m where m.company_id=c.company_id and m.owner_id is not null and m.id=any(case when c.calendar_type='team' and cardinality(c.team_calendar_ids)>0 then c.team_calendar_ids else array[c.id] end) order by m.owner_id loop
  perform pg_advisory_xact_lock(hashtextextended('booking-person:'||who::text,0));
 end loop;
 if existing is not null then
  perform 1 from public.appointments where id=existing and (calendar_id=c.id OR (c.booking_settings IS NOT NULL AND EXISTS(SELECT 1 FROM public.marketing_calendars origin WHERE origin.id=appointments.calendar_id AND origin.company_id=c.company_id AND origin.booking_pipeline_id=c.booking_pipeline_id AND origin.booking_settings->>'allow_site_change'='true' AND nullif(origin.booking_settings->>'site_slug','') IS NOT NULL AND origin.booking_settings->>'site_slug'=c.booking_settings->>'site_slug'))) and company_id=c.company_id and status not in ('annullato','cancellato','cancelled','disdetto','completato') for update;
  if not found then raise exception 'Appuntamento non modificabile'; end if;
 end if;
 select user_id,member_calendar_id into chosen,member_id from public.calendar_booking_candidates(c.id,p_data,p_inizio,existing) limit 1;
 if not found then return null; end if;
 if existing is not null then
  update public.appointments set calendar_id=c.id,assigned_to=CASE WHEN c.booking_settings->>'assignment_strategy'='manual' THEN NULL ELSE chosen END,booking_reserved_user_id=CASE WHEN c.booking_settings->>'assignment_strategy'='manual' THEN chosen ELSE NULL END,booking_pending_assignment=coalesce(c.booking_settings->>'assignment_strategy'='manual',false),booking_member_calendar_id=member_id,appointment_date=p_data,appointment_time=p_inizio,appointment_end_time=p_fine,status='confermato',reminder_24h_at=case when booking_reminders_handled then now() else null end,reminder_1h_at=case when booking_reminders_handled then now() else null end,reminder_5m_at=case when booking_reminders_handled then now() else null end,conferma_inviata_at=now() where id=existing returning id into result;
 else
  if nullif(p_riga->>'contact_id','') is not null and not exists(select 1 from public.marketing_contacts where id=(p_riga->>'contact_id')::uuid and company_id=c.company_id) then raise exception 'Contatto non valido'; end if;
  if nullif(p_riga->>'opportunity_id','') is not null and not exists(select 1 from public.marketing_opportunities where id=(p_riga->>'opportunity_id')::uuid and company_id=c.company_id) then raise exception 'Opportunità non valida'; end if;
  insert into public.appointments(calendar_id,company_id,contact_id,opportunity_id,appointment_date,appointment_time,appointment_end_time,title,description,appointment_type,status,assigned_to,created_by,manage_token,conferma_inviata_at,booking_email,meeting_provider,meeting_status,meeting_url,booking_member_calendar_id,booking_reminders_handled,reminder_24h_at,reminder_1h_at,reminder_5m_at,booking_reserved_user_id,booking_pending_assignment)
  values(c.id,c.company_id,nullif(p_riga->>'contact_id','')::uuid,nullif(p_riga->>'opportunity_id','')::uuid,p_data,p_inizio,p_fine,p_riga->>'title',p_riga->>'description',coalesce(p_riga->>'appointment_type','agente_ai'),'confermato',CASE WHEN c.booking_settings->>'assignment_strategy'='manual' THEN NULL ELSE chosen END,coalesce(nullif(p_riga->>'created_by','')::uuid,'00000000-0000-0000-0000-000000000000'::uuid),p_riga->>'manage_token',now(),p_riga->>'booking_email',coalesce(p_riga->>'meeting_provider','none'),coalesce(p_riga->>'meeting_status','none'),p_riga->>'meeting_url',member_id,coalesce((p_riga->>'reminders_handled')::boolean,false),case when p_riga->>'reminders_handled'='true' then now() end,case when p_riga->>'reminders_handled'='true' then now() end,case when p_riga->>'reminders_handled'='true' then now() end,CASE WHEN c.booking_settings->>'assignment_strategy'='manual' THEN chosen ELSE NULL END,coalesce(c.booking_settings->>'assignment_strategy'='manual',false)) returning id into result;
  if chosen is not null then
  insert into private.calendar_team_turns(calendar_id,user_id,last_assigned_at) values(c.id,chosen,clock_timestamp()) on conflict(calendar_id,user_id) do update set last_assigned_at=excluded.last_assigned_at;
  end if;
 end if;
 if v_request_key is not null then insert into private.calendar_booking_requests(calendar_id,request_key,appointment_id) values(c.id,v_request_key,result); end if;
 return jsonb_build_object('id',result,'duplicate',false);
end $$;
REVOKE ALL ON FUNCTION public.reserve_calendar_booking(uuid,uuid,date,time,time,integer,integer,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_calendar_booking(uuid,uuid,date,time,time,integer,integer,integer,jsonb) TO service_role;

CREATE FUNCTION private.commercial_booking_enqueue(p_appointment uuid,p_kind text,p_payload jsonb DEFAULT '{}',p_when timestamptz DEFAULT now()) RETURNS void LANGUAGE sql SET search_path=public,private,pg_temp AS $$
 INSERT INTO private.commercial_booking_effects(company_id,appointment_id,booking_version,kind,payload,available_at)
 SELECT a.company_id,a.id,a.booking_version,p_kind,p_payload,p_when FROM appointments a WHERE a.id=p_appointment AND (p_kind NOT LIKE 'reminder_%' OR p_when>now())
 ON CONFLICT(appointment_id,booking_version,kind) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION private.commercial_booking_enqueue(uuid,text,jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_booking_enqueue(uuid,text,jsonb,timestamptz) TO service_role;

CREATE FUNCTION private.commercial_booking_reminders(p_id uuid) RETURNS void LANGUAGE plpgsql SET search_path=public,private,pg_temp AS $$
DECLARE a public.appointments;c public.marketing_calendars;n int;
BEGIN
 SELECT * INTO a FROM appointments WHERE id=p_id;SELECT * INTO c FROM marketing_calendars WHERE id=a.calendar_id AND company_id=a.company_id;
 FOR n IN SELECT DISTINCT (value::text)::int FROM jsonb_array_elements(coalesce(c.booking_settings->'reminders','[1440,120]')) LOOP
 PERFORM private.commercial_booking_enqueue(a.id,'reminder_'||n::text||'m',jsonb_build_object('minutes_before',n),((a.appointment_date+a.appointment_time) AT TIME ZONE c.timezone)-make_interval(mins=>n));END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.commercial_booking_reminders(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_booking_reminders(uuid) TO service_role;

CREATE FUNCTION public.commercial_create_booking(p_calendar uuid,p_request_key text,p_digest text,p_data date,p_time time,p_customer jsonb,p_privacy jsonb,p_custom jsonb,p_attribution jsonb,p_token_hash text,p_token_ciphertext text) RETURNS jsonb LANGUAGE plpgsql SET search_path=public,private,pg_temp AS $$
DECLARE c public.marketing_calendars; old private.commercial_booking_requests; cid uuid; oid uuid; aid uuid; result jsonb; v_email text; v_phone text; actor uuid; matching uuid[]; new_contact boolean:=false; field jsonb; val text;
BEGIN
 SELECT * INTO c FROM marketing_calendars WHERE id=p_calendar AND is_active AND booking_settings IS NOT NULL AND booking_settings->>'published'='true' FOR UPDATE;
 IF NOT private.commercial_feature_enabled(c.company_id,'crm_self_booking') OR NOT private.commercial_feature_enabled(c.company_id,'crm_public_calendars') THEN RAISE EXCEPTION 'Prenotazioni non abilitate'; END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Calendario non pubblicato'; END IF;
 IF length(p_request_key) NOT BETWEEN 16 AND 160 OR length(p_digest)<>64 OR p_token_hash !~ '^[a-f0-9]{64}$' OR nullif(p_token_ciphertext,'') IS NULL THEN RAISE EXCEPTION 'Richiesta non valida'; END IF;
 SELECT * INTO old FROM private.commercial_booking_requests WHERE calendar_id=c.id AND request_key=p_request_key;
 IF FOUND THEN
  IF old.request_digest<>p_digest THEN RAISE EXCEPTION 'Identificatore già usato per dati diversi' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('id',old.appointment_id,'opportunity_id',(SELECT opportunity_id FROM appointments WHERE id=old.appointment_id),'status',(SELECT CASE WHEN booking_pending_assignment THEN 'pending_assignment' ELSE 'confirmed' END FROM appointments WHERE id=old.appointment_id),'duplicate',true,'token_ciphertext',old.token_ciphertext);
 END IF;
 IF c.booking_pipeline_id IS NULL OR c.booking_stage_id IS NULL OR c.booking_sede_id IS NULL THEN RAISE EXCEPTION 'Configurazione incompleta'; END IF;
 IF coalesce(p_privacy->>'accepted','false')<>'true' OR p_privacy->>'version' IS DISTINCT FROM c.booking_settings->'privacy'->>'version' THEN RAISE EXCEPTION 'Accetta l’informativa aggiornata'; END IF;
 IF jsonb_typeof(p_custom)<>'object' OR length(p_custom::text)>10000 THEN RAISE EXCEPTION 'Campi non validi'; END IF;
 FOR field IN SELECT value FROM jsonb_array_elements(coalesce(c.booking_settings->'form_fields','[]')) LOOP
  val:=p_custom->> (field->>'key');
  IF coalesce((field->>'required')::boolean,false) AND length(btrim(coalesce(val,'')))=0 THEN RAISE EXCEPTION 'Compila i campi obbligatori'; END IF;
  IF length(coalesce(val,''))>2000 OR (val IS NOT NULL AND field->>'type'='select' AND NOT (field->'options' ? val)) THEN RAISE EXCEPTION 'Valore campo non valido'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_custom) k WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c.booking_settings->'form_fields','[]')) f WHERE f->>'key'=k)) THEN RAISE EXCEPTION 'Campo non previsto'; END IF;
 v_email:=nullif(lower(btrim(p_customer->>'email')),'');v_phone:=nullif(regexp_replace(coalesce(p_customer->>'phone',''),'[^0-9]','','g'),'');
 IF nullif(btrim(p_customer->>'first_name'),'') IS NULL OR length(p_customer->>'first_name')>80 OR (v_email IS NULL AND v_phone IS NULL) OR (v_email IS NOT NULL AND v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$') OR (v_phone IS NOT NULL AND v_phone !~ '^[0-9]{8,15}$') THEN RAISE EXCEPTION 'Recapiti non validi'; END IF;
 -- A tenant-wide, stable lock closes concurrent first-contact creation across calendars.
 PERFORM pg_advisory_xact_lock(hashtextextended('booking-contact:'||c.company_id::text,0));
 SELECT array_agg(x.id ORDER BY x.created_at,x.id) INTO matching FROM marketing_contacts x WHERE x.company_id=c.company_id AND x.deleted_at IS NULL AND ((x.commercial_pipeline_id IS NULL AND x.commercial_calendar_id IS NULL) OR private.commercial_actor_scope_allowed(c.created_by,c.company_id,x.commercial_pipeline_id,x.commercial_calendar_id,NULL,'view')) AND ((v_email IS NOT NULL AND lower(btrim(x.email))=v_email) OR (v_phone IS NOT NULL AND regexp_replace(coalesce(x.phone,''),'[^0-9]','','g')=v_phone));
 cid:=matching[1];
 IF cid IS NULL THEN
  INSERT INTO marketing_contacts(company_id,first_name,last_name,email,phone,contact_type,source,tags,commercial_pipeline_id,commercial_calendar_id)
  VALUES(c.company_id,left(btrim(p_customer->>'first_name'),80),nullif(left(btrim(p_customer->>'last_name'),80),''),v_email,v_phone,'lead',NULL,'{}',c.booking_pipeline_id,c.id) RETURNING id INTO cid;
  new_contact:=true;
 END IF;
 -- Never update an existing shared contact, not even last_activity_at.
 INSERT INTO marketing_opportunities(company_id,contact_id,pipeline_id,stage_id,name,status,source,notes)
 VALUES(c.company_id,cid,c.booking_pipeline_id,c.booking_stage_id,left(btrim(concat_ws(' ',p_customer->>'first_name',p_customer->>'last_name')),200),'open','prenotazione_autonoma',nullif(left(p_customer->>'notes',2000),'')) RETURNING id INTO oid;
 result:=public.reserve_calendar_booking(c.id,c.company_id,p_data,p_time,CASE WHEN p_time+make_interval(mins=>c.duration_minutes)=time '00:00' THEN time '24:00' ELSE (p_time+make_interval(mins=>c.duration_minutes))::time END,c.buffer_before_min,c.buffer_after_min,c.duration_minutes,
 jsonb_build_object('created_by',c.created_by,'request_key','commercial:'||p_request_key,'contact_id',cid,'opportunity_id',oid,'title',left(concat_ws(' ',p_customer->>'first_name',p_customer->>'last_name'),200),'description',nullif(left(p_customer->>'notes',2000),''),'appointment_type','appuntamento','booking_email',v_email,'reminders_handled',true));
 IF result IS NULL THEN RAISE EXCEPTION 'Questo orario non è più disponibile' USING ERRCODE='23P01'; END IF;
 aid:=(result->>'id')::uuid;
 UPDATE marketing_opportunities SET assigned_to=(SELECT assigned_to FROM appointments WHERE id=aid) WHERE id=oid;
 INSERT INTO private.commercial_booking_requests(company_id,calendar_id,request_key,request_digest,appointment_id,token_hash,token_ciphertext,token_expires_at,privacy,custom_fields,attribution)
 VALUES(c.company_id,c.id,p_request_key,p_digest,aid,p_token_hash,p_token_ciphertext,((p_data+p_time) AT TIME ZONE c.timezone) + interval '30 days',p_privacy,p_custom,CASE WHEN c.booking_settings->>'attribution_enabled'='true' AND p_attribution->>'consent'='true' THEN p_attribution ELSE '{}' END);
 IF cardinality(matching)>1 OR EXISTS(SELECT 1 FROM marketing_opportunities o WHERE o.company_id=c.company_id AND o.contact_id=cid AND o.id<>oid AND o.deleted_at IS NULL) THEN
  INSERT INTO private.commercial_booking_collisions(company_id,contact_id,opportunity_id,appointment_id,other_opportunity_ids) SELECT c.company_id,cid,oid,aid,coalesce(array_agg(o.id),'{}') FROM marketing_opportunities o WHERE o.company_id=c.company_id AND o.contact_id=cid AND o.id<>oid AND o.deleted_at IS NULL;
 END IF;
 PERFORM private.commercial_booking_enqueue(aid,'calendar_sync',jsonb_build_object('action','push-event'));
 PERFORM private.commercial_booking_enqueue(aid,'customer_confirmation',jsonb_build_object('action','conferma'));
 PERFORM private.commercial_booking_enqueue(aid,'owner_notification');
 PERFORM private.commercial_booking_reminders(aid);
 RETURN jsonb_build_object('id',aid,'opportunity_id',oid,'duplicate',false,'token_ciphertext',p_token_ciphertext,'status',CASE WHEN c.booking_settings->>'assignment_strategy'='manual' THEN 'pending_assignment' ELSE 'confirmed' END);
END $$;
REVOKE ALL ON FUNCTION public.commercial_create_booking(uuid,text,text,date,time,jsonb,jsonb,jsonb,jsonb,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_create_booking(uuid,text,text,date,time,jsonb,jsonb,jsonb,jsonb,text,text) TO service_role;
CREATE INDEX commercial_booking_public_group ON public.marketing_calendars((booking_settings->>'site_slug')) WHERE booking_settings->>'published'='true';
CREATE OR REPLACE VIEW public.public_booking_calendars AS
 SELECT id,company_id,CASE WHEN booking_settings IS NULL THEN owner_id ELSE NULL END AS owner_id,
 coalesce(booking_settings->'branding'->>'title',name) AS name,coalesce(booking_settings->'branding'->>'description',description) AS description,booking_slug,
 duration_minutes,default_meeting_provider,default_meeting_enabled,buffer_before_min,buffer_after_min,min_notice_minutes,max_per_day,slot_interval_min
 FROM public.marketing_calendars WHERE booking_slug IS NOT NULL AND is_active AND (booking_settings IS NULL OR booking_settings->>'published'='true');

CREATE FUNCTION public.commercial_booking_from_token(p_hash text) RETURNS jsonb LANGUAGE plpgsql SET search_path=public,private,pg_temp AS $$
DECLARE r private.commercial_booking_requests; a public.appointments; c public.marketing_calendars;
BEGIN
 IF p_hash !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
 SELECT * INTO r FROM private.commercial_booking_requests WHERE token_hash=p_hash AND token_expires_at>now() AND 'view'=ANY(token_actions);
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO a FROM appointments WHERE id=r.appointment_id AND company_id=r.company_id;
 SELECT * INTO c FROM marketing_calendars WHERE id=a.calendar_id AND company_id=r.company_id;
 IF c.id IS NULL OR NOT private.commercial_feature_enabled(r.company_id,'crm_self_booking') THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('id',a.id,'company_id',a.company_id,'calendar_id',c.id,'appointment_date',a.appointment_date,'appointment_time',a.appointment_time,'appointment_end_time',a.appointment_end_time,'status',a.status,'title',a.title,'booking_email',a.booking_email,'calendar_name',coalesce(c.booking_settings->'branding'->>'title',c.name),'calendar_description',coalesce(c.booking_settings->'branding'->>'description',c.description),'duration_minutes',c.duration_minutes,'booking_slug',c.booking_slug,'timezone',c.timezone,'min_notice_minutes',c.min_notice_minutes,'cancel_notice_minutes',c.booking_settings->'cancel_notice_minutes','reschedule_notice_minutes',c.booking_settings->'reschedule_notice_minutes','pending_assignment',a.booking_pending_assignment);
END $$;
REVOKE ALL ON FUNCTION public.commercial_booking_from_token(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_booking_from_token(text) TO service_role;

CREATE FUNCTION public.commercial_manage_booking(p_hash text,p_action text,p_date date DEFAULT NULL,p_time time DEFAULT NULL,p_target_calendar uuid DEFAULT NULL,p_reason text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SET search_path=public,private,pg_temp AS $$
DECLARE r private.commercial_booking_requests; a public.appointments; c public.marketing_calendars; target public.marketing_calendars; start_at timestamptz; result jsonb; cutoff int;
BEGIN
 SELECT * INTO r FROM private.commercial_booking_requests WHERE token_hash=p_hash AND token_expires_at>now() FOR UPDATE;
 IF NOT FOUND OR NOT (p_action=ANY(r.token_actions)) THEN RAISE EXCEPTION 'Link non valido o scaduto' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM appointments WHERE id=r.appointment_id AND company_id=r.company_id FOR UPDATE;
 SELECT * INTO c FROM marketing_calendars WHERE id=a.calendar_id AND company_id=a.company_id;
 IF c.booking_settings IS NULL OR NOT private.commercial_feature_enabled(a.company_id,'crm_self_booking') THEN RAISE EXCEPTION 'Prenotazione non disponibile'; END IF;
 IF a.status IN('annullato','cancellato','cancelled','disdetto') THEN RETURN jsonb_build_object('ok',true,'id',a.id,'status','cancelled','duplicate',true); END IF;
 IF a.status='completato' THEN RAISE EXCEPTION 'Appuntamento già completato'; END IF;
 cutoff:=CASE WHEN p_action='cancel' THEN (c.booking_settings->>'cancel_notice_minutes')::int ELSE (c.booking_settings->>'reschedule_notice_minutes')::int END;
 start_at:=(a.appointment_date+a.appointment_time) AT TIME ZONE c.timezone;
 IF start_at<now()+make_interval(mins=>cutoff) THEN RAISE EXCEPTION 'Termine di modifica superato' USING ERRCODE='22023'; END IF;
 IF p_action='cancel' THEN
  UPDATE appointments SET status='annullato',cancelled_at=now(),cancelled_by='cliente',cancelled_reason=nullif(left(p_reason,500),''),booking_version=booking_version+1 WHERE id=a.id;
  UPDATE private.commercial_booking_effects SET status='cancelled',lease_token=NULL,lease_until=NULL WHERE appointment_id=a.id AND booking_version<>(SELECT booking_version FROM appointments WHERE id=a.id) AND status IN('pending','processing','paused');
  PERFORM private.commercial_booking_enqueue(a.id,'calendar_sync',jsonb_build_object('action','delete-event'));
  PERFORM private.commercial_booking_enqueue(a.id,'customer_confirmation',jsonb_build_object('action','annullato'));
  PERFORM private.commercial_booking_enqueue(a.id,'owner_notification',jsonb_build_object('action','annullato'));
  RETURN jsonb_build_object('ok',true,'id',a.id,'status','cancelled');
 END IF;
 IF p_action<>'reschedule' OR p_date IS NULL OR p_time IS NULL THEN RAISE EXCEPTION 'Azione non valida'; END IF;
 SELECT * INTO target FROM marketing_calendars WHERE id=coalesce(p_target_calendar,c.id) AND company_id=c.company_id AND is_active AND booking_settings->>'published'='true';
 IF NOT FOUND OR target.booking_pipeline_id IS DISTINCT FROM c.booking_pipeline_id THEN RAISE EXCEPTION 'Calendario non consentito'; END IF;
 IF target.id<>c.id AND (c.booking_settings->>'allow_site_change'<>'true' OR nullif(c.booking_settings->>'site_slug','') IS NULL OR target.booking_settings->>'site_slug' IS DISTINCT FROM c.booking_settings->>'site_slug') THEN RAISE EXCEPTION 'Cambio showroom non consentito'; END IF;
 IF a.appointment_date=p_date AND a.appointment_time=p_time AND a.calendar_id=target.id THEN RETURN jsonb_build_object('ok',true,'id',a.id,'duplicate',true); END IF;
 -- A failed reservation raises, rolling back the calendar move and every side effect.
 -- reserve updates calendar/date/person together; no intermediate old-slot capacity check.
 result:=public.reserve_calendar_booking(target.id,a.company_id,p_date,p_time,CASE WHEN p_time+make_interval(mins=>target.duration_minutes)=time '00:00' THEN time '24:00' ELSE (p_time+make_interval(mins=>target.duration_minutes))::time END,target.buffer_before_min,target.buffer_after_min,target.duration_minutes,jsonb_build_object('appointment_id',a.id));
 IF result IS NULL THEN RAISE EXCEPTION 'Questo orario non è più disponibile' USING ERRCODE='23P01'; END IF;
 UPDATE appointments SET riprogrammato_at=now() WHERE id=a.id;
 -- Request calendar is immutable: retries continue addressing the original public link.
 UPDATE private.commercial_booking_effects SET status='cancelled',lease_token=NULL,lease_until=NULL WHERE appointment_id=a.id AND booking_version<>(SELECT booking_version FROM appointments WHERE id=a.id) AND status IN('pending','processing','paused');
 PERFORM private.commercial_booking_enqueue(a.id,'calendar_sync',jsonb_build_object('action','update-event'));
 PERFORM private.commercial_booking_enqueue(a.id,'customer_confirmation',jsonb_build_object('action','spostato'));
 PERFORM private.commercial_booking_enqueue(a.id,'owner_notification',jsonb_build_object('action','spostato'));
 PERFORM private.commercial_booking_reminders(a.id);
 RETURN jsonb_build_object('ok',true,'id',a.id,'status','confirmed');
END $$;
REVOKE ALL ON FUNCTION public.commercial_manage_booking(text,text,date,time,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_manage_booking(text,text,date,time,uuid,text) TO service_role;

CREATE FUNCTION public.commercial_booking_effect_claim(p_token uuid,p_limit int DEFAULT 10) RETURNS SETOF private.commercial_booking_effects LANGUAGE plpgsql SET search_path=public,private,pg_temp AS $$
BEGIN
 UPDATE private.commercial_booking_effects SET status='paused',lease_token=NULL,lease_until=NULL,last_error='Retry limit exceeded' WHERE attempts>=10 AND (status='pending' OR (status='processing' AND lease_until<now()));
 RETURN QUERY WITH picked AS (SELECT id FROM private.commercial_booking_effects WHERE available_at<=now() AND (status='pending' OR (status='processing' AND lease_until<now())) AND attempts<10 ORDER BY available_at,id LIMIT greatest(1,least(p_limit,25)) FOR UPDATE SKIP LOCKED)
 UPDATE private.commercial_booking_effects e SET status='processing',attempts=e.attempts+1,lease_token=p_token,lease_until=now()+interval '2 minutes' WHERE e.id IN(SELECT id FROM picked) RETURNING e.*;
END $$;
CREATE FUNCTION public.commercial_booking_effect_validate(p_id uuid,p_token uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path=public,private,pg_temp AS $$
DECLARE e private.commercial_booking_effects; a public.appointments; c public.marketing_calendars; r private.commercial_booking_requests;
BEGIN
 SELECT * INTO e FROM private.commercial_booking_effects WHERE id=p_id AND lease_token=p_token AND status='processing' AND lease_until>now();
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO a FROM appointments WHERE id=e.appointment_id AND company_id=e.company_id;
 SELECT * INTO c FROM marketing_calendars WHERE id=a.calendar_id AND company_id=e.company_id;
 SELECT * INTO r FROM private.commercial_booking_requests WHERE appointment_id=a.id;
 IF a.id IS NULL OR a.booking_version<>e.booking_version OR NOT private.commercial_feature_enabled(e.company_id,'crm_self_booking') THEN RETURN NULL; END IF;
 IF c.created_by IS NULL OR NOT private.commercial_actor_scope_allowed(c.created_by,c.company_id,c.booking_pipeline_id,c.id,a.opportunity_id,'view') THEN RETURN NULL; END IF;
 IF a.status IN('annullato','cancellato','cancelled','disdetto') AND coalesce(e.payload->>'action','') NOT IN('delete-event','annullato') THEN RETURN NULL; END IF;
 IF e.kind<>'calendar_sync' AND NOT a.booking_pending_assignment AND NOT EXISTS(SELECT 1 FROM private.commercial_booking_effects sync WHERE sync.appointment_id=e.appointment_id AND sync.booking_version=e.booking_version AND sync.kind='calendar_sync' AND sync.status='done') THEN RAISE EXCEPTION 'Calendar synchronization pending' USING ERRCODE='40001'; END IF;
 IF e.kind LIKE 'reminder_%' AND a.booking_pending_assignment THEN RETURN NULL;END IF;
 IF e.kind LIKE 'reminder_%' AND ((a.appointment_date+a.appointment_time) AT TIME ZONE c.timezone)<=now() THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('appointment',to_jsonb(a),'calendar',to_jsonb(c),'token_ciphertext',r.token_ciphertext,'effect',to_jsonb(e));
END $$;
CREATE FUNCTION public.commercial_booking_effect_finish(p_id uuid,p_token uuid,p_outcome text,p_error text DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql SET search_path=private,pg_temp AS $$
DECLARE n int;
BEGIN
 IF p_outcome NOT IN('done','pending','paused','unknown','cancelled') THEN RAISE EXCEPTION 'Invalid effect outcome'; END IF;
 UPDATE private.commercial_booking_effects SET status=p_outcome,last_error=left(p_error,200),available_at=CASE WHEN p_outcome='pending' THEN now()+make_interval(secs=>least(3600,30*power(2,least(attempts,6))::int)) ELSE available_at END,lease_token=NULL,lease_until=NULL WHERE id=p_id AND lease_token=p_token AND status='processing' AND lease_until>now();
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n=1;
END $$;
REVOKE ALL ON FUNCTION public.commercial_booking_effect_claim(uuid,int),public.commercial_booking_effect_validate(uuid,uuid),public.commercial_booking_effect_finish(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_booking_effect_claim(uuid,int),public.commercial_booking_effect_validate(uuid,uuid),public.commercial_booking_effect_finish(uuid,uuid,text,text) TO service_role;

-- Explicit completion of a genuinely reserved manual request; no fake assignee.
CREATE FUNCTION public.commercial_assign_booking(p_appointment uuid,p_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,private,pg_temp AS $$
DECLARE a public.appointments;c public.marketing_calendars;member uuid;
BEGIN
 SELECT * INTO a FROM appointments WHERE id=p_appointment FOR UPDATE;
 SELECT * INTO c FROM marketing_calendars WHERE id=a.calendar_id AND company_id=a.company_id FOR UPDATE;
 IF auth.uid() IS NULL OR NOT private.commercial_actor_scope_allowed(auth.uid(),a.company_id,c.booking_pipeline_id,c.id,a.opportunity_id,'assign') THEN RAISE EXCEPTION 'Assignment denied' USING ERRCODE='42501';END IF;
 IF NOT a.booking_pending_assignment OR coalesce(a.status,'') IN('annullato','cancellato','cancelled','disdetto','completato') THEN RAISE EXCEPTION 'Pending request unavailable';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('booking-site:'||c.booking_sede_id::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('booking-person:'||p_user::text,0));
 SELECT member_calendar_id INTO member FROM public.calendar_booking_candidates(c.id,a.appointment_date,a.appointment_time,a.id) WHERE user_id=p_user LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Operator no longer available' USING ERRCODE='23P01';END IF;
 UPDATE appointments SET assigned_to=p_user,booking_reserved_user_id=NULL,booking_pending_assignment=false,booking_member_calendar_id=member,booking_version=booking_version+1 WHERE id=a.id;
 UPDATE marketing_opportunities SET assigned_to=p_user WHERE id=a.opportunity_id AND company_id=a.company_id;
 UPDATE private.commercial_booking_effects SET status='cancelled',lease_token=NULL,lease_until=NULL WHERE appointment_id=a.id AND booking_version<>(SELECT booking_version FROM appointments WHERE id=a.id) AND status IN('pending','processing','paused');
 PERFORM private.commercial_booking_enqueue(a.id,'calendar_sync',jsonb_build_object('action','push-event'));
 PERFORM private.commercial_booking_enqueue(a.id,'customer_confirmation',jsonb_build_object('action','conferma'));
 PERFORM private.commercial_booking_enqueue(a.id,'owner_notification');
 PERFORM private.commercial_booking_reminders(a.id);
 RETURN jsonb_build_object('id',a.id,'status','confirmed');
END $$;
REVOKE ALL ON FUNCTION public.commercial_assign_booking(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_assign_booking(uuid,uuid) TO authenticated;

-- Ordinary authorized edits also invalidate old leases and schedule the authoritative new destination.
CREATE FUNCTION private.commercial_booking_changed_effects() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,private,pg_temp AS $$
DECLARE message_action text;sync_action text;
BEGIN
 IF NEW.booking_version=OLD.booking_version OR NOT EXISTS(SELECT 1 FROM private.commercial_booking_requests WHERE appointment_id=NEW.id) THEN RETURN NEW;END IF;
 UPDATE private.commercial_booking_effects SET status='cancelled',lease_token=NULL,lease_until=NULL WHERE appointment_id=NEW.id AND booking_version<>NEW.booking_version AND status IN('pending','processing','paused');
 message_action:=CASE WHEN NEW.status IN('annullato','cancellato','cancelled','disdetto') THEN 'annullato' WHEN NEW.appointment_date IS DISTINCT FROM OLD.appointment_date OR NEW.appointment_time IS DISTINCT FROM OLD.appointment_time OR NEW.calendar_id IS DISTINCT FROM OLD.calendar_id THEN 'spostato' ELSE 'conferma' END;
 sync_action:=CASE WHEN message_action='annullato' THEN 'delete-event' WHEN OLD.booking_pending_assignment THEN 'push-event' ELSE 'update-event' END;
 PERFORM private.commercial_booking_enqueue(NEW.id,'calendar_sync',jsonb_build_object('action',sync_action));
 PERFORM private.commercial_booking_enqueue(NEW.id,'customer_confirmation',jsonb_build_object('action',message_action));
 PERFORM private.commercial_booking_enqueue(NEW.id,'owner_notification',jsonb_build_object('action',message_action));
 IF message_action<>'annullato' THEN PERFORM private.commercial_booking_reminders(NEW.id);END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_booking_changed_effects() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER commercial_booking_changed_effects AFTER UPDATE ON public.appointments FOR EACH ROW EXECUTE FUNCTION private.commercial_booking_changed_effects();
