-- Il venduto delle fasi non supera il contratto (22/12/2026, conto economico A01).
--
-- Il controllo viveva solo nel browser: 161.563,93 € di fasi su un contratto di 20.396 €.
-- Regola unica su order_work_phases, da qualunque strada si scriva:
--   somma del venduto delle fasi <= contratto + varianti approvate (tolleranza 1 centesimo).
--
-- * Si controlla alla FINE della transazione (constraint trigger differito): le funzioni che
--   creano commessa o variante e poi le fasi, una alla volta, si giudicano sul risultato.
-- * Si blocca solo un aumento: si somma quanto la transazione ha aggiunto e tolto
--   (eic.venduto_fasi). Chi è già oltre rinomina, riduce, chiude e sposta fra le fasi.
-- * La riga della commessa si blocca prima di sommare: due operazioni insieme si contano.
--   FOR NO KEY UPDATE e non FOR UPDATE: chi inserisce una fase tiene già un KEY SHARE sulla
--   commessa, e due inserimenti insieme si bloccherebbero a vicenda.
-- * Una modifica a mano oltre il limite passa solo da fase_venduto_oltre_contratto, col motivo.
-- * Una commessa creata in questa stessa transazione (da preventivo, computo, copia) non si
--   rifiuta: il venduto che non ci sta resta da scrivere, come già succede con uno sconto.
--
-- Nessun dato esistente viene toccato. Per tornare indietro: in fondo al file.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── Registro delle eccezioni ────────────────────────────────────────────────────────────────
create table if not exists public.order_venduto_eccezioni (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  phase_id uuid references public.order_work_phases(id) on delete set null,
  -- conferma: superamento voluto, a mano. creazione: venduto lasciato da scrivere.
  tipo text not null check (tipo in ('conferma', 'creazione')),
  fase_nome text,
  importo_prima numeric,
  importo_dopo numeric,
  venduto_totale numeric not null,
  limite numeric not null,
  eccedenza numeric not null,
  motivo text not null,
  -- Senza vincolo: il registro resta anche se l'account si cancella.
  autore uuid,
  autore_nome text,
  created_at timestamptz not null default now()
);
create index if not exists order_venduto_eccezioni_order_idx
  on public.order_venduto_eccezioni (order_id, created_at desc);
create index if not exists order_venduto_eccezioni_company_idx
  on public.order_venduto_eccezioni (company_id);
create index if not exists order_venduto_eccezioni_phase_idx
  on public.order_venduto_eccezioni (phase_id) where phase_id is not null;

alter table public.order_venduto_eccezioni enable row level security;
-- Si scrive solo dalle funzioni qui sotto; si legge con «Venduto e importi».
revoke all on public.order_venduto_eccezioni from public, anon, authenticated;
grant select on public.order_venduto_eccezioni to authenticated;
grant all on public.order_venduto_eccezioni to service_role;

drop policy if exists order_venduto_eccezioni_lettura on public.order_venduto_eccezioni;
create policy order_venduto_eccezioni_lettura on public.order_venduto_eccezioni
  for select to authenticated using (
    public.has_permission_for_company((select auth.uid()), 'can_view_orders', company_id)
    and public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', company_id)
    and public._order_visible_under_rls(order_id, false));
drop policy if exists blocco_utente_bloccato on public.order_venduto_eccezioni;
create policy blocco_utente_bloccato on public.order_venduto_eccezioni
  as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));
drop policy if exists commercial_ancestor_select on public.order_venduto_eccezioni;
create policy commercial_ancestor_select on public.order_venduto_eccezioni
  as restrictive for select to authenticated
  using (public.commercial_ancestor_access(company_id, to_jsonb(order_venduto_eccezioni.*)));

comment on table public.order_venduto_eccezioni is
  'Venduto delle fasi oltre contratto e varianti: chi l''ha confermato, quando, di quanto e perché; e il venduto lasciato da scrivere alla creazione della commessa.';

-- ── Il limite ───────────────────────────────────────────────────────────────────────────────
-- La stessa somma di commessa_iva.valore_commessa.
create or replace function private.commessa_limite_venduto(p_order uuid)
returns numeric language sql stable security definer set search_path = '' as $f$
  select coalesce(o.total_amount, 0) + coalesce((
           select sum(v.impatto_economico) from public.ordini_variazione v
            where v.order_id = o.id and v.status = 'approvato'), 0)
    from public.orders o where o.id = p_order
$f$;

-- Quanto questa transazione ha aggiunto (o tolto) al venduto delle fasi di una commessa.
create or replace function private.venduto_fasi_movimento(p_order uuid, p_importo numeric)
returns void language plpgsql set search_path = '' as $f$
declare
  v jsonb := coalesce(nullif(current_setting('eic.venduto_fasi', true), ''), '{}')::jsonb;
begin
  if p_order is null or coalesce(p_importo, 0) = 0 then return; end if;
  perform set_config('eic.venduto_fasi',
    jsonb_set(v, array[p_order::text], to_jsonb(coalesce((v->>p_order::text)::numeric, 0) + p_importo))::text, true);
end
$f$;

-- Rimette nel limite le fasi appena create. Fino a un euro è un arrotondamento e lo assorbe la
-- fase più grande; oltre, non si sa a quale fase togliere e il venduto resta da scrivere.
create or replace function private.venduto_fasi_rientra(p_order uuid, p_fasi uuid[] default null)
returns void language plpgsql security definer set search_path = '' as $f$
declare
  v_limite numeric := private.commessa_limite_venduto(p_order);
  v_totale numeric;
  v_eccesso numeric;
  v_azienda uuid;
begin
  select coalesce(sum(importo_venduto), 0) into v_totale from public.order_work_phases where order_id = p_order;
  v_eccesso := v_totale - v_limite;
  if v_eccesso is null or v_eccesso <= 0.01 then return; end if;
  if v_eccesso <= 1 then
    update public.order_work_phases f set importo_venduto = f.importo_venduto - v_eccesso
     where f.id = (select g.id from public.order_work_phases g
                    where g.order_id = p_order and (p_fasi is null or g.id = any (p_fasi)) and g.importo_venduto > v_eccesso
                    order by g.importo_venduto desc, g.id limit 1);
    if found then return; end if;
  end if;
  update public.order_work_phases f set importo_venduto = null
   where f.order_id = p_order and (p_fasi is null or f.id = any (p_fasi)) and f.importo_venduto is not null;
  if not found then return; end if;
  select company_id into v_azienda from public.orders where id = p_order;
  insert into public.order_venduto_eccezioni
    (company_id, order_id, tipo, venduto_totale, limite, eccedenza, motivo, autore, autore_nome)
  values (v_azienda, p_order, 'creazione', v_totale, v_limite, v_eccesso,
          'Le fasi superavano contratto e varianti: il venduto è rimasto da ripartire.', (select auth.uid()),
          (select nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') from public.profiles p where p.id = (select auth.uid())));
end
$f$;

-- ── La regola ───────────────────────────────────────────────────────────────────────────────
create or replace function private.venduto_fasi_verifica(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $f$
declare
  v_mosso numeric := (coalesce(nullif(current_setting('eic.venduto_fasi', true), ''), '{}')::jsonb ->> p_order::text)::numeric;
  v_azienda uuid;
  v_creata timestamptz;
  v_totale numeric;
  v_limite numeric;
begin
  if coalesce(v_mosso, 0) <= 0 then return; end if;
  select company_id, created_at into v_azienda, v_creata from public.orders where id = p_order for no key update;
  if not found then return; end if;
  -- Dopo il blocco, una lettura nuova: vede anche chi ha appena finito.
  select coalesce(sum(importo_venduto), 0) into v_totale from public.order_work_phases where order_id = p_order;
  v_limite := private.commessa_limite_venduto(p_order);
  if v_totale <= v_limite + 0.01 then return; end if;
  -- Confermata a mano in questa stessa transazione, per almeno questo totale.
  if exists (select 1 from public.order_venduto_eccezioni e
              where e.order_id = p_order and e.tipo = 'conferma'
                and e.created_at = transaction_timestamp() and e.venduto_totale >= v_totale) then
    return;
  end if;
  if v_creata = transaction_timestamp() then
    perform private.venduto_fasi_rientra(p_order);
    return;
  end if;
  -- Gli importi li legge solo chi li può vedere (le chiamate senza utente sono del servizio).
  if (select auth.uid()) is null
     or public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', v_azienda) then
    raise exception using errcode = 'EC001',
      message = format('Il venduto delle fasi (%s €) supera contratto e varianti approvate (%s €) di %s €. Riduci gli importi, approva la variante, oppure modifica il venduto della fase e conferma il superamento con un motivo.',
        private.importo_italiano(v_totale), private.importo_italiano(v_limite), private.importo_italiano(v_totale - v_limite)),
      detail = jsonb_build_object('venduto', v_totale, 'limite', v_limite, 'eccedenza', v_totale - v_limite)::text;
  end if;
  raise exception 'Il venduto delle fasi supera contratto e varianti approvate. Chiedi a chi gestisce gli importi della commessa.'
    using errcode = 'EC001';
end
$f$;

-- 1234567.8 → 1.234.567,80, senza dipendere dalla lingua del server.
create or replace function private.importo_italiano(p numeric)
returns text language sql immutable set search_path = '' as $f$
  select translate(to_char(round(coalesce(p, 0), 2), 'FM999,999,999,999,990.00'), '.,', ',.')
$f$;

create or replace function private.tg_venduto_fasi_movimento()
returns trigger language plpgsql set search_path = '' as $f$
begin
  if tg_op <> 'INSERT' then perform private.venduto_fasi_movimento(old.order_id, -coalesce(old.importo_venduto, 0)); end if;
  if tg_op <> 'DELETE' then perform private.venduto_fasi_movimento(new.order_id, coalesce(new.importo_venduto, 0)); end if;
  return null;
end
$f$;

create or replace function private.tg_venduto_fasi_verifica()
returns trigger language plpgsql security definer set search_path = '' as $f$
begin
  perform private.venduto_fasi_verifica(new.order_id);
  return null;
end
$f$;

drop trigger if exists venduto_fasi_movimento_righe on public.order_work_phases;
create trigger venduto_fasi_movimento_righe after insert or delete on public.order_work_phases
  for each row execute function private.tg_venduto_fasi_movimento();
drop trigger if exists venduto_fasi_movimento_importo on public.order_work_phases;
create trigger venduto_fasi_movimento_importo after update on public.order_work_phases
  for each row when (old.importo_venduto is distinct from new.importo_venduto or old.order_id is distinct from new.order_id)
  execute function private.tg_venduto_fasi_movimento();

-- Una cancellazione può solo ridurre (importo_venduto non è mai negativo): non si controlla.
drop trigger if exists venduto_fasi_limite_nuove on public.order_work_phases;
create constraint trigger venduto_fasi_limite_nuove after insert on public.order_work_phases
  deferrable initially deferred for each row when (new.importo_venduto > 0)
  execute function private.tg_venduto_fasi_verifica();
drop trigger if exists venduto_fasi_limite_importo on public.order_work_phases;
create constraint trigger venduto_fasi_limite_importo after update on public.order_work_phases
  deferrable initially deferred for each row
  when (new.importo_venduto > 0 and (old.importo_venduto is distinct from new.importo_venduto or old.order_id is distinct from new.order_id))
  execute function private.tg_venduto_fasi_verifica();

-- ── La modifica a mano, confermata ──────────────────────────────────────────────────────────
create or replace function private.venduto_fasi_conferma(p_fase uuid, p_prima numeric, p_motivo text)
returns numeric language plpgsql security definer set search_path = '' as $f$
declare
  v_utente uuid := (select auth.uid());
  f public.order_work_phases;
  v_totale numeric;
  v_limite numeric;
begin
  select * into f from public.order_work_phases where id = p_fase;
  if v_utente is null or f.id is null or public.utente_bloccato()
     or not public.has_permission_for_company(v_utente, 'can_edit_orders', f.company_id)
     or not public.has_permission_for_company(v_utente, 'can_view_order_amounts', f.company_id) then
    raise exception 'Il venduto oltre contratto lo conferma solo chi ha i permessi «Ordini e Commesse» e «Venduto e importi».' using errcode = '42501';
  end if;
  perform 1 from public.orders where id = f.order_id for no key update;
  select coalesce(sum(importo_venduto), 0) into v_totale from public.order_work_phases where order_id = f.order_id;
  v_limite := private.commessa_limite_venduto(f.order_id);
  if v_totale <= v_limite + 0.01 then return 0; end if;
  insert into public.order_venduto_eccezioni
    (company_id, order_id, phase_id, tipo, fase_nome, importo_prima, importo_dopo, venduto_totale, limite, eccedenza, motivo, autore, autore_nome)
  values (f.company_id, f.order_id, f.id, 'conferma', f.name, p_prima, f.importo_venduto, v_totale, v_limite, v_totale - v_limite, p_motivo, v_utente,
          (select nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') from public.profiles p where p.id = v_utente));
  return v_totale - v_limite;
end
$f$;

-- Coi permessi di chi chiama: la modifica della fase passa dalle regole di sempre.
create or replace function public.fase_venduto_oltre_contratto(p_fase_id uuid, p_importo numeric, p_motivo text)
returns jsonb language plpgsql set search_path = '' as $f$
declare
  v_motivo text := left(btrim(coalesce(p_motivo, '')), 500);
  v_prima numeric;
  v_id uuid;
begin
  if length(v_motivo) < 3 then
    raise exception 'Scrivi il motivo del superamento.' using errcode = '22023';
  end if;
  if p_importo is null or p_importo < 0 or p_importo > 999999999999 then
    raise exception 'Importo non valido.' using errcode = '22023';
  end if;
  v_prima := private.fase_importo_venduto(p_fase_id);
  update public.order_work_phases set importo_venduto = round(p_importo, 2), updated_at = now()
   where id = p_fase_id returning id into v_id;
  if v_id is null then
    raise exception 'Fase non modificata: non hai il permesso o è stata tolta.' using errcode = '42501';
  end if;
  return jsonb_build_object('eccedenza', private.venduto_fasi_conferma(p_fase_id, v_prima, v_motivo));
end
$f$;

revoke all on function private.commessa_limite_venduto(uuid) from public, anon, authenticated;
revoke all on function private.venduto_fasi_movimento(uuid, numeric) from public, anon;
revoke all on function private.venduto_fasi_rientra(uuid, uuid[]) from public, anon;
revoke all on function private.venduto_fasi_verifica(uuid) from public, anon;
revoke all on function private.importo_italiano(numeric) from public, anon;
revoke all on function private.tg_venduto_fasi_movimento() from public, anon, authenticated;
revoke all on function private.tg_venduto_fasi_verifica() from public, anon, authenticated;
revoke all on function private.venduto_fasi_conferma(uuid, numeric, text) from public, anon;
revoke all on function public.fase_venduto_oltre_contratto(uuid, numeric, text) from public, anon;
grant execute on function private.venduto_fasi_movimento(uuid, numeric) to authenticated, service_role;
-- La usa la copia «coi permessi di chi chiama» di commessa_lavorazioni_dal_computo.
grant execute on function private.venduto_fasi_rientra(uuid, uuid[]) to authenticated, service_role;
grant execute on function private.venduto_fasi_verifica(uuid) to authenticated, service_role;
grant execute on function private.venduto_fasi_conferma(uuid, numeric, text) to authenticated;
grant execute on function public.fase_venduto_oltre_contratto(uuid, numeric, text) to authenticated;

-- ── Le tre funzioni che ragionavano da sole ─────────────────────────────────────────────────
do $patch$
declare
  v_def text;
  v_nuova text;
  v_da text;
  v_nome text;
begin
  -- Variante approvata: il limite sale della stessa cifra della fase. Su una commessa già
  -- oltre l'eccesso non aumenta, e l'approvazione non si deve fermare.
  v_def := pg_get_functiondef('public.variante_crea_lavori(uuid)'::regprocedure);
  if strpos(v_def, 'venduto_fasi_movimento') = 0 then
    v_da := 'select coalesce(max(position), -1) + 1 into v_pos_sotto from public.order_work_subphases where phase_id = v_fase;';
    if (length(v_def) - length(replace(v_def, v_da, ''))) <> length(v_da) then
      raise exception 'variante_crea_lavori: corpo inatteso';
    end if;
    -- L'aumento si annulla nel conto della transazione solo se è entrato davvero.
    v_nuova := replace(v_def, v_da,
      '-- Aumento coperto dalla variante stessa: non conta per il limite (20291229100000).' || chr(10) ||
      '  perform private.venduto_fasi_movimento(v.order_id, -greatest(v.impatto_economico, 0))' || chr(10) ||
      '     from public.order_work_phases f where f.id = v_fase and f.importo_venduto is not null;' || chr(10) || chr(10) ||
      '  ' || v_da);
    execute v_nuova;
  end if;

  -- Silvio: con contratto a zero scriveva tutto, con un euro di scarto passava.
  v_def := pg_get_functiondef('public._silvio_aggiungi(public.commessa_bozze, uuid)'::regprocedure);
  if strpos(v_def, 'venduto_fasi_rientra') = 0 then
    v_da := 'if coalesce(v_totale, 0) = 0 or v_somma <= v_totale + 1 then';
    if (length(v_def) - length(replace(v_def, v_da, ''))) <> length(v_da) then
      raise exception '_silvio_aggiungi: confronto col contratto inatteso';
    end if;
    v_nuova := replace(v_def, v_da, 'if v_somma <= private.commessa_limite_venduto(p_order) + 1 then');
    v_da := 'where f.id = x.phase_id and f.importo_venduto is null and x.somma >= 0;';
    if (length(v_nuova) - length(replace(v_nuova, v_da, ''))) <> length(v_da) then
      raise exception '_silvio_aggiungi: scrittura del venduto inattesa';
    end if;
    v_nuova := replace(v_nuova, v_da, v_da || chr(10) || '        perform private.venduto_fasi_rientra(p_order, v_fasi_con_voci);');
    execute v_nuova;
  end if;

  -- Prime lavorazioni dal computo (la commessa non ne ha ancora): parte subito dopo la creazione,
  -- in un'altra transazione. Con un contratto scontato rispetto al computo si fermava tutto: le
  -- lavorazioni nascono lo stesso e il venduto che non ci sta resta da scrivere, nel registro.
  -- Il corpo sta in due funzioni private col numero dell'oid, diverso in ogni database.
  v_da := substring((select prosrc from pg_proc where oid = 'public.commessa_lavorazioni_dal_computo(uuid, uuid, jsonb)'::regprocedure)
                    from 'commercial_guard_rpc_([0-9]+)');
  foreach v_nome in array case when v_da is null then array['public.commessa_lavorazioni_dal_computo']
      else array['private.commercial_raw_rpc_' || v_da, 'private.commercial_rls_rpc_' || v_da] end loop
    v_def := pg_get_functiondef((v_nome || '(uuid, uuid, jsonb)')::regprocedure);
    continue when strpos(v_def, 'venduto_fasi_rientra') > 0;
    foreach v_da in array array['v_con_costo integer := 0;', 'where id = v_fase and importo_venduto is null;', 'return jsonb_build_object(''fasi'', v_fasi,'] loop
      if (length(v_def) - length(replace(v_def, v_da, ''))) <> length(v_da) then
        raise exception 'commessa_lavorazioni_dal_computo: corpo inatteso (%)', v_da;
      end if;
    end loop;
    v_nuova := replace(v_def, 'v_con_costo integer := 0;', 'v_con_costo integer := 0;' || chr(10) || '  v_scritte uuid[] := ''{}'';');
    v_nuova := replace(v_nuova, 'where id = v_fase and importo_venduto is null;',
      'where id = v_fase and importo_venduto is null;' || chr(10) || '    if found then v_scritte := v_scritte || v_fase; end if;');
    v_nuova := replace(v_nuova, 'return jsonb_build_object(''fasi'', v_fasi,',
      'perform private.venduto_fasi_rientra(p_order_id, v_scritte);' || chr(10) || '  return jsonb_build_object(''fasi'', v_fasi,');
    execute v_nuova;
  end loop;
end
$patch$;

notify pgrst, 'reload schema';

-- ── Per tornare indietro (senza perdere dati) ───────────────────────────────────────────────
-- Spegnere solo il blocco, subito:
--   drop trigger if exists venduto_fasi_limite_nuove on public.order_work_phases;
--   drop trigger if exists venduto_fasi_limite_importo on public.order_work_phases;
-- Le altre funzioni restano innocue. variante_crea_lavori, _silvio_aggiungi e
-- commessa_lavorazioni_dal_computo di prima sono in 20281215100000, 20281112150000 e 20290418230000. Il registro order_venduto_eccezioni si conserva.
