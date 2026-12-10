-- L'avanzamento del giorno vale anche per le fasi senza lavorazioni
-- ─────────────────────────────────────────────────────────────────
-- 29/11/2026.
--
-- `rendiconto_lavorazioni_del_giorno` (20290630220000) lega `order_work_phases` a
-- `order_work_subphases` con un join interno: una fase senza sottofasi non esce dalla query. Su una
-- commessa a computo con 13 fasi e nessuna sottofase la griglia «Avanzamento del giorno» diceva
-- «Questa commessa non ha lavorazioni da misurare» — vero per il registro, falso per chi guarda la
-- pagina Lavorazioni e vede tredici fasi. Nello stesso momento il rapportino, su quelle stesse fasi,
-- lascia scrivere la percentuale (`campo_rapportino_avanzamento_approvato`: «la fase ora libera usa
-- la percentuale dichiarata»). Due documenti del giorno, due risposte diverse.
--
-- Il registro era già pronto: `avanzamento_movimenti` nasce con `livello in ('fase','sottofase')` e
-- il commento della sua migrazione dice «anche le FASI SENZA SOTTOFASI (261 oggi) registrano».
-- Mancava solo il derivato della fase e il giro di andata e ritorno con la griglia. Qui ci sono:
--
--  1. `private.avanzamento_derivato_fase` / `avanzamento_ricalcola_fase` — la percentuale della
--     fase come somma (anzi: come massima dichiarazione) dei movimenti di livello fase, con la
--     stessa regola delle sottofasi a percentuale: vince la più alta, una rettifica azzera quello
--     di prima. Si ferma dove la regola di oggi comanda: **se la fase ha sottofasi, la percentuale
--     viene solo da quelle** e il derivato di fase non tocca niente.
--  2. `private.avanzamento_apri_fase` — il saldo di apertura, come per le sottofasi: la prima
--     dichiarazione non deve cancellare la percentuale che la fase mostra oggi.
--  3. `rendiconto_lavorazioni_del_giorno` — restituisce anche le fasi senza sottofasi, con
--     `livello` che dice che riga è, e `voci_disponibili` per poter proporre a chi guarda la strada
--     migliore («dividi la fase nelle sue voci del computo» e misura a quantità).
--  4. `avanzamento_del_giorno_salva` — accetta le righe `{"fase_id": …, "percentuale": …}`.
--
-- Una fase si misura **solo a percentuale**: `order_work_phases` non ha una quantità di contratto né
-- una quantità fatta dove scrivere, e inventarne una qui vorrebbe dire due verità sullo stesso
-- numero. Chi vuole i metri quadri divide la fase nelle voci del computo: lì la quantità c'è.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

-- 1. Il derivato della fase ──────────────────────────────────────────────────────────────────────
create or replace function private.avanzamento_derivato_fase(p_fase uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare v_da timestamptz; v_pct numeric;
begin
  if p_fase is null then return null; end if;
  if not exists (select 1 from public.order_work_phases f where f.id = p_fase) then return null; end if;
  -- Con le sottofasi comanda la media pesata delle sottofasi: qui non si decide niente.
  if exists (select 1 from public.order_work_subphases s where s.phase_id = p_fase) then
    return null;
  end if;

  select max(m.created_at) into v_da
    from public.avanzamento_movimenti m
   where m.fase_id = p_fase and m.livello = 'fase' and m.modo = 'percentuale' and m.rettifica;
  select coalesce(max(m.percentuale), 0) into v_pct
    from public.avanzamento_movimenti m
   where m.fase_id = p_fase and m.livello = 'fase' and m.modo = 'percentuale'
     and (v_da is null or m.created_at >= v_da);
  return jsonb_build_object('percentuale', round(v_pct));
end;
$function$;

revoke all on function private.avanzamento_derivato_fase(uuid) from public, anon, authenticated;

create or replace function private.avanzamento_ricalcola_fase(p_fase uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_f record; v_d jsonb; v_pct integer;
begin
  if p_fase is null then return; end if;
  -- Il lock PRIMA della somma, come per le sottofasi: due documenti nello stesso istante non si
  -- perdono a vicenda.
  select f.id, f.percentuale, f.status into v_f
    from public.order_work_phases f where f.id = p_fase for update;
  if not found then return; end if;

  v_d := private.avanzamento_derivato_fase(p_fase);
  if v_d is null then return; end if;
  v_pct := greatest(0, least(100, (v_d->>'percentuale')::integer));

  if v_f.percentuale is distinct from v_pct
     or (v_pct >= 100 and v_f.status <> 'completata')
     or (v_pct > 0 and v_f.status not in ('in_corso', 'completata')) then
    update public.order_work_phases f
       set percentuale = v_pct,
           status = case when v_pct >= 100 then 'completata'
                         when v_pct > 0 then 'in_corso'
                         else f.status end,
           completata_il = case when v_pct >= 100 then coalesce(f.completata_il, now()) else null end,
           completata_da = case when v_pct >= 100 then coalesce(f.completata_da, auth.uid()) else null end,
           updated_at = now()
     where f.id = p_fase;
  end if;
end;
$function$;

revoke all on function private.avanzamento_ricalcola_fase(uuid) from public, anon, authenticated;

-- 2. Il saldo di apertura della fase ─────────────────────────────────────────────────────────────
create or replace function private.avanzamento_apri_fase(p_fase uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_f record; v_pct numeric;
begin
  select f.id, f.percentuale, f.status, f.completata_il, f.updated_at, f.created_at
    into v_f from public.order_work_phases f where f.id = p_fase;
  if not found then
    raise exception 'La fase non esiste.' using errcode = '23503';
  end if;
  if exists (select 1 from public.avanzamento_movimenti m
              where m.fase_id = p_fase and m.livello = 'fase') then
    return jsonb_build_object('gia_aperta', true);
  end if;

  v_pct := least(greatest(coalesce(v_f.percentuale, case when v_f.status = 'completata' then 100 else 0 end), 0), 100);
  if v_pct <= 0 then
    return jsonb_build_object('aperta', true, 'saldo', 0);
  end if;

  perform private.avanzamento_registra(
    null, p_fase,
    coalesce(v_f.completata_il::date, v_f.updated_at::date, v_f.created_at::date, current_date),
    'percentuale', null, v_pct, 'apertura', p_fase, null, false,
    'Saldo di apertura del registro dei movimenti');
  return jsonb_build_object('aperta', true, 'saldo', v_pct);
end;
$function$;

revoke all on function private.avanzamento_apri_fase(uuid) from public, anon, authenticated;

-- 3. Il trigger ricalcola anche la fase ──────────────────────────────────────────────────────────
create or replace function private.avanzamento_movimento_applica()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.avanzamento_ricalcola(coalesce(new.sottofase_id, old.sottofase_id));
  if tg_op = 'UPDATE' and new.sottofase_id is distinct from old.sottofase_id then
    perform private.avanzamento_ricalcola(old.sottofase_id);
  end if;
  -- Livello fase: il derivato si ferma da sé se la fase ha sottofasi.
  if coalesce(new.sottofase_id, old.sottofase_id) is null then
    perform private.avanzamento_ricalcola_fase(coalesce(new.fase_id, old.fase_id));
    if tg_op = 'UPDATE' and new.fase_id is distinct from old.fase_id then
      perform private.avanzamento_ricalcola_fase(old.fase_id);
    end if;
  end if;
  return coalesce(new, old);
end;
$function$;

revoke all on function private.avanzamento_movimento_applica() from public, anon, authenticated;

-- 4. La griglia vede anche le fasi senza sottofasi ───────────────────────────────────────────────
-- La firma cambia (arrivano `livello` e `voci_disponibili`): serve il drop.
drop function if exists public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid);

create or replace function public.rendiconto_lavorazioni_del_giorno(
  p_order uuid,
  p_origine text default 'rendiconto',
  p_documento uuid default null
)
returns table (
  fase_id uuid,
  fase text,
  sottofase_id uuid,
  lavorazione text,
  livello text,
  modo text,
  unita text,
  quantita_contratto numeric,
  quantita_fatta numeric,
  percentuale integer,
  a_movimenti boolean,
  quantita_del_giorno numeric,
  percentuale_del_giorno numeric,
  voce_computo_id uuid,
  voci_disponibili integer
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare v_uid uuid := (select auth.uid()); v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order and o.deleted_at is null;
  if v_uid is null or v_company is null then
    return;
  end if;
  -- Stesso cancello di `campo_quantita_sottofasi`: chi è sul cantiere o chi vede le commesse.
  if not (public.user_assigned_to_order(p_order)
          or exists (select 1 from public.order_employees oe
                       join public.employees e on e.id = oe.employee_id
                      where oe.order_id = p_order and e.user_id = v_uid)
          or public.has_permission_for_company(v_uid, 'can_view_orders', v_company)) then
    return;
  end if;

  return query
    with righe as (
      select f.id as fase_id, f.name as fase, s.id as sottofase_id, s.name as lavorazione,
             'sottofase'::text as livello,
             coalesce(s.modo_avanzamento,
                      case when coalesce(s.quantita_contratto, public.sottofase_quantita_totale(s.id)) > 0
                           then 'quantita' else 'percentuale' end) as modo,
             coalesce(s.unita_contratto, (select max(v.unita) from public.order_work_phase_voci v where v.subphase_id = s.id)) as unita,
             coalesce(s.quantita_contratto, public.sottofase_quantita_totale(s.id)) as quantita_contratto,
             s.quantita_fatta as quantita_fatta,
             s.percentuale as percentuale,
             coalesce(s.a_movimenti, false) as a_movimenti,
             m.quantita as quantita_del_giorno,
             m.percentuale as percentuale_del_giorno,
             (select v.id from public.order_work_phase_voci v where v.subphase_id = s.id limit 1) as voce_computo_id,
             0 as voci_disponibili,
             f.position as ord_fase, f.created_at as ord_nata, s.position as ord_sotto, s.name as ord_nome
        from public.order_work_phases f
        join public.order_work_subphases s on s.phase_id = f.id
        left join public.avanzamento_movimenti m
               on m.sottofase_id = s.id
              and m.origine = p_origine
              and p_documento is not null
              and m.documento_id = p_documento
       where f.order_id = p_order

      union all

      -- La fase senza sottofasi è lei stessa la lavorazione da misurare: a percentuale, come già fa
      -- il rapportino. `voci_disponibili` dice se c'è la strada migliore (dividerla nelle sue voci).
      select f.id, f.name, null::uuid, f.name, 'fase'::text,
             'percentuale'::text,
             null::text,
             null::numeric,
             null::numeric,
             f.percentuale,
             exists (select 1 from public.avanzamento_movimenti x
                      where x.fase_id = f.id and x.livello = 'fase'),
             null::numeric,
             m.percentuale,
             null::uuid,
             (select count(*)::integer from public.order_work_phase_voci v where v.phase_id = f.id),
             f.position, f.created_at, 0, f.name
        from public.order_work_phases f
        left join public.avanzamento_movimenti m
               on m.fase_id = f.id
              and m.livello = 'fase'
              and m.origine = p_origine
              and p_documento is not null
              and m.documento_id = p_documento
       where f.order_id = p_order
         and not exists (select 1 from public.order_work_subphases s where s.phase_id = f.id)
    )
    select r.fase_id, r.fase, r.sottofase_id, r.lavorazione, r.livello, r.modo, r.unita,
           r.quantita_contratto, r.quantita_fatta, r.percentuale, r.a_movimenti,
           r.quantita_del_giorno, r.percentuale_del_giorno, r.voce_computo_id, r.voci_disponibili
      from righe r
     order by r.ord_fase nulls last, r.ord_nata, r.ord_sotto nulls last, r.ord_nome;
end;
$function$;

revoke all on function public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid) from public, anon;
grant execute on function public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid) to authenticated;

comment on function public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid) is
  'Le lavorazioni della commessa per la griglia «Avanzamento del giorno»: le sottofasi con quantità e unità di contratto e, per le fasi che non hanno sottofasi, la fase stessa a percentuale. Nessun importo: la usa anche chi non ha il permesso Costi.';

-- 5. Il salvataggio accetta le righe di fase ─────────────────────────────────────────────────────
create or replace function public.avanzamento_del_giorno_salva(
  p_order uuid,
  p_data date,
  p_origine text,
  p_documento uuid,
  p_righe jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_company uuid;
  v_r jsonb;
  v_s record;
  v_f record;
  v_base numeric;
  v_modo text;
  v_q numeric;
  v_pct numeric;
  v_scritti int := 0;
  v_togli int := 0;
  v_fermi int := 0;
  v_aperte int := 0;
  v_apertura jsonb;
  v_spostate jsonb := '[]'::jsonb;
  v_motivi jsonb := '[]'::jsonb;
begin
  if p_origine not in ('rendiconto', 'rapportino', 'ufficio', 'campo') then
    raise exception 'Origine non ammessa per l''avanzamento del giorno: %', p_origine using errcode = '22023';
  end if;
  if p_documento is null then
    raise exception 'Serve il documento che dichiara l''avanzamento.' using errcode = '22023';
  end if;
  select o.company_id into v_company from public.orders o where o.id = p_order and o.deleted_at is null;
  if v_company is null then
    raise exception 'Commessa inesistente.' using errcode = '23514';
  end if;
  if v_uid is null
     or public.utente_bloccato()
     or public.utente_e_cliente_esterno()
     or public.utente_sola_lettura(v_company)
     or not public.puo_modificare_commessa(p_order) then
    raise exception 'Non puoi dichiarare l''avanzamento di questa commessa.' using errcode = '42501';
  end if;

  if p_origine = 'rendiconto' and exists (
       select 1 from public.rendiconti_giornalieri g
        where g.id = p_documento and g.stato <> 'bozza') then
    raise exception 'Il rendiconto è già confermato: l''avanzamento si corregge con una rettifica dell''ufficio.'
      using errcode = '42501';
  end if;

  for v_r in select * from jsonb_array_elements(coalesce(p_righe, '[]'::jsonb))
  loop
    v_q := nullif(v_r->>'quantita', '')::numeric;
    v_pct := nullif(v_r->>'percentuale', '')::numeric;

    if v_q is not null and v_q < 0 then
      raise exception 'Una quantità fatta non può essere negativa.' using errcode = '23514';
    end if;
    if v_pct is not null and (v_pct < 0 or v_pct > 100) then
      raise exception 'Una percentuale sta fra 0 e 100.' using errcode = '23514';
    end if;

    -- ── Riga di fase: la fase senza sottofasi, a percentuale ──────────────────────────────────
    if (v_r->>'sottofase_id') is null and (v_r->>'fase_id') is not null then
      select f.id, f.percentuale into v_f
        from public.order_work_phases f
       where f.id = (v_r->>'fase_id')::uuid and f.order_id = p_order;
      if not found then
        v_fermi := v_fermi + 1;
        v_motivi := v_motivi || jsonb_build_object('sottofase', null, 'fase', v_r->>'fase_id',
          'motivo', 'non è una fase di questa commessa');
        continue;
      end if;
      if exists (select 1 from public.order_work_subphases s where s.phase_id = v_f.id) then
        v_fermi := v_fermi + 1;
        v_motivi := v_motivi || jsonb_build_object('sottofase', null, 'fase', v_f.id,
          'motivo', 'ha delle lavorazioni: l''avanzamento si dichiara su quelle');
        continue;
      end if;

      if coalesce(v_pct, 0) <= 0 then
        delete from public.avanzamento_movimenti m
         where m.fase_id = v_f.id and m.livello = 'fase'
           and m.origine = p_origine and m.documento_id = p_documento;
        if found then v_togli := v_togli + 1; end if;
        continue;
      end if;

      if not exists (select 1 from public.avanzamento_movimenti x
                      where x.fase_id = v_f.id and x.livello = 'fase') then
        perform private.avanzamento_apri_fase(v_f.id);
        v_aperte := v_aperte + 1;
      end if;

      delete from public.avanzamento_movimenti m
       where m.fase_id = v_f.id and m.livello = 'fase'
         and m.origine = p_origine and m.documento_id = p_documento;

      perform private.avanzamento_registra(
        null, v_f.id, coalesce(p_data, current_date), 'percentuale', null, v_pct,
        p_origine, p_documento, null, false,
        case when p_origine = 'rendiconto' then 'Dichiarato nel rendiconto del giorno'
             else 'Dichiarato nel rapportino' end);
      v_scritti := v_scritti + 1;
      continue;
    end if;

    -- ── Riga di sottofase: come prima ─────────────────────────────────────────────────────────
    select s.id, s.phase_id, s.a_movimenti, s.modo_avanzamento, s.quantita_contratto, s.unita_contratto
      into v_s
      from public.order_work_subphases s
      join public.order_work_phases f on f.id = s.phase_id
     where s.id = (v_r->>'sottofase_id')::uuid and f.order_id = p_order;
    if not found then
      v_fermi := v_fermi + 1;
      v_motivi := v_motivi || jsonb_build_object('sottofase', v_r->>'sottofase_id', 'motivo', 'non è una lavorazione di questa commessa');
      continue;
    end if;

    if coalesce(v_q, 0) <= 0 and coalesce(v_pct, 0) <= 0 then
      delete from public.avanzamento_movimenti m
       where m.sottofase_id = v_s.id and m.origine = p_origine and m.documento_id = p_documento;
      if found then v_togli := v_togli + 1; end if;
      continue;
    end if;

    v_base := coalesce(v_s.quantita_contratto, public.sottofase_quantita_totale(v_s.id));
    v_modo := coalesce(v_s.modo_avanzamento,
                       case when v_q is not null and v_base > 0 then 'quantita' else 'percentuale' end);
    if v_modo = 'quantita' and (v_base is null or v_base <= 0) then
      v_fermi := v_fermi + 1;
      v_motivi := v_motivi || jsonb_build_object('sottofase', v_s.id, 'motivo', 'si misura a quantità ma non ha una quantità di contratto');
      continue;
    end if;
    if v_modo = 'quantita' and v_q is null then
      v_fermi := v_fermi + 1;
      v_motivi := v_motivi || jsonb_build_object('sottofase', v_s.id, 'motivo', 'si misura a quantità: serve la quantità, non la percentuale');
      continue;
    end if;
    if v_modo = 'percentuale' and v_pct is null then
      v_fermi := v_fermi + 1;
      v_motivi := v_motivi || jsonb_build_object('sottofase', v_s.id, 'motivo', 'si misura a percentuale: serve la percentuale, non la quantità');
      continue;
    end if;

    if not coalesce(v_s.a_movimenti, false) then
      v_apertura := private.avanzamento_apri_sottofase(v_s.id, v_modo);
      v_aperte := v_aperte + 1;
      if coalesce((v_apertura->>'spostata')::boolean, false) then
        v_spostate := v_spostate || jsonb_build_object(
          'sottofase', v_s.id, 'prima', v_apertura->'prima', 'dopo', v_apertura->'dopo');
      end if;
    end if;

    delete from public.avanzamento_movimenti m
     where m.sottofase_id = v_s.id and m.origine = p_origine and m.documento_id = p_documento;

    perform private.avanzamento_registra(
      v_s.id, v_s.phase_id, coalesce(p_data, current_date), v_modo,
      case when v_modo = 'quantita' then v_q end,
      case when v_modo = 'percentuale' then v_pct end,
      p_origine, p_documento, v_s.unita_contratto, false,
      case when p_origine = 'rendiconto' then 'Dichiarato nel rendiconto del giorno'
           else 'Dichiarato nel rapportino' end);
    v_scritti := v_scritti + 1;
  end loop;

  return jsonb_build_object(
    'scritti', v_scritti, 'togliti', v_togli, 'fermi', v_fermi, 'motivi', v_motivi,
    'aperte', v_aperte, 'spostate_dall_apertura', v_spostate);
end;
$function$;

revoke all on function public.avanzamento_del_giorno_salva(uuid, date, text, uuid, jsonb) from public, anon;
grant execute on function public.avanzamento_del_giorno_salva(uuid, date, text, uuid, jsonb) to authenticated;

comment on function public.avanzamento_del_giorno_salva(uuid, date, text, uuid, jsonb) is
  'Scrive l''avanzamento dichiarato da un documento del giorno (rendiconto o rapportino): un movimento per lavorazione — la sottofase a quantità o a percentuale, la fase senza sottofasi a percentuale. Risalvare sostituisce, dichiarare zero cancella. Un documento confermato non si riscrive.';
