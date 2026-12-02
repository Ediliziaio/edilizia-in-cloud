-- Proposta HR-02. Conserva firme, decorrenze e snapshot dei rapportini.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.personale_salva_costo(p_profilo_id uuid, p_dati jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_h public.hr_profili;
  v_emp uuid;
  v_num numeric;
  v_dal date;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
begin
  select h.* into v_h from public.hr_profili h
   where h.id = p_profilo_id
     and auth.uid() is not null
     and public.puo_vedere_persone(h.company_id)
     and public.puo_modificare_persone(h.company_id)
     and (private.office_company_rights(h.company_id)->>'personal')::boolean is true
   for update;
  if not found then
    raise exception using errcode = '42501', message = 'Non puoi modificare il costo di questa persona.';
  end if;

  -- Da quando vale il costo nuovo: vuoto = oggi; nel passato al massimo un anno; mai nel futuro.
  if nullif(trim(coalesce(p_dati->>'decorrenza', '')), '') is not null then
    if (p_dati->>'decorrenza') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception using errcode = '22023', message = 'La data da cui vale il costo non è valida.';
    end if;
    v_dal := (p_dati->>'decorrenza')::date;
    if v_dal > v_oggi then
      raise exception using errcode = '22023', message = 'Il costo non può valere da una data futura: scrivilo quel giorno.';
    end if;
    if v_dal < v_oggi - 366 then
      raise exception using errcode = '22023', message = 'Il costo può valere al massimo da un anno fa.';
    end if;
  end if;

  v_emp := v_h.employee_id;
  if v_emp is not null then
    perform 1 from public.employees e where e.id = v_emp and e.company_id = v_h.company_id for no key update;
    if not found then
      raise exception using errcode = '42501', message = 'Scheda dipendente della persona non disponibile.';
    end if;
  else
    perform set_config('manodopera.crea_da_scheda', 'on', true);
    insert into public.employees (company_id, first_name, last_name, email, phone, user_id, is_active, role_type, area, data_assunzione, qualifica)
    values (v_h.company_id, v_h.nome, v_h.cognome, nullif(trim(v_h.email), ''), v_h.telefono,
            case when v_h.user_id is not null
                      and not exists (select 1 from public.employees x where x.company_id = v_h.company_id and x.user_id = v_h.user_id)
                 then v_h.user_id end,
            coalesce(v_h.attivo, true),
            case when v_h.lavora_in_cantiere then 'operaio' else 'staff_interno' end,
            case when v_h.lavora_in_cantiere then 'cantiere' else 'amministrazione' end,
            v_h.data_assunzione, v_h.mansione)
    returning id into v_emp;
    perform set_config('manodopera.crea_da_scheda', '', true);
    update public.hr_profili set employee_id = v_emp where id = v_h.id and company_id = v_h.company_id;
  end if;

  perform set_config('eic.costo_decorrenza', coalesce(v_dal::text, ''), true);

  if p_dati ? 'costo_orario' then
    v_num := public.numero_italiano(p_dati->>'costo_orario');
    if v_num is not null and v_num < 0 then
      raise exception using errcode = '22023', message = 'Il costo orario non può essere negativo.';
    end if;
  end if;
  -- Un solo UPDATE registra la tariffa finale prima del recupero automatico.
  if p_dati ?| array['costo_orario','stipendio_lordo','ore_mese','contributi_percento'] then
    update public.employees e set
      costo_orario = case when p_dati ? 'costo_orario' then nullif(v_num, 0) else e.costo_orario end,
      gross_salary = case when p_dati ? 'stipendio_lordo' then public.numero_italiano(p_dati->>'stipendio_lordo') else e.gross_salary end,
      monthly_hours = case when p_dati ? 'ore_mese' then round(public.numero_italiano(p_dati->>'ore_mese'))::int else e.monthly_hours end,
      inps_rate = case when p_dati ? 'contributi_percento' then public.numero_italiano(p_dati->>'contributi_percento') else e.inps_rate end
    where e.id = v_emp and e.company_id = v_h.company_id;
  end if;

  perform set_config('eic.costo_decorrenza', '', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.personale_costo(p_profilo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_h public.hr_profili;
  v_e public.employees;
  v_tipo text;
  v_inps numeric;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_ora record;
  v_prima numeric;
  v_da_aggiornare integer;
begin
  select h.* into v_h from public.hr_profili h
   where h.id = p_profilo_id
     and auth.uid() is not null
     and public.puo_vedere_persone(h.company_id)
     and (private.office_company_rights(h.company_id)->>'personal')::boolean is true;
  if not found then
    raise exception using errcode = '42501', message = 'Non puoi vedere il costo di questa persona.';
  end if;
  if v_h.employee_id is not null then
    select * into v_e from public.employees where id = v_h.employee_id and company_id = v_h.company_id;
    if not found then
      raise exception using errcode = '42501', message = 'Scheda dipendente della persona non disponibile.';
    end if;
  end if;
  v_tipo := public.profilo_costo_dipendente(v_e.profilo_costo, v_e.role_type, v_e.qualifica, v_e.area);
  select coalesce(c.inps, d.inps) into v_inps
    from public.costo_personale_preset(v_tipo) d
    left join public.costo_personale_parametri c on c.company_id = v_h.company_id and c.profilo = v_tipo;

  -- Il costo che vale oggi nello storico, da quando, e quello di prima.
  select s.valido_dal, s.costo_orario into v_ora
    from public.costi_orari_storico s
   where s.company_id = v_h.company_id and s.tipo = 'dipendente' and s.risorsa_id = v_e.id and s.valido_dal <= v_oggi and s.valido_dal > '-infinity'
   order by s.valido_dal desc limit 1;
  if v_ora.valido_dal is not null then
    select s.costo_orario into v_prima
      from public.costi_orari_storico s
     where s.company_id = v_h.company_id and s.tipo = 'dipendente' and s.risorsa_id = v_e.id and s.valido_dal < v_ora.valido_dal
     order by s.valido_dal desc limit 1;
    -- Rapportini approvati dalla decorrenza con un costo diverso da quello che vale adesso.
    select count(*) into v_da_aggiornare
      from public.campo_rapportini r
     where r.company_id = v_h.company_id and r.approvato and r.annullato_at is null
       and r.data_lavoro >= v_ora.valido_dal
       and exists (
         select 1 from jsonb_array_elements(case when jsonb_typeof(r.presenze_registrate) = 'array' then r.presenze_registrate else '[]'::jsonb end) p
          where p->>'employee_id' = v_e.id::text and coalesce((p->>'ore')::numeric, 0) > 0
            and abs(coalesce((p->>'costo')::numeric, 0) - round((p->>'ore')::numeric * coalesce(v_ora.costo_orario, 0), 2)) > 0.01);
  end if;

  return jsonb_build_object(
    'ha_scheda_costo', v_h.employee_id is not null,
    'costo_orario', public.manodopera_costo_orario(v_h.employee_id),
    'costo_orario_scritto', case when coalesce(v_e.costo_orario, 0) > 0 then v_e.costo_orario end,
    'stipendio_lordo', v_e.gross_salary,
    'ore_mese', v_e.monthly_hours,
    'contributi_percento', v_e.inps_rate,
    'tipo', v_tipo,
    'inps_del_tipo', v_inps,
    'valido_dal', v_ora.valido_dal,
    'costo_precedente', v_prima,
    'rapportini_col_costo_di_prima', coalesce(v_da_aggiornare, 0)
  );
end;
$function$;

REVOKE ALL ON FUNCTION public.personale_costo(uuid), public.personale_salva_costo(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.personale_costo(uuid), public.personale_salva_costo(uuid, jsonb) TO authenticated;

DROP POLICY IF EXISTS costi_orari_storico_lettura ON public.costi_orari_storico;
CREATE POLICY costi_orari_storico_lettura ON public.costi_orari_storico FOR SELECT TO authenticated
  USING (
    public.user_can_access_company(company_id)
    AND public.has_permission_for_company((SELECT auth.uid()), 'can_view_costs', company_id)
    AND (tipo = 'mezzo' OR (
      tipo = 'dipendente'
      AND (public.puo_vedere_persone(company_id)
        OR public.has_permission_for_company((SELECT auth.uid()), 'can_view_employees', company_id))
      AND NOT public.utente_e_cliente_esterno()
      AND NOT public.utente_bloccato()
    ))
  );

-- Completa ogni quota mancante con la tariffa valida alla data del rapporto.
CREATE OR REPLACE FUNCTION public.rapportino_costo_recupera(p_employee uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  e public.employees;
  r record;
  v_rapportini uuid[];
  v_mese date;
  v_tariffa numeric;
  v_entry jsonb;
  v_snapshot jsonb;
  v_origine jsonb;
  v_deltas jsonb;
  v_delta record;
  v_totale numeric;
  v_ore numeric;
  v_costo numeric;
  v_row uuid;
  v_nuova boolean;
  n integer := 0;
BEGIN
  SELECT * INTO e FROM public.employees WHERE id = p_employee;
  IF NOT FOUND THEN RETURN 0; END IF;

  -- Blocca prima tutti i rapportini e tutti i mesi coinvolti, in ordine.
  -- Nessuna riga economica viene presa in carico mentre si aspetta un altro mese.
  v_rapportini := ARRAY(
    SELECT x.id
    FROM public.campo_rapportini x
    WHERE x.company_id = e.company_id AND x.approvato AND x.annullato_at IS NULL
      AND x.costo_registrato_at IS NOT NULL AND x.data_lavoro IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.hr_chiusure_mensili c
        WHERE c.company_id = e.company_id AND c.mese = date_trunc('month', x.data_lavoro)::date AND c.stato = 'chiuso'
      )
      AND (
        EXISTS (
          SELECT 1 FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(x.presenze_registrate) = 'array' THEN x.presenze_registrate ELSE '[]'::jsonb END
          ) AS p
          WHERE p->>'employee_id' = e.id::text AND coalesce(p->>'costo', '0') ~ '^0([.]0+)?$'
        )
        OR (e.user_id IS NOT NULL AND x.user_id = e.user_id
          AND coalesce(jsonb_array_length(case when jsonb_typeof(x.presenze) = 'array' then x.presenze else '[]'::jsonb end), 0) = 0
          AND coalesce(jsonb_array_length(case when jsonb_typeof(x.presenze_registrate) = 'array' then x.presenze_registrate else '[]'::jsonb end), 0) = 0
          AND coalesce(x.ore_lavorate, 0) + coalesce(x.ore_straordinario, 0) > 0)
      )
    ORDER BY x.data_lavoro, x.id
    FOR UPDATE
  );
  FOR v_mese IN
    SELECT DISTINCT date_trunc('month', x.data_lavoro)::date
    FROM public.campo_rapportini x WHERE x.id = ANY(v_rapportini)
    ORDER BY 1
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('hr-month:' || e.company_id::text || ':' || to_char(v_mese, 'YYYY-MM'), 0));
  END LOOP;

  FOR r IN
    SELECT x.id, x.order_id, x.data_lavoro, x.presenze_registrate, x.costo_manodopera, x.fasi_lavorate,
           x.ore_lavorate, x.ore_straordinario
    FROM public.campo_rapportini x
    WHERE x.id = ANY(v_rapportini)
      AND NOT EXISTS (
        SELECT 1 FROM public.hr_chiusure_mensili c
        WHERE c.company_id = e.company_id AND c.mese = date_trunc('month', x.data_lavoro)::date AND c.stato = 'chiuso'
      )
    ORDER BY x.data_lavoro, x.id
  LOOP
    v_tariffa := private.costo_orario_dipendente_al(e.id, r.data_lavoro);
    IF v_tariffa IS NULL OR v_tariffa <= 0 THEN CONTINUE; END IF;

    v_origine := CASE WHEN jsonb_typeof(r.presenze_registrate) = 'array' THEN r.presenze_registrate ELSE '[]'::jsonb END;
    v_nuova := jsonb_array_length(v_origine) = 0;
    IF v_nuova THEN
      v_origine := jsonb_build_array(jsonb_build_object(
        'employee_id', e.id, 'ore', coalesce(r.ore_lavorate, 0) + coalesce(r.ore_straordinario, 0),
        'phase_id', CASE WHEN jsonb_typeof(r.fasi_lavorate) = 'array' AND jsonb_array_length(r.fasi_lavorate) = 1
          THEN r.fasi_lavorate->0->>'phase_id' END,
        'costo', 0
      ));
    END IF;
    v_snapshot := '[]'::jsonb;
    v_deltas := '[]'::jsonb;
    v_totale := 0;
    FOR v_entry IN SELECT value FROM jsonb_array_elements(v_origine) LOOP
      IF v_entry->>'employee_id' = e.id::text
         AND coalesce(v_entry->>'costo', '0') ~ '^0([.]0+)?$'
         AND v_entry->>'ore' ~ '^[0-9]+([.][0-9]+)?$'
         AND (NULLIF(v_entry->>'phase_id', '') IS NULL
           OR v_entry->>'phase_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
        v_ore := (v_entry->>'ore')::numeric;
        v_costo := round(v_ore * v_tariffa, 2);
        IF v_costo > 0 THEN
          v_entry := (v_entry - 'costo_mancante') || jsonb_build_object('costo', v_costo);
          v_deltas := v_deltas || jsonb_build_object('fase', NULLIF(v_entry->>'phase_id', ''), 'ore', v_ore, 'costo', v_costo);
          v_totale := v_totale + v_costo;
        END IF;
      END IF;
      v_snapshot := v_snapshot || jsonb_build_array(v_entry);
    END LOOP;
    IF v_totale = 0 THEN CONTINUE; END IF;

    -- Le ore dello snapshot esistente sono già nel consuntivo. Aggiungi le ore
    -- soltanto per la prima attribuzione o se la riga economica è assente.
    FOR v_delta IN
      SELECT (p->>'fase')::uuid AS fase, sum((p->>'ore')::numeric) AS ore, sum((p->>'costo')::numeric) AS costo
      FROM jsonb_array_elements(v_deltas) p GROUP BY 1 ORDER BY 1
    LOOP
      SELECT id INTO v_row FROM public.order_employees
      WHERE order_id = r.order_id AND employee_id = e.id AND phase_id IS NOT DISTINCT FROM v_delta.fase
      ORDER BY id LIMIT 1;
      IF v_row IS NULL THEN
        INSERT INTO public.order_employees (order_id, employee_id, phase_id, hourly_rate, hours_worked, total_cost)
        VALUES (r.order_id, e.id, v_delta.fase, round(v_delta.costo / v_delta.ore, 2), v_delta.ore, v_delta.costo);
      ELSE
        UPDATE public.order_employees
        SET hours_worked = coalesce(hours_worked, 0) + CASE WHEN v_nuova THEN v_delta.ore ELSE 0 END,
            total_cost = coalesce(total_cost, 0) + v_delta.costo,
            hourly_rate = coalesce(round((coalesce(total_cost, 0) + v_delta.costo)
              / nullif(coalesce(hours_worked, 0) + CASE WHEN v_nuova THEN v_delta.ore ELSE 0 END, 0), 2), v_tariffa)
        WHERE id = v_row;
      END IF;
    END LOOP;

    -- Scrive solo gli importi. La guardia mensile resta attiva anche in replica.
    SET LOCAL session_replication_role = replica;
    UPDATE public.campo_rapportini SET costo_manodopera = coalesce(r.costo_manodopera, 0) + v_totale,
      presenze_registrate = v_snapshot WHERE id = r.id;
    SET LOCAL session_replication_role = origin;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$function$;
REVOKE ALL ON FUNCTION public.rapportino_costo_recupera(uuid) FROM PUBLIC, anon, authenticated;

-- PostgreSQL esegue i trigger dello stesso tipo in ordine alfabetico.
-- Leggi lo storico dopo che la modifica e la sua decorrenza sono state registrate.
DROP TRIGGER IF EXISTS trg_employees_costo_recupera ON public.employees;
DROP TRIGGER IF EXISTS zz_employees_costo_recupera ON public.employees;
CREATE TRIGGER zz_employees_costo_recupera
  AFTER INSERT OR UPDATE OF costo_orario, gross_salary, monthly_hours, inps_rate, profilo_costo, user_id ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.employees_costo_recupera_trg();

-- Il wrapper campo_km_mio_giorno risolve il proprio profilo e resta pubblico.
REVOKE ALL ON FUNCTION public.campo_km_suggeriti(uuid, date) FROM PUBLIC, anon, authenticated;

-- Campo invia i dati del giustificativo. I riferimenti di costo e rimborso sono del database.
ALTER TABLE public.campo_spese
  ADD COLUMN IF NOT EXISTS order_id_partenza uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS minuti_spostamento integer CHECK (minuti_spostamento BETWEEN 1 AND 1440),
  ADD COLUMN IF NOT EXISTS km_spostamento numeric(8,1) CHECK (km_spostamento > 0 AND km_spostamento <> 'NaN'::numeric);
ALTER TABLE public.campo_spese DROP CONSTRAINT IF EXISTS campo_spese_tipo_check;
ALTER TABLE public.campo_spese ADD CONSTRAINT campo_spese_tipo_check
  CHECK (tipo IN ('carburante', 'pedaggio', 'parcheggio', 'pasto', 'alloggio', 'indennita_trasferta', 'materiale', 'altro'));

REVOKE INSERT, UPDATE ON public.campo_spese FROM PUBLIC, anon, authenticated;
GRANT INSERT (id, company_id, user_id, order_id, giorno, tipo, importo, descrizione, foto_path, pagata_con,
  order_id_partenza, minuti_spostamento, km_spostamento)
  ON public.campo_spese TO authenticated;
GRANT UPDATE (stato, nota_ufficio, deciso_da, deciso_il, updated_at) ON public.campo_spese TO authenticated;

DROP POLICY IF EXISTS campo_spese_ufficio ON public.campo_spese;
CREATE POLICY campo_spese_ufficio ON public.campo_spese FOR UPDATE TO authenticated
  USING (public.e_amministratore_di(company_id) AND NOT public.utente_sola_lettura(company_id))
  WITH CHECK (public.e_amministratore_di(company_id) AND NOT public.utente_sola_lettura(company_id));

CREATE OR REPLACE FUNCTION private.campo_spesa_valida_invio()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.company_cost_id IS NOT NULL OR NEW.expense_report_id IS NOT NULL THEN
    RAISE EXCEPTION 'I collegamenti contabili vengono creati all’approvazione' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[NEW.order_id, NEW.order_id_partenza]) AS tragitto(commessa)
    WHERE tragitto.commessa IS NOT NULL AND (
        NOT EXISTS (SELECT 1 FROM public.orders o
          WHERE o.id = tragitto.commessa AND o.company_id = NEW.company_id AND o.deleted_at IS NULL)
        OR (auth.uid() IS NOT NULL
          AND public.e_amministratore_di(NEW.company_id) IS DISTINCT FROM TRUE
          AND public.campo_lavoro_su_commessa(tragitto.commessa) IS DISTINCT FROM TRUE)
    )
  ) THEN
    RAISE EXCEPTION 'Commessa non disponibile per questa spesa' USING ERRCODE = '42501';
  END IF;
  IF NEW.foto_path IS NOT NULL AND (
      NEW.foto_path <> NEW.company_id::text || '/' || NEW.user_id::text || '/' || split_part(NEW.foto_path, '/', 3)
      OR split_part(split_part(NEW.foto_path, '/', 3), '.', 1) <> NEW.id::text
      OR split_part(NEW.foto_path, '/', 3) !~ '^[0-9a-f-]{36}[.][a-z0-9]+$'
    ) THEN
    RAISE EXCEPTION 'Allegato non disponibile per questa spesa' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.campo_spesa_valida_invio() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS campo_spesa_valida_invio ON public.campo_spese;
CREATE TRIGGER campo_spesa_valida_invio BEFORE INSERT ON public.campo_spese
  FOR EACH ROW EXECUTE FUNCTION private.campo_spesa_valida_invio();

CREATE OR REPLACE FUNCTION public.campo_spesa_approvata_collega()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_nome text;
  v_tipo text := initcap(replace(OLD.tipo, '_', ' '));
  v_mese date := date_trunc('month', OLD.giorno)::date;
  v_nota uuid;
BEGIN
  IF NEW.stato = OLD.stato THEN
    NEW.deciso_da := OLD.deciso_da;
    NEW.deciso_il := OLD.deciso_il;
    NEW.updated_at := CASE WHEN NEW.nota_ufficio IS DISTINCT FROM OLD.nota_ufficio
      THEN clock_timestamp() ELSE OLD.updated_at END;
    RETURN NEW;
  END IF;

  IF public.e_amministratore_di(OLD.company_id) IS DISTINCT FROM TRUE
     OR public.utente_sola_lettura(OLD.company_id) IS DISTINCT FROM FALSE
     OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Decisione sulla spesa non consentita' USING ERRCODE = '42501';
  END IF;

  -- Tesoreria chiude le spese della nota rimborsata. Per le vecchie spese
  -- personali prive di nota resta disponibile la chiusura manuale.
  IF OLD.stato = 'approvata' AND NEW.stato = 'rimborsata' THEN
    IF OLD.pagata_con <> 'soldi_miei' OR (
        OLD.expense_report_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.expense_reports r
          WHERE r.id = OLD.expense_report_id AND r.company_id = OLD.company_id AND r.status = 'reimbursed'
        )
      ) THEN
      RAISE EXCEPTION 'Registra il rimborso nella nota spese in Tesoreria' USING ERRCODE = '22023';
    END IF;
  ELSIF OLD.stato <> 'inviata' OR NEW.stato NOT IN ('approvata', 'rifiutata') THEN
    RAISE EXCEPTION 'La spesa è già stata verificata' USING ERRCODE = '22023';
  END IF;

  NEW.deciso_da := auth.uid();
  NEW.deciso_il := clock_timestamp();
  NEW.updated_at := NEW.deciso_il;

  IF NEW.stato <> 'approvata' THEN
    RETURN NEW;
  END IF;

  -- Una spesa in attesa con collegamenti preesistenti richiede verifica.
  IF OLD.company_cost_id IS NOT NULL OR OLD.expense_report_id IS NOT NULL THEN
    RAISE EXCEPTION 'La spesa ha già collegamenti contabili. Verificali prima di approvarla' USING ERRCODE = '22023';
  END IF;
  IF OLD.order_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = OLD.order_id AND o.company_id = OLD.company_id AND o.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Commessa non disponibile per questa spesa' USING ERRCODE = '42501';
  END IF;

  SELECT nullif(btrim(concat_ws(' ', first_name, last_name)), '') INTO v_nome
  FROM public.profiles WHERE id = OLD.user_id;
  v_nome := coalesce(v_nome, 'Operaio');

  IF OLD.pagata_con = 'soldi_miei' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      concat_ws(':', 'campo-spese-mese', OLD.company_id, OLD.user_id, v_mese), 0));
  END IF;

  INSERT INTO public.company_costs (
    company_id, name, cost_type, amount, recurrence, due_date, is_paid, paid_date, category, notes,
    order_id, payment_method, senza_fattura, documento_data, mese_competenza
  ) VALUES (
    OLD.company_id, left(v_tipo || ' · ' || v_nome, 200), 'variable', OLD.importo, 'once',
    OLD.giorno, true, OLD.giorno, 'spese_cantiere',
    left('Spesa dal cantiere (app operai)' || coalesce(': ' || OLD.descrizione, ''), 500),
    OLD.order_id, CASE WHEN OLD.pagata_con = 'carta_aziendale' THEN 'carta' ELSE 'contanti' END,
    true, OLD.giorno, v_mese
  ) RETURNING id INTO NEW.company_cost_id;

  IF OLD.pagata_con = 'soldi_miei' THEN
    -- Blocca la bozza prima di aggiungere la voce anche se Tesoreria la sta inviando o cancellando.
    SELECT r.id INTO v_nota
    FROM public.expense_reports r
    WHERE r.company_id = OLD.company_id AND r.status = 'draft' AND EXISTS (
      SELECT 1 FROM public.campo_spese s
      WHERE s.expense_report_id = r.id AND s.company_id = OLD.company_id AND s.user_id = OLD.user_id
        AND s.giorno >= v_mese AND s.giorno < v_mese + interval '1 month'
    )
    ORDER BY r.created_at DESC, r.id
    LIMIT 1 FOR UPDATE OF r;

    IF v_nota IS NULL THEN
      INSERT INTO public.expense_reports (
        company_id, employee_name, title, description, status, currency, period_from, period_to, notes
      ) VALUES (
        OLD.company_id, v_nome, left('Spese dal cantiere · ' || v_nome || ' · ' || to_char(v_mese, 'MM/YYYY'), 200),
        'Scontrini mandati dall''app operai e approvati in Personale › Richieste.',
        'draft', 'EUR', v_mese, (v_mese + interval '1 month - 1 day')::date, null
      ) RETURNING id INTO v_nota;
    END IF;

    INSERT INTO public.expense_report_items (
      report_id, company_id, description, category, amount, currency, expense_date, receipt_name, notes
    ) VALUES (
      v_nota, OLD.company_id, left(v_tipo || coalesce(' · ' || OLD.descrizione, ''), 300),
      OLD.tipo, OLD.importo, 'EUR', OLD.giorno,
      CASE WHEN OLD.foto_path IS NOT NULL THEN 'Scontrino nell''app operai' END, 'Spesa ' || OLD.id::text
    );
    NEW.expense_report_id := v_nota;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.campo_spesa_approvata_collega() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_campo_spesa_approvata_collega ON public.campo_spese;
CREATE TRIGGER trg_campo_spesa_approvata_collega
  BEFORE UPDATE OF stato, nota_ufficio, deciso_da, deciso_il, updated_at ON public.campo_spese
  FOR EACH ROW EXECUTE FUNCTION public.campo_spesa_approvata_collega();

-- Consuntivo commessa: il SAL coperto coincide con una fattura attribuita
-- e con la parte di costo effettivamente riconosciuta sulla commessa.
CREATE OR REPLACE FUNCTION private.sal_sub_da_fatturare(p_order uuid)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH contratti AS (
    SELECT c.id, c.company_id
    FROM public.contratti_subappalto c
    JOIN public.orders o ON o.id = c.order_id AND o.company_id = c.company_id
    WHERE c.order_id = p_order
  ), sal AS (
    SELECT s.id, s.contratto_id, greatest(0, s.importo_lordo) AS maturato,
           greatest(0, s.acconto_recuperato) AS recupero
    FROM contratti c
    JOIN public.sal_subappaltatori s ON s.contratto_id = c.id AND s.company_id = c.company_id
    WHERE s.stato IN ('verificato', 'pagato')
  ), documenti AS (
    -- La stessa riga di costo con riferimenti coincidenti vale una sola volta.
    -- Se rimanda a più destinazioni economiche, serve una ripartizione esplicita.
    SELECT DISTINCT cc.id, cc.company_id, cc.amount, cc.order_id, cc.allocations,
           cc.purchase_order_id, cc.order_external_team_id, c.id AS contratto_id,
           f.sal_subappaltatore_id AS sal_id, f.subappalto_acconto AS acconto
    FROM contratti c
    JOIN public.fatture_ricevute f ON f.contratto_subappalto_id = c.id AND f.company_id = c.company_id
    JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id
    WHERE coalesce(f.stato, '') NOT IN ('annullata', 'scartata', 'rifiutata')
      AND cc.annullato_il IS NULL
      AND (f.sal_subappaltatore_id IS NULL OR EXISTS (
        SELECT 1 FROM sal s WHERE s.id = f.sal_subappaltatore_id AND s.contratto_id = c.id
      ))
      AND NOT EXISTS (
        SELECT 1 FROM public.fatture_ricevute altra
        WHERE altra.company_id = f.company_id AND altra.company_cost_id = cc.id
          AND coalesce(altra.stato, '') NOT IN ('annullata', 'scartata', 'rifiutata')
          AND (altra.contratto_subappalto_id, altra.sal_subappaltatore_id, altra.subappalto_acconto)
            IS DISTINCT FROM (c.id, f.sal_subappaltatore_id, f.subappalto_acconto)
      )
  ), contabilizzati AS (
    -- Quote della fattura già incluse nei costi diretti o negli ordini d'acquisto.
    SELECT d.contratto_id, d.sal_id, d.acconto,
           CASE WHEN d.purchase_order_id IS NOT NULL OR jsonb_array_length(r.riparto) = 0
                THEN d.amount ELSE d.amount * least(100, q.pct) / 100 END AS quota
    FROM documenti d
    CROSS JOIN LATERAL (
      SELECT CASE WHEN jsonb_typeof(d.allocations) = 'array' THEN d.allocations ELSE '[]'::jsonb END AS riparto
    ) r
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(CASE WHEN a->>'pct' ~ '^[0-9]+([.][0-9]+)?$' THEN (a->>'pct')::numeric END), 0) AS pct
      FROM jsonb_array_elements(r.riparto) a WHERE lower(a->>'order_id') = p_order::text
    ) q
    WHERE d.order_external_team_id IS NULL
      AND (
        (d.purchase_order_id IS NULL AND (q.pct > 0 OR (jsonb_array_length(r.riparto) = 0 AND d.order_id = p_order)))
        OR EXISTS (
          SELECT 1 FROM public.purchase_orders po WHERE po.id = d.purchase_order_id
            AND po.company_id = d.company_id AND po.order_id = p_order
            AND po.status IN ('inviato', 'confermato', 'parziale', 'ricevuto')
        )
      )

    UNION ALL

    -- Se la fattura paga una squadra, il consuntivo contiene già la squadra.
    -- Una squadra può coprire solo l'unica destinazione provata dalle sue fatture.
    SELECT d.contratto_id, d.sal_id, d.acconto,
           least(greatest(0, sum(d.amount)), greatest(0, ot.total_cost / nullif(1 + coalesce(ot.vat_rate, 0) / 100, 0)))
    FROM documenti d
    JOIN public.order_external_teams ot ON ot.id = d.order_external_team_id AND ot.order_id = p_order
    WHERE d.purchase_order_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM documenti altro
      WHERE altro.order_external_team_id = d.order_external_team_id
        AND (altro.contratto_id, altro.sal_id, altro.acconto)
          IS DISTINCT FROM (d.contratto_id, d.sal_id, d.acconto)
    )
    GROUP BY d.contratto_id, d.sal_id, d.acconto, ot.id, ot.total_cost, ot.vat_rate
  ), coperture AS (
    SELECT contratto_id, sal_id, acconto, greatest(0, sum(quota)) AS coperto
    FROM contabilizzati
    GROUP BY contratto_id, sal_id, acconto
  ), residui AS (
    SELECT s.contratto_id, sum(greatest(0, s.maturato - coalesce(p.coperto, 0))) AS residuo,
           sum(s.recupero) AS recupero
    FROM sal s
    LEFT JOIN coperture p ON p.contratto_id = s.contratto_id AND p.sal_id = s.id AND NOT p.acconto
    GROUP BY s.contratto_id
  )
  SELECT coalesce(round(sum(greatest(0, r.residuo - coalesce(c.coperto, 0)
           - least(r.recupero, coalesce(a.coperto, 0)))), 2), 0)
  FROM residui r
  LEFT JOIN coperture c ON c.contratto_id = r.contratto_id AND c.sal_id IS NULL AND NOT c.acconto
  LEFT JOIN coperture a ON a.contratto_id = r.contratto_id AND a.sal_id IS NULL AND a.acconto;
$function$;
REVOKE ALL ON FUNCTION private.sal_sub_da_fatturare(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.sal_sub_da_fatturare(uuid) TO service_role;
