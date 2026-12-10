-- One balance source per request, frozen in integer minutes at approval.
-- Existing approvals retain their legacy refund amounts.
alter table public.hr_richieste add column if not exists consumo_registro boolean not null default false,
  add column if not exists consumo_minuti jsonb;
-- Read-time bridge: approved legacy requests reserve configured minutes once.
-- Legacy balances in days are never converted or mutated by this bridge.
create or replace function public.hr_proietta_richieste_persona(p_company uuid,p_profilo uuid,p_rows jsonb)returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare result jsonb:=p_rows;r record;active jsonb;base jsonb;days date[];day date;minutes numeric;explicit_hours numeric;total numeric;giorni jsonb;c jsonb;causale text;message text;
begin
 if auth.uid()is null or public.puo_vedere_persone(p_company)is distinct from true then raise exception 'Accesso non consentito'using errcode='42501';end if;
 if p_profilo is null then return result;end if;
 if not exists(select 1 from public.hr_profili where id=p_profilo and company_id=p_company)then raise exception 'Persona non accessibile';end if;
 for r in select * from public.hr_richieste where company_id=p_company and profilo_id=p_profilo and tipo in('ferie','permesso')order by id loop
  causale:=case when r.tipo='ferie'then 'ferie'else 'permesso_retribuito'end;
  select x into active from(select distinct on(x->>'entita_id')x from jsonb_array_elements(p_rows)x where x->>'tipo'='movimento' order by x->>'entita_id',(x->>'revisione')::integer desc)v where x->'dati'->>'origine'='hr_richieste:'||r.id::text and x->'dati'->>'stato'<>'annullata'limit 1;
  base:=jsonb_build_object('id',r.id,'entita_id',r.id,'company_id',p_company,'profilo_id',p_profilo,'revisione',0,'richiesta_id',r.id,'created_at',coalesce(r.updated_at,r.created_at),'created_by',null);
  message:=null;
  if active is not null then
   if r.stato<>'approvata'or(active->'dati'->>'origineVersione')::timestamptz is distinct from r.updated_at then message:='Richiesta HR modificata dopo la consuntivazione: verifica '||r.data_inizio;else continue;end if;
  elsif r.stato='approvata'then
   begin
    select array_agg(distinct d order by d)into days from unnest(case when cardinality(r.consumo_calendario)>0 then r.consumo_calendario when r.data_inizio=r.data_fine then array[r.data_inizio]else array[]::date[]end)d;
    if coalesce(cardinality(days),0)not between 1 and 366 then raise exception 'Calendario approvato da verificare';end if;
    explicit_hours:=case when r.consumo_registro then null when r.tipo='permesso'then coalesce(r.consumo_permessi,r.ore_richieste)else r.ore_richieste end;
    giorni:='[]';total:=0;
    foreach day in array days loop
     if day<r.data_inizio or day>r.data_fine then raise exception 'Calendario approvato fuori periodo';end if;
     if r.consumo_registro and r.consumo_minuti is not null then
      select (g->>'minuti')::numeric into minutes from jsonb_array_elements(r.consumo_minuti)g where g->>'data'=day::text;
     elsif cardinality(days)=1 and explicit_hours is not null then minutes:=explicit_hours*60;
     else
      select dati into c from public.hr_contratti_configurati where company_id=p_company and(profilo_id=p_profilo or profilo_id is null)and valido_dal<=day order by(profilo_id is not null)desc,valido_dal desc,revisione desc limit 1;
      if c is null then raise exception 'Contratto con decorrenza da configurare';end if;
      minutes:=coalesce((c->'eccezioni'->>day::text)::numeric,(c->'minutiSettimana'->>extract(dow from day)::integer)::numeric);
     end if;
     if minutes is null or minutes<>trunc(minutes)or minutes not between 1 and 1440 then raise exception 'Durata approvata da verificare';end if;
     total:=total+minutes;giorni:=giorni||jsonb_build_array(jsonb_build_object('data',day,'minuti',minutes,'orderId',null));
    end loop;
    if cardinality(days)>1 and explicit_hours is not null and total<>explicit_hours*60 then raise exception 'Durata su più giornate da ripartire';end if;
    result:=result||jsonb_build_array(base||jsonb_build_object('tipo','movimento','dati',jsonb_build_object('causale',causale,'tipo','assenza','stato','approvata','giorni',giorni,'nota','Richiesta HR approvata · '||r.data_inizio||' / '||r.data_fine,'origine','hr_richieste:'||r.id::text,'origineVersione',r.updated_at)));
   exception when others then message:=sqlerrm||' · '||r.data_inizio||' / '||r.data_fine;end;
  else continue;end if;
  if message is not null then result:=result||jsonb_build_array(base||jsonb_build_object('tipo','avviso','dati',jsonb_build_object('causale',causale,'dal',r.data_inizio,'al',r.data_fine,'nota',message,'richiesta',r.id)));end if;
 end loop;
 return result;
end $$;
revoke all on function public.hr_proietta_richieste_persona(uuid,uuid,jsonb)from public,anon;
grant execute on function public.hr_proietta_richieste_persona(uuid,uuid,jsonb)to authenticated;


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
    if v_req.tipo in ('permesso','rol') and coalesce(v_req.ore_richieste,v_days*v_profilo.ore_giornaliere)>v_days*v_profilo.ore_giornaliere then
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
    v_delta_ferie := v_days;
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
        WHEN v_req.tipo IN ('permesso', 'rol') THEN v_hours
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
        if v_req.tipo in ('permesso','rol') and v_remaining_permission_hours <= 0 then exit; end if;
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
              bloccata = not (v_ledger and v_req.tipo='permesso' and v_requested_today<v_daily_hours),
              anomalia = CASE
                WHEN coalesce(ore_lavorate, 0) > 0 OR prima_entrata IS NOT NULL OR ultima_uscita IS NOT NULL
                THEN true
                ELSE anomalia
              END,
              anomalia_motivo = CASE
                WHEN coalesce(ore_lavorate, 0) > 0 OR prima_entrata IS NOT NULL OR ultima_uscita IS NOT NULL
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
            not (v_ledger and v_req.tipo='permesso' and v_requested_today<v_daily_hours),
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
