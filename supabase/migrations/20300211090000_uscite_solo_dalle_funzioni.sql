-- Uscite di magazzino: si scrivono solo dalle funzioni, e il costo sta solo sul movimento
-- ───────────────────────────────────────────────────────────────────────────────────────
-- 1. La tabella si legge e basta. Le registrazioni passano dalle funzioni, che girano da proprietario e
--    controllano permessi, giacenza e bolla: una scrittura diretta saltava tutto.
-- 2. La registrazione della prima versione si chiude: non guardava prenotazioni, matricole e doppio invio.
--    Le porte sono quattro: l'ingresso, il controllo in `public` e le due copie in `private`.
-- 3. Le uscite registrate prima portavano il costo d'acquisto nelle righe, come prezzo. Il costo è già sul
--    movimento, uguale: nelle righe diventa «da definire», come in quelle nuove. L'originale si conserva.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

revoke all on public.warehouse_uscite from anon;
revoke insert, update, delete, truncate, references, trigger on public.warehouse_uscite from authenticated;

do $$
declare
  v_firma constant text := '(uuid,jsonb,jsonb,jsonb,text)';
  v_api regprocedure := to_regprocedure('public.register_warehouse_uscita' || v_firma);
  v_n text; f regprocedure;
begin
  if v_api is null then return; end if;
  select substring(prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into v_n from pg_proc where oid = v_api;
  foreach f in array array[v_api,
    to_regprocedure('public.commercial_guard_rpc_' || v_n || v_firma),
    to_regprocedure('private.commercial_raw_rpc_' || v_n || v_firma),
    to_regprocedure('private.commercial_rls_rpc_' || v_n || v_firma)] loop
    if f is not null then execute format('revoke all on function %s from public, anon, authenticated', f); end if;
  end loop;
end $$;

create table if not exists private.warehouse_uscite_righe_originali (
  uscita_id uuid primary key references public.warehouse_uscite(id) on delete cascade,
  righe jsonb not null,
  salvata_il timestamptz not null default now()
);
alter table private.warehouse_uscite_righe_originali enable row level security;
revoke all on private.warehouse_uscite_righe_originali from public, anon, authenticated;
comment on table private.warehouse_uscite_righe_originali is
  'Righe delle uscite com''erano prima di togliere il costo d''acquisto. Solo per tornare indietro: nessuna funzione la legge.';

-- Si tocca un'uscita solo se il suo costo è davvero sui movimenti: altrimenti si perderebbe.
do $$
declare v_diverse integer;
begin
  create temp table da_pulire on commit drop as
    select u.id, u.righe, coalesce((select sum(coalesce((r->>'imponibile')::numeric, 0)) from jsonb_array_elements(u.righe) r), 0) as nelle_righe,
           coalesce((select sum(m.quantity * coalesce(m.unit_cost, 0)) from public.warehouse_movements m where m.uscita_id = u.id and m.movement_type = 'scarico'), 0) as sui_movimenti
      from public.warehouse_uscite u
     where jsonb_typeof(u.righe) = 'array' and exists (select 1 from jsonb_array_elements(u.righe) r
       where coalesce((r->>'prezzo_unitario')::numeric, 0) <> 0 or coalesce((r->>'imponibile')::numeric, 0) <> 0
          or coalesce((r->>'imposta')::numeric, 0) <> 0 or coalesce((r->>'totale_riga')::numeric, 0) <> 0);
  select count(*) into v_diverse from da_pulire where abs(nelle_righe - sui_movimenti) > 0.02;
  if v_diverse > 0 then raise exception 'Uscite col costo diverso dai movimenti: %. Vanno guardate prima.', v_diverse; end if;
  insert into private.warehouse_uscite_righe_originali(uscita_id, righe) select id, righe from da_pulire on conflict do nothing;
  update public.warehouse_uscite u set righe = private.righe_senza_prezzo(u.righe) from da_pulire d where d.id = u.id;
end $$;
