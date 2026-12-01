-- Fasi di assistenza e manutenzione collegate al ticket della giornata.
alter table public.programmazione_interventi add column if not exists fase_assistenza_id uuid references public.assistenza_lavorazioni(id) on delete set null;
alter table public.programmazione_interventi add column if not exists fase_manutenzione_id uuid references public.manutenzione_lavorazioni(id) on delete set null;

create or replace function public.programmazione_fasi_servizio_disponibili() returns boolean language sql stable security invoker set search_path = '' as $$ select true $$;
revoke all on function public.programmazione_fasi_servizio_disponibili() from public, anon;
grant execute on function public.programmazione_fasi_servizio_disponibili() to authenticated;

create or replace function public.programmazione_leggi(p_company_id uuid, p_giorno date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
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
$$;
revoke all on function public.programmazione_leggi(uuid, date) from public, anon;
grant execute on function public.programmazione_leggi(uuid, date) to authenticated;

-- ── Salvare ─────────────────────────────────────────────────────────────────
-- Sostituisce gli interventi del giorno con quelli mandati. Gli id che non
-- appartengono all'azienda (commessa, fase, persone, mezzi) vengono scartati
-- in silenzio: il browser non decide di chi è cosa.
create or replace function public.programmazione_salva(p_company_id uuid, p_giorno date, p_interventi jsonb, p_versione integer, p_completa boolean default true)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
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
$$;
revoke all on function public.programmazione_salva(uuid, date, jsonb, integer, boolean) from public, anon;
grant execute on function public.programmazione_salva(uuid, date, jsonb, integer, boolean) to authenticated;


notify pgrst, 'reload schema';

create or replace function public.campo_mio_programma(p_giorno date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', i.id, 'giorno', g.giorno, 'tipo', i.tipo, 'orderId', i.order_id, 'titolo', i.titolo, 'codice', i.codice,
           'indirizzo', i.indirizzo, 'inizio', to_char(i.inizio, 'HH24:MI'), 'fine', to_char(i.fine, 'HH24:MI'), 'momento', i.momento,
           'capo', i.capo_hr_profilo_id = h.id, 'note', i.note,
           'visto', exists (select 1 from public.programmazione_avvisi a
                             where a.giornata_id = g.id and a.hr_profilo_id = h.id and a.visto_at is not null),
           'fase', coalesce((select f.nome from public.assistenza_lavorazioni f where f.id=i.fase_assistenza_id and f.company_id=i.company_id), (select f.nome from public.manutenzione_lavorazioni f where f.id=i.fase_manutenzione_id and f.company_id=i.company_id), (select f.name from public.order_work_phases f where f.id=i.fase_id)),
           'faseId', coalesce(i.fase_assistenza_id, i.fase_manutenzione_id, i.fase_id),
           'compagni', coalesce((select jsonb_agg(concat_ws(' ', h2.nome, h2.cognome) order by p2.posizione)
                                   from public.programmazione_persone p2
                                   join public.hr_profili h2 on h2.id = p2.hr_profilo_id
                                  where p2.intervento_id = i.id and p2.hr_profilo_id <> h.id), '[]'::jsonb),
           'mezzi', coalesce((select jsonb_agg(concat_ws(' ', m.nome, m.targa) order by m.nome)
                                from public.programmazione_mezzi pm
                                join public.mezzi m on m.id = pm.mezzo_id
                               where pm.intervento_id = i.id), '[]'::jsonb)
         ) order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end, i.inizio, i.posizione), '[]'::jsonb)
    from public.hr_profili h
    join public.programmazione_persone p on p.hr_profilo_id = h.id
    join public.programmazione_interventi i on i.id = p.intervento_id
    join public.programmazione_giornate g on g.id = i.giornata_id and g.stato = 'pubblicata'
   where h.user_id = auth.uid() and g.giorno = p_giorno and g.company_id = h.company_id
$$;
revoke all on function public.campo_mio_programma(date) from public, anon;
grant execute on function public.campo_mio_programma(date) to authenticated;
