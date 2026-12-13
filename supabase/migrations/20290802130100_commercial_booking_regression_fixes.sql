-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Additive fixes. Existing historical migrations and business rows are unchanged.
-- Serialize both public URL namespaces, including concurrent cross-tenant writes.
CREATE FUNCTION private.commercial_booking_namespace_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE group_slug text:=nullif(NEW.booking_settings->>'site_slug','');
BEGIN
 -- No new name is claimed by a private/draft insert or a complete removal.
 IF nullif(NEW.booking_slug,'') IS NULL AND group_slug IS NULL THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND NEW.booking_slug IS NOT DISTINCT FROM OLD.booking_slug AND group_slug IS NOT DISTINCT FROM nullif(OLD.booking_settings->>'site_slug','') AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN RETURN NEW;END IF;
 -- A fresh statement snapshot after the lock is essential for cross-namespace
 -- checks. Explicit snapshot-isolation writers must submit this change under RC.
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Retry public booking address update under read committed' USING ERRCODE='PT409';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('commercial-booking-public-namespace',0));
 IF group_slug IS NOT NULL AND(group_slug=NEW.booking_slug OR EXISTS(
  SELECT 1 FROM public.marketing_calendars c WHERE c.id<>NEW.id AND(
   c.booking_slug=group_slug OR(c.company_id<>NEW.company_id AND c.booking_settings->>'site_slug'=group_slug)))) THEN
  RAISE EXCEPTION 'Indirizzo pubblico già utilizzato' USING ERRCODE='23505';
 END IF;
 IF nullif(NEW.booking_slug,'') IS NOT NULL AND EXISTS(
  SELECT 1 FROM public.marketing_calendars c WHERE c.id<>NEW.id AND c.booking_settings->>'site_slug'=NEW.booking_slug) THEN
  RAISE EXCEPTION 'Indirizzo pubblico già utilizzato' USING ERRCODE='23505';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_booking_namespace_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER aa_commercial_booking_namespace BEFORE INSERT OR UPDATE OF booking_slug,booking_settings,company_id ON public.marketing_calendars FOR EACH ROW EXECUTE FUNCTION private.commercial_booking_namespace_guard();

-- Missing/invalid options are not a valid enum, even when SQL NULL is involved.
DO $options$
DECLARE definition text;marker text;
BEGIN
 definition:=pg_get_functiondef('private.commercial_validate_booking_config()'::regprocedure);
 marker:='jsonb_typeof(item->''options'')<>''array''';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking field configuration contract changed';END IF;
 definition:=replace(definition,marker,'jsonb_typeof(item->''options'') IS DISTINCT FROM ''array''');
 marker:=' IF item->>''type''=''select'' AND';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking select contract changed';END IF;
 definition:=replace(definition,marker,E' IF item->>''type''=''select'' AND jsonb_typeof(item->''options'')=''array'' AND EXISTS(SELECT 1 FROM jsonb_array_elements(item->''options'') option WHERE jsonb_typeof(option)<>''string'' OR length(btrim(option#>>''{}'')) NOT BETWEEN 1 AND 2000) THEN RAISE EXCEPTION ''Opzioni non valide'';END IF;\n IF item->>''type''=''select'' AND');
 EXECUTE definition;
 -- A pre-existing malformed enum must fail closed on booking, too.
 definition:=pg_get_functiondef('public.commercial_create_booking(uuid,text,text,date,time,jsonb,jsonb,jsonb,jsonb,text,text)'::regprocedure);
 marker:=' FOR field IN SELECT value FROM jsonb_array_elements(coalesce(c.booking_settings->''form_fields'',''[]'')) LOOP';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking field validation contract changed';END IF;
 definition:=replace(definition,marker,marker||E'\n  IF field->>''type''=''select'' AND (jsonb_typeof(field->''options'') IS DISTINCT FROM ''array'' OR jsonb_array_length(field->''options'') NOT BETWEEN 1 AND 50) THEN RAISE EXCEPTION ''Configurazione opzioni non valida'' USING ERRCODE=''22023'';END IF;');
 EXECUTE definition;
END $options$;

-- The live proof uses the same member/pool buffer maximum as cached busy slots.
DO $buffers$
DECLARE definition text;before_marker text;after_marker text;predicate text;replacement text;
BEGIN
 definition:=pg_get_functiondef('public.calendar_booking_candidates(uuid,date,time,uuid)'::regprocedure);
 before_marker:=' AND (s->>''external_busy_policy''<>''strict'' OR NOT EXISTS(';
 after_marker:=E'\n ORDER BY';
 IF strpos(definition,before_marker)=0 OR strpos(substr(definition,strpos(definition,before_marker)),after_marker)=0 THEN RAISE EXCEPTION 'Booking live proof contract changed';END IF;
 predicate:=split_part(substr(definition,strpos(definition,before_marker)),after_marker,1);
 replacement:=replace(predicate,'coalesce(c.buffer_before_min,0)','greatest(coalesce(c.buffer_before_min,0),coalesce((SELECT m.buffer_before_min FROM public.marketing_calendars m WHERE m.id=x.member_calendar_id AND m.company_id=c.company_id),0))');
 replacement:=replace(replacement,'coalesce(c.buffer_after_min,0)','greatest(coalesce(c.buffer_after_min,0),coalesce((SELECT m.buffer_after_min FROM public.marketing_calendars m WHERE m.id=x.member_calendar_id AND m.company_id=c.company_id),0))');
 IF replacement=predicate THEN RAISE EXCEPTION 'Booking member buffer transformation failed';END IF;
 EXECUTE replace(definition,predicate,replacement);
END $buffers$;

-- A server-maintained result marker lets invoker callers distinguish durable
-- commercial effects from legacy synchronization without private-table access.
ALTER TABLE public.appointments ADD COLUMN booking_outbox_managed boolean NOT NULL DEFAULT false;
CREATE FUNCTION private.commercial_booking_change_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 NEW.booking_outbox_managed:=EXISTS(SELECT 1 FROM private.commercial_booking_requests r WHERE r.appointment_id=NEW.id AND r.company_id=NEW.company_id);
 IF TG_OP='UPDATE' AND NEW.booking_outbox_managed AND NEW.booking_version=OLD.booking_version AND(
  (coalesce(NEW.status,'') IN('annullato','cancellato','cancelled','disdetto')) IS DISTINCT FROM (coalesce(OLD.status,'') IN('annullato','cancellato','cancelled','disdetto')) OR NEW.calendar_id IS DISTINCT FROM OLD.calendar_id OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to OR
  NEW.booking_reserved_user_id IS DISTINCT FROM OLD.booking_reserved_user_id OR NEW.appointment_date IS DISTINCT FROM OLD.appointment_date OR
  NEW.appointment_time IS DISTINCT FROM OLD.appointment_time OR NEW.appointment_end_time IS DISTINCT FROM OLD.appointment_end_time OR
  EXISTS(SELECT 1 FROM unnest(ARRAY['title','description','formatted_address','address_line','address_city','address_postal_code','address_province','address_country','address_notes','lat','lng','place_id','appointment_type','contact_id','opportunity_id','order_id','meeting_provider']) field WHERE to_jsonb(NEW)->field IS DISTINCT FROM to_jsonb(OLD)->field)) THEN
  NEW.booking_version:=OLD.booking_version+1;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_booking_change_version() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zy_commercial_booking_change_version BEFORE INSERT OR UPDATE ON public.appointments FOR EACH ROW EXECUTE FUNCTION private.commercial_booking_change_version();
CREATE FUNCTION public.commercial_cancel_booking(p_appointment uuid,p_company_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 UPDATE public.appointments SET status='annullato',cancelled_at=CASE WHEN coalesce(status,'') IN('annullato','cancellato','cancelled','disdetto') THEN coalesce(cancelled_at,now()) ELSE now() END,cancelled_by=CASE WHEN coalesce(status,'') IN('annullato','cancellato','cancelled','disdetto') THEN cancelled_by ELSE coalesce(auth.uid()::text,'sistema') END
 WHERE id=p_appointment AND company_id=p_company_id
 RETURNING jsonb_build_object('id',id,'outbox_managed',booking_outbox_managed) INTO result;
 IF NOT FOUND THEN RAISE EXCEPTION 'Appointment cancellation denied' USING ERRCODE='42501';END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.commercial_cancel_booking(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_cancel_booking(uuid,uuid) TO authenticated,service_role;

-- Extend a still-valid token for a legitimate new appointment date. Never
-- revive an expired token or change its permitted actions.
CREATE FUNCTION private.commercial_booking_extend_token() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE zone text;
BEGIN
 IF NEW.calendar_id IS DISTINCT FROM OLD.calendar_id OR NEW.appointment_date IS DISTINCT FROM OLD.appointment_date OR NEW.appointment_time IS DISTINCT FROM OLD.appointment_time THEN
  SELECT c.timezone INTO zone FROM public.marketing_calendars c WHERE c.id=NEW.calendar_id AND c.company_id=NEW.company_id;
  IF zone IS NOT NULL THEN UPDATE private.commercial_booking_requests SET token_expires_at=greatest(token_expires_at,((NEW.appointment_date+NEW.appointment_time) AT TIME ZONE zone)+interval '30 days') WHERE appointment_id=NEW.id AND company_id=NEW.company_id AND token_expires_at>now();END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_booking_extend_token() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER commercial_booking_extend_token AFTER UPDATE ON public.appointments FOR EACH ROW EXECUTE FUNCTION private.commercial_booking_extend_token();

-- Civil timestamps in repeated DST hours must use PostgreSQL's own decision.
CREATE FUNCTION private.commercial_booking_times(p_appointment uuid,p_company uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('appointment_start_at',(a.appointment_date+a.appointment_time) AT TIME ZONE c.timezone,
  'appointment_end_at',(a.appointment_date+coalesce(a.appointment_end_time,a.appointment_time+make_interval(mins=>c.duration_minutes))) AT TIME ZONE c.timezone)
 FROM public.appointments a JOIN public.marketing_calendars c ON c.id=a.calendar_id AND c.company_id=a.company_id WHERE a.id=p_appointment AND a.company_id=p_company
$$;
REVOKE ALL ON FUNCTION private.commercial_booking_times(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_booking_times(uuid,uuid) TO service_role;
DO $instants$
DECLARE definition text;marker text;
BEGIN
 definition:=pg_get_functiondef('public.commercial_booking_from_token(text)'::regprocedure);
 marker:=' RETURN jsonb_build_object(''id'',a.id';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking manage DTO contract changed';END IF;
 EXECUTE replace(definition,marker,' RETURN private.commercial_booking_times(a.id,a.company_id)||jsonb_build_object(''id'',a.id');
 definition:=pg_get_functiondef('public.commercial_create_booking(uuid,text,text,date,time,jsonb,jsonb,jsonb,jsonb,text,text)'::regprocedure);
 marker:=' RETURN jsonb_build_object(''id'',old.appointment_id';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking duplicate DTO contract changed';END IF;
 definition:=replace(definition,marker,' RETURN private.commercial_booking_times(old.appointment_id,c.company_id)||jsonb_build_object(''id'',old.appointment_id');
 marker:=' RETURN jsonb_build_object(''id'',aid';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking create DTO contract changed';END IF;
 EXECUTE replace(definition,marker,' RETURN private.commercial_booking_times(aid,c.company_id)||jsonb_build_object(''id'',aid');
END $instants$;

-- Time metadata accompanies the unchanged string slot list; no visitor-side DST
-- heuristic is needed. Only the existing service boundary can request this map.
CREATE FUNCTION public.commercial_booking_slot_times(p_calendar uuid,p_date date,p_slots text[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_object_agg(slot,(p_date+slot::time) AT TIME ZONE c.timezone),'{}'::jsonb)
 FROM public.marketing_calendars c CROSS JOIN unnest(p_slots) slot WHERE c.id=p_calendar
$$;
REVOKE ALL ON FUNCTION public.commercial_booking_slot_times(uuid,date,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_booking_slot_times(uuid,date,text[]) TO service_role;

-- Static operator eligibility mirrors the candidate reader before its date/busy
-- checks. A coordinator outside the pool and unauthorized members are not booked.
CREATE FUNCTION public.commercial_booking_operators(p_calendar uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(array_agg(DISTINCT m.owner_id) FILTER(WHERE m.owner_id IS NOT NULL),'{}'::uuid[])
 FROM public.marketing_calendars c
 CROSS JOIN LATERAL unnest(CASE WHEN c.calendar_type='team' AND cardinality(c.team_calendar_ids)>0 THEN c.team_calendar_ids ELSE ARRAY[c.id] END) candidate(id)
 JOIN public.marketing_calendars m ON m.id=candidate.id AND m.company_id=c.company_id AND m.is_active AND(m.id=c.id OR m.calendar_type='personal')
 WHERE c.id=p_calendar AND c.is_active
 AND(c.booking_settings->>'assignment_strategy'<>'specific' OR m.owner_id=c.owner_id)
 AND(m.id=c.id OR public.has_permission_for_company(m.owner_id,'can_view_calendar',m.company_id))
 AND(public.commercial_service_decision(m.owner_id,c.company_id,'pipeline',c.booking_pipeline_id,'view_opportunities')->>'allowed')::boolean
 AND(public.commercial_service_decision(m.owner_id,c.company_id,'calendar',c.id,'view')->>'allowed')::boolean
$$;
REVOKE ALL ON FUNCTION public.commercial_booking_operators(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_booking_operators(uuid) TO service_role;

-- Ordinary row edits already hold the appointment before extending its request.
-- Match that lock order in token management and recheck all token authority after
-- waiting; this avoids a request/appointment deadlock without weakening expiry.
DO $manage_locks$
DECLARE definition text;marker text;
BEGIN
 definition:=pg_get_functiondef('public.commercial_manage_booking(text,text,date,time,uuid,text)'::regprocedure);
 marker:=' SELECT * INTO r FROM private.commercial_booking_requests WHERE token_hash=p_hash AND token_expires_at>now() FOR UPDATE;';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking token lock contract changed';END IF;
 definition:=replace(definition,marker,' SELECT * INTO r FROM private.commercial_booking_requests WHERE token_hash=p_hash AND token_expires_at>now();');
 marker:=' SELECT * INTO a FROM appointments WHERE id=r.appointment_id AND company_id=r.company_id FOR UPDATE;';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking appointment lock contract changed';END IF;
 definition:=replace(definition,marker,marker||E'\n SELECT locked.* INTO r FROM private.commercial_booking_requests locked WHERE locked.id=r.id AND locked.appointment_id=a.id AND locked.company_id=a.company_id AND locked.token_hash=p_hash AND locked.token_expires_at>now() FOR UPDATE;\n IF NOT FOUND OR NOT (p_action=ANY(r.token_actions)) THEN RAISE EXCEPTION ''Link non valido o scaduto'' USING ERRCODE=''42501'';END IF;');
 EXECUTE definition;
END $manage_locks$;
