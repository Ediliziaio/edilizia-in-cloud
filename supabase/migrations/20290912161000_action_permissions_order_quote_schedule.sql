-- Schedule only the native undated phases of a quote being converted in this
-- transaction. This private initializer confers no later phase/header edit.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_order_initial_quote_schedule(_company uuid,_order uuid,_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();created public.orders;calendar jsonb;closed_days date[];
 saturday boolean;phase_count integer;available integer;base_days integer;remaining integer;duration integer;
 cursor_day date;phase_start date;phase_end date;phase record;day_count integer;
BEGIN
 IF NOT(_data ? 'initial_quote_calendar') THEN RETURN;END IF;
 SELECT * INTO created FROM public.orders WHERE id=_order AND company_id=_company
  AND created_by=actor AND deleted_at IS NULL FOR UPDATE;
 IF actor IS NULL OR NOT FOUND OR created.quote_id IS NULL THEN
  RAISE EXCEPTION 'Pianificazione iniziale del preventivo non autorizzata.' USING ERRCODE='42501';END IF;
 calendar:=_data->'initial_quote_calendar';
 IF jsonb_typeof(calendar) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(calendar) k
   WHERE k<>ALL(ARRAY['saturday','closures']))
  OR jsonb_typeof(calendar->'saturday') IS DISTINCT FROM 'boolean'
  OR jsonb_typeof(calendar->'closures') IS DISTINCT FROM 'array' OR jsonb_array_length(calendar->'closures')>4096
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(calendar->'closures') d
   WHERE jsonb_typeof(d)<>'string' OR (d#>>'{}') !~ '^\d{4}-\d{2}-\d{2}$') THEN
  RAISE EXCEPTION 'Calendario iniziale non valido.' USING ERRCODE='22023';END IF;
 saturday:=(calendar->>'saturday')::boolean;
 SELECT coalesce(array_agg((d#>>'{}')::date),'{}'::date[]) INTO closed_days FROM jsonb_array_elements(calendar->'closures') d;
 -- With no full range the original planner leaves undated quote phases
 -- alone. Existing dates also take precedence over a later initialization.
 IF created.work_start_date IS NULL OR created.work_end_date IS NULL OR created.work_end_date<created.work_start_date
  OR EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.order_id=_order AND(f.start_date IS NOT NULL OR f.end_date IS NOT NULL)) THEN RETURN;END IF;
 SELECT count(*)::integer INTO phase_count FROM public.order_work_phases WHERE order_id=_order AND company_id=_company;
 IF phase_count=0 THEN RETURN;END IF;
 IF phase_count>5000 THEN RAISE EXCEPTION 'Troppe fasi da pianificare alla creazione.' USING ERRCODE='22023';END IF;
 -- Conversion creates phases without hand-entered duration, including its
 -- computo chapters. Refuse an unexpected source instead of overwriting one.
 IF EXISTS(SELECT 1 FROM public.order_work_subphases c JOIN public.order_work_phases f ON f.id=c.phase_id
  WHERE f.order_id=_order AND c.giorni IS NOT NULL) THEN
  RAISE EXCEPTION 'Le fasi hanno già una durata: verifica la pianificazione.' USING ERRCODE='22023';END IF;
 -- Same inclusive bound and remainder allocation as pianificaFasi: weekdays
 -- chosen in the form, closures, first free phase receives the first extra.
 SELECT count(*)::integer INTO available FROM generate_series(created.work_start_date,
  least(created.work_end_date,created.work_start_date+3650),interval '1 day') d
  WHERE extract(isodow FROM d)<>7 AND(saturday OR extract(isodow FROM d)<>6) AND NOT(d::date=ANY(closed_days));
 base_days:=greatest(1,available/phase_count);
 remaining:=CASE WHEN available>=phase_count THEN available-base_days*phase_count ELSE 0 END;
 cursor_day:=created.work_start_date;
 FOR phase IN SELECT id FROM public.order_work_phases WHERE order_id=_order AND company_id=_company ORDER BY position,id LOOP
  duration:=base_days+CASE WHEN remaining>0 THEN 1 ELSE 0 END;remaining:=greatest(0,remaining-1);
  phase_start:=NULL;phase_end:=NULL;day_count:=0;
  WHILE day_count<duration LOOP
   IF cursor_day-created.work_start_date>40000 THEN RAISE EXCEPTION 'Calendario iniziale senza giorni disponibili.' USING ERRCODE='22023';END IF;
   IF extract(isodow FROM cursor_day)<>7 AND(saturday OR extract(isodow FROM cursor_day)<>6) AND NOT(cursor_day=ANY(closed_days)) THEN
    IF phase_start IS NULL THEN phase_start:=cursor_day;END IF;
    phase_end:=cursor_day;day_count:=day_count+1;
   END IF;
   cursor_day:=cursor_day+1;
  END LOOP;
  UPDATE public.order_work_phases SET start_date=phase_start,end_date=phase_end WHERE id=phase.id AND order_id=_order AND company_id=_company;
 END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_initial_quote_schedule(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $initial_setup$
DECLARE original record;patched text;
 anchor text:=' IF _data ? ''initial_phases'' AND _data->''initial_phases''<>''[]''::jsonb THEN';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
 WHERE p.oid='private.authorization_order_initial_setup(uuid,uuid,jsonb)'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM '562bb33a588a3f86d6dc87f272730de9'
  OR (length(original.prosrc)-length(replace(original.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Inizializzazione della commessa cambiata.';END IF;
 patched:=replace(original.prosrc,anchor,
  ' PERFORM private.authorization_order_initial_quote_schedule(_company,_order,_data);'||chr(10)||anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
END $initial_setup$;
COMMIT;
