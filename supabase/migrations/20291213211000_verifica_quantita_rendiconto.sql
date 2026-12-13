-- Mantiene firma e privilegi della RPC 20290704200000. Nessuna riscrittura dello storico.
-- Rollback: ripristinare la definizione precedente di avanzamento_del_giorno_salva.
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
  v_qui numeric;
  v_altrove numeric;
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

  if p_origine = 'rendiconto' then
    perform 1 from public.rendiconti_giornalieri g
     where g.id = p_documento and g.order_id = p_order and g.company_id = v_company
       and g.data = coalesce(p_data, current_date) and g.stato = 'bozza'
     for update;
    if not found then
      raise exception 'Salva prima la bozza del rendiconto per questa commessa e questa data.'
        using errcode = '42501';
    end if;
  end if;

  -- Ordine uniforme dei blocchi anche se le righe arrivano da griglie ordinate diversamente.
  for v_r in select r from jsonb_array_elements(coalesce(p_righe, '[]'::jsonb)) r
             order by r->>'sottofase_id', r->>'fase_id'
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
     where s.id = (v_r->>'sottofase_id')::uuid and f.order_id = p_order for update of s;
    if not found then
      v_fermi := v_fermi + 1;
      v_motivi := v_motivi || jsonb_build_object('sottofase', v_r->>'sottofase_id', 'motivo', 'non è una lavorazione di questa commessa');
      continue;
    end if;

    -- La lettura avviene dopo il lock. Il confronto precede anche lo storno.
    if v_q is not null then
      select coalesce(sum(m.quantita) filter (where m.origine = p_origine and m.documento_id = p_documento), 0),
             coalesce(sum(m.quantita) filter (where m.data = coalesce(p_data, current_date)
               and m.origine <> 'apertura'
               and not (m.origine = p_origine and m.documento_id is not distinct from p_documento)), 0)
        into v_qui, v_altrove
        from public.avanzamento_movimenti m
       where m.order_id = p_order and m.sottofase_id = v_s.id;

      if v_r ? 'verifica' then
        if v_qui is distinct from (v_r #>> '{verifica,prima}')::numeric
           or v_altrove is distinct from (v_r #>> '{verifica,altrove}')::numeric then
          raise exception 'Le quantità sono cambiate. Rileggi le lavorazioni e verifica i dati prima di salvare.'
            using errcode = 'P0001';
        end if;
      elsif p_origine = 'rendiconto' and v_altrove > 0 and v_q > v_qui then
        raise exception 'Esistono quantità di altri documenti. Aggiorna la pagina e conferma il lavoro aggiuntivo.'
          using errcode = 'P0001';
      end if;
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
revoke all on function public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb) from public, anon;
grant execute on function public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb) to authenticated;
