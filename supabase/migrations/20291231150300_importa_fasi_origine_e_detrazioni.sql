-- «Importa fasi»: detrazioni col segno, riga di origine, limite detto subito (22/12/2026, A01 A02 A03).
--
-- * Le righe negative riducono la fase, come nella commessa creata dal computo (20290418230000).
--   Un capitolo in cui le detrazioni superano i lavori si rifiuta col motivo: prima lo sconto
--   spariva in silenzio (+500.000 e -100.000 facevano 500.000).
-- * Ogni riga ricorda documento e riga di origine: lo stesso computo importato con le fasi
--   rinominate non aggiunge niente. Per le righe importate prima di oggi, e per chi non manda la
--   chiave, si confronta il contenuto (origine, codice, descrizione, unità, quantità).
-- * Oltre contratto e varianti: rifiuto (la regola è in 20291231150200), qui già dentro la
--   funzione invece che alla chiusura della transazione.
-- * Chi non vede gli importi importa le quantità e lo viene a sapere: «importi_omessi».
--
-- Le chiavi stanno in una tabella a parte, chiusa al browser: order_work_phase_voci ha i
-- permessi per colonna e la sua vista, e questo dato non serve a nessuna schermata.
-- Nessun dato esistente viene toccato. Per tornare indietro: in fondo al file.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table if not exists public.order_fasi_import_righe (
  order_id uuid not null references public.orders(id) on delete cascade,
  documento text not null,
  riga text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  -- Tolta la voce (o la sua fase), la riga si può importare di nuovo.
  voce_id uuid not null references public.order_work_phase_voci(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (order_id, documento, riga)
);
create index if not exists order_fasi_import_righe_voce_idx on public.order_fasi_import_righe (voce_id);
create index if not exists order_fasi_import_righe_company_idx on public.order_fasi_import_righe (company_id);
alter table public.order_fasi_import_righe enable row level security;
revoke all on public.order_fasi_import_righe from public, anon, authenticated;
grant all on public.order_fasi_import_righe to service_role;
comment on table public.order_fasi_import_righe is
  'Da quale documento e da quale riga viene ogni voce importata nelle fasi: lo stesso computo non entra due volte. Solo dalle funzioni private.fasi_import_*.';

-- Il contenuto di una riga, senza l'importo: chi non lo vede deve riconoscerla lo stesso.
create or replace function private.fasi_import_impronta(p_descrizione text, p_unita text, p_quantita numeric)
returns text language sql immutable set search_path = '' as $f$
  select md5(lower(regexp_replace(btrim(left(btrim(coalesce(p_descrizione, '')), 2000)), '\s+', ' ', 'g'))
    || '|' || lower(left(btrim(coalesce(p_unita, '')), 20)) || '|' || trim_scale(greatest(0, abs(coalesce(p_quantita, 0))))::text)
$f$;

-- Le righe che la commessa ha già. «k»: documento e riga. «i»: la riga del documento da cui è
-- nata la commessa stessa. «c»: il contenuto, numerato, per le righe importate senza chiave.
create or replace function private.fasi_import_presenti(p_order uuid)
returns jsonb language sql stable security definer set search_path = '' as $f$
  with voci as (
    select v.id, v.origine, v.origine_id, v.origine_codice, v.subphase_id, v.created_at, v.position,
           private.fasi_import_impronta(v.descrizione, v.unita, v.quantita) as impronta,
           exists (select 1 from public.order_fasi_import_righe r where r.voce_id = v.id) as con_chiave
      from public.order_work_phase_voci v
     where v.order_id = p_order and v.origine in ('computo', 'preventivo')
  ), chiavi as (
    select 'k' || jsonb_build_array(r.documento, r.riga)::text as chiave
      from public.order_fasi_import_righe r where r.order_id = p_order
    union
    select 'i' || origine_id::text from voci where origine_id is distinct from subphase_id and origine_id is not null
    union
    select 'c' || jsonb_build_array(origine, coalesce(origine_codice, ''), impronta,
             row_number() over (partition by origine, origine_codice, impronta order by created_at, position, id))::text
      from voci where not con_chiave and origine_id = subphase_id
  )
  select coalesce(jsonb_object_agg(chiave, true), '{}'::jsonb) from chiavi
$f$;

create or replace function private.fasi_import_segna(p_order uuid, p_documento text, p_riga text, p_voce uuid)
returns void language sql security definer set search_path = '' as $f$
  insert into public.order_fasi_import_righe (order_id, documento, riga, company_id, voce_id)
  select v.order_id, p_documento, p_riga, v.company_id, v.id
    from public.order_work_phase_voci v where v.id = p_voce and v.order_id = p_order
$f$;

revoke all on function private.fasi_import_impronta(text, text, numeric) from public, anon;
revoke all on function private.fasi_import_presenti(uuid) from public, anon;
revoke all on function private.fasi_import_segna(uuid, text, text, uuid) from public, anon;
grant execute on function private.fasi_import_impronta(text, text, numeric) to authenticated, service_role;
grant execute on function private.fasi_import_presenti(uuid) to authenticated, service_role;
grant execute on function private.fasi_import_segna(uuid, text, text, uuid) to authenticated, service_role;

-- Dal 02/12 commessa_importa_fasi è un ingresso: il corpo sta in due funzioni private col numero
-- dell'oid nel nome, diverso in ogni database. Si ritrovano dall'ingresso e si aggiornano insieme.
do $installa$
declare
  v_ingresso regprocedure := 'public.commessa_importa_fasi(uuid, jsonb, text, text)'::regprocedure;
  v_numero text := substring((select prosrc from pg_proc where oid = v_ingresso) from 'commercial_guard_rpc_([0-9]+)');
  v_nomi text[];
  v_nome text;
  v_definer boolean;
  v_corpo constant text := $corpo$
declare
  v_azienda uuid := public.get_order_company_id(p_order_id);
  v_importi boolean;
  v_fase jsonb; v_voce jsonb; v_nuove jsonb;
  v_fase_id uuid; v_sotto_id uuid; v_voce_id uuid;
  v_base integer; v_pos integer;
  v_aggiunte integer := 0; v_saltate integer := 0; v_voci integer := 0; v_gia integer := 0;
  v_totale_voci integer := 0;
  v_somma numeric; v_importo numeric; v_quantita numeric;
  v_codice text := nullif(left(btrim(coalesce(p_codice, '')), 120), '');
  v_presenti jsonb; v_viste jsonb := '{}'::jsonb;
  v_documento text; v_riga text; v_impronta text; v_contenuto text; v_n integer; v_nel_documento integer;
  v_nome_presente boolean;
  v_omessi boolean := false;
begin
  if auth.uid() is null or v_azienda is null or public.utente_bloccato()
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_azienda) then
    raise exception 'Non hai il permesso di aggiungere fasi a questa commessa. Chiedi al titolare dell''azienda di darti l''accesso.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.orders o where o.id = p_order_id and o.deleted_at is null
                  and public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id)) then
    raise exception 'Questa commessa non è tra quelle che puoi vedere.' using errcode = '42501';
  end if;
  if p_origine not in ('computo', 'preventivo') then
    raise exception 'Origine non valida.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_fasi) is distinct from 'array' or jsonb_array_length(p_fasi) = 0 then
    raise exception 'Nessuna fase da importare.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_fasi) > 60 then
    raise exception 'Troppe fasi in una volta: al massimo 60.' using errcode = '22023';
  end if;
  select coalesce(sum(jsonb_array_length(coalesce(f->'voci', '[]'::jsonb))), 0) into v_totale_voci from jsonb_array_elements(p_fasi) f;
  if v_totale_voci > 3000 then
    raise exception 'Troppe righe in una volta: al massimo 3000.' using errcode = '22023';
  end if;
  v_importi := public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', v_azienda);

  perform 1 from public.orders where id = p_order_id for update;
  select coalesce(max(position) + 1, 0) into v_base from public.order_work_phases where order_id = p_order_id;
  v_presenti := private.fasi_import_presenti(p_order_id);

  for v_fase in select value from jsonb_array_elements(p_fasi) loop
    continue when btrim(coalesce(v_fase->>'nome', '')) = '';
    v_nome_presente := exists (select 1 from public.order_work_phases f where f.order_id = p_order_id
                and lower(regexp_replace(btrim(f.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(v_fase->>'nome'), '\s+', ' ', 'g')));

    -- Prima si scelgono le righe nuove, poi si crea la fase: una fase già tutta importata non nasce.
    v_nuove := '[]'::jsonb;
    v_somma := 0;
    for v_voce in select value from jsonb_array_elements(coalesce(v_fase->'voci', '[]'::jsonb)) loop
      continue when btrim(coalesce(v_voce->>'descrizione', '')) = '';
      v_quantita := coalesce(nullif(v_voce->>'quantita', '')::numeric, 0);
      v_importo := round(coalesce(nullif(v_voce->>'importo', '')::numeric, 0), 2);
      v_impronta := private.fasi_import_impronta(v_voce->>'descrizione', v_voce->>'unita', v_quantita);
      v_documento := left(coalesce(nullif(btrim(v_voce->>'documento'), ''), nullif(btrim(v_fase->>'documento'), ''),
                                   'codice:' || p_origine || ':' || coalesce(v_codice, '')), 300);
      -- La seconda riga uguale dello stesso documento è un'altra riga: si numerano anche quelle
      -- delle fasi che si saltano, se no la riga di un capitolo passa per quella di un altro.
      v_n := coalesce((v_viste->>v_impronta)::integer, 0) + 1;
      v_nel_documento := coalesce((v_viste->>(v_documento || '|' || v_impronta))::integer, 0) + 1;
      v_viste := v_viste || jsonb_build_object(v_impronta, v_n, v_documento || '|' || v_impronta, v_nel_documento);
      continue when v_nome_presente;
      v_riga := nullif(btrim(v_voce->>'riga'), '');
      v_riga := case when v_riga is null then 'contenuto:' || v_impronta || '#' || v_nel_documento
                     when length(v_riga) > 200 then md5(v_riga) else v_riga end;
      v_contenuto := 'c' || jsonb_build_array(p_origine, coalesce(v_codice, ''), v_impronta, v_n)::text;
      if v_presenti ? ('k' || jsonb_build_array(v_documento, v_riga)::text)
         or v_presenti ? ('i' || v_riga) or v_presenti ? v_contenuto then
        v_gia := v_gia + 1;
        continue;
      end if;
      v_presenti := v_presenti || jsonb_build_object('k' || jsonb_build_array(v_documento, v_riga)::text, true);
      v_somma := v_somma + v_importo;
      v_nuove := v_nuove || jsonb_build_array(v_voce || jsonb_build_object('_documento', v_documento, '_riga', v_riga, '_importo', v_importo, '_quantita', abs(v_quantita)));
    end loop;
    if v_nome_presente or jsonb_array_length(v_nuove) = 0 and jsonb_array_length(coalesce(v_fase->'voci', '[]'::jsonb)) > 0 then
      v_saltate := v_saltate + 1;
      continue;
    end if;
    if v_somma < 0 then
      raise exception 'Nel capitolo «%» le detrazioni superano i lavori. Sposta lo sconto nel capitolo a cui si riferisce, o toglilo dalla selezione. Non è stato importato niente.',
        left(btrim(v_fase->>'nome'), 160) using errcode = '22023';
    end if;

    insert into public.order_work_phases (company_id, order_id, name, position, importo_venduto)
    values (v_azienda, p_order_id, left(btrim(v_fase->>'nome'), 160), v_base + v_aggiunte,
            case when v_importi and v_somma > 0 then v_somma end)
    returning id into v_fase_id;
    v_aggiunte := v_aggiunte + 1;
    v_pos := 0;
    for v_voce in select value from jsonb_array_elements(v_nuove) loop
      v_importo := (v_voce->>'_importo')::numeric;
      v_omessi := v_omessi or (not v_importi and v_importo <> 0);
      v_sotto_id := null;
      -- Una detrazione riduce la fase, non è un lavoro da fare: niente sottofase.
      if v_importo >= 0 then
        insert into public.order_work_subphases (phase_id, name, position, peso)
        values (v_fase_id, left(btrim(v_voce->>'descrizione'), 160), v_pos, 1)
        returning id into v_sotto_id;
      end if;
      insert into public.order_work_phase_voci (company_id, order_id, phase_id, subphase_id, position, descrizione, unita, quantita, importo, origine, origine_id, origine_codice)
      values (v_azienda, p_order_id, v_fase_id, v_sotto_id, v_pos, left(btrim(v_voce->>'descrizione'), 2000),
              nullif(left(btrim(coalesce(v_voce->>'unita', '')), 20), ''), (v_voce->>'_quantita')::numeric,
              case when v_importi then v_importo end,
              p_origine, coalesce(v_sotto_id, gen_random_uuid()), v_codice)
      returning id into v_voce_id;
      perform private.fasi_import_segna(p_order_id, v_voce->>'_documento', v_voce->>'_riga', v_voce_id);
      v_pos := v_pos + 1;
      v_voci := v_voci + 1;
    end loop;
  end loop;
  -- Il limite si dice qui, col messaggio, e si ricontrolla alla chiusura della transazione.
  perform private.venduto_fasi_verifica(p_order_id);
  return jsonb_build_object('aggiunte', v_aggiunte, 'saltate', v_saltate, 'voci', v_voci, 'con_importi', v_importi,
    'righe_presenti', v_gia, 'importi_omessi', v_omessi);
end
$corpo$;
begin
  if v_numero is null then
    v_nomi := array['public.commessa_importa_fasi'];
  else
    v_nomi := array['private.commercial_raw_rpc_' || v_numero, 'private.commercial_rls_rpc_' || v_numero];
  end if;
  foreach v_nome in array v_nomi loop
    -- Esistono già tutte: se una manca il database non è quello atteso, e ci si ferma qui.
    select prosecdef into strict v_definer from pg_proc where oid = (v_nome || '(uuid, jsonb, text, text)')::regprocedure;
    execute format('create or replace function %s(p_order_id uuid, p_fasi jsonb, p_origine text default ''computo'', p_codice text default null)
      returns jsonb language plpgsql %s set search_path = '''' as %L',
      v_nome, case when v_definer then 'security definer' else 'security invoker' end, v_corpo);
  end loop;
end
$installa$;

-- CREATE OR REPLACE conserva i permessi; si riscrivono per l'ingresso, che è quello esposto.
revoke all on function public.commessa_importa_fasi(uuid, jsonb, text, text) from public, anon;
grant execute on function public.commessa_importa_fasi(uuid, jsonb, text, text) to authenticated;

notify pgrst, 'reload schema';

-- ── Per tornare indietro ────────────────────────────────────────────────────────────────────
-- Rimettere nelle due funzioni private (o nell'ingresso) il corpo di 20290317130002. La tabella
-- order_fasi_import_righe si può lasciare: serve solo a riconoscere le righe già importate.
