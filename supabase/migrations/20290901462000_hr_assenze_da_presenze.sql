-- Register leave from attendance through the canonical approval/balance transaction.
-- Legacy balances remain days; preserve fractions without rounding to tenths.
alter table public.hr_profili alter column ferie_residue type numeric;
CREATE OR REPLACE FUNCTION public.hr_update_richiesta_stato(p_richiesta_id uuid, p_stato text, p_note_risposta text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_ledger boolean := false;
  v_causale text;
  v_open date;
  v_config jsonb;
  v_minutes integer;
  v_snapshot jsonb := '[]';
  v_projected jsonb;
  v_available numeric;
  v_negative boolean := false;
  v_company_lock uuid;
  v_link record;
  v_req public.hr_richieste%ROWTYPE;
  v_profilo public.hr_profili%ROWTYPE;
  v_was_approved boolean;
  v_will_be_approved boolean;
  v_days integer;
  v_work_dates date[];
  v_hours numeric;
  v_daily_hours numeric;
  v_delta_ferie numeric := 0;
  v_delta_permessi numeric := 0;
  v_delta_rol numeric := 0;
  v_blocking_types text[] := ARRAY[
    'ferie',
    'permesso',
    'malattia',
    'rol',
    'infortunio',
    'maternita',
    'paternita',
    'lutto',
    'smart_working',
    'trasferta'
  ];
  v_giornata_stato text;
  v_date date;
  v_existing public.hr_giornate%ROWTYPE;
  v_requested_today numeric;
  v_remaining_permission_hours numeric;
  v_note text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Utente non autenticato';
  END IF;

  IF p_stato NOT IN ('in_attesa', 'approvata', 'rifiutata', 'annullata', 'revocata') THEN
    RAISE EXCEPTION 'Stato richiesta non valido: %', p_stato;
  END IF;

  select company_id into v_company_lock from public.hr_richieste where id=p_richiesta_id;
  perform pg_advisory_xact_lock(hashtextextended('hr-registro:'||v_company_lock::text,0));
  SELECT *
  INTO v_req
  FROM public.hr_richieste
  WHERE id = p_richiesta_id
    AND (
      company_id IN (
        SELECT company_id FROM public.profiles WHERE id = v_actor
        UNION
        SELECT company_id FROM public.multi_company_access WHERE user_id = v_actor
          AND status = 'active' AND (expires_at IS NULL OR expires_at > now())
      )
      OR public.has_role(v_actor, 'super_admin'::public.app_role)
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Richiesta HR non trovata o non accessibile';
  END IF;

  IF public.puo_modificare_persone(v_req.company_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Permessi insufficienti per approvare richieste HR';
  END IF;
  if v_req.stato=p_stato then
    return jsonb_build_object('id',v_req.id,'stato',v_req.stato,'company_id',v_req.company_id,'profilo_id',v_req.profilo_id,'updated_at',v_req.updated_at);
  end if;

  IF v_req.profilo_id IS NULL THEN
    RAISE EXCEPTION 'Richiesta non collegata a un profilo HR';
  END IF;

  SELECT *
  INTO v_profilo
  FROM public.hr_profili
  WHERE id = v_req.profilo_id
    AND company_id = v_req.company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profilo HR non valido per questa azienda';
  END IF;

  if v_req.data_fine<v_req.data_inizio or v_req.data_fine-v_req.data_inizio>3660 then raise exception 'Periodo non valido';end if;
  for v_date in select distinct date_trunc('month',d)::date from generate_series(v_req.data_inizio,v_req.data_fine,interval '1 day')d order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('hr-month:'||v_req.company_id::text||':'||to_char(v_date,'YYYY-MM'),0));
    if exists(select 1 from public.hr_chiusure_mensili where company_id=v_req.company_id and mese=v_date and stato='chiuso') then
      raise exception 'Mese HR chiuso: serve una riapertura autorizzata';
    end if;
  end loop;
  v_before := to_jsonb(v_req);
  v_was_approved := coalesce(v_req.stato, 'in_attesa') = 'approvata';
  v_will_be_approved := p_stato = 'approvata';
  v_causale := case v_req.tipo when 'ferie' then 'ferie' when 'permesso' then 'permesso_retribuito' end;
  if v_causale is not null then
    with latest as (select distinct on(entita_id) dati from public.hr_personale_registro
      where company_id=v_req.company_id and profilo_id=v_req.profilo_id and tipo='movimento'
      order by entita_id,revisione desc)
    select min((dati->'giorni'->0->>'data')::date) into v_open from latest
      where dati->>'causale'=v_causale and dati->>'tipo'='saldo_iniziale' and dati->>'stato'<>'annullata';
    v_ledger := case when v_was_approved then coalesce(v_req.consumo_registro,false)
      else v_open is not null and v_req.data_inizio>=v_open end;
  end if;
  v_days := greatest(1, (v_req.data_fine - v_req.data_inizio) + 1);
  if v_req.data_fine - v_req.data_inizio > 3660 then raise exception 'Periodo troppo esteso'; end if;
  select array_agg(d::date order by d) into v_work_dates
    from generate_series(v_req.data_inizio, v_req.data_fine, interval '1 day') d;
  if not v_ledger and v_will_be_approved and not v_was_approved and v_req.tipo in ('ferie','permesso','rol') then
    if coalesce(cardinality(v_profilo.giorni_lavorativi),0)=0
      or exists(select 1 from unnest(v_profilo.giorni_lavorativi) x where x not in ('Lun','Mar','Mer','Gio','Ven','Sab','Dom')) then
      raise exception 'Calendario lavorativo da configurare sul profilo HR';
    end if;
    select array_agg(d::date order by d) into v_work_dates
    from generate_series(v_req.data_inizio, v_req.data_fine, interval '1 day') d
    where (array['Dom','Lun','Mar','Mer','Gio','Ven','Sab'])[extract(dow from d)::integer+1]=any(v_profilo.giorni_lavorativi)
      and not exists(select 1 from public.hr_festivita h where h.company_id=v_req.company_id
        and (h.data=d::date or (h.ricorrente and to_char(h.data,'MM-DD')=to_char(d,'MM-DD'))));
    v_days := coalesce(cardinality(v_work_dates),0);
    if v_days=0 then raise exception 'Nessun giorno lavorativo nel periodo selezionato'; end if;
    if coalesce(v_profilo.ore_giornaliere,0)<=0 then raise exception 'Ore giornaliere da configurare'; end if;
    if v_req.tipo in ('ferie','permesso','rol') and coalesce(v_req.ore_richieste,v_days*v_profilo.ore_giornaliere)>v_days*v_profilo.ore_giornaliere then
      raise exception 'Le ore richieste superano quelle previste nel periodo';
    end if;
  end if;
  v_daily_hours := coalesce(v_profilo.ore_giornaliere, 8);
  v_hours := coalesce(v_req.ore_richieste, v_days * v_daily_hours);

  IF v_req.data_fine < v_req.data_inizio THEN
    RAISE EXCEPTION 'Periodo richiesta non valido';
  END IF;

  if v_ledger and v_will_be_approved and not v_was_approved then
    v_work_dates := array[]::date[];
    v_hours := 0;
    for v_date in select d::date from generate_series(v_req.data_inizio,v_req.data_fine,interval '1 day') d loop
      select dati into v_config from public.hr_contratti_configurati
        where company_id=v_req.company_id and (profilo_id=v_req.profilo_id or profilo_id is null) and valido_dal<=v_date
        order by (profilo_id is not null) desc,valido_dal desc,revisione desc limit 1;
      if v_config is null then raise exception 'Contratto con decorrenza da configurare'; end if;
      v_minutes := coalesce((v_config->'eccezioni'->>v_date::text)::integer,
        (v_config->'minutiSettimana'->>extract(dow from v_date)::integer)::integer);
      if not (coalesce(v_config->'eccezioni','{}') ? v_date::text) and exists(select 1 from public.hr_festivita h where h.company_id=v_req.company_id
        and(h.data=v_date or(h.ricorrente and to_char(h.data,'MM-DD')=to_char(v_date,'MM-DD')))) then v_minutes:=0; end if;
      if v_minutes>0 then
        v_work_dates := array_append(v_work_dates,v_date);
        v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object('data',v_date,'minuti',v_minutes,'orderId',null));
        v_hours := v_hours+v_minutes/60.0;
      end if;
    end loop;
    v_days:=cardinality(v_work_dates);
    if v_days=0 then raise exception 'Nessun giorno lavorativo nel periodo selezionato';end if;
    if v_req.ore_richieste is not null then
      if v_req.ore_richieste<=0 or v_req.ore_richieste>v_hours or v_req.ore_richieste*60<>trunc(v_req.ore_richieste*60) then raise exception 'Ore richieste non valide'; end if;
      if v_days>1 and v_req.ore_richieste<>v_hours then raise exception 'Richiesta parziale su più giorni: registra le singole giornate';end if;
      if v_days=1 then v_snapshot:=jsonb_set(v_snapshot,'{0,minuti}',to_jsonb((v_req.ore_richieste*60)::integer));end if;
      v_hours:=v_req.ore_richieste;
    end if;
  end if;

  IF v_req.tipo = 'ferie' THEN
    v_delta_ferie := case when not v_ledger and v_req.ore_richieste is not null then v_hours / v_daily_hours else v_days end;
  ELSIF v_req.tipo = 'permesso' THEN
    v_delta_permessi := v_hours;
  ELSIF v_req.tipo = 'rol' THEN
    v_delta_rol := v_hours;
  END IF;

  -- Restore the amount actually consumed, even if the workweek/holidays changed later.
  if v_was_approved and v_req.consumo_ferie is not null then
    v_delta_ferie:=v_req.consumo_ferie;
    v_delta_permessi:=v_req.consumo_permessi;
    v_delta_rol:=v_req.consumo_rol;
  end if;

  if v_ledger then v_delta_ferie:=0;v_delta_permessi:=0;v_delta_rol:=0;end if;

  IF v_will_be_approved AND NOT v_was_approved THEN
    IF v_delta_ferie > coalesce(v_profilo.ferie_residue, 0) THEN
      RAISE EXCEPTION 'Ferie residue insufficienti: richiesta % gg, disponibili % gg',
        v_delta_ferie, coalesce(v_profilo.ferie_residue, 0);
    END IF;

    IF v_delta_permessi > coalesce(v_profilo.permessi_residui_ore, 0) THEN
      RAISE EXCEPTION 'Permessi insufficienti: richiesta %h, disponibili %h',
        v_delta_permessi, coalesce(v_profilo.permessi_residui_ore, 0);
    END IF;

    IF v_delta_rol > coalesce(v_profilo.rol_residuo_ore, 0) THEN
      RAISE EXCEPTION 'ROL insufficienti: richiesta %h, disponibili %h',
        v_delta_rol, coalesce(v_profilo.rol_residuo_ore, 0);
    END IF;

    IF v_req.tipo = ANY(v_blocking_types) AND EXISTS (
      SELECT 1
      FROM public.hr_richieste r
      WHERE r.company_id = v_req.company_id
        AND r.profilo_id = v_req.profilo_id
        AND r.id <> v_req.id
        AND r.stato = 'approvata'
        AND r.tipo = ANY(v_blocking_types)
        AND r.data_inizio <= v_req.data_fine
        AND r.data_fine >= v_req.data_inizio
    ) THEN
      RAISE EXCEPTION 'Esiste già una richiesta assenza approvata sovrapposta per questo dipendente';
    END IF;

    if not v_ledger then
    UPDATE public.hr_profili
    SET ferie_residue = coalesce(ferie_residue, 0) - v_delta_ferie,
        permessi_residui_ore = coalesce(permessi_residui_ore, 0) - v_delta_permessi,
        rol_residuo_ore = coalesce(rol_residuo_ore, 0) - v_delta_rol,
        updated_at = now()
    WHERE id = v_profilo.id
      AND company_id = v_req.company_id;
    end if;

    v_giornata_stato := CASE v_req.tipo
      WHEN 'ferie' THEN 'ferie'
      WHEN 'permesso' THEN 'permesso'
      WHEN 'rol' THEN 'rol'
      WHEN 'malattia' THEN 'malattia'
      WHEN 'smart_working' THEN 'smart_working'
      WHEN 'trasferta' THEN 'trasferta'
      WHEN 'infortunio' THEN 'infortunio'
      WHEN 'maternita' THEN 'maternita'
      WHEN 'paternita' THEN 'paternita'
      WHEN 'lutto' THEN 'lutto'
      ELSE NULL
    END;

    IF v_giornata_stato IS NOT NULL THEN
      v_remaining_permission_hours := CASE
        WHEN v_req.tipo IN ('ferie', 'permesso', 'rol') THEN v_hours
        ELSE 0
      END;
      v_note := 'Richiesta ' || v_req.tipo || ' approvata'
        || CASE WHEN v_req.ore_richieste IS NULL THEN '' ELSE ' · ' || v_req.ore_richieste::text || 'h' END
        || ' · ' || v_req.id::text;

      FOR v_date IN
        SELECT unnest(v_work_dates)
      LOOP
        if v_ledger then
          select coalesce((dati->'eccezioni'->>v_date::text)::numeric,
            (dati->'minutiSettimana'->>extract(dow from v_date)::integer)::numeric)/60 into v_daily_hours
            from public.hr_contratti_configurati where company_id=v_req.company_id
            and(profilo_id=v_req.profilo_id or profilo_id is null)and valido_dal<=v_date
            order by(profilo_id is not null)desc,valido_dal desc,revisione desc limit 1;
        end if;
        if v_req.tipo in ('ferie','permesso','rol') and v_remaining_permission_hours <= 0 then exit; end if;
        v_requested_today := CASE
          WHEN v_remaining_permission_hours > 0 THEN least(v_daily_hours, v_remaining_permission_hours)
          ELSE v_daily_hours
        END;

        IF v_remaining_permission_hours > 0 THEN
          v_remaining_permission_hours := greatest(0, v_remaining_permission_hours - v_requested_today);
        END IF;

        SELECT *
        INTO v_existing
        FROM public.hr_giornate
        WHERE company_id = v_req.company_id
          AND profilo_id = v_req.profilo_id
          AND data = v_date
        FOR UPDATE;

        IF FOUND THEN
          UPDATE public.hr_giornate
          SET stato = v_giornata_stato,
              note = CASE
                WHEN coalesce(note, '') LIKE '%' || v_req.id::text || '%' THEN note
                ELSE concat_ws(E'\n', nullif(note, ''), v_note)
              END,
              bloccata = not (v_req.tipo in ('ferie','permesso','rol') and v_requested_today<v_daily_hours),
              anomalia = CASE
                WHEN greatest(0,coalesce(ore_lavorate,0)-coalesce(ore_straordinario,0))+v_requested_today>v_daily_hours
                THEN true
                ELSE anomalia
              END,
              anomalia_motivo = CASE
                WHEN greatest(0,coalesce(ore_lavorate,0)-coalesce(ore_straordinario,0))+v_requested_today>v_daily_hours
                THEN 'Timbrature presenti su giornata con richiesta HR approvata'
                ELSE anomalia_motivo
              END,
              source = coalesce(source, 'hr_richiesta'),
              updated_at = now()
          WHERE id = v_existing.id;
        ELSE
          INSERT INTO public.hr_giornate (
            company_id,
            profilo_id,
            data,
            stato,
            ore_previste,
            ore_lavorate,
            ore_pausa,
            note,
            bloccata,
            source,
            updated_at
          ) VALUES (
            v_req.company_id,
            v_req.profilo_id,
            v_date,
            v_giornata_stato,
            v_daily_hours,
            0, -- Approved leave never proves that any remaining hours were worked.
            0,
            v_note,
            not (v_req.tipo in ('ferie','permesso','rol') and v_requested_today<v_daily_hours),
            'hr_richiesta',
            now()
          );
        END IF;
      END LOOP;
    END IF;
  END IF;

  IF v_was_approved AND NOT v_will_be_approved THEN
    if not v_ledger then
    UPDATE public.hr_profili
    SET ferie_residue = coalesce(ferie_residue, 0) + v_delta_ferie,
        permessi_residui_ore = coalesce(permessi_residui_ore, 0) + v_delta_permessi,
        rol_residuo_ore = coalesce(rol_residuo_ore, 0) + v_delta_rol,
        updated_at = now()
    WHERE id = v_profilo.id
      AND company_id = v_req.company_id;
    end if;

    DELETE FROM public.hr_giornate
    WHERE company_id = v_req.company_id
      AND profilo_id = v_req.profilo_id
      AND source = 'hr_richiesta'
      AND coalesce(note, '') LIKE '%' || v_req.id::text || '%'
      AND coalesce(ore_lavorate, 0) = 0
      AND prima_entrata IS NULL
      AND ultima_uscita IS NULL;
  END IF;

  if v_was_approved and not v_will_be_approved then
    update public.hr_giornate set stato=case when coalesce(ore_lavorate,0)>0 then 'presente' else 'assente' end,
      bloccata=case when source='hr_richiesta' then false else bloccata end,updated_at=clock_timestamp()
      where company_id=v_req.company_id and profilo_id=v_req.profilo_id
      and data=any(coalesce(v_req.consumo_calendario,v_work_dates)) and stato=v_req.tipo;
  end if;

  UPDATE public.hr_richieste
  SET stato = p_stato,
      consumo_registro = case when v_will_be_approved and not v_was_approved then v_ledger else consumo_registro end,
      consumo_minuti = case when v_will_be_approved and not v_was_approved and v_ledger then v_snapshot else consumo_minuti end,
      consumo_ferie = case when v_will_be_approved and not v_was_approved then v_delta_ferie else consumo_ferie end,
      consumo_permessi = case when v_will_be_approved and not v_was_approved then v_delta_permessi else consumo_permessi end,
      consumo_rol = case when v_will_be_approved and not v_was_approved then v_delta_rol else consumo_rol end,
      consumo_calendario = case when v_will_be_approved and not v_was_approved then v_work_dates else consumo_calendario end,
      note_risposta = p_note_risposta,
      approvata_il = CASE
        WHEN v_will_be_approved THEN coalesce(approvata_il, now())
        ELSE NULL
      END,
      approvata_da = CASE
        WHEN v_will_be_approved THEN coalesce(approvata_da, v_actor)
        ELSE NULL
      END,
      updated_at = now()
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  if v_ledger then
    -- Annullare la richiesta annulla anche la sua eventuale consuntivazione,
    -- aggiungendo una revisione (mai cancellando lo storico).
    if v_was_approved and not v_will_be_approved then
      for v_link in select * from (select distinct on(entita_id) * from public.hr_personale_registro
        where company_id=v_req.company_id and profilo_id=v_req.profilo_id and tipo='movimento' order by entita_id,revisione desc) x
        where dati->>'origine'='hr_richieste:'||v_req.id::text and dati->>'stato'<>'annullata' loop
        perform public.hr_scrivi_registro_personale(v_req.company_id,v_req.profilo_id,jsonb_build_object(
          'tipo','movimento','entita',v_link.entita_id,'attesa',v_link.revisione,'richiesta',gen_random_uuid(),
          'dati',v_link.dati||'{"stato":"annullata"}'::jsonb));
      end loop;
    end if;
    v_projected:=public.hr_leggi_registro_personale(v_req.company_id,v_req.profilo_id);
    if exists(select 1 from jsonb_array_elements(v_projected)x where x->>'tipo'='avviso' and x->'dati'->>'causale'=v_causale
      and x->'dati'->>'al'>=v_open::text) then raise exception 'Verifica le richieste precedenti prima di aggiornare il saldo';end if;
    select coalesce((dati->>'consentiSaldoNegativo')::boolean,false) into v_negative from
      (select distinct on(entita_id) * from public.hr_personale_registro where company_id=v_req.company_id
       and(profilo_id=v_req.profilo_id or profilo_id is null)and tipo='regole' order by entita_id,revisione desc)x
      order by (profilo_id is not null)desc,created_at desc limit 1;
    with latest as(select distinct on(x->>'entita_id')x->'dati' d from jsonb_array_elements(v_projected)x
      where x->>'tipo'='movimento' order by x->>'entita_id',(x->>'revisione')::integer desc)
    select sum(case when d->>'tipo'='assenza' then -(g->>'minuti')::numeric else (g->>'minuti')::numeric end)
      into v_available from latest cross join lateral jsonb_array_elements(d->'giorni')g
      where d->>'causale'=v_causale and d->>'stato'<>'annullata' and g->>'data'>=v_open::text
      and(d->>'tipo'='assenza' or (g->>'data')::date<=(current_timestamp at time zone 'Europe/Rome')::date);
    if v_will_be_approved and coalesce(v_available,0)<0 and not coalesce(v_negative,false) then raise exception 'Saldo in ore insufficiente';end if;
  end if;
  v_after := to_jsonb(v_req);

  PERFORM public.log_activity(
    v_req.company_id,
    'modification',
    'hr.request.status_changed',
    v_actor,
    'hr_richieste',
    v_req.id::text,
    v_profilo.nome || ' ' || v_profilo.cognome,
    'Richiesta HR ' || v_req.tipo || ' impostata a ' || p_stato,
    jsonb_build_object(
      'stato', jsonb_build_object('before', v_before->>'stato', 'after', p_stato),
      'ferie_delta', CASE WHEN v_will_be_approved AND NOT v_was_approved THEN -v_delta_ferie WHEN v_was_approved AND NOT v_will_be_approved THEN v_delta_ferie ELSE 0 END,
      'permessi_delta', CASE WHEN v_will_be_approved AND NOT v_was_approved THEN -v_delta_permessi WHEN v_was_approved AND NOT v_will_be_approved THEN v_delta_permessi ELSE 0 END,
      'rol_delta', CASE WHEN v_will_be_approved AND NOT v_was_approved THEN -v_delta_rol WHEN v_was_approved AND NOT v_will_be_approved THEN v_delta_rol ELSE 0 END
    ),
    v_before,
    v_after,
    CASE WHEN p_stato = 'approvata' THEN 'high' ELSE 'normal' END,
    jsonb_build_object(
      'profilo_id', v_req.profilo_id,
      'tipo', v_req.tipo,
      'data_inizio', v_req.data_inizio,
      'data_fine', v_req.data_fine,
      'ore_richieste', v_req.ore_richieste
    ),
    'rpc:hr_update_richiesta_stato',
    NULL
  );

  RETURN jsonb_build_object(
    'id', v_req.id,
    'stato', v_req.stato,
    'company_id', v_req.company_id,
    'profilo_id', v_req.profilo_id,
    'updated_at', v_req.updated_at
  );
END;
$function$;

revoke all on function public.hr_update_richiesta_stato(uuid,text,text) from public,anon;
grant execute on function public.hr_update_richiesta_stato(uuid,text,text) to authenticated;

-- A read-only preview uses the same calendar and balance source as approval.
create or replace function public.hr_contesto_assenza_presenze(p_company uuid,p_profilo uuid,p_data date)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.hr_profili%rowtype; c jsonb; expected numeric; g jsonb; requests jsonb;
begin
 if auth.uid() is null or public.puo_vedere_persone(p_company) is distinct from true then raise exception 'Accesso non consentito' using errcode='42501';end if;
 select * into p from public.hr_profili where id=p_profilo and company_id=p_company;
 if not found or p_data is null then raise exception 'Persona o data non valida';end if;
 select dati into c from public.hr_contratti_configurati where company_id=p_company and (profilo_id=p_profilo or profilo_id is null) and valido_dal<=p_data
 order by (profilo_id is not null)desc,valido_dal desc,revisione desc limit 1;
 expected:=case when c is not null then coalesce((c->'eccezioni'->>p_data::text)::numeric,(c->'minutiSettimana'->>extract(dow from p_data)::integer)::numeric)/60
 when (array['Dom','Lun','Mar','Mer','Gio','Ven','Sab'])[extract(dow from p_data)::integer+1]=any(p.giorni_lavorativi) then p.ore_giornaliere else 0 end;
 if not(coalesce(c->'eccezioni','{}') ? p_data::text) and exists(select 1 from public.hr_festivita h where h.company_id=p_company and(h.data=p_data or(h.ricorrente and to_char(h.data,'MM-DD')=to_char(p_data,'MM-DD')))) then expected:=0;end if;
 select to_jsonb(d) into g from public.hr_giornate d where company_id=p_company and profilo_id=p_profilo and data=p_data;
 select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]') into requests from public.hr_richieste r
 where company_id=p_company and profilo_id=p_profilo and stato in('in_attesa','approvata') and data_inizio<=p_data and data_fine>=p_data
 and tipo in('ferie','permesso','rol','malattia','infortunio','maternita','paternita','lutto');
 return jsonb_build_object('orePreviste',expected,'giornata',g,'richieste',requests,'registro',public.hr_leggi_registro_personale(p_company,p_profilo),
 'ferieGiorni',p.ferie_residue,'permessiOre',p.permessi_residui_ore,'oreGiornaliere',p.ore_giornaliere,
 'chiuso',exists(select 1 from public.hr_chiusure_mensili where company_id=p_company and mese=date_trunc('month',p_data)::date and stato='chiuso'));
end $$;
revoke all on function public.hr_contesto_assenza_presenze(uuid,uuid,date) from public,anon;
grant execute on function public.hr_contesto_assenza_presenze(uuid,uuid,date) to authenticated;

-- One atomic operation: replace/refund the old approval, approve the new one,
-- save actual work and audit it. Any error rolls all of it back.
create or replace function public.hr_salva_assenza_presenze(
 p_company uuid,p_profilo uuid,p_data date,p_operazione uuid,p_tipo text,p_ore_assenza numeric,p_ore_lavorate numeric,
 p_motivo text,p_versione_giornata timestamptz,p_richiesta uuid default null,p_versione_richiesta timestamptz default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare ctx jsonb; old public.hr_richieste%rowtype; day public.hr_giornate%rowtype; expected numeric; rid uuid;
begin
 if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true then raise exception 'Registrazione non autorizzata' using errcode='42501';end if;
 if p_operazione is null or p_data is null or p_data<date '1900-01-01' or p_data>(now() at time zone 'Europe/Rome')::date
 or p_tipo is null or p_tipo not in('ferie','permesso','annulla') or p_ore_assenza is null or p_ore_lavorate is null
 or p_ore_assenza<0 or p_ore_lavorate<0 or p_ore_lavorate>24 or round(p_ore_lavorate,2)<>p_ore_lavorate
 or p_ore_assenza*60<>trunc(p_ore_assenza*60) or p_ore_assenza>24
 or (p_tipo<>'annulla' and p_ore_assenza=0) or (p_tipo='annulla' and (p_richiesta is null or p_ore_assenza<>0))
 or p_motivo is null or length(btrim(p_motivo)) not between 5 and 500 then raise exception 'Controlla data, ore e motivo';end if;
 perform pg_advisory_xact_lock(hashtextextended('hr-registro:'||p_company::text,0));
 perform pg_advisory_xact_lock(hashtextextended('hr-month:'||p_company::text||':'||to_char(p_data,'YYYY-MM'),0));
 -- A retried successful creation cannot consume the balance twice.
 select id into rid from public.hr_richieste where motivo=btrim(p_motivo) and exists(select 1 from public.hr_giornate where company_id=p_company and profilo_id=p_profilo and data=p_data and ore_lavorate=p_ore_lavorate) and id=p_operazione and company_id=p_company and profilo_id=p_profilo and data_inizio=p_data and data_fine=p_data and tipo=p_tipo and ore_richieste=p_ore_assenza and stato='approvata';
 if found then return rid;end if;
 if exists(select 1 from public.hr_chiusure_mensili where company_id=p_company and mese=date_trunc('month',p_data)::date and stato='chiuso') then raise exception 'Mese HR chiuso: serve una riapertura autorizzata';end if;
 if not exists(select 1 from public.hr_profili where id=p_profilo and company_id=p_company and (attivo or data_cessazione is not null) and (data_assunzione is null or data_assunzione<=p_data) and(data_cessazione is null or data_cessazione>=p_data)) then raise exception 'Data fuori dal periodo di impiego';end if;
 select * into day from public.hr_giornate where company_id=p_company and profilo_id=p_profilo and data=p_data for update;
 if day.updated_at is distinct from p_versione_giornata then raise exception 'La giornata è cambiata: ricarica i dati';end if;
 ctx:=public.hr_contesto_assenza_presenze(p_company,p_profilo,p_data);
 expected:=(ctx->>'orePreviste')::numeric;
 if expected is null or expected<=0 then raise exception 'Nessuna ora prevista: verifica calendario e contratto';end if;
 if p_ore_lavorate-coalesce(day.ore_straordinario,0)+p_ore_assenza>expected or p_ore_lavorate<coalesce(day.ore_straordinario,0) then raise exception 'Ore ordinarie e assenza superano le ore previste';end if;
 if p_richiesta is not null then
   select * into old from public.hr_richieste where id=p_richiesta and company_id=p_company and profilo_id=p_profilo for update;
   if not found or old.stato<>'approvata' or old.updated_at is distinct from p_versione_richiesta or old.data_inizio<>p_data or old.data_fine<>p_data or old.tipo not in('ferie','permesso') then raise exception 'Richiesta cambiata o su più giorni: verifica in Richieste HR';end if;
   perform public.hr_update_richiesta_stato(old.id,'revocata',btrim(p_motivo));
 end if;
 if exists(select 1 from public.hr_richieste where company_id=p_company and profilo_id=p_profilo and stato in('in_attesa','approvata') and data_inizio<=p_data and data_fine>=p_data and tipo in('ferie','permesso','rol','malattia','infortunio','maternita','paternita','lutto','smart_working','trasferta')) then raise exception 'Esiste già una richiesta sulla giornata: verifica in Richieste HR';end if;
 if p_tipo<>'annulla' then
   insert into public.hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,ore_richieste,motivo,stato)
   values(p_operazione,p_company,p_profilo,p_tipo,p_data,p_data,p_ore_assenza,btrim(p_motivo),'in_attesa');
   perform public.hr_update_richiesta_stato(p_operazione,'approvata',btrim(p_motivo));
 end if;
 insert into public.hr_giornate(company_id,profilo_id,data,stato,ore_previste,ore_lavorate,ore_straordinario,prima_entrata,ultima_uscita,bloccata,source,anomalia,updated_at,note)
 values(p_company,p_profilo,p_data,case when p_tipo='annulla' then case when p_ore_lavorate>0 then 'presente' else 'assente' end else p_tipo end,
 expected,p_ore_lavorate,coalesce(day.ore_straordinario,0),day.prima_entrata,day.ultima_uscita,true,'manual',false,clock_timestamp(),day.note)
 on conflict(profilo_id,data) do update set stato=excluded.stato,ore_previste=excluded.ore_previste,ore_lavorate=excluded.ore_lavorate,
 ore_straordinario=excluded.ore_straordinario,bloccata=true,source='manual',anomalia=false,anomalia_motivo=null,updated_at=excluded.updated_at;
 perform public.log_activity(p_company,'modification','hr.day.leave_recorded',auth.uid(),'hr_giornate',coalesce(day.id,p_operazione)::text,
 'Presenze','Ferie o permesso registrato dalle presenze',null,to_jsonb(day),jsonb_build_object('ore_lavorate',p_ore_lavorate,'ore_assenza',p_ore_assenza,'tipo',p_tipo),'high',
 jsonb_build_object('motivo',btrim(p_motivo),'richiesta',p_operazione,'sostituita',p_richiesta),'rpc:hr_salva_assenza_presenze',null);
 return p_operazione;
end $$;
revoke all on function public.hr_salva_assenza_presenze(uuid,uuid,date,uuid,text,numeric,numeric,text,timestamptz,uuid,timestamptz) from public,anon;
grant execute on function public.hr_salva_assenza_presenze(uuid,uuid,date,uuid,text,numeric,numeric,text,timestamptz,uuid,timestamptz) to authenticated;
