-- 07/12/2026 — Dai rendiconti delle località alle misure della commessa generale.
--
-- Visto sulla contabilità di un'impresa cliente per un comune (accordo quadro, 36
-- località). Il committente paga a prezzi di elenco, con un coefficiente («dal 2,00 all'1,80»: prezzi
-- × 0,90), i materiali e le attrezzature senza voce in analisi prezzi (costo + 15% spese generali +
-- 10% utile), e toglie il ribasso d'asta sul totale. Il gestionale sapeva già fare la seconda metà:
-- elenco prezzi del contratto, misure per località, SAL = quantità × prezzo ribassato. Mancava il
-- ponte: le ore, i mezzi e i materiali registrati nei rendiconti delle località non arrivavano mai
-- nel SAL della commessa generale, e le misure andavano scritte a mano.
--
-- 1. Contratto: `coefficiente_prezzi` (moltiplica i prezzi di elenco), `analisi_spese_generali_pct`
--    e `analisi_utile_pct`.
-- 2. Elenco: `prezzo_originale` è il prezzo scritto nell'elenco del committente; `prezzo` è quello
--    al coefficiente, e resta la colonna che SAL, riepiloghi e pagine leggono già. Lo ricalcola un
--    trigger: chi scrive `prezzo` scrive il prezzo di elenco, come prima.
--    `analisi` = 'materiali' | 'attrezzature' marca le voci «al costo»: unità €, quantità = euro di
--    costo, prezzo = (1 + spese generali) × (1 + utile) × coefficiente.
-- 3. Coefficiente e percentuali di analisi non si cambiano dopo il primo SAL emesso: le misure già
--    contabilizzate cambierebbero valore nel cumulativo.
-- 4. Misure: `origine` ('manuale' | 'rendiconto') e `rendiconto_riga_id`, una misura per riga.
-- 5. `generale_misure_da_rendiconti(generale, al, applica)`: con applica = false è un'anteprima
--    (non scrive niente). Prende le righe CONFERMATE delle località fino alla data, non già in un
--    SAL d'appalto:
--      - codice della tariffa (listino del committente o aziendale) = codice di una voce → quella
--        voce, quantità × (1 + maggiorazione);
--      - altrimenti, se non è manodopera e ha un costo → analisi prezzi (materiali o attrezzature),
--        quantità = costo;
--      - altrimenti resta fuori, con il motivo nell'elenco «senza voce».
--    Le misure già in un SAL non si toccano: se la riga è cambiata dopo, lo dice.
-- 6. Una riga portata nella commessa generale non può entrare anche in un SAL d'appalto.
--
-- Idempotente.

set local lock_timeout = '3s';

-- ── 1. Contratto ──────────────────────────────────────────────────────────────────────────────
alter table public.generale_contratti add column if not exists coefficiente_prezzi numeric(8,6) not null default 1;
alter table public.generale_contratti add column if not exists analisi_spese_generali_pct numeric(6,3) not null default 15;
alter table public.generale_contratti add column if not exists analisi_utile_pct numeric(6,3) not null default 10;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'generale_contratti_coefficiente_check') then
    alter table public.generale_contratti add constraint generale_contratti_coefficiente_check
      check (coefficiente_prezzi > 0 and coefficiente_prezzi <= 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'generale_contratti_analisi_check') then
    alter table public.generale_contratti add constraint generale_contratti_analisi_check
      check (analisi_spese_generali_pct between 0 and 100 and analisi_utile_pct between 0 and 100);
  end if;
end $$;
comment on column public.generale_contratti.coefficiente_prezzi is
  'Moltiplica i prezzi dell''elenco del committente (es. 0,90 = «dal coefficiente 2,00 all''1,80»). Il ribasso d''asta si applica dopo.';

-- Il browser scrive il contratto direttamente (GRANT per colonna): le colonne nuove vanno aggiunte.
grant select (coefficiente_prezzi, analisi_spese_generali_pct, analisi_utile_pct) on public.generale_contratti to authenticated;
grant insert (coefficiente_prezzi, analisi_spese_generali_pct, analisi_utile_pct) on public.generale_contratti to authenticated;
grant update (coefficiente_prezzi, analisi_spese_generali_pct, analisi_utile_pct) on public.generale_contratti to authenticated;

-- ── 2. Elenco prezzi ──────────────────────────────────────────────────────────────────────────
alter table public.generale_elenco_prezzi add column if not exists prezzo_originale numeric(14,4);
alter table public.generale_elenco_prezzi add column if not exists analisi text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'generale_elenco_prezzi_analisi_check') then
    alter table public.generale_elenco_prezzi add constraint generale_elenco_prezzi_analisi_check
      check (analisi is null or analisi in ('materiali', 'attrezzature'));
  end if;
end $$;
comment on column public.generale_elenco_prezzi.prezzo_originale is
  'Il prezzo come è scritto nell''elenco del committente. `prezzo` = prezzo_originale × coefficiente del contratto.';
comment on column public.generale_elenco_prezzi.analisi is
  'Voce «al costo» (analisi prezzi): quantità in euro di costo documentato, prezzo = (1 + spese generali) × (1 + utile) × coefficiente.';

create or replace function public.generale_elenco_prezzo_al_coefficiente()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_coeff numeric := 1;
  v_sg numeric := 15;
  v_utile numeric := 10;
begin
  select coalesce(k.coefficiente_prezzi, 1), coalesce(k.analisi_spese_generali_pct, 15), coalesce(k.analisi_utile_pct, 10)
    into v_coeff, v_sg, v_utile
    from public.generale_contratti k where k.generale_id = new.generale_id;
  v_coeff := coalesce(v_coeff, 1); v_sg := coalesce(v_sg, 15); v_utile := coalesce(v_utile, 10);
  if tg_op = 'INSERT' then
    new.prezzo_originale := coalesce(new.prezzo_originale, new.prezzo);
  elsif new.prezzo_originale is distinct from old.prezzo_originale then
    null;  -- chi scrive il prezzo di elenco lo scrive qui
  elsif new.prezzo is distinct from old.prezzo then
    new.prezzo_originale := new.prezzo;  -- chi scrive `prezzo` scrive il prezzo di elenco, come prima
  end if;
  if new.analisi is not null then
    new.prezzo_originale := round((1 + v_sg / 100) * (1 + v_utile / 100), 4);
    new.unita_misura := '€';
  end if;
  new.prezzo := round(coalesce(new.prezzo_originale, 0) * v_coeff, 4);
  return new;
end;
$fn$;
revoke all on function public.generale_elenco_prezzo_al_coefficiente() from public, anon, authenticated;

drop trigger if exists trg_generale_elenco_prezzi_coefficiente on public.generale_elenco_prezzi;
create trigger trg_generale_elenco_prezzi_coefficiente
  before insert or update on public.generale_elenco_prezzi
  for each row execute function public.generale_elenco_prezzo_al_coefficiente();

-- Le voci esistenti: il prezzo di oggi è il prezzo di elenco (coefficiente 1).
update public.generale_elenco_prezzi set prezzo_originale = prezzo where prezzo_originale is null;

-- ── 3. Coefficiente e analisi: si ricalcolano le voci, mai dopo un SAL emesso ─────────────────
create or replace function public.generale_contratto_coefficiente_cambiato()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'UPDATE'
     and new.coefficiente_prezzi is not distinct from old.coefficiente_prezzi
     and new.analisi_spese_generali_pct is not distinct from old.analisi_spese_generali_pct
     and new.analisi_utile_pct is not distinct from old.analisi_utile_pct then
    return new;
  end if;
  if tg_op = 'UPDATE' and exists (
    select 1 from public.sal_records s
     where s.order_id = new.generale_id and s.stato in ('emesso', 'approvato', 'firmato')) then
    raise exception 'C''è già un SAL emesso su questo contratto: coefficiente e percentuali dell''analisi prezzi non si cambiano più, le misure già contabilizzate cambierebbero valore.'
      using errcode = '23514';
  end if;
  update public.generale_elenco_prezzi e
     set prezzo_originale = e.prezzo_originale
   where e.generale_id = new.generale_id;
  return new;
end;
$fn$;
revoke all on function public.generale_contratto_coefficiente_cambiato() from public, anon, authenticated;

drop trigger if exists trg_generale_contratti_coefficiente on public.generale_contratti;
create trigger trg_generale_contratti_coefficiente
  after insert or update on public.generale_contratti
  for each row execute function public.generale_contratto_coefficiente_cambiato();

-- ── 4. Misure: da dove vengono ────────────────────────────────────────────────────────────────
alter table public.generale_misure add column if not exists origine text not null default 'manuale';
alter table public.generale_misure add column if not exists rendiconto_riga_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'generale_misure_origine_check') then
    alter table public.generale_misure add constraint generale_misure_origine_check
      check (origine in ('manuale', 'rendiconto'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'generale_misure_rendiconto_riga_fkey') then
    alter table public.generale_misure add constraint generale_misure_rendiconto_riga_fkey
      foreign key (rendiconto_riga_id) references public.appalto_rendiconto_righe(id) on delete set null;
  end if;
end $$;
create unique index if not exists generale_misure_rendiconto_riga_unica
  on public.generale_misure(rendiconto_riga_id) where rendiconto_riga_id is not null;

-- ── 5. Il ponte ───────────────────────────────────────────────────────────────────────────────
create or replace function public.generale_misure_da_rendiconti(
  p_generale_id uuid, p_al date default current_date, p_applica boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_azienda uuid := public.generale_sal_controlla(p_generale_id);
  c record;
  v_fattore numeric;
  v_prezzo_analisi numeric;
  v_mat uuid;
  v_att uuid;
  v_voce uuid;
  v_prezzo numeric;
  v_soggetto boolean;
  v_q numeric;
  v_desc text;
  v_viste uuid[] := '{}';
  v_nuove integer := 0;
  v_aggiornate integer := 0;
  v_uguali integer := 0;
  v_in_sal integer := 0;
  v_tolte integer := 0;
  v_importo numeric := 0;
  v_senza jsonb := '[]'::jsonb;
  v_dopo_sal jsonb := '[]'::jsonb;
  v_pos integer;
  r record;
  m record;
begin
  if p_al is null then
    raise exception 'Scegli fino a che giorno prendere i rendiconti.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('generale-sal:' || p_generale_id::text, 0));

  select coalesce(k.coefficiente_prezzi, 1) as coeff, coalesce(k.ribasso_pct, 0) as ribasso,
         coalesce(k.analisi_spese_generali_pct, 15) as sg, coalesce(k.analisi_utile_pct, 10) as utile
    into c from public.generale_contratti k where k.generale_id = p_generale_id;
  v_fattore := 1 - c.ribasso / 100;
  v_prezzo_analisi := round(round((1 + c.sg / 100) * (1 + c.utile / 100), 4) * c.coeff, 4);

  select e.id into v_mat from public.generale_elenco_prezzi e
   where e.generale_id = p_generale_id and e.analisi = 'materiali' order by e.posizione limit 1;
  select e.id into v_att from public.generale_elenco_prezzi e
   where e.generale_id = p_generale_id and e.analisi = 'attrezzature' order by e.posizione limit 1;

  for r in
    with righe as (
      select a.id, a.order_id, a.data, a.descrizione, a.categoria, a.quantita, a.unita_misura,
             coalesce(a.maggiorazione_pct, 0) as magg, a.costo_interno,
             o.order_code, o.description as localita,
             lower(btrim(coalesce(nullif(btrim(t.codice), ''), nullif(btrim(tt.codice), ''), nullif(btrim(tl.codice), '')))) as codice
        from public.appalto_rendiconto_righe a
        join public.orders o on o.id = a.order_id
         and o.commessa_generale_id = p_generale_id and o.deleted_at is null
        left join public.appalto_tariffe t on t.id = a.tariffa_id
        left join public.tariffe_aziendali tt on tt.id = t.tariffa_id
        left join public.tariffe_aziendali tl on tl.id = a.listino_voce_id
       where a.stato = 'confermata' and a.sal_id is null and a.data <= p_al
    )
    select x.*, e.id as voce_id, e.prezzo as voce_prezzo, e.soggetto_ribasso as voce_soggetta
      from righe x
      left join public.generale_elenco_prezzi e
        on e.generale_id = p_generale_id and e.analisi is null and x.codice is not null
       and lower(btrim(e.codice)) = x.codice
     order by x.data, x.order_code, x.id
  loop
    v_voce := null; v_q := null;
    if r.voce_id is not null then
      v_voce := r.voce_id;
      v_prezzo := r.voce_prezzo;
      v_soggetto := r.voce_soggetta;
      v_q := round(r.quantita * (1 + r.magg / 100), 3);
      v_desc := r.descrizione || case when r.magg <> 0 then ' (' || case when r.magg > 0 then '+' else '' end
                                   || public.generale_numero_it(r.magg, 2) || '%)' else '' end;
    elsif coalesce(r.categoria, '') <> 'manodopera' and coalesce(r.costo_interno, 0) > 0 then
      if r.categoria = 'materiale' then
        if v_mat is null and p_applica then
          select coalesce(max(e.posizione), 0) + 1 into v_pos from public.generale_elenco_prezzi e where e.generale_id = p_generale_id;
          insert into public.generale_elenco_prezzi (company_id, generale_id, codice, descrizione, unita_misura, prezzo, soggetto_ribasso, posizione, analisi, created_by)
          values (v_azienda, p_generale_id, 'AP.MAT',
                  'Analisi prezzi — materiali: costo documentato + spese generali + utile d''impresa (quantità = euro di costo)',
                  '€', 0, true, v_pos, 'materiali', auth.uid())
          returning id into v_mat;
        end if;
        v_voce := coalesce(v_mat, '00000000-0000-0000-0000-000000000000'::uuid);
      else
        if v_att is null and p_applica then
          select coalesce(max(e.posizione), 0) + 1 into v_pos from public.generale_elenco_prezzi e where e.generale_id = p_generale_id;
          insert into public.generale_elenco_prezzi (company_id, generale_id, codice, descrizione, unita_misura, prezzo, soggetto_ribasso, posizione, analisi, created_by)
          values (v_azienda, p_generale_id, 'AP.ATT',
                  'Analisi prezzi — attrezzature e noli senza voce in elenco: costo + spese generali + utile d''impresa (quantità = euro di costo)',
                  '€', 0, true, v_pos, 'attrezzature', auth.uid())
          returning id into v_att;
        end if;
        v_voce := coalesce(v_att, '00000000-0000-0000-0000-000000000000'::uuid);
      end if;
      v_prezzo := v_prezzo_analisi;
      v_soggetto := true;
      v_q := round(r.costo_interno, 2);
      v_desc := r.descrizione || ' — ' || public.generale_numero_it(r.quantita, 3) || ' ' || r.unita_misura || ' al costo';
    end if;

    if v_voce is null or v_q is null or v_q = 0 then
      v_senza := v_senza || jsonb_build_object(
        'riga_id', r.id, 'data', r.data, 'localita', coalesce(r.order_code || ' · ', '') || coalesce(r.localita, ''),
        'descrizione', r.descrizione, 'categoria', r.categoria, 'quantita', r.quantita, 'unita', r.unita_misura,
        'motivo', case
          when r.codice is null and coalesce(r.categoria, '') = 'manodopera' then 'La tariffa della riga non ha un codice: non si sa a che voce dell''elenco corrisponde.'
          when coalesce(r.categoria, '') = 'manodopera' then 'Nell''elenco non c''è una voce con il codice «' || r.codice || '».'
          when coalesce(r.costo_interno, 0) <= 0 and r.codice is not null then 'Nell''elenco non c''è una voce «' || r.codice || '» e la riga non ha un costo per l''analisi prezzi.'
          else 'Senza codice di elenco e senza costo: scrivi il costo nel rendiconto per portarla in analisi prezzi.' end);
      continue;
    end if;

    v_viste := array_append(v_viste, r.id);
    select * into m from public.generale_misure gm where gm.rendiconto_riga_id = r.id;
    if found then
      if m.sal_id is not null then
        v_in_sal := v_in_sal + 1;
        if m.voce_id is distinct from v_voce or m.quantita is distinct from v_q or m.data is distinct from r.data
           or m.figlia_id is distinct from r.order_id then
          v_dopo_sal := v_dopo_sal || jsonb_build_object('riga_id', r.id, 'data', r.data, 'descrizione', r.descrizione,
                                                          'quantita_sal', m.quantita, 'quantita_oggi', v_q);
        end if;
        continue;
      end if;
      if m.voce_id is distinct from v_voce or m.quantita is distinct from v_q or m.data is distinct from r.data
         or m.figlia_id is distinct from r.order_id or m.descrizione is distinct from v_desc then
        if p_applica then
          update public.generale_misure
             set voce_id = v_voce, quantita = v_q, data = r.data, figlia_id = r.order_id, descrizione = v_desc, updated_at = now()
           where id = m.id;
        end if;
        v_aggiornate := v_aggiornate + 1;
      else
        v_uguali := v_uguali + 1;
      end if;
    else
      if p_applica then
        insert into public.generale_misure (company_id, generale_id, figlia_id, voce_id, data, quantita, descrizione,
                                            origine, rendiconto_riga_id, created_by)
        values (v_azienda, p_generale_id, r.order_id, v_voce, r.data, v_q, v_desc, 'rendiconto', r.id, auth.uid());
      end if;
      v_nuove := v_nuove + 1;
    end if;
    v_importo := v_importo + round(v_q * v_prezzo * case when v_soggetto then v_fattore else 1 end, 2);
  end loop;

  -- Misure nate da righe che non ci sono più (cancellate, tornate in bozza, finite in un SAL d'appalto).
  select count(*) into v_tolte from public.generale_misure gm
   where gm.generale_id = p_generale_id and gm.origine = 'rendiconto' and gm.sal_id is null
     and (gm.rendiconto_riga_id is null or not (gm.rendiconto_riga_id = any (v_viste)));
  if p_applica and v_tolte > 0 then
    delete from public.generale_misure gm
     where gm.generale_id = p_generale_id and gm.origine = 'rendiconto' and gm.sal_id is null
       and (gm.rendiconto_riga_id is null or not (gm.rendiconto_riga_id = any (v_viste)));
  end if;

  return jsonb_build_object(
    'applicato', p_applica, 'al', p_al,
    'nuove', v_nuove, 'aggiornate', v_aggiornate, 'invariate', v_uguali, 'tolte', v_tolte, 'gia_in_sal', v_in_sal,
    'importo_netto', round(v_importo, 2),
    'coefficiente', c.coeff, 'ribasso_pct', c.ribasso, 'prezzo_analisi', v_prezzo_analisi,
    'senza_voce', v_senza, 'cambiate_dopo_sal', v_dopo_sal);
end;
$fn$;
revoke all on function public.generale_misure_da_rendiconti(uuid, date, boolean) from public, anon;
grant execute on function public.generale_misure_da_rendiconti(uuid, date, boolean) to authenticated;

-- ── 6. Una riga sola volta: o nella commessa generale, o in un SAL d'appalto ──────────────────
create or replace function public.appalto_riga_non_gia_in_generale()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if new.sal_id is not null and old.sal_id is null
     and exists (select 1 from public.generale_misure gm where gm.rendiconto_riga_id = new.id) then
    raise exception 'Questa riga di rendiconto è già nella contabilità della commessa generale: non può entrare anche in un SAL d''appalto.'
      using errcode = '23514';
  end if;
  return new;
end;
$fn$;
revoke all on function public.appalto_riga_non_gia_in_generale() from public, anon, authenticated;

drop trigger if exists trg_appalto_riga_non_gia_in_generale on public.appalto_rendiconto_righe;
create trigger trg_appalto_riga_non_gia_in_generale
  before update of sal_id on public.appalto_rendiconto_righe
  for each row execute function public.appalto_riga_non_gia_in_generale();
