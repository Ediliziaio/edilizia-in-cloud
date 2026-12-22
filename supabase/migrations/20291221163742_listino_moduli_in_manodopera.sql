-- I listini lavorazioni dei moduli (ristrutturazione, bagni, tetti, climatizzazione,
-- elettrico, termoidraulico, pavimenti, piscine) si gestiscono da «Manodopera e servizi».
--
-- Il 18/12/2026 il titolare ha cercato il listino di un subappaltatore appena caricato in
-- «Impostazioni → Listino → Manodopera e servizi» e l'ha trovato vuoto: le 263 voci erano
-- solo nel listino lavorazioni del modulo Ristrutturazione, un'altra pagina e un'altra
-- tabella. «Deve essere tutto qui». Da qui:
--
-- 1. `listino_modulo_porta_in_manodopera(modulo, azienda)` crea in `tariffe_aziendali` una
--    voce per ogni voce del listino del modulo non ancora collegata (area = il modulo,
--    capitolo e unità originale in custom_field_values._listino_modulo), e la collega
--    (`tariffa_id`). Prezzo libero = il prezzo della voce, costo = materiali + manodopera:
--    i prezzi restano identici al centesimo. Si può rilanciare: tocca solo le voci scollegate.
--
-- 2. Da lì in poi la voce si modifica in «Manodopera e servizi»: ogni modifica a una tariffa
--    marcata `_listino_modulo` ricopia descrizione, codice, unità, costi e prezzo nelle voci
--    collegate degli otto listini. Il preventivo copia il prezzo della voce quando la si
--    sceglie: i preventivi nuovi prendono il prezzo aggiornato, quelli già fatti no.
--
--    SOLO le tariffe marcate. Al 21/12/2026 esistevano 289 voci ristrutturazione collegate a
--    una tariffa col vecchio «riempi da tariffa»: copiate una volta e poi magari corrette a
--    mano. Sincronizzarle avrebbe sovrascritto in silenzio voci personalizzate.
--
-- 3. Cancellare una tariffa scollega le voci: `tariffa_id` non ha chiave esterna, e un
--    riferimento morto farebbe credere che la voce sia ancora gestita altrove.
--
-- Nessun dato viene toccato da questa migrazione: crea funzioni, trigger e indici.

-- ─── Unità: dal testo libero del listino alle unità di «Manodopera e servizi» ─────────────

-- I listini moduli hanno unità libere («m²», «Cadauno», «100 kg», «m x cm»); le tariffe ne
-- accettano un elenco chiuso (CHECK su unita_fatturazione). Quelle che non si riconoscono
-- diventano «pz»: l'originale resta in _listino_modulo.unita, che è quella mostrata.
create or replace function private.unita_tariffa_da_listino(p_unita text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case regexp_replace(lower(btrim(coalesce(p_unita, ''))), '[.\s]+$', '')
    when 'mq' then 'mq' when 'm²' then 'mq' when 'm2' then 'mq' when 'metri quadri' then 'mq'
    when 'ml' then 'ml' when 'm' then 'ml' when 'metri lineari' then 'ml' when 'metro lineare' then 'ml'
    when 'mc' then 'mc' when 'm³' then 'mc' when 'm3' then 'mc' when 'metri cubi' then 'mc'
    when 'cad' then 'pz' when 'cadauno' then 'pz' when 'pz' then 'pz' when 'n' then 'pz' when 'nr' then 'pz'
    when 'pezzo' then 'pz' when 'pezzi' then 'pz' when 'elemento' then 'pz'
    when 'corpo' then 'a_corpo' when 'a corpo' then 'a_corpo' when 'a_corpo' then 'a_corpo'
    when 'kg' then 'kg'
    when 'h' then 'h' when 'ora' then 'h' when 'ore' then 'h'
    when 'gg' then 'gg' when 'giorno' then 'gg' when 'giorni' then 'gg'
    when 'mese' then 'mese' when 'mesi' then 'mese'
    when 'km' then 'km'
    when 'piano' then 'piano'
    else 'pz'
  end
$$;

-- La colonna legacy `unita` ha un CHECK più stretto (pz/mq/ml/mc/h/piano/km/fisso): stessa
-- conversione di legacyUnitaFrom in SettingsTariffe.
create or replace function private.unita_legacy_tariffa(p_unita_fatturazione text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case p_unita_fatturazione
    when 'a_corpo' then 'fisso' when 'mese' then 'fisso'
    when 'gg' then 'h'
    when 'kg' then 'pz'
    when 'mq' then 'mq' when 'ml' then 'ml' when 'mc' then 'mc' when 'h' then 'h'
    when 'km' then 'km' when 'piano' then 'piano'
    else 'pz'
  end
$$;

-- L'unità vera di una tariffa, come unitaTariffa() in lib/listino/costoTariffa.ts:
-- unita_fatturazione, salvo il «pz» di DEFAULT smentito dalla legacy.
create or replace function private.unita_della_tariffa(p_unita_fatturazione text, p_unita text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when nullif(btrim(p_unita_fatturazione), '') is not null
         and not (btrim(p_unita_fatturazione) = 'pz' and coalesce(nullif(btrim(p_unita), ''), 'pz') <> 'pz')
      then btrim(p_unita_fatturazione)
    when btrim(coalesce(p_unita, '')) = 'fisso' then 'a_corpo'
    else coalesce(nullif(btrim(p_unita), ''), 'pz')
  end
$$;

-- Dall'unità di una tariffa a quella da scrivere sulla voce del listino.
create or replace function private.unita_listino_da_tariffa(p_unita text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case p_unita
    when 'pz' then 'cad' when 'a_corpo' then 'a corpo'
    else coalesce(nullif(p_unita, ''), 'cad')
  end
$$;

-- Il costo di una tariffa, come costoTariffa(): costo_interno, prezzo_costo, costo_default;
-- vince il primo maggiore di zero, poi il primo numero; null se non c'è.
create or replace function private.costo_della_tariffa(p_costo_interno numeric, p_prezzo_costo numeric, p_costo_default numeric)
returns numeric
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(
    case when p_costo_interno > 0 then p_costo_interno
         when p_prezzo_costo > 0 then p_prezzo_costo
         when p_costo_default > 0 then p_costo_default end,
    p_costo_interno, p_prezzo_costo, p_costo_default)
$$;

revoke all on function private.unita_tariffa_da_listino(text) from public, anon;
revoke all on function private.unita_legacy_tariffa(text) from public, anon;
revoke all on function private.unita_della_tariffa(text, text) from public, anon;
revoke all on function private.unita_listino_da_tariffa(text) from public, anon;
revoke all on function private.costo_della_tariffa(numeric, numeric, numeric) from public, anon;
grant execute on function private.unita_tariffa_da_listino(text) to authenticated, service_role;
grant execute on function private.unita_legacy_tariffa(text) to authenticated, service_role;
grant execute on function private.unita_della_tariffa(text, text) to authenticated, service_role;
grant execute on function private.unita_listino_da_tariffa(text) to authenticated, service_role;
grant execute on function private.costo_della_tariffa(numeric, numeric, numeric) to authenticated, service_role;

-- ─── Indici: la sincronizzazione cerca le voci per tariffa negli otto listini ──────────────

create index if not exists rst_listino_voci_tariffa_id_idx on public.rst_listino_voci (tariffa_id) where tariffa_id is not null;
create index if not exists bgn_listino_voci_tariffa_id_idx on public.bgn_listino_voci (tariffa_id) where tariffa_id is not null;
create index if not exists tet_listino_voci_tariffa_id_idx on public.tet_listino_voci (tariffa_id) where tariffa_id is not null;
create index if not exists clm_listino_voci_tariffa_id_idx on public.clm_listino_voci (tariffa_id) where tariffa_id is not null;
create index if not exists ele_listino_voci_tariffa_id_idx on public.ele_listino_voci (tariffa_id) where tariffa_id is not null;
create index if not exists idr_listino_voci_tariffa_id_idx on public.idr_listino_voci (tariffa_id) where tariffa_id is not null;
create index if not exists pav_listino_voci_tariffa_id_idx on public.pav_listino_voci (tariffa_id) where tariffa_id is not null;
create index if not exists pis_listino_voci_tariffa_id_idx on public.pis_listino_voci (tariffa_id) where tariffa_id is not null;

-- ─── 1. Portare un listino modulo in «Manodopera e servizi» ────────────────────────────────

-- SECURITY INVOKER: decidono le regole delle tabelle. Servono il permesso di modificare il
-- listino prezzi (ta_scrittura) e l'accesso al listino del modulo; il controllo esplicito
-- qui sotto dà solo un messaggio chiaro al posto di un 42501 generico.
create or replace function public.listino_modulo_porta_in_manodopera(p_modulo text, p_company_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
set lock_timeout = '3s'
set statement_timeout = '60s'
as $$
declare
  v_verticale text;
  v_voci text;
  v_capitoli text;
  v_gia integer := 0;
  v_portate integer := 0;
  v_costo numeric;
  v_unita text;
  v_id uuid;
  r record;
begin
  v_verticale := case p_modulo
    when 'rst' then 'ristrutturazione'
    when 'bgn' then 'bagno'
    when 'tet' then 'tetti'
    when 'clm' then 'climatizzazione'
    when 'ele' then 'elettrico'
    when 'idr' then 'termoidraulico'
    when 'pav' then 'pavimenti'
    when 'pis' then 'piscine'
  end;
  if v_verticale is null then
    raise exception using errcode = '22023', message = format('Listino lavorazioni sconosciuto: %s', p_modulo);
  end if;
  if p_company_id is null then
    raise exception using errcode = '22023', message = 'Azienda mancante.';
  end if;
  if not (
    p_company_id = any (coalesce(public.aziende_con_permesso('can_edit_settings_pricing'), '{}'::uuid[]))
    or public.has_role(auth.uid(), 'super_admin'::app_role)
  ) then
    raise exception using errcode = '42501', message = 'Per portare il listino in «Manodopera e servizi» serve il permesso di modificare il listino prezzi.';
  end if;

  v_voci := p_modulo || '_listino_voci';
  v_capitoli := p_modulo || '_listino_capitoli';

  execute format('select count(*) from public.%I where company_id = $1 and tariffa_id is not null', v_voci)
    into v_gia using p_company_id;

  for r in execute format(
    $q$select v.id, v.codice, v.descrizione, v.unita_misura, v.costo_materiali, v.costo_manodopera,
              v.prezzo_unitario, v.fonte, c.nome as capitolo
         from public.%I v
         left join public.%I c on c.id = v.capitolo_id
        where v.company_id = $1 and v.tariffa_id is null
        order by c.ordine nulls last, c.nome, v.ordine, v.created_at, v.id
        for update of v$q$, v_voci, v_capitoli)
    using p_company_id
  loop
    v_costo := greatest(coalesce(r.costo_materiali, 0), 0) + greatest(coalesce(r.costo_manodopera, 0), 0);
    v_unita := private.unita_tariffa_da_listino(r.unita_misura);

    insert into public.tariffe_aziendali (
      company_id, tipo, nome, codice, unita, unita_fatturazione,
      costo_interno, prezzo_costo, costo_default, prezzo_vendita, prezzo_modo, ricarico_pct,
      vertical_associato, fonte, attivo, attiva, custom_field_values
    ) values (
      p_company_id, 'altro', coalesce(nullif(btrim(r.descrizione), ''), 'Voce senza descrizione'),
      nullif(btrim(r.codice), ''), private.unita_legacy_tariffa(v_unita), v_unita,
      -- costo vuoto = non indicato (null), non «costa zero»: vedi lib/listino/costoTariffa.ts
      case when v_costo > 0 then v_costo end,
      case when v_costo > 0 then v_costo end,
      case when v_costo > 0 then v_costo end,
      greatest(coalesce(r.prezzo_unitario, 0), 0), 'libero', null,
      v_verticale, coalesce(nullif(btrim(r.fonte), ''), 'Listino lavorazioni'), true, true,
      jsonb_build_object('_listino_modulo', jsonb_build_object(
        'modulo', p_modulo, 'capitolo', r.capitolo, 'unita', r.unita_misura))
    )
    returning id into v_id;

    execute format('update public.%I set tariffa_id = $1 where id = $2', v_voci) using v_id, r.id;
    v_portate := v_portate + 1;
  end loop;

  return jsonb_build_object('portate', v_portate, 'gia_collegate', v_gia);
end;
$$;

revoke all on function public.listino_modulo_porta_in_manodopera(text, uuid) from public, anon;
grant execute on function public.listino_modulo_porta_in_manodopera(text, uuid) to authenticated, service_role;

comment on function public.listino_modulo_porta_in_manodopera(text, uuid) is
  'Porta le voci non collegate del listino lavorazioni di un modulo (rst, bgn, tet, clm, ele, idr, pav, pis) in tariffe_aziendali e le collega. Prezzi identici; rilanciabile.';

-- ─── 2. La tariffa cambia unità: l'unità originale del listino non vale più ────────────────

create or replace function private.listino_modulo_unita_cambiata()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.custom_field_values ? '_listino_modulo'
     and private.unita_della_tariffa(new.unita_fatturazione, new.unita)
         is distinct from private.unita_della_tariffa(old.unita_fatturazione, old.unita)
  then
    new.custom_field_values := jsonb_set(new.custom_field_values, '{_listino_modulo,unita}', 'null'::jsonb, true);
  end if;
  return new;
end;
$$;

revoke all on function private.listino_modulo_unita_cambiata() from public, anon;

drop trigger if exists listino_modulo_unita_cambiata on public.tariffe_aziendali;
create trigger listino_modulo_unita_cambiata
  before update of unita, unita_fatturazione on public.tariffe_aziendali
  for each row execute function private.listino_modulo_unita_cambiata();

-- ─── 3. Le voci del listino seguono la tariffa ─────────────────────────────────────────────

-- SECURITY DEFINER con il filtro sull'azienda della tariffa: l'aggiornamento non dipende
-- dalle regole dei singoli listini, e non può uscire dall'azienda.
create or replace function private.listino_moduli_segue_tariffa()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tab text;
  v_costo numeric;
  v_prezzo numeric;
  v_unita text;
begin
  if tg_op = 'DELETE' then
    foreach v_tab in array array['rst','bgn','tet','clm','ele','idr','pav','pis'] loop
      execute format('update public.%I set tariffa_id = null where tariffa_id = $1 and company_id = $2', v_tab || '_listino_voci')
        using old.id, old.company_id;
    end loop;
    return old;
  end if;

  if not (coalesce(new.custom_field_values, '{}'::jsonb) ? '_listino_modulo') then
    return new;
  end if;

  -- Niente che le voci mostrino è cambiato (archiviazione, gruppo, squadra…): niente da fare.
  if (new.nome, new.codice, new.unita, new.unita_fatturazione, new.costo_interno, new.prezzo_costo,
      new.costo_default, new.prezzo_vendita)
     is not distinct from
     (old.nome, old.codice, old.unita, old.unita_fatturazione, old.costo_interno, old.prezzo_costo,
      old.costo_default, old.prezzo_vendita)
     and (old.custom_field_values ? '_listino_modulo')
  then
    return new;
  end if;

  v_costo := private.costo_della_tariffa(new.costo_interno, new.prezzo_costo, new.costo_default);
  v_prezzo := greatest(coalesce(new.prezzo_vendita, 0), 0);
  v_unita := private.unita_della_tariffa(new.unita_fatturazione, new.unita);

  foreach v_tab in array array['rst','bgn','tet','clm','ele','idr','pav','pis'] loop
    -- Il costo della tariffa è uno; sulla voce è diviso in materiali e manodopera. I materiali
    -- restano quelli della voce (fino al costo nuovo), la manodopera prende il resto.
    -- Il ricarico è quello che, sul costo, dà esattamente il prezzo della tariffa.
    -- L'unità si riscrive solo se è cambiata davvero: «m²» e «mq» sono la stessa.
    execute format($u$
      update public.%I v set
        descrizione = coalesce(nullif(btrim($2), ''), v.descrizione),
        codice = nullif(btrim($3), ''),
        unita_misura = case
          when private.unita_tariffa_da_listino(v.unita_misura) = $4 then v.unita_misura
          else private.unita_listino_da_tariffa($4) end,
        costo_materiali = case
          when coalesce($5, 0) <= 0 then null
          when coalesce(v.costo_materiali, 0) > 0 then least(v.costo_materiali, $5)
          else v.costo_materiali end,
        costo_manodopera = case
          when coalesce($5, 0) <= 0 then null
          else $5 - case when coalesce(v.costo_materiali, 0) > 0 then least(v.costo_materiali, $5) else 0 end end,
        ricarico_pct = case
          when coalesce($5, 0) > 0 then greatest(round(($6 / $5 - 1) * 100, 4), 0)
          else 0 end,
        prezzo_unitario = $6
      where v.tariffa_id = $1 and v.company_id = $7$u$, v_tab || '_listino_voci')
    using new.id, new.nome, new.codice, v_unita, v_costo, v_prezzo, new.company_id;
  end loop;

  return new;
end;
$$;

revoke all on function private.listino_moduli_segue_tariffa() from public, anon;

drop trigger if exists listino_moduli_segue_tariffa on public.tariffe_aziendali;
create trigger listino_moduli_segue_tariffa
  after update or delete on public.tariffe_aziendali
  for each row execute function private.listino_moduli_segue_tariffa();
