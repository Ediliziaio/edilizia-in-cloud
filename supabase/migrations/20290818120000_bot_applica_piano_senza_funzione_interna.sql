-- «Applica piano»: le assegnazioni senza la funzione interna dal nome generato (07/12/2026).
--
-- 20290818100000/110000 richiamavano private.commercial_raw_rpc_1179647: in
-- produzione esiste, ma il numero nel nome è generato da quel database e in una
-- ricostruzione da zero non c'è. Il CI («Complete offline database
-- reconstruction», contratto missing_catalog_reference) si è fermato. Qui
-- l'assegnazione è scritta direttamente con la stessa logica di
-- commessa_assegna_persona: persona attiva dell'azienda, fase della commessa,
-- blocco per non creare doppioni, costo orario da costo_orario_calcolato.
-- Il resto della funzione è identico a 20290818110000. Idempotente.

CREATE OR REPLACE FUNCTION public.bot_applica_piano_cantiere(
  p_user uuid, p_order uuid, p_fasi jsonb, p_persone jsonb, p_sottofasi jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
SET lock_timeout TO '3s'
AS $function$
DECLARE
  o public.orders;
  f jsonb;
  p jsonb;
  fasi_aggiornate int := 0;
  persone_assegnate int := 0;
  sottofasi_spostate int := 0;
  dal date;
  al date;
  v_fine date;
  v_emp public.employees;
  v_fase uuid;
  v_esistente uuid;
  v_tariffa numeric;
  v_ore numeric;
BEGIN
  IF p_user IS NULL OR p_order IS NULL THEN
    RAISE EXCEPTION 'Utente e commessa obbligatori' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(coalesce(p_fasi, '[]'::jsonb)) <> 'array' OR jsonb_typeof(coalesce(p_persone, '[]'::jsonb)) <> 'array'
     OR jsonb_typeof(coalesce(p_sottofasi, '[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_fasi, '[]'::jsonb)) > 60 OR jsonb_array_length(coalesce(p_persone, '[]'::jsonb)) > 120
     OR jsonb_array_length(coalesce(p_sottofasi, '[]'::jsonb)) > 500 THEN
    RAISE EXCEPTION 'Piano non valido' USING ERRCODE = '22023';
  END IF;

  -- Da qui in poi auth.uid() è chi ha scritto al bot: i controlli sono i suoi.
  PERFORM pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);

  SELECT * INTO o FROM public.orders WHERE id = p_order AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND
     OR NOT coalesce(public.user_can_access_company(o.company_id), false)
     OR NOT coalesce(public.has_permission_for_company(p_user, 'can_edit_orders', o.company_id), false)
     OR NOT coalesce(public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id), false)
     OR coalesce(public.utente_sola_lettura(o.company_id), false) THEN
    RAISE EXCEPTION 'Applicare il piano lo fa chi ha il permesso «Modifica commesse».' USING ERRCODE = '42501';
  END IF;

  FOR f IN SELECT * FROM jsonb_array_elements(coalesce(p_fasi, '[]'::jsonb)) LOOP
    dal := nullif(f->>'dal', '')::date;
    al := nullif(f->>'al', '')::date;
    IF dal IS NULL OR al IS NULL OR al < dal THEN
      RAISE EXCEPTION 'Date della fase non valide' USING ERRCODE = '22023';
    END IF;
    UPDATE public.order_work_phases
       SET start_date = dal, end_date = al, updated_at = now()
     WHERE id = (f->>'fase_id')::uuid AND order_id = o.id
       AND coalesce(status, '') NOT IN ('completata', 'completed')
       AND (start_date IS DISTINCT FROM dal OR end_date IS DISTINCT FROM al);
    IF FOUND THEN fasi_aggiornate := fasi_aggiornate + 1; END IF;
  END LOOP;

  -- Sottofasi non iniziate delle fasi del piano, dentro le date nuove della fase.
  UPDATE public.order_work_subphases s
     SET data_inizio = r.inizio, data_fine = r.fine, updated_at = now()
    FROM jsonb_to_recordset(coalesce(p_sottofasi, '[]'::jsonb)) r(id uuid, inizio date, fine date),
         public.order_work_phases ph
   WHERE s.id = r.id AND ph.id = s.phase_id AND ph.order_id = o.id
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_fasi, '[]'::jsonb)) a WHERE a->>'fase_id' = ph.id::text)
     AND NOT coalesce(s.fatta, false) AND s.iniziata_il IS NULL
     AND coalesce(s.giorni_lavorati, 0) = 0 AND coalesce(s.percentuale, 0) = 0
     AND r.inizio IS NOT NULL AND r.fine IS NOT NULL AND r.inizio <= r.fine
     AND r.inizio >= ph.start_date AND r.fine <= ph.end_date
     AND (s.data_inizio IS DISTINCT FROM r.inizio OR s.data_fine IS DISTINCT FROM r.fine);
  GET DIAGNOSTICS sottofasi_spostate = ROW_COUNT;

  -- Assegnazioni: stessa logica di commessa_assegna_persona (persona attiva
  -- dell'azienda, fase della commessa, nessun doppione, costo orario dalla scheda).
  FOR p IN SELECT * FROM jsonb_array_elements(coalesce(p_persone, '[]'::jsonb)) LOOP
    v_fase := nullif(p->>'fase_id', '')::uuid;
    v_ore := nullif(p->>'ore', '')::numeric;
    IF v_ore IS NOT NULL AND (v_ore < 0 OR v_ore::text IN ('NaN', 'Infinity', '-Infinity')) THEN
      RAISE EXCEPTION 'Ore previste non valide' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_emp FROM public.employees
     WHERE id = (p->>'employee_id')::uuid AND company_id = o.company_id AND coalesce(is_active, true);
    IF NOT FOUND THEN RAISE EXCEPTION 'Dipendente non disponibile nella commessa' USING ERRCODE = '42501'; END IF;
    IF v_fase IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.order_work_phases WHERE id = v_fase AND order_id = o.id) THEN
      RAISE EXCEPTION 'Lavorazione non disponibile nella commessa' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(o.id::text || ':' || v_emp.id::text || ':' || coalesce(v_fase::text, ''), 0));
    SELECT id INTO v_esistente FROM public.order_employees
     WHERE order_id = o.id AND employee_id = v_emp.id AND phase_id IS NOT DISTINCT FROM v_fase
     ORDER BY created_at, id LIMIT 1;
    IF v_esistente IS NULL THEN
      v_tariffa := public.costo_orario_calcolato(v_emp.id);
      INSERT INTO public.order_employees(order_id, employee_id, phase_id, hours_worked, hourly_rate, total_cost,
        planned_hours, planned_hourly_rate, cost_preventivo)
      VALUES (o.id, v_emp.id, v_fase, 0, coalesce(v_tariffa, 0), 0, v_ore,
        CASE WHEN v_ore IS NOT NULL THEN v_tariffa END, round(v_ore * v_tariffa, 2));
      persone_assegnate := persone_assegnate + 1;
    END IF;
  END LOOP;

  -- Fine lavori: si allunga se il cantiere finisce dopo, non si accorcia da sola.
  SELECT max(end_date) INTO v_fine FROM public.order_work_phases WHERE order_id = o.id;
  IF v_fine IS NOT NULL AND (o.work_end_date IS NULL OR v_fine > o.work_end_date) THEN
    UPDATE public.orders SET work_end_date = v_fine, updated_at = now() WHERE id = o.id;
  ELSE
    v_fine := o.work_end_date;
  END IF;

  IF fasi_aggiornate + sottofasi_spostate + persone_assegnate > 0 OR v_fine IS DISTINCT FROM o.work_end_date THEN
    INSERT INTO public.order_events(company_id, order_id, event_type, actor_id, payload)
    VALUES (o.company_id, o.id, 'nota_interna', p_user, jsonb_build_object(
      'description', format('Piano applicato da WhatsApp. Fasi aggiornate: %s, sottofasi spostate: %s, persone assegnate: %s.%s',
        fasi_aggiornate, sottofasi_spostate, persone_assegnate,
        CASE WHEN v_fine IS DISTINCT FROM o.work_end_date
          THEN format(' Fine lavori dal %s al %s.', coalesce(to_char(o.work_end_date, 'DD/MM/YYYY'), '—'), to_char(v_fine, 'DD/MM/YYYY'))
          ELSE '' END),
      'origine', 'whatsapp', 'fine_precedente', o.work_end_date, 'fine', v_fine,
      'fasi', p_fasi, 'sottofasi', p_sottofasi, 'persone', p_persone));
  END IF;

  RETURN jsonb_build_object('fasi_aggiornate', fasi_aggiornate, 'sottofasi_spostate', sottofasi_spostate,
    'persone_assegnate', persone_assegnate, 'fine_precedente', o.work_end_date, 'fine', v_fine);
END
$function$;

REVOKE ALL ON FUNCTION public.bot_applica_piano_cantiere(uuid, uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bot_applica_piano_cantiere(uuid, uuid, jsonb, jsonb, jsonb) TO service_role;
