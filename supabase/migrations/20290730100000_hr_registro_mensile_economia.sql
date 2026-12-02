-- Generata con Supabase CLI il 2026-12-01; versione successiva alle dipendenze
-- già presenti fino al 20290729120000. Solo schema/funzioni: nessuna bonifica dei dati aziendali.
-- Ordine: permessi/costi, registro, chiusura mensile, confronto rendiconti.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Sorgente: docs/sql-proposte/hr-costi-sicurezza-20261201.sql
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


-- Sorgente: docs/sql-proposte/hr-registro-20261201.sql
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create schema if not exists private;
create table if not exists private.hr_registro_metadati (
  rapportino_id uuid primary key references public.campo_rapportini(id) on delete cascade,
  richiesta jsonb,
  autore uuid not null,
  squadra jsonb,
  tipologia_ore text check(tipologia_ore in ('notturno','festivo','trasferta','formazione','interno')),
  esito jsonb
);
revoke all on private.hr_registro_metadati from public, anon, authenticated;

create table if not exists private.hr_registro_rettifiche_esiti (
  richiesta_id uuid primary key,
  company_id uuid not null,
  autore uuid not null,
  commessa_origine uuid not null,
  richiesta jsonb not null,
  esito jsonb not null
);
revoke all on private.hr_registro_rettifiche_esiti from public, anon, authenticated;

create or replace function private.hr_registro_commessa(p_azienda uuid, p_commessa uuid, p_modifica boolean)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or p_azienda is null or p_azienda is distinct from public.get_effective_company_id()
    or public.campo_e_ufficio(p_azienda) is not true
    or public.has_permission_for_company(auth.uid(), 'can_view_orders', p_azienda) is not true
    or public.has_permission_for_company(auth.uid(), 'can_view_employees', p_azienda) is not true
    or public.has_permission_for_company(auth.uid(), 'can_view_giornale_lavori', p_azienda) is not true
    or (p_modifica and public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_azienda) is not true)
    or (p_modifica and public.utente_sola_lettura(p_azienda))
    or (p_commessa is not null and not exists (
      select 1 from public.orders o where o.id = p_commessa and o.company_id = p_azienda
        and o.deleted_at is null and public.check_staff_visibility(auth.uid(), o.assigned_to)
    )) then
    raise exception 'Operazione non consentita per questa commessa.' using errcode = '42501';
  end if;
end $$;

create or replace function private.hr_registro_verifica_ore(p_data date, p_ordinarie numeric, p_straordinario numeric, p_attivita text, p_note text, p_tipologia text)
returns void language plpgsql stable set search_path = '' as $$
begin
  if nullif(btrim(p_tipologia),'') is not null and p_tipologia not in ('notturno','festivo','trasferta','formazione','interno') then
    raise exception 'Tipologia di ore non valida.' using errcode = '22023';
  end if;
  if p_data is null or p_data > (now() at time zone 'Europe/Rome')::date
    or p_ordinarie is null or p_straordinario is null
    or p_ordinarie::text in ('NaN','Infinity','-Infinity') or p_straordinario::text in ('NaN','Infinity','-Infinity')
    or p_ordinarie < 0 or p_straordinario < 0 or p_ordinarie + p_straordinario not between 0.01 and 24
    or scale(p_ordinarie) > 2 or scale(p_straordinario) > 2
    or length(coalesce(p_attivita,'')) > 500 or length(coalesce(p_note,'')) > 4000 then
    raise exception 'Controlla data, attività e ore ordinarie e straordinarie (insieme da 0,01 a 24).' using errcode = '22023';
  end if;
end $$;

create or replace function private.hr_registro_blocca_mesi(p_azienda uuid, p_date date[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_mese date;
begin
  for v_mese in select distinct date_trunc('month', d)::date from unnest(p_date) d where d is not null order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('hr-month:' || p_azienda::text || ':' || to_char(v_mese,'YYYY-MM'),0));
    if exists (select 1 from public.hr_chiusure_mensili c where c.company_id = p_azienda and c.mese = v_mese and c.stato = 'chiuso') then
      raise exception 'Mese HR % chiuso: serve una riapertura autorizzata con motivo.', to_char(v_mese,'YYYY-MM') using errcode = '23514';
    end if;
  end loop;
end $$;

-- I rendiconti storici collegano il rapportino dalla riga; quelli giornalieri
-- possono collegarlo tramite la provenienza della riga, la testata o il bridge.
create or replace function private.hr_registro_rapporto_in_rendiconto(r public.campo_rapportini)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.appalto_rendiconto_righe a
    left join public.rendiconti_giornalieri g
      on g.id = a.rendiconto_giornaliero_id and g.company_id = a.company_id and g.order_id = a.order_id
    where a.company_id = r.company_id and a.order_id = r.order_id
      and (a.rendiconto_giornaliero_id is null or g.stato <> 'annullato')
      and (a.stato in ('confermata','in_sal','fatturata') or g.stato = 'confermato')
      and (a.rapportino_id = r.id or a.da_rapportino_id = r.id or exists (
        select 1 from public.rapportino_voci_libere v where v.id = a.voce_libera_id and v.rapportino_id = r.id))
  ) or exists (
    select 1 from public.rendiconti_giornalieri g
    where g.company_id = r.company_id and g.order_id = r.order_id and g.stato = 'confermato'
      and (g.rapportino_id = r.id or exists (
        select 1 from public.rendiconto_giornaliero_rapportini l
        where l.rendiconto_giornaliero_id = g.id and l.rapportino_id = r.id))
  )
$$;

create or replace function private.hr_registro_lock_rendiconto(p_order uuid)
returns void language plpgsql set search_path = '' as $$
begin
  -- Stessa chiave della creazione/salvataggio del rendiconto. Non aspettare con
  -- righe di rapportino o rendiconto già bloccate da un'altra operazione.
  if not pg_try_advisory_xact_lock(hashtextextended('rendiconto_giornaliero:' || p_order::text,0)) then
    raise exception 'Il rendiconto di questa commessa è in aggiornamento. Riprova.' using errcode = 'PT409';
  end if;
end $$;

create or replace function private.hr_registro_proteggi_rapportino(r public.campo_rapportini)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if r.annullato_at is not null or r.stato not in ('inviato','approvato') then
    raise exception 'Rapportino non rettificabile.' using errcode = '23514';
  end if;
  if r.firma_cliente_url is not null or r.firma_operaio_url is not null
    or private.hr_registro_rapporto_in_rendiconto(r)
    or exists (select 1 from public.giornale_lavori g where g.company_id = r.company_id
      and g.order_id = r.order_id and g.stato = 'firmata' and r.id = any(g.source_rapportini_ids)) then
    raise exception 'Il rapportino è firmato o collegato a un rendiconto confermato.' using errcode = '23514';
  end if;
end $$;

-- Protegge anche l'editor, l'annullamento, il rifiuto e le scritture native.
create or replace function private.hr_registro_guardia_scrittura_rendiconto()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_meta text[] := array[
  'stato','approvato','approvato_da','approvato_at','annullato_da','annullato_at',
  'costo_manodopera','costo_registrato_at','presenze_registrate','prezzi_registrati',
  'pdf_url','updated_at','motivo_rifiuto','invio_operazione_id','ticket_aperto_id'
];
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(old) - v_meta) = (to_jsonb(new) - v_meta)
      and old.annullato_at is not distinct from new.annullato_at
      and (old.stato = new.stato or (old.stato = 'inviato' and new.stato = 'approvato'))
      and not (old.approvato is true and new.approvato is not true) then
      return new;
    end if;
  end if;
  perform private.hr_registro_lock_rendiconto(old.order_id);
  if private.hr_registro_rapporto_in_rendiconto(old) then
    raise exception 'Il rapportino è collegato a un rendiconto confermato: riapri il rendiconto prima di correggerlo.' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists aa_hr_guardia_rendiconto on public.campo_rapportini;
create trigger aa_hr_guardia_rendiconto before update or delete on public.campo_rapportini
for each row execute function private.hr_registro_guardia_scrittura_rendiconto();

-- Anche conferma/riapertura ed esportazione delle righe prendono lo stesso lock
-- prima di pubblicare uno stato protetto.
create or replace function private.hr_registro_guardia_stato_rendiconto()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_stati text[] := array['confermato','confermata','in_sal','fatturata'];
begin
  if tg_op <> 'INSERT' and old.stato = any(v_stati) then
    perform private.hr_registro_lock_rendiconto(old.order_id);
  end if;
  if tg_op <> 'DELETE' and new.stato = any(v_stati) then
    perform private.hr_registro_lock_rendiconto(new.order_id);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists aa_hr_guardia_stato_rendiconto on public.rendiconti_giornalieri;
create trigger aa_hr_guardia_stato_rendiconto before insert or update of stato,company_id,order_id,rapportino_id or delete
on public.rendiconti_giornalieri for each row execute function private.hr_registro_guardia_stato_rendiconto();
drop trigger if exists aa_hr_guardia_stato_rendiconto on public.appalto_rendiconto_righe;
create trigger aa_hr_guardia_stato_rendiconto before insert or update of stato,company_id,order_id,rapportino_id,da_rapportino_id,voce_libera_id,rendiconto_giornaliero_id or delete
on public.appalto_rendiconto_righe for each row execute function private.hr_registro_guardia_stato_rendiconto();

create or replace function private.hr_registro_squadra_persona(p_azienda uuid, p_persona uuid, p_squadra uuid, p_data date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_team jsonb;
begin
  if p_squadra is null and p_data <> (now() at time zone 'Europe/Rome')::date then return null; end if;
  select jsonb_build_object('id', t.id, 'name', t.name) into v_team
  from public.squadre_componenti m
  join public.hr_profili h on h.id = m.hr_profilo_id and h.company_id = m.company_id
  join public.external_teams t on t.id = m.squadra_id and t.company_id = m.company_id
  where m.company_id = p_azienda and h.employee_id = p_persona and coalesce(h.attivo,true)
    and t.kind = 'interna' and t.is_active and (p_squadra is null or t.id = p_squadra)
  order by t.id limit 1;
  if p_squadra is not null and v_team is null then
    raise exception 'La persona non appartiene alla squadra selezionata.' using errcode = '22023';
  end if;
  return v_team;
end $$;

create or replace function public.hr_registro_squadre()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_azienda uuid := public.get_effective_company_id();
begin
  perform private.hr_registro_commessa(v_azienda, null, false);
  return jsonb_build_object('company_id', v_azienda, 'teams', coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'employeeIds', coalesce((
      select jsonb_agg(distinct e.id)
      from public.squadre_componenti m
      join public.hr_profili h on h.id = m.hr_profilo_id and h.company_id = m.company_id and coalesce(h.attivo,true)
      join public.employees e on e.id = h.employee_id and e.company_id = m.company_id and e.is_active
      where m.squadra_id = t.id and m.company_id = v_azienda
    ), '[]'::jsonb)) order by t.name, t.id)
    from public.external_teams t where t.company_id = v_azienda and t.kind = 'interna' and t.is_active
  ), '[]'::jsonb));
end $$;

-- Come nel registro ufficio, anche le ore inviate in attesa bloccano duplicati e limiti giornalieri.
create or replace function private.hr_registro_verifica_conflitti(p_azienda uuid, p_commessa uuid, p_persona uuid, p_data date, p_ore numeric, p_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
declare v_totale numeric; v_stessa_commessa boolean;
begin
  select coalesce(sum((p->>'ore')::numeric),0), coalesce(bool_or(cr.order_id = p_commessa and (p->>'ore')::numeric > 0),false)
    into v_totale,v_stessa_commessa
  from public.campo_rapportini cr cross join lateral jsonb_array_elements(public.campo_presenze_effettive(cr)) p
  where cr.id <> p_id and cr.company_id = p_azienda and cr.data_lavoro = p_data and cr.stato in ('inviato','approvato')
    and p->>'employee_id' = p_persona::text;
  if v_stessa_commessa then
    raise exception 'Questa persona ha già ore su questa commessa per il giorno scelto.' using errcode = '23505';
  end if;
  if v_totale + p_ore > 24 then
    raise exception 'La giornata supera 24 ore sommando tutti i cantieri.' using errcode = '22023';
  end if;
end $$;

create or replace function public.hr_registro_salva_ore(
  p_richiesta uuid, p_commessa uuid, p_persona uuid, p_data date, p_ordinarie numeric,
  p_straordinario numeric, p_attivita text, p_note text, p_squadra uuid default null, p_tipologia text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  v_payload jsonb := jsonb_build_object('commessa',p_commessa,'persona',p_persona,'data',p_data,'ordinarie',p_ordinarie,
    'straordinario',p_straordinario,'attivita',nullif(btrim(p_attivita),''),'note',nullif(btrim(p_note),''),'squadra',p_squadra,
    'tipologia',nullif(btrim(p_tipologia),''));
  v_meta private.hr_registro_metadati;
  v_r public.campo_rapportini;
  v_team jsonb;
  v_esito jsonb;
  v_nome text;
  v_tariffa numeric;
begin
  perform private.hr_registro_commessa(v_azienda, p_commessa, true);
  perform private.hr_registro_verifica_ore(p_data,p_ordinarie,p_straordinario,p_attivita,p_note,p_tipologia);
  if p_richiesta is null or p_commessa is null or p_persona is null then raise exception 'Seleziona persona e commessa.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-registro-richiesta:' || p_richiesta::text,0));
  select * into v_meta from private.hr_registro_metadati where rapportino_id = p_richiesta;
  if found then
    select * into v_r from public.campo_rapportini where id = p_richiesta and company_id = v_azienda;
    if not found or v_meta.autore is distinct from auth.uid() or v_meta.richiesta is distinct from v_payload then
      raise exception 'Richiesta già utilizzata per un altro inserimento.' using errcode = '23505';
    end if;
    return v_meta.esito;
  end if;
  select * into v_r from public.campo_rapportini where id = p_richiesta;
  if found then
    -- Una consegna della vecchia API può essere stata confermata prima dell'aggiornamento.
    if v_r.company_id = v_azienda and v_r.ufficio_created_by = auth.uid() and v_r.order_id = p_commessa
      and v_r.ufficio_employee_id = p_persona and v_r.data_lavoro = p_data and v_r.ore_lavorate = p_ordinarie
      and coalesce(v_r.ore_straordinario,0) = 0 and p_straordinario = 0 and p_squadra is null
      and nullif(btrim(p_attivita),'') is null and nullif(btrim(p_tipologia),'') is null and v_r.note is not distinct from nullif(btrim(p_note),'')
      and v_r.stato in ('inviato','approvato') then
      return jsonb_build_object('id',p_richiesta,'stato',v_r.stato,'da_valorizzare',v_r.stato = 'inviato');
    end if;
    raise exception 'Richiesta già utilizzata.' using errcode = '23505';
  end if;
  perform private.hr_registro_blocca_mesi(v_azienda, array[p_data]);
  select btrim(concat_ws(' ',e.first_name,e.last_name)) into v_nome from public.employees e
    where e.id = p_persona and e.company_id = v_azienda and e.is_active for key share;
  if not found then raise exception 'Dipendente non disponibile.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_azienda::text||p_persona::text||p_data::text,0));
  perform private.hr_registro_verifica_conflitti(v_azienda,p_commessa,p_persona,p_data,p_ordinarie+p_straordinario,p_richiesta);
  v_team := private.hr_registro_squadra_persona(v_azienda,p_persona,p_squadra,p_data);
  v_tariffa := private.costo_orario_dipendente_al(p_persona,p_data);
  insert into public.campo_rapportini(id,company_id,order_id,user_id,role_type,data_lavoro,ore_lavorate,ore_straordinario,
    descrizione_lavori,note,presenze,source,stato,ufficio_employee_id,ufficio_created_by)
  values(p_richiesta,v_azienda,p_commessa,null,'employee',p_data,p_ordinarie,p_straordinario,
    coalesce(nullif(btrim(p_attivita),''),'Ore registrate dall’ufficio'),nullif(btrim(p_note),''),
    jsonb_build_array(jsonb_build_object('employee_id',p_persona,'nome',v_nome,'ore',p_ordinarie+p_straordinario)),
    'manual','inviato',p_persona,auth.uid());
  if v_tariffa > 0 then
    update public.campo_rapportini set stato = 'approvato',approvato = true,approvato_da = auth.uid(),approvato_at = now()
      where id = p_richiesta;
  end if;
  v_esito := jsonb_build_object('id',p_richiesta,'stato',case when v_tariffa > 0 then 'approvato' else 'inviato' end,
    'da_valorizzare',coalesce(v_tariffa,0)<=0);
  insert into private.hr_registro_metadati(rapportino_id,richiesta,autore,squadra,esito,tipologia_ore)
    values(p_richiesta,v_payload,auth.uid(),v_team,v_esito,nullif(btrim(p_tipologia),''));
  return v_esito;
end $$;

-- Anche le versioni già aperte del registro passano dagli stessi controlli.
create or replace function public.ufficio_registra_ore(p_request_id uuid,p_order_id uuid,p_employee_id uuid,p_giorno date,p_ore numeric,p_note text default null)
returns jsonb language sql security definer set search_path = '' as $$
  select public.hr_registro_salva_ore(p_request_id,p_order_id,p_employee_id,p_giorno,p_ore,0,null,p_note,null)
$$;

create or replace function private.hr_registro_documenti(p_azienda uuid,p_commessa uuid,p_campi jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(distinct d.url),'[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_campi) = 'array' then p_campi else '[]'::jsonb end) c
  cross join lateral jsonb_array_elements_text(case when jsonb_typeof(c->'riferimenti') = 'array' then c->'riferimenti' else '[]'::jsonb end) d(url)
  where c->>'chiave' = '__hr_documenti_rapportino_v1'
    and d.url ~ ('^campo-rapportini/'||p_azienda::text||'/'||p_commessa::text||'/originale-[a-f0-9-]{36}[.](pdf|jpg|jpeg|png|webp|xlsx|xlsm|csv|txt)$')
$$;

-- I documenti e le quote anonime si conservano anche passando dall'editor generico.
create or replace function private.hr_registro_guardia_presenze()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_prima jsonb := '[]'::jsonb; v_dopo jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(p),'[]'::jsonb) into v_prima
    from jsonb_array_elements(case when jsonb_typeof(old.presenze) = 'array' then old.presenze else '[]'::jsonb end) p
    where p ? 'aggregato_id';
    if not (private.hr_registro_documenti(new.company_id,new.order_id,new.campi_extra) @> private.hr_registro_documenti(old.company_id,old.order_id,old.campi_extra)) then
      raise exception 'Il documento originale del rapportino deve restare collegato.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.ufficio_employee_id is not null and exists (
    select 1 from private.hr_registro_metadati m where m.rapportino_id = new.id and m.richiesta is not null
  ) and (old.presenze,old.ore_lavorate,old.ore_straordinario,old.ufficio_employee_id)
    is distinct from (new.presenze,new.ore_lavorate,new.ore_straordinario,new.ufficio_employee_id)
    and (new.ufficio_employee_id is null or jsonb_typeof(new.presenze) is distinct from 'array' or jsonb_array_length(new.presenze) <> 1
      or new.presenze->0->>'employee_id' is distinct from new.ufficio_employee_id::text
      or (new.presenze->0->>'ore')::numeric is distinct from new.ore_lavorate+new.ore_straordinario) then
    raise exception 'Usa Rettifica ore in Personale per cambiare le ore o il dipendente.' using errcode = '23514';
  end if;
  select coalesce(jsonb_agg(p),'[]'::jsonb) into v_dopo
  from jsonb_array_elements(case when jsonb_typeof(new.presenze) = 'array' then new.presenze else '[]'::jsonb end) p
  where p ? 'aggregato_id';
  if tg_op = 'UPDATE' and v_prima <> '[]'::jsonb and v_prima is distinct from v_dopo
      and current_setting('app.hr_registro_attribuzione',true) is distinct from new.id::text then
    raise exception 'Usa Attribuisci ore nel registro HR per conservare le quote del rapporto.' using errcode = '23514';
  end if;
  if v_dopo <> '[]'::jsonb then
    if new.ufficio_employee_id is not null or jsonb_array_length(new.presenze) > 60
      or (private.hr_registro_documenti(new.company_id,new.order_id,new.campi_extra) = '[]'::jsonb and coalesce(cardinality(new.foto_urls),0) = 0)
      or exists (select 1 from jsonb_array_elements(v_dopo) p
        where coalesce(p->>'aggregato_id','') !~ '^[a-zA-Z0-9-]{1,100}$'
          or p->>'employee_id' is not null or p->>'subappaltatore_id' is not null
          or case when jsonb_typeof(p->'ore') = 'number' then (p->>'ore')::numeric not between 0.01 and 24
            or scale((p->>'ore')::numeric) > 2 else true end) then
      raise exception 'Quote senza nominativo o documento originale non validi.' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists hr_registro_guardia_presenze on public.campo_rapportini;
create trigger hr_registro_guardia_presenze before insert or update of presenze,campi_extra,foto_urls,ore_lavorate,ore_straordinario,ufficio_employee_id on public.campo_rapportini
for each row execute function private.hr_registro_guardia_presenze();

create or replace function public.hr_registro_leggi_ore(p_order_id uuid, p_da date, p_a date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  v_base jsonb;
  v_records jsonb;
begin
  perform private.hr_registro_commessa(v_azienda,p_order_id,false);
  v_base := public.ufficio_leggi_ore(p_order_id,p_da,p_a,false);
  select coalesce(jsonb_agg(e.r || jsonb_build_object(
    'attivita',r.descrizione_lavori,'squadra',m.squadra,'tipologia_ore',m.tipologia_ore,
    'ripartizione_ufficio',m.richiesta is not null,'source',r.source,'role_type',r.role_type,
    'inserito_ufficio',r.ufficio_created_by is not null,
    'provenienza_documento',coalesce(cardinality(r.foto_urls),0) > 0,
    'documenti_origine',private.hr_registro_documenti(r.company_id,r.order_id,r.campi_extra)) order by e.n),'[]'::jsonb)
  into v_records
  from jsonb_array_elements(v_base->'records') with ordinality e(r,n)
  join public.campo_rapportini r on r.id = (e.r->>'id')::uuid and r.company_id = v_azienda
  left join private.hr_registro_metadati m on m.rapportino_id = r.id;
  return jsonb_set(v_base,'{records}',v_records);
end $$;

create or replace function public.hr_registro_rettifica_ore(
  p_id uuid, p_versione timestamptz, p_commessa uuid, p_persona uuid, p_data date,
  p_ordinarie numeric, p_straordinario numeric, p_attivita text, p_note text, p_motivo text, p_richiesta uuid, p_tipologia text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  r public.campo_rapportini;
  v_nome text;
  v_ore numeric := p_ordinarie + p_straordinario;
  v_versione timestamptz := clock_timestamp();
  v_approva boolean;
  v_key bigint;
  v_prima jsonb;
  v_dopo jsonb;
  v_attore text;
  v_tipo_prima text;
  v_tipologia text := nullif(btrim(p_tipologia),'');
  v_payload jsonb := jsonb_build_array(p_id,p_versione,p_commessa,p_persona,p_data,p_ordinarie,p_straordinario,
    nullif(btrim(p_attivita),''),nullif(btrim(p_note),''),btrim(p_motivo),v_tipologia);
  v_mem private.hr_registro_rettifiche_esiti;
  v_esito jsonb;
begin
  perform private.hr_registro_commessa(v_azienda,p_commessa,true);
  perform private.hr_registro_verifica_ore(p_data,p_ordinarie,p_straordinario,p_attivita,p_note,p_tipologia);
  if p_richiesta is null or p_commessa is null or p_persona is null or nullif(btrim(p_motivo),'') is null or length(p_motivo) > 2000 then
    raise exception 'Seleziona persona e commessa e scrivi il motivo della rettifica.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-registro-rettifica:' || p_richiesta::text,0));
  select * into v_mem from private.hr_registro_rettifiche_esiti where richiesta_id = p_richiesta;
  if found then
    if v_mem.company_id <> v_azienda or v_mem.autore is distinct from auth.uid() or v_mem.richiesta is distinct from v_payload then
      raise exception 'Richiesta già utilizzata per un’altra rettifica.' using errcode = '23505';
    end if;
    perform private.hr_registro_commessa(v_azienda,v_mem.commessa_origine,true);
    return v_mem.esito;
  end if;
  select * into r from public.campo_rapportini where id = p_id and company_id = v_azienda for update;
  if not found or r.ufficio_employee_id is null or jsonb_typeof(r.presenze) is distinct from 'array'
    or jsonb_array_length(r.presenze) <> 1 or r.presenze->0->>'employee_id' is distinct from r.ufficio_employee_id::text then
    raise exception 'Questa rettifica richiede una registrazione individuale dell’ufficio.' using errcode = '22023';
  end if;
  perform private.hr_registro_commessa(v_azienda,r.order_id,true);
  perform private.hr_registro_proteggi_rapportino(r);
  if r.updated_at is distinct from p_versione then
    raise exception 'Registrazione cambiata: aggiornala prima di rettificare.' using errcode = 'PT409';
  end if;
  if r.order_id <> p_commessa and (coalesce(jsonb_array_length(r.fasi_lavorate),0) > 0
    or exists (select 1 from public.rapportino_voci_libere v where v.rapportino_id = r.id)) then
    raise exception 'Le fasi o le voci vanno rettificate nel rapportino prima di cambiare commessa.' using errcode = '23514';
  end if;
  select btrim(concat_ws(' ',e.first_name,e.last_name)) into v_nome from public.employees e
    where e.id = p_persona and e.company_id = v_azienda and (e.is_active or e.id = r.ufficio_employee_id) for key share;
  if not found then raise exception 'Dipendente non disponibile.' using errcode = '42501'; end if;
  perform private.hr_registro_blocca_mesi(v_azienda,array[r.data_lavoro,p_data]);
  for v_key in select distinct k from unnest(array[
    hashtextextended(v_azienda::text||r.ufficio_employee_id::text||r.data_lavoro::text,0),
    hashtextextended(v_azienda::text||p_persona::text||p_data::text,0)]) k order by k
  loop
    perform pg_advisory_xact_lock(v_key);
  end loop;
  perform private.hr_registro_verifica_conflitti(v_azienda,p_commessa,p_persona,p_data,v_ore,p_id);
  v_approva := r.stato = 'approvato' and coalesce(private.costo_orario_dipendente_al(p_persona,p_data),0) > 0;
  perform set_config('app.motivo_modifica',btrim(p_motivo),true);
  if r.stato = 'approvato' then
    update public.campo_rapportini set stato = 'inviato', approvato = false, approvato_da = null, approvato_at = null where id = p_id;
  end if;
  update public.campo_rapportini set order_id = p_commessa, data_lavoro = p_data, ufficio_employee_id = p_persona,
    ore_lavorate = p_ordinarie, ore_straordinario = p_straordinario, note = nullif(btrim(p_note),''),
    descrizione_lavori = coalesce(nullif(btrim(p_attivita),''),'Ore registrate dall’ufficio'),
    presenze = jsonb_build_array(jsonb_build_object('employee_id',p_persona,'nome',v_nome,'ore',v_ore)),
    pdf_url = null, updated_at = v_versione where id = p_id;
  if v_approva then
    update public.campo_rapportini set stato = 'approvato',approvato = true,approvato_da = auth.uid(),approvato_at = clock_timestamp()
      where id = p_id;
  end if;
  if p_persona <> r.ufficio_employee_id or p_data <> r.data_lavoro then
    update private.hr_registro_metadati set squadra = private.hr_registro_squadra_persona(v_azienda,p_persona,null,p_data) where rapportino_id = p_id;
  end if;
  select m.tipologia_ore into v_tipo_prima from private.hr_registro_metadati m where m.rapportino_id = p_id;
  if v_tipo_prima is distinct from v_tipologia then
    insert into private.hr_registro_metadati(rapportino_id,autore,tipologia_ore)
      values(p_id,auth.uid(),v_tipologia)
      on conflict (rapportino_id) do update set tipologia_ore = excluded.tipologia_ore;
  end if;
  -- La storia nativa rileva ore, data e presenze. Qui compaiono anche commessa e tipologia.
  if r.order_id <> p_commessa or v_tipo_prima is distinct from v_tipologia then
    select btrim(concat_ws(' ',first_name,last_name)) into v_attore from public.profiles where id = auth.uid();
    v_prima := jsonb_build_object('order_id',r.order_id);
    v_dopo := jsonb_build_object('order_id',p_commessa);
    if v_tipo_prima is distinct from v_tipologia then
      v_prima := v_prima || jsonb_build_object('tipologia_ore',v_tipo_prima);
      v_dopo := v_dopo || jsonb_build_object('tipologia_ore',v_tipologia);
    end if;
    insert into public.rapportino_modifiche(company_id,order_id,rapportino_id,fatta_da,fatta_da_nome,motivo,prima,dopo)
      values(v_azienda,p_commessa,p_id,auth.uid(),v_attore,btrim(p_motivo),v_prima,v_dopo);
  end if;
  perform set_config('app.motivo_modifica','',true);
  v_esito := jsonb_build_object('id',p_id,'stato',case when v_approva then 'approvato' else 'inviato' end,'da_valorizzare',not v_approva);
  insert into private.hr_registro_rettifiche_esiti(richiesta_id,company_id,autore,commessa_origine,richiesta,esito)
    values(p_richiesta,v_azienda,auth.uid(),r.order_id,v_payload,v_esito);
  return v_esito;
end $$;

-- Sostituisce solo il gruppo selezionato. Il rapporto e i suoi allegati restano gli stessi.
create or replace function public.hr_registro_attribuisci_ore(
  p_id uuid, p_versione timestamptz, p_gruppo text, p_persone uuid[], p_motivo text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  r public.campo_rapportini;
  v_p jsonb;
  v_presenze jsonb := '[]'::jsonb;
  v_count int := 0;
  v_pos bigint;
  v_distinte int;
  v_persona uuid;
  v_nome text;
  v_ore numeric;
  v_key bigint;
  v_versione timestamptz := clock_timestamp();
begin
  select * into r from public.campo_rapportini where id = p_id and company_id = v_azienda for update;
  if not found then raise exception 'Rapportino non disponibile.' using errcode = '42501'; end if;
  perform private.hr_registro_commessa(v_azienda,r.order_id,true);
  perform private.hr_registro_proteggi_rapportino(r);
  perform private.hr_registro_blocca_mesi(v_azienda,array[r.data_lavoro]);
  if r.updated_at is distinct from p_versione then
    raise exception 'Registrazione cambiata: aggiornala prima di attribuire le ore.' using errcode = 'PT409';
  end if;
  if r.ufficio_employee_id is not null or nullif(btrim(p_gruppo),'') is null
    or cardinality(p_persone) not between 1 and 60 or nullif(btrim(p_motivo),'') is null or length(p_motivo) > 2000
    or jsonb_typeof(r.presenze) is distinct from 'array' then
    raise exception 'Seleziona le persone e scrivi il motivo dell’attribuzione.' using errcode = '22023';
  end if;
  select count(distinct e) into v_distinte from unnest(p_persone) e;
  if v_distinte is distinct from cardinality(p_persone) then
    raise exception 'Indica una persona diversa per ogni presenza.' using errcode = '22023';
  end if;
  for v_key in select distinct hashtextextended(v_azienda::text||e::text||r.data_lavoro::text,0) from unnest(p_persone) e order by 1
  loop
    perform pg_advisory_xact_lock(v_key);
  end loop;
  for v_p, v_pos in select value, n from jsonb_array_elements(r.presenze) with ordinality p(value,n)
  loop
    if (v_p->>'aggregato_id' = p_gruppo
        or (v_p->>'aggregato_id' is null and nullif(btrim(v_p->>'nome'),'') is not null and p_gruppo = 'nome:' || v_pos::text))
        and v_p->>'employee_id' is null and v_p->>'subappaltatore_id' is null then
      v_count := v_count + 1;
      v_ore := (v_p->>'ore')::numeric;
      v_persona := p_persone[v_count];
      if v_persona is null or v_ore not between 0.01 and 24 then
        raise exception 'Assegna tutte le presenze mantenendo le ore originarie.' using errcode = '22023';
      end if;
      select btrim(concat_ws(' ',e.first_name,e.last_name)) into v_nome from public.employees e
        where e.id = v_persona and e.company_id = v_azienda and e.is_active for key share;
      if not found then raise exception 'Dipendente non disponibile.' using errcode = '42501'; end if;
      if r.presenze @> jsonb_build_array(jsonb_build_object('employee_id',v_persona)) then
        raise exception 'La persona è già presente sul rapportino.' using errcode = '23505';
      end if;
      perform private.hr_registro_verifica_conflitti(v_azienda,r.order_id,v_persona,r.data_lavoro,v_ore,p_id);
      v_p := (v_p - 'aggregato_id') || jsonb_build_object('employee_id',v_persona,'nome',v_nome,
        'squadra',private.hr_registro_squadra_persona(v_azienda,v_persona,null,r.data_lavoro));
    end if;
    v_presenze := v_presenze || jsonb_build_array(v_p);
  end loop;
  if v_count <> cardinality(p_persone) or v_count = 0 then
    raise exception 'Assegna tutte le presenze mantenendo le ore originarie.' using errcode = '22023';
  end if;
  perform set_config('app.motivo_modifica',btrim(p_motivo),true);
  perform set_config('app.hr_registro_attribuzione',p_id::text,true);
  if r.stato = 'approvato' then
    update public.campo_rapportini set stato = 'inviato',approvato = false,approvato_da = null,approvato_at = null where id = p_id;
  end if;
  update public.campo_rapportini set presenze = v_presenze,updated_at = v_versione,pdf_url = null where id = p_id;
  if r.stato = 'approvato' then
    update public.campo_rapportini set stato = 'approvato',approvato = true,approvato_da = auth.uid(),approvato_at = now()
      where id = p_id;
  end if;
  perform set_config('app.hr_registro_attribuzione','',true);
  perform set_config('app.motivo_modifica','',true);
  return jsonb_build_object('id',p_id,'stato',r.stato,'assegnate',v_count);
end $$;

create or replace function public.hr_registro_annulla_ore(p_id uuid,p_updated_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_azienda uuid := public.get_effective_company_id();
  r public.campo_rapportini;
begin
  select * into r from public.campo_rapportini where id = p_id and company_id = v_azienda for update;
  if not found or r.ufficio_employee_id is null then raise exception 'Registrazione non disponibile.' using errcode = '42501'; end if;
  perform private.hr_registro_commessa(v_azienda,r.order_id,true);
  if r.stato = 'rifiutato' then return; end if;
  perform private.hr_registro_proteggi_rapportino(r);
  perform private.hr_registro_blocca_mesi(v_azienda,array[r.data_lavoro]);
  perform public.campo_rapportino_annulla(p_id,p_updated_at,'Annullato dall’ufficio');
end $$;

create or replace function public.ufficio_annulla_ore(p_id uuid,p_updated_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  select public.hr_registro_annulla_ore(p_id,p_updated_at)
$$;

revoke all on function private.hr_registro_commessa(uuid,uuid,boolean),
  private.hr_registro_verifica_ore(date,numeric,numeric,text,text,text),
  private.hr_registro_blocca_mesi(uuid,date[]),
  private.hr_registro_proteggi_rapportino(public.campo_rapportini),
  private.hr_registro_rapporto_in_rendiconto(public.campo_rapportini),
  private.hr_registro_lock_rendiconto(uuid),
  private.hr_registro_guardia_scrittura_rendiconto(),
  private.hr_registro_guardia_stato_rendiconto(),
  private.hr_registro_squadra_persona(uuid,uuid,uuid,date),
  private.hr_registro_verifica_conflitti(uuid,uuid,uuid,date,numeric,uuid),
  private.hr_registro_guardia_presenze(),
  private.hr_registro_documenti(uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.hr_registro_squadre(), public.hr_registro_leggi_ore(uuid,date,date),
  public.hr_registro_salva_ore(uuid,uuid,uuid,date,numeric,numeric,text,text,uuid,text),
  public.hr_registro_rettifica_ore(uuid,timestamptz,uuid,uuid,date,numeric,numeric,text,text,text,uuid,text),
  public.hr_registro_annulla_ore(uuid,timestamptz),
  public.hr_registro_attribuisci_ore(uuid,timestamptz,text,uuid[],text) from public, anon;
grant execute on function public.hr_registro_squadre(), public.hr_registro_leggi_ore(uuid,date,date),
  public.hr_registro_salva_ore(uuid,uuid,uuid,date,numeric,numeric,text,text,uuid,text),
  public.hr_registro_rettifica_ore(uuid,timestamptz,uuid,uuid,date,numeric,numeric,text,text,text,uuid,text),
  public.hr_registro_annulla_ore(uuid,timestamptz),
  public.hr_registro_attribuisci_ore(uuid,timestamptz,text,uuid[],text) to authenticated;


-- Sorgente: docs/sql-proposte/hr-mensile-20261201.sql
-- Segue il registro della manodopera. Usa il lock condiviso dalle scritture HR.
set local lock_timeout = '3s';

create or replace function private.hr_verifica_mese(p_company uuid, p_mese date)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  with limiti as (
    select (p_mese + interval '1 month - 1 day')::date fine
  ), giornate as (
    select g.id,g.profilo_id,g.data,g.stato,g.anomalia,g.anomalia_motivo,
      g.prima_entrata,g.ultima_uscita,g.ore_lavorate,g.ore_straordinario,g.ore_previste
    from public.hr_giornate g, limiti
    where g.company_id = p_company and g.data between p_mese and fine
  ), profili as (
    select p.id,p.employee_id,p.user_id,p.data_assunzione,p.data_cessazione,p.giorni_lavorativi
    from public.hr_profili p, limiti
    where p.company_id = p_company and (p.attivo or p.data_cessazione is not null)
      and coalesce(p.data_assunzione, p_mese) <= fine
      and coalesce(p.data_cessazione, fine) >= p_mese
  ), rapportini as (
    select r.id,r.order_id,r.data_lavoro,r.stato,r.presenze,r.presenze_registrate,r.role_type,r.user_id,
      r.ore_lavorate,r.ore_straordinario
    from public.campo_rapportini r
    join public.orders o on o.id = r.order_id and o.company_id = r.company_id and o.deleted_at is null
    cross join limiti
    where r.company_id = p_company and r.data_lavoro between p_mese and fine
      and r.stato in ('inviato', 'approvato') and r.annullato_at is null
  ), attribuite as (
    select distinct r.id, r.order_id, r.data_lavoro, p.id profilo_id
    from rapportini r join profili p on (
      p.employee_id is not null and
      (exists(
          select 1 from jsonb_array_elements(
            (case when jsonb_typeof(r.presenze)='array' then r.presenze else '[]'::jsonb end) ||
            (case when jsonb_typeof(r.presenze_registrate)='array' then r.presenze_registrate else '[]'::jsonb end)
          ) v
          where v->>'employee_id'=p.employee_id::text
            and (case when v->>'ore' ~ '^[0-9]+([.][0-9]+)?$' then (v->>'ore')::numeric>0 else false end)
        )
        or (case when jsonb_typeof(r.presenze)='array' then jsonb_array_length(r.presenze)=0 else true end
          and r.role_type <> 'subcontractor' and r.user_id=p.user_id
          and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0
          and exists(select 1 from public.employees e where e.id=p.employee_id and e.company_id=p_company and e.user_id=r.user_id)
          and (select count(*) from public.employees e where e.company_id=p_company and e.user_id=r.user_id)=1)
      )
    )
  ), ostacoli as (
    select 'giornata_hr'::text tipo, g.profilo_id, g.data, g.id record_id, null::uuid order_id
    from giornate g where (g.prima_entrata is not null and g.ultima_uscita is null)
      or (
        coalesce(g.anomalia,false) and not (
          coalesce(g.stato,'') in ('permesso','rol')
          and coalesce(g.anomalia_motivo,'')='Timbrature presenti su giornata con richiesta HR approvata'
          and coalesce(g.ore_lavorate,0)>0 and coalesce(g.ore_previste,0)>0
          and coalesce((select case when count(*)=1 then max(q.ore_richieste)+g.ore_lavorate <= g.ore_previste end from public.hr_richieste q
            where q.company_id=p_company and q.profilo_id=g.profilo_id and q.stato='approvata'
              and q.tipo=g.stato and q.data_inizio=g.data and q.data_fine=g.data and q.ore_richieste>0), false)
        )
      )
      or (g.stato in ('permesso','rol') and coalesce(g.ore_previste,0)>0
        and coalesce(g.ore_lavorate,0)-coalesce(g.ore_straordinario,0)+coalesce((
          select sum(q.ore_richieste) from public.hr_richieste q
          where q.company_id=p_company and q.profilo_id=g.profilo_id and q.stato='approvata'
            and q.tipo in ('permesso','rol') and q.data_inizio=g.data and q.data_fine=g.data and q.ore_richieste>0
        ),0)>g.ore_previste)
    union all
    select 'timbratura_orfana',t.profilo_id,t.data_evento,min(t.id::text)::uuid,null
    from public.hr_timbrature t,limiti
    where t.company_id=p_company and t.data_evento between p_mese and fine
      and not exists(select 1 from giornate g where g.profilo_id=t.profilo_id and g.data=t.data_evento)
    group by t.profilo_id,t.data_evento
    union all
    select 'richiesta',r.profilo_id,greatest(r.data_inizio,p_mese),r.id,null
    from public.hr_richieste r,limiti
    where r.company_id=p_company and r.stato='in_attesa' and r.data_inizio<=fine and r.data_fine>=p_mese
    union all
    select 'calendario',p.id,greatest(coalesce(p.data_assunzione,p_mese),p_mese),p.id,null
    from profili p
    where p.data_assunzione is null or coalesce(cardinality(p.giorni_lavorativi),0)=0
      or exists(select 1 from unnest(p.giorni_lavorativi) x where x is null or x not in ('Lun','Mar','Mer','Gio','Ven','Sab','Dom'))
    union all
    select 'giornata_mancante',p.id,d::date,null,null
    from profili p cross join limiti
    cross join lateral generate_series(greatest(p_mese,coalesce(p.data_assunzione,p_mese)),
      least(fine,coalesce(p.data_cessazione,fine)),interval '1 day') d
    where (array['Dom','Lun','Mar','Mer','Gio','Ven','Sab'])[extract(dow from d)::integer+1]=any(p.giorni_lavorativi)
      and not exists(select 1 from public.hr_festivita f where f.company_id=p_company
        and (f.data=d::date or (f.ricorrente and to_char(f.data,'MM-DD')=to_char(d,'MM-DD'))))
      and not exists(select 1 from giornate g where g.profilo_id=p.id and g.data=d::date)
    union all
    select 'assenza_rapportino',a.profilo_id,a.data_lavoro,a.id,a.order_id
    from attribuite a join giornate g on g.profilo_id=a.profilo_id and g.data=a.data_lavoro
    where g.stato in ('assente','ferie','malattia','infortunio','maternita','paternita','lutto')
    union all
    select 'rapportino_attesa',null,r.data_lavoro,r.id,r.order_id from rapportini r where r.stato='inviato'
    union all
    select 'profilo_ambiguo',null,a.data_lavoro,a.id,a.order_id from (
      select distinct x.id,x.order_id,x.data_lavoro,p.employee_id
      from attribuite x join profili p on p.id=x.profilo_id where p.employee_id is not null
      union
      select r.id,r.order_id,r.data_lavoro,e.id from rapportini r
      join public.employees e on e.company_id=p_company and e.user_id=r.user_id
      where r.role_type<>'subcontractor' and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0
        and (case when jsonb_typeof(r.presenze)='array' then jsonb_array_length(r.presenze)=0 else true end)
        and (case when jsonb_typeof(r.presenze_registrate)='array' then jsonb_array_length(r.presenze_registrate)=0 else true end)
        and (select count(*) from public.employees e2 where e2.company_id=p_company and e2.user_id=r.user_id)=1
    ) a join profili p on p.employee_id=a.employee_id
      and coalesce(p.data_assunzione,a.data_lavoro)<=a.data_lavoro and coalesce(p.data_cessazione,a.data_lavoro)>=a.data_lavoro
    group by a.id,a.data_lavoro,a.order_id,a.employee_id having count(distinct p.id)>1
    union all
    select 'rapportino_senza_persona',null,r.data_lavoro,r.id,r.order_id from rapportini r where
      exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.presenze)='array' then r.presenze else '[]'::jsonb end) p
        where nullif(p->>'employee_id','') is null and nullif(p->>'subappaltatore_id','') is null
          and (case when p->>'ore' ~ '^[0-9]+([.][0-9]+)?$' then (p->>'ore')::numeric > 0 else false end))
      or (
        (case when jsonb_typeof(r.presenze)='array' then jsonb_array_length(r.presenze)=0 else true end)
        and r.role_type <> 'subcontractor' and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0
        and (select count(*) from public.employees e where e.company_id=p_company and e.user_id=r.user_id) <> 1
        and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.presenze_registrate)='array' then r.presenze_registrate else '[]'::jsonb end) p
          where nullif(p->>'employee_id','') is not null)
      )
  ), prima_pagina as (
    select * from ostacoli order by data,tipo,profilo_id,record_id limit 250
  )
  select jsonb_build_object(
    'ostacoli', coalesce((select jsonb_agg(to_jsonb(o)) from prima_pagina o),'[]'::jsonb),
    'totale', (select count(*) from ostacoli),
    'mese_concluso', p_mese<date_trunc('month',now() at time zone 'Europe/Rome')::date,
    'giornate', (select count(*) from giornate),
    'pronto', p_mese<date_trunc('month',now() at time zone 'Europe/Rome')::date
      and exists(select 1 from giornate) and not exists(select 1 from ostacoli)
  );
$$;

revoke all on function private.hr_verifica_mese(uuid,date) from public,anon,authenticated;

create or replace function public.hr_verifica_mese(p_company uuid,p_mese date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or (public.e_amministratore_di(p_company) or public.has_role(auth.uid(),'super_admin'::public.app_role)) is distinct from true then
    raise exception 'Controllo mensile non autorizzato' using errcode='42501';
  end if;
  if p_mese is null or extract(day from p_mese)<>1 or p_mese<date '1900-01-01' or p_mese>date '2199-12-01' then
    raise exception 'Mese non valido';
  end if;
  return private.hr_verifica_mese(p_company,p_mese);
end $$;

revoke all on function public.hr_verifica_mese(uuid,date) from public,anon;
grant execute on function public.hr_verifica_mese(uuid,date) to authenticated;

create or replace function private.hr_snapshot_mese(p_company uuid,p_mese date,v_end date)
returns jsonb language sql stable set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'versione',1,
    'rilevato_il',now(),
    'giornate',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',g.id,'profilo_id',g.profilo_id,'data',g.data,'stato',g.stato,'source',g.source,
        'ore_lavorate',g.ore_lavorate,'ore_straordinario',g.ore_straordinario,'ore_previste',g.ore_previste
      ) order by g.data,g.id)
      from public.hr_giornate g where g.company_id=p_company and g.data between p_mese and v_end
    ),'[]'::jsonb),
    'causali',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'profilo_id',r.profilo_id,'tipo',r.tipo,'data_inizio',r.data_inizio,'data_fine',r.data_fine,
        'ore_richieste',r.ore_richieste,'calendario',r.consumo_calendario,'stato',r.stato
      ) order by r.data_inizio,r.id)
      from public.hr_richieste r where r.company_id=p_company and r.data_inizio<=v_end and r.data_fine>=p_mese
        and r.stato='approvata'
        and r.tipo in ('ferie','permesso','rol','malattia','infortunio','maternita','paternita','lutto')
    ),'[]'::jsonb),
    'rapportini',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'data',r.data_lavoro,'order_id',r.order_id,'commessa',o.order_code,'descrizione',r.descrizione_lavori,
        'stato',r.stato,'fonte',r.source,'ruolo',r.role_type,'user_id',r.user_id,'ufficio_employee_id',r.ufficio_employee_id,
        'ore_lavorate',r.ore_lavorate,'ore_straordinario',r.ore_straordinario,
        'presenze',r.presenze,'presenze_registrate',r.presenze_registrate,'costo_registrato_at',r.costo_registrato_at
      ) order by r.data_lavoro,r.id)
      from public.campo_rapportini r
      join public.orders o on o.id=r.order_id and o.company_id=r.company_id and o.deleted_at is null
      where r.company_id=p_company and r.data_lavoro between p_mese and v_end
        and r.stato in ('inviato','approvato','rifiutato') and r.annullato_at is null
    ),'[]'::jsonb)
  );
$$;

revoke all on function private.hr_snapshot_mese(uuid,date,date) from public,anon,authenticated;

-- Lo storico con presenze registrate rimane privato. Accesso ai metadati
-- invariato tramite le policy HR già esistenti.
revoke select on public.hr_chiusure_storico from authenticated;
grant select(id,company_id,mese,revisione,stato,attore,motivo,registrato_il) on public.hr_chiusure_storico to authenticated;

create or replace function private.hr_mese_transizione()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_end date; v_actor uuid:=auth.uid(); controlli jsonb;
begin
  if v_actor is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(new.company_id)
    or (public.e_amministratore_di(new.company_id) or public.has_role(v_actor,'super_admin'::public.app_role)) is distinct from true then
    raise exception 'Permessi insufficienti per la chiusura HR';
  end if;
  if tg_op='UPDATE' and (new.company_id<>old.company_id or new.mese<>old.mese) then raise exception 'Periodo e azienda non modificabili'; end if;
  if new.mese<>date_trunc('month',new.mese)::date or new.mese is null then raise exception 'Mese non valido'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-month:'||new.company_id::text||':'||to_char(new.mese,'YYYY-MM'),0));
  if nullif(btrim(new.motivo),'') is null or length(btrim(new.motivo))<5 or length(new.motivo)>2000 then raise exception 'Inserisci un motivo tra 5 e 2000 caratteri'; end if;
  if tg_op='INSERT' and new.stato<>'chiuso' then raise exception 'Non esiste un mese chiuso da riaprire'; end if;
  if tg_op='UPDATE' and new.stato=old.stato then raise exception 'Il mese è già in questo stato'; end if;
  new.revisione:=case when tg_op='INSERT' then 1 else old.revisione+1 end;
  new.motivo:=btrim(new.motivo);
  v_end:=(new.mese+interval '1 month'-interval '1 day')::date;
  if new.stato='chiuso' then
    controlli:=private.hr_verifica_mese(new.company_id,new.mese);
    if not (controlli->>'mese_concluso')::boolean then raise exception 'Puoi chiudere soltanto un mese concluso'; end if;
    if (controlli->>'totale')::integer>0 then raise exception 'Restano % registrazioni da verificare. Aggiorna il controllo mensile.',controlli->>'totale'; end if;
    if not (controlli->>'pronto')::boolean then raise exception 'Nessuna giornata HR da chiudere'; end if;
    new.snapshot:=private.hr_snapshot_mese(new.company_id,new.mese,v_end);
    new.chiuso_il:=now();new.chiuso_da:=v_actor;
  elsif new.stato='aperto' then
    new.riaperto_il:=now();new.snapshot:=old.snapshot;new.chiuso_il:=old.chiuso_il;new.chiuso_da:=old.chiuso_da;
  else raise exception 'Stato non valido'; end if;
  insert into public.hr_chiusure_storico(company_id,mese,revisione,stato,attore,motivo,snapshot)
    values(new.company_id,new.mese,new.revisione,new.stato,v_actor,new.motivo,case when new.stato='chiuso' then new.snapshot else '{}'::jsonb end);
  return new;
end $$;

-- Il mese si decide su entrambi i lati di una modifica. Lo stesso lock
-- serializza la chiusura con l'approvazione, la rettifica e l'annullamento.
create or replace function private.hr_blocca_rapportino_mese_chiuso()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_periodi jsonb := '[]'::jsonb; r record;
begin
  if tg_op <> 'INSERT' and old.annullato_at is null and old.stato in ('inviato','approvato','rifiutato') then
    v_periodi := v_periodi || jsonb_build_array(jsonb_build_object('company_id',old.company_id,'data',old.data_lavoro));
  end if;
  if tg_op <> 'DELETE' and new.annullato_at is null and new.stato in ('inviato','approvato','rifiutato') then
    v_periodi := v_periodi || jsonb_build_array(jsonb_build_object('company_id',new.company_id,'data',new.data_lavoro));
  end if;
  for r in select distinct (x->>'company_id')::uuid company_id,date_trunc('month',(x->>'data')::date)::date mese
    from jsonb_array_elements(v_periodi) x order by 1,2
  loop
    perform pg_advisory_xact_lock(hashtextextended('hr-month:'||r.company_id::text||':'||to_char(r.mese,'YYYY-MM'),0));
    if exists(select 1 from public.hr_chiusure_mensili c
      where c.company_id=r.company_id and c.mese=r.mese and c.stato='chiuso') then
      raise exception 'Mese HR % chiuso: serve una riapertura autorizzata con motivo',to_char(r.mese,'YYYY-MM');
    end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

revoke all on function private.hr_blocca_rapportino_mese_chiuso() from public,anon,authenticated;
drop trigger if exists hr_guard_mese_rapportini on public.campo_rapportini;
drop trigger if exists aa_hr_guard_mese_rapportini on public.campo_rapportini;
create trigger aa_hr_guard_mese_rapportini before insert or delete or
  update of company_id,order_id,user_id,role_type,data_lavoro,stato,annullato_at,source,ufficio_employee_id,
    ore_lavorate,ore_straordinario,presenze,presenze_registrate,costo_registrato_at,descrizione_lavori
  on public.campo_rapportini for each row execute function private.hr_blocca_rapportino_mese_chiuso();
alter table public.campo_rapportini enable always trigger aa_hr_guard_mese_rapportini;

-- Il registro consolidato è rettificabile senza cambiare la timbratura di origine.
-- Il blocco della giornata usa la stessa precedenza delle richieste approvate.
create or replace function public.hr_rettifica_giornata(
  p_company uuid, p_profilo uuid, p_data date, p_versione timestamptz, p_stato text,
  p_ore numeric, p_straordinario numeric, p_entrata time, p_uscita time, p_motivo text
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
  profilo record;
  prima public.hr_giornate%rowtype;
  dopo public.hr_giornate%rowtype;
  v_mese date;
begin
  if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true then
    raise exception 'Rettifica giornata non autorizzata' using errcode='42501';
  end if;
  if p_data is null or p_data<date '1900-01-01' or p_data>(now() at time zone 'Europe/Rome')::date
    or p_stato is null or nullif(btrim(p_motivo),'') is null or length(btrim(p_motivo)) not between 5 and 500
    or p_ore is null or p_ore<0 or p_ore>24 or round(p_ore,2)<>p_ore
    or p_straordinario is null or p_straordinario<0 or p_straordinario>p_ore or round(p_straordinario,2)<>p_straordinario
    or ((p_entrata is null)<>(p_uscita is null)) or (p_entrata is not null and p_uscita<=p_entrata) then
    raise exception 'Controlla data, ingresso e uscita, ore lavorate e motivo della rettifica';
  end if;
  if p_stato in ('assente','ferie','malattia','infortunio','maternita','paternita','lutto','non_lavorativo','festivita')
    and (p_ore>0 or p_entrata is not null) then
    raise exception 'La causale di assenza intera non può contenere ore di lavoro o orari consolidati';
  end if;
  v_mese := date_trunc('month',p_data)::date;
  perform pg_advisory_xact_lock(hashtextextended('hr-month:'||p_company::text||':'||to_char(v_mese,'YYYY-MM'),0));
  if exists(select 1 from public.hr_chiusure_mensili c where c.company_id=p_company and c.mese=v_mese and c.stato='chiuso') then
    raise exception 'Mese HR % chiuso: serve una riapertura autorizzata con motivo',to_char(v_mese,'YYYY-MM');
  end if;

  select p.nome,p.cognome,p.ore_giornaliere,p.attivo,p.data_assunzione,p.data_cessazione
    into profilo from public.hr_profili p where p.company_id=p_company and p.id=p_profilo;
  if not found then raise exception 'Profilo HR non disponibile'; end if;
  select * into prima from public.hr_giornate g where g.company_id=p_company and g.profilo_id=p_profilo and g.data=p_data for update;
  if prima.updated_at is distinct from p_versione or (prima.id is not null and p_versione is null) then
    raise exception 'La giornata è cambiata. Riapri il dettaglio e controlla i dati';
  end if;
  if p_stato is distinct from prima.stato and (
    p_stato not in ('presente','assente') or prima.stato in ('ferie','permesso','rol','malattia','infortunio','maternita','paternita','lutto')
  ) then
    raise exception 'Cambia le causali approvate da Richieste HR';
  end if;
  if prima.id is null and ((not coalesce(profilo.attivo,false) and profilo.data_cessazione is null)
      or profilo.data_assunzione>p_data or profilo.data_cessazione<p_data) then
    raise exception 'La data è fuori dal periodo di impiego della persona';
  end if;

  if p_stato in ('permesso','rol') and coalesce(prima.ore_previste,profilo.ore_giornaliere,0)>0
    and p_ore-p_straordinario+coalesce((select sum(q.ore_richieste) from public.hr_richieste q
      where q.company_id=p_company and q.profilo_id=p_profilo and q.stato='approvata'
        and q.tipo in ('permesso','rol') and q.data_inizio=p_data and q.data_fine=p_data and q.ore_richieste>0),0)
      >coalesce(prima.ore_previste,profilo.ore_giornaliere) then
    raise exception 'Ore ordinarie e permessi approvati superano le ore previste: verifica il lavoro o la richiesta HR' using errcode='23514';
  end if;

  insert into public.hr_giornate(company_id,profilo_id,data,stato,ore_previste,ore_lavorate,ore_straordinario,
    prima_entrata,ultima_uscita,bloccata,source,anomalia,updated_at)
  values(p_company,p_profilo,p_data,p_stato,coalesce(prima.ore_previste,profilo.ore_giornaliere),p_ore,p_straordinario,
    p_entrata,p_uscita,true,'manual',false,clock_timestamp())
  on conflict(profilo_id,data) do update set stato=excluded.stato,ore_lavorate=excluded.ore_lavorate,
    ore_straordinario=excluded.ore_straordinario,prima_entrata=excluded.prima_entrata,ultima_uscita=excluded.ultima_uscita,
    bloccata=true,source='manual',anomalia=false,anomalia_motivo=null,updated_at=excluded.updated_at
  returning * into dopo;

  perform public.log_activity(p_company,'modification','hr.day.corrected',auth.uid(),
    'hr_giornate',dopo.id::text,profilo.nome||' '||profilo.cognome,
    'Giornata HR rettificata',null,
    case when prima.id is not null then to_jsonb(prima) end,to_jsonb(dopo),'high',
    jsonb_build_object('motivo',btrim(p_motivo),'profilo_id',p_profilo,'data',p_data),
    'rpc:hr_rettifica_giornata',null);
  return dopo.id;
end $$;

revoke all on function public.hr_rettifica_giornata(uuid,uuid,date,timestamptz,text,numeric,numeric,time,time,text) from public,anon;
grant execute on function public.hr_rettifica_giornata(uuid,uuid,date,timestamptz,text,numeric,numeric,time,time,text) to authenticated;

-- Il ricalcolo nativo mantiene le giornate bloccate. Se cambia una timbratura
-- dopo la rettifica, la giornata manuale conserva ore e orari e torna in verifica.
create or replace function private.hr_segnala_timbratura_dopo_rettifica()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='UPDATE' and (old.company_id,old.profilo_id,old.data_evento,old.ora_evento,old.tipo)
    is not distinct from (new.company_id,new.profilo_id,new.data_evento,new.ora_evento,new.tipo) then return new; end if;
  if tg_op<>'INSERT' then
    update public.hr_giornate set anomalia=true, anomalia_motivo='Timbratura cambiata dopo la rettifica manuale',updated_at=clock_timestamp()
      where company_id=old.company_id and profilo_id=old.profilo_id and data=old.data_evento and bloccata and source='manual';
  end if;
  if tg_op<>'DELETE' and (tg_op='INSERT' or (old.company_id,old.profilo_id,old.data_evento) is distinct from
    (new.company_id,new.profilo_id,new.data_evento)) then
    update public.hr_giornate set anomalia=true, anomalia_motivo='Timbratura cambiata dopo la rettifica manuale',updated_at=clock_timestamp()
      where company_id=new.company_id and profilo_id=new.profilo_id and data=new.data_evento and bloccata and source='manual';
  end if;
  return coalesce(new,old);
end $$;

revoke all on function private.hr_segnala_timbratura_dopo_rettifica() from public,anon,authenticated;
drop trigger if exists zz_hr_segnala_timbratura_dopo_rettifica on public.hr_timbrature;
create trigger zz_hr_segnala_timbratura_dopo_rettifica
  after insert or delete or update of company_id,profilo_id,data_evento,ora_evento,tipo on public.hr_timbrature
  for each row execute function private.hr_segnala_timbratura_dopo_rettifica();

-- Il prospetto personale usa il tenant del profilo autenticato per ore e
-- revisione. Per ogni attività deve esistere una riga di ore propria.
create or replace function public.campo_mie_ore(p_mese date)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  v_uid uuid := auth.uid();
  v_azienda uuid;
  v_dal date := date_trunc('month',coalesce(p_mese,(now() at time zone 'Europe/Rome')::date))::date;
  v_al date := (v_dal+interval '1 month - 1 day')::date;
  v_miei text[];
  v_profili uuid[];
begin
  if v_uid is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then
    raise exception 'Sessione non autorizzata' using errcode='42501';
  end if;
  select company_id into v_azienda from public.profiles where id=v_uid;
  if v_azienda is null then return jsonb_build_object('mese',to_char(v_dal,'YYYY-MM'),'giorni','[]'::jsonb); end if;
  select coalesce(array_agg(e.id::text),'{}') into v_miei from public.employees e where e.user_id=v_uid and e.company_id=v_azienda;
  select coalesce(array_agg(p.id),'{}') into v_profili from public.hr_profili p
    where p.company_id=v_azienda and (p.user_id=v_uid or p.employee_id::text=any(v_miei));

  return (
    with rapporti as (
      select r.data_lavoro giorno,
        case when r.stato='approvato' and r.costo_registrato_at is null then 'inviato' else r.stato end stato,
        o.order_code,nullif(btrim(r.descrizione_lavori),'') attivita,r.user_id,r.role_type,
        coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0) ore_proprie,
        case when jsonb_typeof(r.presenze)='array' then r.presenze else '[]'::jsonb end dichiarate,
        case when r.stato='approvato' and r.costo_registrato_at is not null and jsonb_typeof(r.presenze_registrate)='array'
          then r.presenze_registrate else '[]'::jsonb end confermate
      from public.campo_rapportini r join public.orders o
        on o.id=r.order_id and o.company_id=r.company_id and o.deleted_at is null
      where r.company_id=v_azienda and r.data_lavoro between v_dal and v_al
        and r.stato in ('inviato','approvato','rifiutato') and r.annullato_at is null
    ), mie as (
      select r.giorno,r.stato,r.order_code,r.attivita,ore.ore
      from rapporti r cross join lateral (
        select coalesce(c.ore,d.ore) ore
        from (
          select v->>'employee_id' id,sum((v->>'ore')::numeric) ore
          from jsonb_array_elements(r.dichiarate) v
          where v->>'employee_id'=any(v_miei) and v->>'ore' ~ '^[0-9]+([.][0-9]+)?$'
          group by v->>'employee_id'
        ) d full join (
          select v->>'employee_id' id,sum((v->>'ore')::numeric) ore
          from jsonb_array_elements(r.confermate) v
          where v->>'employee_id'=any(v_miei) and v->>'ore' ~ '^[0-9]+([.][0-9]+)?$'
          group by v->>'employee_id'
        ) c on d.id=c.id
      ) ore
      union all
      select r.giorno,r.stato,r.order_code,r.attivita,r.ore_proprie
      from rapporti r
      where jsonb_array_length(r.dichiarate)=0 and jsonb_array_length(r.confermate)=0
        and r.user_id=v_uid and r.role_type<>'subcontractor' and cardinality(v_miei)=1 and r.ore_proprie>0
    ), per_giorno as (
      select giorno,
        sum(ore) filter(where stato='approvato') approvate,
        sum(ore) filter(where stato='inviato') da_approvare,
        sum(ore) filter(where stato='rifiutato') respinte,
        array_agg(distinct order_code order by order_code) filter(where order_code is not null) cantieri,
        array_agg(distinct attivita order by attivita) filter(where attivita is not null) attivita
      from mie where ore>0 group by giorno
    ), correzioni as (
      select (c.ora_richiesta at time zone 'Europe/Rome')::date giorno,'Timbratura: '||c.tipo||' ('||c.stato||')' descrizione
      from public.campo_timbrature_correzioni c
      where c.user_id=v_uid and c.company_id=v_azienda
        and c.ora_richiesta >= v_dal::timestamp at time zone 'Europe/Rome'
        and c.ora_richiesta < (v_al+1)::timestamp at time zone 'Europe/Rome'
      union all
      select greatest(q.data_inizio,v_dal),'Richiesta HR: '||q.stato
      from public.hr_richieste q
      where q.company_id=v_azienda and (q.profilo_id=any(v_profili) or (q.profilo_id is null and q.user_id=v_uid))
        and q.tipo='rettifica_timbratura' and q.data_inizio<=v_al and q.data_fine>=v_dal
    ), anomalie as (
      select g.data giorno,coalesce(nullif(g.anomalia_motivo,''),'Giornata HR da verificare') descrizione
      from public.hr_giornate g
      where g.company_id=v_azienda and g.profilo_id=any(v_profili) and g.data between v_dal and v_al
        and (coalesce(g.anomalia,false) or (g.prima_entrata is not null and g.ultima_uscita is null
          and g.data<(now() at time zone 'Europe/Rome')::date))
    ), giorni as (
      select giorno from per_giorno union select giorno from correzioni union select giorno from anomalie
    )
    select jsonb_build_object(
      'mese',to_char(v_dal,'YYYY-MM'),
      'stato_periodo',coalesce((select c.stato from public.hr_chiusure_mensili c where c.company_id=v_azienda and c.mese=v_dal),'aperto'),
      'revisione',(select c.revisione from public.hr_chiusure_mensili c where c.company_id=v_azienda and c.mese=v_dal),
      'totale_approvate',coalesce((select sum(approvate) from per_giorno),0),
      'totale_da_approvare',coalesce((select sum(da_approvare) from per_giorno),0),
      'giorni',coalesce((select jsonb_agg(jsonb_build_object(
        'giorno',k.giorno,'approvate',coalesce(g.approvate,0),'da_approvare',coalesce(g.da_approvare,0),
        'respinte',coalesce(g.respinte,0),'cantieri',coalesce(g.cantieri,'{}'::text[]),'attivita',coalesce(g.attivita,'{}'::text[]),
        'anomalie',array(select distinct a.descrizione from anomalie a where a.giorno=k.giorno order by a.descrizione),
        'correzioni',array(select distinct c.descrizione from correzioni c where c.giorno=k.giorno order by c.descrizione)
      ) order by k.giorno desc) from giorni k left join per_giorno g on g.giorno=k.giorno),'[]'::jsonb))
  );
end $$;

revoke all on function public.campo_mie_ore(date) from public,anon;
grant execute on function public.campo_mie_ore(date) to authenticated;

-- Lettura paginata del prospetto HR: una verifica di accesso per richiesta.
create or replace function public.hr_timbrature_mensili(
  p_company uuid, p_da date, p_a date, p_offset integer default 0, p_limit integer default 500
) returns table(id uuid, profilo_id uuid, data_evento date, ora_evento time, tipo text, fonte text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false
    or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.puo_vedere_persone(p_company) is not true then
    raise exception 'Lettura delle timbrature HR non consentita' using errcode = '42501';
  end if;
  if p_da is null or p_a is null or not isfinite(p_da) or not isfinite(p_a) or p_da > p_a
    or extract(year from p_da) <> extract(year from p_a) or extract(month from p_da) <> extract(month from p_a)
    or p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 500 then
    raise exception 'Periodo o pagina delle timbrature non validi' using errcode = '22023';
  end if;
  return query
    select t.id,t.profilo_id,t.data_evento,t.ora_evento,t.tipo,t.fonte
    from public.hr_timbrature t
    where t.company_id = p_company and t.data_evento between p_da and p_a
      and exists (select 1 from public.hr_profili p where p.id = t.profilo_id and p.company_id = p_company)
    order by t.data_evento,t.ora_evento,t.id
    limit p_limit offset p_offset;
end $$;

revoke all on function public.hr_timbrature_mensili(uuid,date,date,integer,integer) from public,anon;
grant execute on function public.hr_timbrature_mensili(uuid,date,date,integer,integer) to authenticated;


-- Sorgente: docs/sql-proposte/hr-commessa-ore-20261201.sql
-- Lettura del lavoro e del rendiconto nello stesso periodo. Nessuna scrittura aziendale.
create or replace function public.hr_confronto_ore_commessa(p_order_id uuid, p_da date, p_a date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_company uuid;
  v_rights jsonb;
  v_amounts boolean;
  v_work jsonb;
  v_sales jsonb;
  v_cost numeric;
  v_revenue numeric;
  v_iva jsonb;
  v_iva_pct numeric;
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then
    raise exception 'Lettura del personale non consentita' using errcode='42501';
  end if;
  select o.company_id into v_company from public.orders o
    where o.id=p_order_id and o.deleted_at is null and private.office_visible_order(o.id);
  if v_company is null or not public.puo_vedere_persone(v_company)
     or not public.has_permission_for_company(auth.uid(),'can_view_giornale_lavori',v_company) then
    raise exception 'Lettura del personale non consentita' using errcode='42501';
  end if;
  if p_da is null or p_a is null or p_da>p_a or p_a-p_da>366 then
    raise exception 'Scegli un periodo valido di massimo un anno' using errcode='22023';
  end if;
  v_rights:=coalesce(private.office_order_rights(p_order_id),'{}'::jsonb);
  v_amounts:=coalesce((v_rights->>'amounts')::boolean,false);

  with reports as (
    select r.* from public.campo_rapportini r
      where r.company_id=v_company and r.order_id=p_order_id and r.annullato_at is null
        and r.data_lavoro between p_da and p_a and r.stato in ('approvato','inviato')
  ), approved as (
    select r.* from reports r where r.stato='approvato'
  ), snapshots as (
    select r.id,s.value,
      case when s.value->>'ore' ~ '^\d+(\.\d+)?$' then (s.value->>'ore')::numeric end hours,
      case when s.value->>'costo' ~ '^\d+(\.\d+)?$' then (s.value->>'costo')::numeric end cost
    from approved r cross join lateral jsonb_array_elements(
      case when jsonb_typeof(r.presenze_registrate)='array' then r.presenze_registrate else '[]'::jsonb end) s
    where r.costo_registrato_at is not null and s.value->>'employee_id' is not null
  ), declared as (
    select r.id,p->>'employee_id' employee_id,
      sum(case when p->>'ore' ~ '^[0-9]+([.][0-9]+)?$' then (p->>'ore')::numeric end) hours,
      bool_or(not coalesce(p->>'ore' ~ '^[0-9]+([.][0-9]+)?$',false)) invalid
    from approved r cross join lateral jsonb_array_elements(
      case when jsonb_typeof(r.presenze)='array' then r.presenze else '[]'::jsonb end) p
    where p->>'subappaltatore_id' is null group by r.id,p->>'employee_id'
  ), missing as (
    select count(*) n from approved r where
      exists(select 1 from declared d where d.id=r.id and
        (d.invalid or (d.hours>0 and (d.employee_id is null or d.hours is distinct from
          (select sum(s.hours) from snapshots s where s.id=r.id and s.value->>'employee_id'=d.employee_id)))))
      or (r.role_type is distinct from 'subcontractor'
        and (case when jsonb_typeof(r.presenze)='array' then jsonb_array_length(r.presenze)=0 else true end)
        and not exists(select 1 from declared d where d.id=r.id)
        and not exists(select 1 from snapshots s where s.id=r.id)
        and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0)
  )
  select jsonb_build_object(
    'reports', (select count(*) from reports), 'pendingReports',(select count(*) from reports where stato='inviato'),
    'missingSnapshots',(select n from missing),
    'invalidSnapshots',count(*) filter(where hours is null or hours>24 or cost is null or (hours>0 and cost=0) or value->>'costo_mancante'='true'),
    'hours',case when (select n from missing)>0 or count(*) filter(where hours is null or hours>24)>0 then null else coalesce(sum(hours),0) end,
    'cost',case when (select n from missing)>0 or count(*) filter(where hours is null or hours>24 or cost is null or (hours>0 and cost=0) or value->>'costo_mancante'='true')>0 then null else coalesce(sum(cost),0) end)
    into v_work from snapshots;

  if v_amounts then
    with billings as (
      select r.*, coalesce(lower(btrim(r.unita_misura)) in ('ora','ore','h','hr','hour','hours'),false) hourly,
        (r.stato in ('confermata','in_sal','fatturata') and (g.id is null or g.stato='confermato')) confirmed,
        coalesce(s.stato='fatturato',false) invoiced
      from public.appalto_rendiconto_righe r
        left join public.rendiconti_giornalieri g on g.id=r.rendiconto_giornaliero_id and g.company_id=v_company and g.order_id=p_order_id
        left join public.appalto_sal s on s.id=r.sal_id and s.company_id=v_company and s.order_id=p_order_id
      where r.company_id=v_company and r.order_id=p_order_id
        and coalesce(g.data,r.data) between p_da and p_a and (g.id is null or g.stato<>'annullato')
        and r.subappaltatore_id is null and (r.categoria='manodopera' or (r.categoria is null and r.employee_id is not null))
    )
    select jsonb_build_object(
      'confirmedLines',count(*) filter(where confirmed), 'draftLines',count(*) filter(where not confirmed),
      'invoicedLines',count(*) filter(where confirmed and invoiced),
      'nonHourlyLines',count(*) filter(where confirmed and not hourly),
      'missingPrices',count(*) filter(where confirmed and (prezzo_unitario is null or (prezzo_unitario=0 and not prezzo_a_mano) or importo is null)),
      'hours',case when count(*) filter(where confirmed)=0 or count(*) filter(where confirmed and not hourly)>0 then null
        else sum(quantita) filter(where confirmed and hourly) end,
      'revenue',case when count(*) filter(where confirmed)=0 or count(*) filter(where confirmed and (prezzo_unitario is null or (prezzo_unitario=0 and not prezzo_a_mano) or importo is null))>0 then null
        else sum(importo) filter(where confirmed) end)
      into v_sales from billings;
    v_revenue:=(v_sales->>'revenue')::numeric;
    if v_revenue is not null then
      -- La scelta IVA è della commessa, come nel documento originale.
      v_iva:=public.rendiconto_iva_commessa(p_order_id);
      v_iva_pct:=(v_iva->>'iva_pct')::numeric;
      v_revenue:=round(case when v_iva_pct is not null
        and coalesce((v_iva->>'iva_compresa')::boolean,false)
        and not coalesce((v_iva->>'inversione')::boolean,false)
        then v_revenue / (1 + v_iva_pct / 100) else v_revenue end, 2);
    end if;
  end if;
  v_cost:=(v_work->>'cost')::numeric;
  return jsonb_build_object('companyId',v_company,'orderId',p_order_id,'start',p_da,'end',p_a,
    'workedHours',v_work->'hours','billableHours',case when v_amounts then v_sales->'hours' end,
    'laborCost',case when coalesce((v_rights->>'personal')::boolean,false) then v_cost end,
    'revenue',case when v_amounts then v_revenue end,
    'laborMargin',case when coalesce((v_rights->>'personal')::boolean,false) and v_amounts
      and coalesce((v_rights->>'margins')::boolean,false) and (v_work->>'pendingReports')::integer=0 then round(v_revenue-v_cost,2) end,
    'reports',v_work->'reports','pendingReports',v_work->'pendingReports',
    'missingSnapshots',v_work->'missingSnapshots','invalidSnapshots',v_work->'invalidSnapshots',
    'confirmedLines',case when v_amounts then v_sales->'confirmedLines' end,
    'draftLines',case when v_amounts then v_sales->'draftLines' end,
    'invoicedLines',case when v_amounts then v_sales->'invoicedLines' end,
    'nonHourlyLines',case when v_amounts then v_sales->'nonHourlyLines' end,
    'missingPrices',case when v_amounts then v_sales->'missingPrices' end);
end;
$$;
revoke all on function public.hr_confronto_ore_commessa(uuid,date,date) from public,anon;
grant execute on function public.hr_confronto_ore_commessa(uuid,date,date) to authenticated;
