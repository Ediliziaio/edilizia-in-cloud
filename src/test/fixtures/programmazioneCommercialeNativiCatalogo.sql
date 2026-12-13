-- Snapshot DDL reale di main, acquisito readonly. Nessun dato aziendale.
-- Funzioni native e dispatcher: usati per verificare i forward04/06.

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1425894(p_company_id uuid, p_giorno date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.programmazione_giornate;
begin
  if not public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id) then
    raise exception using errcode = '42501', message = 'Non hai il permesso di vedere la programmazione.';
  end if;

  select * into v_g from public.programmazione_giornate g where g.company_id = p_company_id and g.giorno = p_giorno;

  return jsonb_build_object(
    'esiste', v_g.id is not null,
    'stato', coalesce(v_g.stato, 'bozza'),
    'versione', coalesce(v_g.versione, 0),
    'pubblicata_at', v_g.pubblicata_at,
    'modificata_dopo', coalesce(v_g.modificata_dopo, false),
    'completa', coalesce(v_g.completa, true),
    'interventi', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'tipo', i.tipo, 'orderId', i.order_id, 'faseId', coalesce(i.fase_assistenza_id, i.fase_manutenzione_id, i.fase_id), 'fonteId', i.fonte_id,
               'titolo', i.titolo, 'codice', i.codice, 'indirizzo', i.indirizzo,
               'punto', case when i.lat is not null and i.lng is not null then jsonb_build_object('lat', i.lat, 'lng', i.lng) end,
               'inizio', to_char(i.inizio, 'HH24:MI'), 'fine', to_char(i.fine, 'HH24:MI'), 'momento', i.momento,
               'servono', i.servono, 'capoId', i.capo_hr_profilo_id, 'note', i.note,
               'persone', coalesce((select jsonb_agg(p.hr_profilo_id order by p.posizione, p.hr_profilo_id)
                                      from public.programmazione_persone p where p.intervento_id = i.id), '[]'::jsonb),
               'mezzi', coalesce((select jsonb_agg(m.mezzo_id order by m.mezzo_id)
                                    from public.programmazione_mezzi m where m.intervento_id = i.id), '[]'::jsonb),
               'esterni', coalesce((select jsonb_agg(x.external_team_id order by x.external_team_id)
                                      from public.programmazione_esterni x where x.intervento_id = i.id), '[]'::jsonb),
               'richiede', to_jsonb(i.richiede)
             ) order by i.posizione)
        from public.programmazione_interventi i
       where i.giornata_id = v_g.id), '[]'::jsonb),
    -- Chi ha letto il programma nell'app («Ok, visto»).
    'visti', coalesce((
      select jsonb_object_agg(a.hr_profilo_id, a.visto_at)
        from public.programmazione_avvisi a
       where a.giornata_id = v_g.id and a.visto_at is not null), '{}'::jsonb),
    -- Persona ↔ account: serve ad abbinare chi ha un sopralluogo o un'assistenza.
    -- Solo gli id, niente dati del Personale.
    'utenti', coalesce((
      select jsonb_object_agg(h.id, h.user_id)
        from public.hr_profili h
       where h.company_id = p_company_id and h.user_id is not null and coalesce(h.attivo, true)), '{}'::jsonb)
  );
end;
$function$;

REVOKE ALL ON FUNCTION private.commercial_raw_rpc_1425894(p_company_id uuid, p_giorno date) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1425895(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.programmazione_giornate;
  v_x jsonb;
  v_ord bigint;
  v_id uuid;
  v_order uuid;
  v_fasi_precedenti jsonb;
  v_ora constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_company_id) then
    raise exception using errcode = '42501', message = 'Non hai il permesso di modificare la programmazione.';
  end if;
  if p_interventi is null or jsonb_typeof(p_interventi) <> 'array' or jsonb_array_length(p_interventi) > 300 then
    raise exception using errcode = '22023', message = 'Giornata non valida.';
  end if;

  insert into public.programmazione_giornate (company_id, giorno, updated_by)
  values (p_company_id, p_giorno, auth.uid())
  on conflict (company_id, giorno) do nothing;

  select * into v_g from public.programmazione_giornate g
   where g.company_id = p_company_id and g.giorno = p_giorno
   for update;

  if p_versione is not null and v_g.versione <> p_versione then
    raise exception using errcode = 'PT409',
      message = 'Qualcun altro ha cambiato questa giornata: ricarica per vedere le sue modifiche.';
  end if;

  select coalesce(jsonb_object_agg(i.id::text, coalesce(i.fase_assistenza_id, i.fase_manutenzione_id)::text) filter (where i.fase_assistenza_id is not null or i.fase_manutenzione_id is not null), '{}'::jsonb)
    into v_fasi_precedenti from public.programmazione_interventi i where i.giornata_id = v_g.id;
  delete from public.programmazione_interventi i where i.giornata_id = v_g.id;

  for v_x, v_ord in select e.value, e.ordinality from jsonb_array_elements(p_interventi) with ordinality e loop
    v_id := case when v_x->>'id' ~ v_uuid then (v_x->>'id')::uuid else gen_random_uuid() end;
    -- Lo stesso id due volte nella stessa giornata: il secondo ne prende uno nuovo.
    if exists (select 1 from public.programmazione_interventi i where i.id = v_id) then
      v_id := gen_random_uuid();
    end if;
    select o.id into v_order from public.orders o
     where v_x->>'orderId' ~ v_uuid and o.id = (v_x->>'orderId')::uuid and o.company_id = p_company_id;

    insert into public.programmazione_interventi
      (id, company_id, giornata_id, posizione, tipo, order_id, fase_id, fase_assistenza_id, fase_manutenzione_id, fonte_id, titolo, codice, indirizzo,
       lat, lng, inizio, fine, momento, servono, capo_hr_profilo_id, note, richiede)
    values (
      v_id, p_company_id, v_g.id, v_ord::integer,
      case when v_x->>'tipo' in ('commessa', 'sopralluogo', 'manutenzione', 'commissione', 'altro') then v_x->>'tipo' else 'altro' end,
      v_order,
      (select f.id from public.order_work_phases f
        where v_order is not null and v_x->>'faseId' ~ v_uuid and f.id = (v_x->>'faseId')::uuid and f.order_id = v_order),
      (select f.id from public.assistenza_lavorazioni f
        join public.tickets t on t.id=f.ticket_id and t.company_id=f.company_id
        where v_x->>'tipo' = 'manutenzione' and v_x->>'faseId' ~ v_uuid and v_x->>'fonteId' ~ v_uuid
          and f.id=(v_x->>'faseId')::uuid and t.id=(v_x->>'fonteId')::uuid and t.company_id=p_company_id),
      (select f.id from public.manutenzione_lavorazioni f
        join public.tickets t on t.impianto_id=f.impianto_id and t.company_id=f.company_id
        where v_x->>'tipo' = 'manutenzione' and v_x->>'faseId' ~ v_uuid and v_x->>'fonteId' ~ v_uuid
          and f.id=(v_x->>'faseId')::uuid and t.id=(v_x->>'fonteId')::uuid and t.company_id=p_company_id),
      case when v_x->>'fonteId' ~ v_uuid then (v_x->>'fonteId')::uuid end,
      left(coalesce(nullif(btrim(v_x->>'titolo'), ''), 'Intervento'), 300),
      left(nullif(btrim(v_x->>'codice'), ''), 80),
      left(nullif(btrim(v_x->>'indirizzo'), ''), 300),
      case when jsonb_typeof(v_x->'punto'->'lat') = 'number' then (v_x->'punto'->>'lat')::double precision end,
      case when jsonb_typeof(v_x->'punto'->'lng') = 'number' then (v_x->'punto'->>'lng')::double precision end,
      case when v_x->>'inizio' ~ v_ora then (v_x->>'inizio')::time end,
      case when v_x->>'fine' ~ v_ora then (v_x->>'fine')::time end,
      case when v_x->>'inizio' ~ v_ora then null when v_x->>'momento' in ('prima', 'dopo') then v_x->>'momento' end,
      case when v_x->>'servono' ~ '^[0-9]{1,2}$' and (v_x->>'servono')::integer between 1 and 99 then (v_x->>'servono')::smallint end,
      (select h.id from public.hr_profili h
        where v_x->>'capoId' ~ v_uuid and h.id = (v_x->>'capoId')::uuid and h.company_id = p_company_id),
      left(nullif(btrim(v_x->>'note'), ''), 1000),
      coalesce((select array_agg(distinct r.valore)
                  from jsonb_array_elements_text(case when jsonb_typeof(v_x->'richiede') = 'array' then v_x->'richiede' else '[]'::jsonb end) r(valore)
                 where r.valore ~ '^[a-z_]{2,30}$'), '{}')
    );

    -- Un riferimento non valido non deve sparire silenziosamente al salvataggio.
    if v_x->>'tipo' = 'manutenzione' and nullif(v_x->>'faseId','') is not null
       and not exists (select 1 from public.programmazione_interventi i where i.id=v_id and (i.fase_assistenza_id is not null or i.fase_manutenzione_id is not null or i.fase_id is not null)) then
      raise exception using errcode = '22023', message = 'La lavorazione non appartiene a questo intervento o non è più disponibile.';
    end if;
    if public.has_permission_for_company(auth.uid(), 'can_view_tickets', p_company_id) is not true
       and (v_fasi_precedenti->>v_id::text is not null or exists (select 1 from public.programmazione_interventi i where i.id=v_id and (i.fase_assistenza_id is not null or i.fase_manutenzione_id is not null)))
       and v_fasi_precedenti->>v_id::text is distinct from (select coalesce(i.fase_assistenza_id, i.fase_manutenzione_id)::text from public.programmazione_interventi i where i.id=v_id) then
      raise exception using errcode = '42501', message = 'Non hai il permesso di scegliere la lavorazione dell’assistenza.';
    end if;

    insert into public.programmazione_persone (intervento_id, hr_profilo_id, company_id, posizione)
    select v_id, h.id, p_company_id, min(p.ordinality)::smallint
      from jsonb_array_elements_text(case when jsonb_typeof(v_x->'persone') = 'array' then v_x->'persone' else '[]'::jsonb end)
           with ordinality p(valore, ordinality)
      join public.hr_profili h on p.valore ~ v_uuid and h.id = p.valore::uuid and h.company_id = p_company_id
     group by h.id;

    insert into public.programmazione_mezzi (intervento_id, mezzo_id, company_id)
    select distinct v_id, m.id, p_company_id
      from jsonb_array_elements_text(case when jsonb_typeof(v_x->'mezzi') = 'array' then v_x->'mezzi' else '[]'::jsonb end) x(valore)
      join public.mezzi m on x.valore ~ v_uuid and m.id = x.valore::uuid and m.company_id = p_company_id and m.deleted_at is null;

    insert into public.programmazione_esterni (intervento_id, external_team_id, company_id)
    select distinct v_id, t.id, p_company_id
      from jsonb_array_elements_text(case when jsonb_typeof(v_x->'esterni') = 'array' then v_x->'esterni' else '[]'::jsonb end) x(valore)
      join public.external_teams t on x.valore ~ v_uuid and t.id = x.valore::uuid and t.company_id = p_company_id;
  end loop;

  update public.programmazione_giornate g
     set versione = g.versione + 1,
         updated_at = now(),
         updated_by = auth.uid(),
         modificata_dopo = (g.stato = 'pubblicata'),
         completa = coalesce(p_completa, true)
   where g.id = v_g.id;

  return v_g.versione + 1;
end;
$function$;

REVOKE ALL ON FUNCTION private.commercial_raw_rpc_1425895(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1425899(p_company_id uuid, p_giorno date, p_versione integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.programmazione_giornate;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_quando text;
  v_accessi integer := 0;
  v_avvisati integer := 0;
  v_tolti integer := 0;
  v_senza_app integer := 0;
  v_programma jsonb;
begin
  if not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_company_id) then
    raise exception using errcode = '42501', message = 'Non hai il permesso di pubblicare la programmazione.';
  end if;

  select * into v_g from public.programmazione_giornate g
   where g.company_id = p_company_id and g.giorno = p_giorno
   for update;
  if v_g.id is null then
    raise exception using errcode = 'P0002', message = 'Prima salva la giornata.';
  end if;
  if p_versione is not null and v_g.versione <> p_versione then
    raise exception using errcode = 'PT409',
      message = 'Qualcun altro ha cambiato questa giornata: ricarica per vedere le sue modifiche.';
  end if;

  v_quando := case when p_giorno = v_oggi then 'Oggi'
                   when p_giorno = v_oggi + 1 then 'Domani'
                   else 'Il ' || to_char(p_giorno, 'DD/MM') end;

  with voluti as (
    select distinct on (i.order_id, h.user_id)
           i.order_id, h.user_id, (i.capo_hr_profilo_id = h.id) as capo
      from public.programmazione_interventi i
      join public.programmazione_persone p on p.intervento_id = i.id
      join public.hr_profili h on h.id = p.hr_profilo_id and h.user_id is not null
     where i.giornata_id = v_g.id and i.order_id is not null
     order by i.order_id, h.user_id, (i.capo_hr_profilo_id = h.id) desc
  ), scritti as (
    insert into public.order_campo_assignments
      (company_id, order_id, user_id, role_type, assigned_by, data_inizio, data_fine_prevista, is_capocantiere, note, da_programmazione)
    select p_company_id, v.order_id, v.user_id, 'employee', auth.uid(), p_giorno, p_giorno, v.capo,
           'Dalla programmazione del ' || to_char(p_giorno, 'DD/MM'), true
      from voluti v
    on conflict (order_id, user_id) do update
       set data_fine_prevista = greatest(coalesce(order_campo_assignments.data_fine_prevista, excluded.data_fine_prevista), excluded.data_fine_prevista),
           data_inizio = least(coalesce(order_campo_assignments.data_inizio, excluded.data_inizio), excluded.data_inizio)
     where order_campo_assignments.da_programmazione
    returning 1
  )
  select count(*) into v_accessi from scritti;

  select coalesce(jsonb_agg(jsonb_build_object('hr_profilo_id', q.hr_profilo_id, 'user_id', q.user_id, 'firma', q.firma,
                                               'titolo', q.titolo, 'righe', q.righe, 'n', q.n)), '[]'::jsonb)
    into v_programma
    from (
      select h.id as hr_profilo_id, h.user_id,
             string_agg(concat_ws('|', i.id, to_char(i.inizio, 'HH24:MI'), to_char(i.fine, 'HH24:MI'), i.momento, i.titolo, i.indirizzo, i.capo_hr_profilo_id = h.id),
                        '§' order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione) as firma,
             (array_agg(i.titolo order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione))[1] as titolo,
             string_agg(concat_ws(' · ', coalesce(to_char(i.inizio, 'HH24:MI'), case i.momento when 'prima' then 'Prima del cantiere' when 'dopo' then 'Dopo il cantiere' else 'In giornata' end), i.titolo, i.indirizzo),
                        E'\n' order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione) as righe,
             count(*)::integer as n
        from public.programmazione_interventi i
        join public.programmazione_persone p on p.intervento_id = i.id
        join public.hr_profili h on h.id = p.hr_profilo_id
       where i.giornata_id = v_g.id
       group by h.id, h.user_id
    ) q;

  select count(*) into v_senza_app from jsonb_to_recordset(v_programma) as x(user_id uuid) where x.user_id is null;

  insert into public.notifications (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
  select p_company_id, x.user_id, 'programmazione',
         left(case when a.firma is null then v_quando || ' sei a ' || x.titolo
                   else 'Cambio di programma: ' || lower(v_quando) || ' sei a ' || x.titolo end
              || case when x.n > 1 then ' (+' || (x.n - 1) || ')' else '' end, 200),
         left(x.righe, 600), 'programmazione', v_g.id, '/campo?programma=' || p_giorno
    from jsonb_to_recordset(v_programma) as x(hr_profilo_id uuid, user_id uuid, firma text, titolo text, righe text, n integer)
    left join public.programmazione_avvisi a on a.giornata_id = v_g.id and a.hr_profilo_id = x.hr_profilo_id
   where x.user_id is not null and a.firma is distinct from x.firma;
  get diagnostics v_avvisati = row_count;

  insert into public.notifications (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
  select p_company_id, h.user_id, 'programmazione',
         'Cambio di programma: ' || lower(v_quando) || ' non sei più in programma',
         'Chiedi all''ufficio dove andare.', 'programmazione', v_g.id, '/campo?programma=' || p_giorno
    from public.programmazione_avvisi a
    join public.hr_profili h on h.id = a.hr_profilo_id and h.user_id is not null
   where a.giornata_id = v_g.id and not exists (select 1 from jsonb_to_recordset(v_programma) as x(hr_profilo_id uuid, user_id uuid, firma text, titolo text, righe text, n integer) where x.hr_profilo_id = a.hr_profilo_id);
  get diagnostics v_tolti = row_count;

  delete from public.programmazione_avvisi a
   where a.giornata_id = v_g.id and not exists (select 1 from jsonb_to_recordset(v_programma) as x(hr_profilo_id uuid, user_id uuid, firma text, titolo text, righe text, n integer) where x.hr_profilo_id = a.hr_profilo_id);
  insert into public.programmazione_avvisi (giornata_id, hr_profilo_id, company_id, firma)
  select v_g.id, x.hr_profilo_id, p_company_id, x.firma from jsonb_to_recordset(v_programma) as x(hr_profilo_id uuid, user_id uuid, firma text, titolo text, righe text, n integer)
  on conflict (giornata_id, hr_profilo_id) do update set firma = excluded.firma, avvisato_at = now(), visto_at = null
   where programmazione_avvisi.firma is distinct from excluded.firma;

  update public.programmazione_giornate g
     set stato = 'pubblicata', pubblicata_at = now(), pubblicata_da = auth.uid(), modificata_dopo = false
   where g.id = v_g.id;

  return jsonb_build_object('accessi', v_accessi, 'avvisati', v_avvisati, 'tolti', v_tolti, 'senza_app', v_senza_app,
                            'persone', jsonb_array_length(v_programma));
end;
$function$;

REVOKE ALL ON FUNCTION private.commercial_raw_rpc_1425899(p_company_id uuid, p_giorno date, p_versione integer) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1425899(p_company_id uuid, p_giorno date, p_versione integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_g public.programmazione_giornate;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_quando text;
  v_accessi integer := 0;
  v_avvisati integer := 0;
  v_tolti integer := 0;
  v_senza_app integer := 0;
  v_programma jsonb;
begin
  if not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_company_id) then
    raise exception using errcode = '42501', message = 'Non hai il permesso di pubblicare la programmazione.';
  end if;

  select * into v_g from public.programmazione_giornate g
   where g.company_id = p_company_id and g.giorno = p_giorno
   for update;
  if v_g.id is null then
    raise exception using errcode = 'P0002', message = 'Prima salva la giornata.';
  end if;
  if p_versione is not null and v_g.versione <> p_versione then
    raise exception using errcode = 'PT409',
      message = 'Qualcun altro ha cambiato questa giornata: ricarica per vedere le sue modifiche.';
  end if;

  v_quando := case when p_giorno = v_oggi then 'Oggi'
                   when p_giorno = v_oggi + 1 then 'Domani'
                   else 'Il ' || to_char(p_giorno, 'DD/MM') end;

  with voluti as (
    select distinct on (i.order_id, h.user_id)
           i.order_id, h.user_id, (i.capo_hr_profilo_id = h.id) as capo
      from public.programmazione_interventi i
      join public.programmazione_persone p on p.intervento_id = i.id
      join public.hr_profili h on h.id = p.hr_profilo_id and h.user_id is not null
     where i.giornata_id = v_g.id and i.order_id is not null
     order by i.order_id, h.user_id, (i.capo_hr_profilo_id = h.id) desc
  ), scritti as (
    insert into public.order_campo_assignments
      (company_id, order_id, user_id, role_type, assigned_by, data_inizio, data_fine_prevista, is_capocantiere, note, da_programmazione)
    select p_company_id, v.order_id, v.user_id, 'employee', auth.uid(), p_giorno, p_giorno, v.capo,
           'Dalla programmazione del ' || to_char(p_giorno, 'DD/MM'), true
      from voluti v
    on conflict (order_id, user_id) do update
       set data_fine_prevista = greatest(coalesce(order_campo_assignments.data_fine_prevista, excluded.data_fine_prevista), excluded.data_fine_prevista),
           data_inizio = least(coalesce(order_campo_assignments.data_inizio, excluded.data_inizio), excluded.data_inizio)
     where order_campo_assignments.da_programmazione
    returning 1
  )
  select count(*) into v_accessi from scritti;

  select coalesce(jsonb_agg(jsonb_build_object('hr_profilo_id', q.hr_profilo_id, 'user_id', q.user_id, 'firma', q.firma,
                                               'titolo', q.titolo, 'righe', q.righe, 'n', q.n)), '[]'::jsonb)
    into v_programma
    from (
      select h.id as hr_profilo_id, h.user_id,
             string_agg(concat_ws('|', i.id, to_char(i.inizio, 'HH24:MI'), to_char(i.fine, 'HH24:MI'), i.momento, i.titolo, i.indirizzo, i.capo_hr_profilo_id = h.id),
                        '§' order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione) as firma,
             (array_agg(i.titolo order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione))[1] as titolo,
             string_agg(concat_ws(' · ', coalesce(to_char(i.inizio, 'HH24:MI'), case i.momento when 'prima' then 'Prima del cantiere' when 'dopo' then 'Dopo il cantiere' else 'In giornata' end), i.titolo, i.indirizzo),
                        E'\n' order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione) as righe,
             count(*)::integer as n
        from public.programmazione_interventi i
        join public.programmazione_persone p on p.intervento_id = i.id
        join public.hr_profili h on h.id = p.hr_profilo_id
       where i.giornata_id = v_g.id
       group by h.id, h.user_id
    ) q;

  select count(*) into v_senza_app from jsonb_to_recordset(v_programma) as x(user_id uuid) where x.user_id is null;

  insert into public.notifications (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
  select p_company_id, x.user_id, 'programmazione',
         left(case when a.firma is null then v_quando || ' sei a ' || x.titolo
                   else 'Cambio di programma: ' || lower(v_quando) || ' sei a ' || x.titolo end
              || case when x.n > 1 then ' (+' || (x.n - 1) || ')' else '' end, 200),
         left(x.righe, 600), 'programmazione', v_g.id, '/campo?programma=' || p_giorno
    from jsonb_to_recordset(v_programma) as x(hr_profilo_id uuid, user_id uuid, firma text, titolo text, righe text, n integer)
    left join public.programmazione_avvisi a on a.giornata_id = v_g.id and a.hr_profilo_id = x.hr_profilo_id
   where x.user_id is not null and a.firma is distinct from x.firma;
  get diagnostics v_avvisati = row_count;

  insert into public.notifications (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
  select p_company_id, h.user_id, 'programmazione',
         'Cambio di programma: ' || lower(v_quando) || ' non sei più in programma',
         'Chiedi all''ufficio dove andare.', 'programmazione', v_g.id, '/campo?programma=' || p_giorno
    from public.programmazione_avvisi a
    join public.hr_profili h on h.id = a.hr_profilo_id and h.user_id is not null
   where a.giornata_id = v_g.id and not exists (select 1 from jsonb_to_recordset(v_programma) as x(hr_profilo_id uuid, user_id uuid, firma text, titolo text, righe text, n integer) where x.hr_profilo_id = a.hr_profilo_id);
  get diagnostics v_tolti = row_count;

  delete from public.programmazione_avvisi a
   where a.giornata_id = v_g.id and not exists (select 1 from jsonb_to_recordset(v_programma) as x(hr_profilo_id uuid, user_id uuid, firma text, titolo text, righe text, n integer) where x.hr_profilo_id = a.hr_profilo_id);
  insert into public.programmazione_avvisi (giornata_id, hr_profilo_id, company_id, firma)
  select v_g.id, x.hr_profilo_id, p_company_id, x.firma from jsonb_to_recordset(v_programma) as x(hr_profilo_id uuid, user_id uuid, firma text, titolo text, righe text, n integer)
  on conflict (giornata_id, hr_profilo_id) do update set firma = excluded.firma, avvisato_at = now(), visto_at = null
   where programmazione_avvisi.firma is distinct from excluded.firma;

  update public.programmazione_giornate g
     set stato = 'pubblicata', pubblicata_at = now(), pubblicata_da = auth.uid(), modificata_dopo = false
   where g.id = v_g.id;

  return jsonb_build_object('accessi', v_accessi, 'avvisati', v_avvisati, 'tolti', v_tolti, 'senza_app', v_senza_app,
                            'persone', jsonb_array_length(v_programma));
end;
$function$;

REVOKE ALL ON FUNCTION private.commercial_rls_rpc_1425899(p_company_id uuid, p_giorno date, p_versione integer) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_1425899(p_company_id uuid, p_giorno date, p_versione integer) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_1425894(p_company_id uuid, p_giorno date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_1425894($1,$2); END $function$;

REVOKE ALL ON FUNCTION public.commercial_guard_rpc_1425894(p_company_id uuid, p_giorno date) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.commercial_guard_rpc_1425894(p_company_id uuid, p_giorno date) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_1425895(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_1425895($1,$2,$3,$4,$5); END $function$;

REVOKE ALL ON FUNCTION public.commercial_guard_rpc_1425895(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.commercial_guard_rpc_1425895(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1425894(p_company_id uuid, p_giorno date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_g public.programmazione_giornate;
begin
  if not public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id) then
    raise exception using errcode = '42501', message = 'Non hai il permesso di vedere la programmazione.';
  end if;

  select * into v_g from public.programmazione_giornate g where g.company_id = p_company_id and g.giorno = p_giorno;

  return jsonb_build_object(
    'esiste', v_g.id is not null,
    'stato', coalesce(v_g.stato, 'bozza'),
    'versione', coalesce(v_g.versione, 0),
    'pubblicata_at', v_g.pubblicata_at,
    'modificata_dopo', coalesce(v_g.modificata_dopo, false),
    'completa', coalesce(v_g.completa, true),
    'interventi', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'tipo', i.tipo, 'orderId', i.order_id, 'faseId', coalesce(i.fase_assistenza_id, i.fase_manutenzione_id, i.fase_id), 'fonteId', i.fonte_id,
               'titolo', i.titolo, 'codice', i.codice, 'indirizzo', i.indirizzo,
               'punto', case when i.lat is not null and i.lng is not null then jsonb_build_object('lat', i.lat, 'lng', i.lng) end,
               'inizio', to_char(i.inizio, 'HH24:MI'), 'fine', to_char(i.fine, 'HH24:MI'), 'momento', i.momento,
               'servono', i.servono, 'capoId', i.capo_hr_profilo_id, 'note', i.note,
               'persone', coalesce((select jsonb_agg(p.hr_profilo_id order by p.posizione, p.hr_profilo_id)
                                      from public.programmazione_persone p where p.intervento_id = i.id), '[]'::jsonb),
               'mezzi', coalesce((select jsonb_agg(m.mezzo_id order by m.mezzo_id)
                                    from public.programmazione_mezzi m where m.intervento_id = i.id), '[]'::jsonb),
               'esterni', coalesce((select jsonb_agg(x.external_team_id order by x.external_team_id)
                                      from public.programmazione_esterni x where x.intervento_id = i.id), '[]'::jsonb),
               'richiede', to_jsonb(i.richiede)
             ) order by i.posizione)
        from public.programmazione_interventi i
       where i.giornata_id = v_g.id), '[]'::jsonb),
    -- Chi ha letto il programma nell'app («Ok, visto»).
    'visti', coalesce((
      select jsonb_object_agg(a.hr_profilo_id, a.visto_at)
        from public.programmazione_avvisi a
       where a.giornata_id = v_g.id and a.visto_at is not null), '{}'::jsonb),
    -- Persona ↔ account: serve ad abbinare chi ha un sopralluogo o un'assistenza.
    -- Solo gli id, niente dati del Personale.
    'utenti', coalesce((
      select jsonb_object_agg(h.id, h.user_id)
        from public.hr_profili h
       where h.company_id = p_company_id and h.user_id is not null and coalesce(h.attivo, true)), '{}'::jsonb)
  );
end;
$function$;

REVOKE ALL ON FUNCTION private.commercial_rls_rpc_1425894(p_company_id uuid, p_giorno date) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_1425894(p_company_id uuid, p_giorno date) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1425895(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_g public.programmazione_giornate;
  v_x jsonb;
  v_ord bigint;
  v_id uuid;
  v_order uuid;
  v_fasi_precedenti jsonb;
  v_ora constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_company_id) then
    raise exception using errcode = '42501', message = 'Non hai il permesso di modificare la programmazione.';
  end if;
  if p_interventi is null or jsonb_typeof(p_interventi) <> 'array' or jsonb_array_length(p_interventi) > 300 then
    raise exception using errcode = '22023', message = 'Giornata non valida.';
  end if;

  insert into public.programmazione_giornate (company_id, giorno, updated_by)
  values (p_company_id, p_giorno, auth.uid())
  on conflict (company_id, giorno) do nothing;

  select * into v_g from public.programmazione_giornate g
   where g.company_id = p_company_id and g.giorno = p_giorno
   for update;

  if p_versione is not null and v_g.versione <> p_versione then
    raise exception using errcode = 'PT409',
      message = 'Qualcun altro ha cambiato questa giornata: ricarica per vedere le sue modifiche.';
  end if;

  select coalesce(jsonb_object_agg(i.id::text, coalesce(i.fase_assistenza_id, i.fase_manutenzione_id)::text) filter (where i.fase_assistenza_id is not null or i.fase_manutenzione_id is not null), '{}'::jsonb)
    into v_fasi_precedenti from public.programmazione_interventi i where i.giornata_id = v_g.id;
  delete from public.programmazione_interventi i where i.giornata_id = v_g.id;

  for v_x, v_ord in select e.value, e.ordinality from jsonb_array_elements(p_interventi) with ordinality e loop
    v_id := case when v_x->>'id' ~ v_uuid then (v_x->>'id')::uuid else gen_random_uuid() end;
    -- Lo stesso id due volte nella stessa giornata: il secondo ne prende uno nuovo.
    if exists (select 1 from public.programmazione_interventi i where i.id = v_id) then
      v_id := gen_random_uuid();
    end if;
    select o.id into v_order from public.orders o
     where v_x->>'orderId' ~ v_uuid and o.id = (v_x->>'orderId')::uuid and o.company_id = p_company_id;

    insert into public.programmazione_interventi
      (id, company_id, giornata_id, posizione, tipo, order_id, fase_id, fase_assistenza_id, fase_manutenzione_id, fonte_id, titolo, codice, indirizzo,
       lat, lng, inizio, fine, momento, servono, capo_hr_profilo_id, note, richiede)
    values (
      v_id, p_company_id, v_g.id, v_ord::integer,
      case when v_x->>'tipo' in ('commessa', 'sopralluogo', 'manutenzione', 'commissione', 'altro') then v_x->>'tipo' else 'altro' end,
      v_order,
      (select f.id from public.order_work_phases f
        where v_order is not null and v_x->>'faseId' ~ v_uuid and f.id = (v_x->>'faseId')::uuid and f.order_id = v_order),
      (select f.id from public.assistenza_lavorazioni f
        join public.tickets t on t.id=f.ticket_id and t.company_id=f.company_id
        where v_x->>'tipo' = 'manutenzione' and v_x->>'faseId' ~ v_uuid and v_x->>'fonteId' ~ v_uuid
          and f.id=(v_x->>'faseId')::uuid and t.id=(v_x->>'fonteId')::uuid and t.company_id=p_company_id),
      (select f.id from public.manutenzione_lavorazioni f
        join public.tickets t on t.impianto_id=f.impianto_id and t.company_id=f.company_id
        where v_x->>'tipo' = 'manutenzione' and v_x->>'faseId' ~ v_uuid and v_x->>'fonteId' ~ v_uuid
          and f.id=(v_x->>'faseId')::uuid and t.id=(v_x->>'fonteId')::uuid and t.company_id=p_company_id),
      case when v_x->>'fonteId' ~ v_uuid then (v_x->>'fonteId')::uuid end,
      left(coalesce(nullif(btrim(v_x->>'titolo'), ''), 'Intervento'), 300),
      left(nullif(btrim(v_x->>'codice'), ''), 80),
      left(nullif(btrim(v_x->>'indirizzo'), ''), 300),
      case when jsonb_typeof(v_x->'punto'->'lat') = 'number' then (v_x->'punto'->>'lat')::double precision end,
      case when jsonb_typeof(v_x->'punto'->'lng') = 'number' then (v_x->'punto'->>'lng')::double precision end,
      case when v_x->>'inizio' ~ v_ora then (v_x->>'inizio')::time end,
      case when v_x->>'fine' ~ v_ora then (v_x->>'fine')::time end,
      case when v_x->>'inizio' ~ v_ora then null when v_x->>'momento' in ('prima', 'dopo') then v_x->>'momento' end,
      case when v_x->>'servono' ~ '^[0-9]{1,2}$' and (v_x->>'servono')::integer between 1 and 99 then (v_x->>'servono')::smallint end,
      (select h.id from public.hr_profili h
        where v_x->>'capoId' ~ v_uuid and h.id = (v_x->>'capoId')::uuid and h.company_id = p_company_id),
      left(nullif(btrim(v_x->>'note'), ''), 1000),
      coalesce((select array_agg(distinct r.valore)
                  from jsonb_array_elements_text(case when jsonb_typeof(v_x->'richiede') = 'array' then v_x->'richiede' else '[]'::jsonb end) r(valore)
                 where r.valore ~ '^[a-z_]{2,30}$'), '{}')
    );

    -- Un riferimento non valido non deve sparire silenziosamente al salvataggio.
    if v_x->>'tipo' = 'manutenzione' and nullif(v_x->>'faseId','') is not null
       and not exists (select 1 from public.programmazione_interventi i where i.id=v_id and (i.fase_assistenza_id is not null or i.fase_manutenzione_id is not null or i.fase_id is not null)) then
      raise exception using errcode = '22023', message = 'La lavorazione non appartiene a questo intervento o non è più disponibile.';
    end if;
    if public.has_permission_for_company(auth.uid(), 'can_view_tickets', p_company_id) is not true
       and (v_fasi_precedenti->>v_id::text is not null or exists (select 1 from public.programmazione_interventi i where i.id=v_id and (i.fase_assistenza_id is not null or i.fase_manutenzione_id is not null)))
       and v_fasi_precedenti->>v_id::text is distinct from (select coalesce(i.fase_assistenza_id, i.fase_manutenzione_id)::text from public.programmazione_interventi i where i.id=v_id) then
      raise exception using errcode = '42501', message = 'Non hai il permesso di scegliere la lavorazione dell’assistenza.';
    end if;

    insert into public.programmazione_persone (intervento_id, hr_profilo_id, company_id, posizione)
    select v_id, h.id, p_company_id, min(p.ordinality)::smallint
      from jsonb_array_elements_text(case when jsonb_typeof(v_x->'persone') = 'array' then v_x->'persone' else '[]'::jsonb end)
           with ordinality p(valore, ordinality)
      join public.hr_profili h on p.valore ~ v_uuid and h.id = p.valore::uuid and h.company_id = p_company_id
     group by h.id;

    insert into public.programmazione_mezzi (intervento_id, mezzo_id, company_id)
    select distinct v_id, m.id, p_company_id
      from jsonb_array_elements_text(case when jsonb_typeof(v_x->'mezzi') = 'array' then v_x->'mezzi' else '[]'::jsonb end) x(valore)
      join public.mezzi m on x.valore ~ v_uuid and m.id = x.valore::uuid and m.company_id = p_company_id and m.deleted_at is null;

    insert into public.programmazione_esterni (intervento_id, external_team_id, company_id)
    select distinct v_id, t.id, p_company_id
      from jsonb_array_elements_text(case when jsonb_typeof(v_x->'esterni') = 'array' then v_x->'esterni' else '[]'::jsonb end) x(valore)
      join public.external_teams t on x.valore ~ v_uuid and t.id = x.valore::uuid and t.company_id = p_company_id;
  end loop;

  update public.programmazione_giornate g
     set versione = g.versione + 1,
         updated_at = now(),
         updated_by = auth.uid(),
         modificata_dopo = (g.stato = 'pubblicata'),
         completa = coalesce(p_completa, true)
   where g.id = v_g.id;

  return v_g.versione + 1;
end;
$function$;

REVOKE ALL ON FUNCTION private.commercial_rls_rpc_1425895(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_1425895(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.programmazione_leggi(p_company_id uuid, p_giorno date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_1425894($1,$2); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_1425894($1,$2); ELSE RETURN public.commercial_guard_rpc_1425894($1,$2); END IF;END $function$;

REVOKE ALL ON FUNCTION public.programmazione_leggi(p_company_id uuid, p_giorno date) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.programmazione_leggi(p_company_id uuid, p_giorno date) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.programmazione_salva(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_1425895($1,$2,$3,$4,$5); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_1425895($1,$2,$3,$4,$5); ELSE RETURN public.commercial_guard_rpc_1425895($1,$2,$3,$4,$5); END IF;END $function$;

REVOKE ALL ON FUNCTION public.programmazione_salva(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.programmazione_salva(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_1425899(p_company_id uuid, p_giorno date, p_versione integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_1425899($1,$2,$3); END $function$;

REVOKE ALL ON FUNCTION public.commercial_guard_rpc_1425899(p_company_id uuid, p_giorno date, p_versione integer) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.commercial_guard_rpc_1425899(p_company_id uuid, p_giorno date, p_versione integer) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.programmazione_pubblica(p_company_id uuid, p_giorno date, p_versione integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_1425899($1,$2,$3); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_1425899($1,$2,$3); ELSE RETURN public.commercial_guard_rpc_1425899($1,$2,$3); END IF;END $function$;

REVOKE ALL ON FUNCTION public.programmazione_pubblica(p_company_id uuid, p_giorno date, p_versione integer) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.programmazione_pubblica(p_company_id uuid, p_giorno date, p_versione integer) TO authenticated,service_role;
