-- La merce consegnata dal fornitore in cantiere che torna in magazzino: il suo costo la segue
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- Quella merce pesa sulla commessa con la fattura del fornitore (company_costs). Se ne rientra una parte, la sua
-- quota passa dalla commessa al magazzino (quota_magazzino, la stessa che si sceglie dividendo la fattura): margine,
-- costi aziendali e cruscotti tornano da soli e la merce, usata altrove, non si paga due volte.
--
-- La fattura arriva spesso settimane dopo. Perciò il rientro ricorda le RIGHE DI BOLLA da cui viene, e la quota si
-- ricalcola quando: la fattura viene registrata o collegata alla bolla, arriva o cambia il prezzo di una riga,
-- cambia l'importo del costo (nota di credito), o la fattura viene assegnata alla commessa.
--   · Finché la fattura non c'è, la commessa non ha quel costo e non si toglie niente: mai un costo negativo.
--   · Il magazzino riprende lo stesso prezzo: ciò che esce dalla commessa è ciò che entra in giacenza.
--   · Mai più di quanto la fattura pesa su quella commessa.
--   · Un avanzo «senza valore» (sacco aperto, spezzone, pezzo su misura) entra a 0 € su un articolo di recupero a parte,
--     e il suo costo resta sulla commessa.
--   · Chi, dopo, divide la fattura a mano ha l'ultima parola: quei rientri non la toccano più.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table if not exists private.avanzi_cantiere (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  movimento_id uuid not null references public.warehouse_movements(id) on delete cascade,
  ddt_riga_id uuid not null references public.ddt_righe(id) on delete cascade,
  quantita numeric not null check (quantita > 0),           -- nell'unità della bolla
  quantita_magazzino numeric not null check (quantita_magazzino > 0), -- nell'unità dell'articolo
  manuale boolean not null default false,
  senza_valore boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists avanzi_cantiere_riga on private.avanzi_cantiere(ddt_riga_id);
create index if not exists avanzi_cantiere_movimento on private.avanzi_cantiere(movimento_id);
create index if not exists avanzi_cantiere_ordine on private.avanzi_cantiere(order_id);
create index if not exists avanzi_cantiere_azienda on private.avanzi_cantiere(company_id);
comment on table private.avanzi_cantiere is 'Da quali righe di bolla viene la merce rientrata dal cantiere. manuale = la fattura è stata poi divisa a mano: non si ricalcola.';

-- Gli avanzi entrati a 0 €: l'articolo di recupero e, se la merce era uscita dal magazzino, da quale articolo e voce.
create table if not exists private.avanzi_recupero (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  movimento_id uuid not null references public.warehouse_movements(id) on delete cascade,
  stock_recupero uuid not null references public.warehouse_stock(id) on delete cascade,
  stock_origine uuid references public.warehouse_stock(id) on delete cascade,
  order_item_id uuid references public.order_items(id) on delete set null,
  quantita numeric not null check (quantita > 0)
);
create index if not exists avanzi_recupero_ordine on private.avanzi_recupero(order_id, stock_origine);
create index if not exists avanzi_recupero_movimento on private.avanzi_recupero(movimento_id);
create index if not exists avanzi_recupero_articolo on private.avanzi_recupero(stock_recupero);
create index if not exists avanzi_recupero_origine on private.avanzi_recupero(stock_origine);
create index if not exists avanzi_recupero_voce on private.avanzi_recupero(order_item_id);
create index if not exists avanzi_recupero_azienda on private.avanzi_recupero(company_id);

-- «base» = la divisione senza i rientri; «applicata» = quella scritta sul costo. Se sul costo ce n'è un'altra, l'ha scelta una persona.
create table if not exists private.avanzi_riparti (
  cost_id uuid primary key references public.company_costs(id) on delete cascade,
  fattura_id uuid not null references public.fatture_ricevute(id) on delete cascade,
  base jsonb not null,
  applicata jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists avanzi_riparti_fattura on private.avanzi_riparti(fattura_id);
alter table private.avanzi_cantiere enable row level security;
alter table private.avanzi_riparti enable row level security;
alter table private.avanzi_recupero enable row level security;
revoke all on private.avanzi_recupero, private.avanzi_cantiere, private.avanzi_riparti from public, anon, authenticated;

create or replace function private.avanzi_riparto_attuale(c public.company_costs)
returns jsonb language sql immutable set search_path to '' as $f$
  select jsonb_build_object('order_id', c.order_id, 'allocations', coalesce(c.allocations, '[]'::jsonb),
    'quota_magazzino', nullif(c.quota_magazzino, 0), 'quota_magazzino_righe', c.quota_magazzino_righe)
$f$;

-- La fattura che paga una riga di bolla: quella che le ha dato il prezzo, altrimenti la prima collegata.
create or replace function private.avanzi_fattura_della_riga(p_riga uuid)
returns uuid language sql stable security definer set search_path to '' as $f$
  select f.id from public.ddt_righe r
    join public.fattura_ddt l on l.ddt_ricezione_id = r.ddt_ricezione_id and l.company_id = r.company_id
    join public.fatture_ricevute f on f.id = l.fattura_ricevuta_id and f.company_id = r.company_id
   where r.id = p_riga and not public.e_nota_credito_ricevuta(f.tipo_documento)
     and coalesce(f.stato, '') not in ('rifiutata', 'scartata', 'annullata', 'eliminata')
   order by exists (select 1 from public.ddt_valorizzazioni v where v.riga_id = r.id and v.fattura_id = f.id) desc,
     f.data_fattura nulls last, f.id limit 1
$f$;

-- Dalla divisione «p_base» toglie a ogni commessa ciò che è rientrato e lo mette in quota magazzino.
create or replace function private.avanzi_su_costo(p_fattura uuid, p_base jsonb, p_importo numeric)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare
  v_quote jsonb; v_nuove jsonb := '[]'; v_resi jsonb; q jsonb; v_totale numeric := abs(coalesce(p_importo, 0));
  v_quota numeric; v_sposta numeric; v_mosso numeric := 0;
begin
  if v_totale <= 0 or p_base is null then return p_base; end if;
  select jsonb_object_agg(z.order_id, z.valore) into v_resi from (
    select a.order_id, round(sum(a.quantita * r.prezzo_unitario), 2) as valore
      from public.fattura_ddt l
      join public.ddt_righe r on r.ddt_ricezione_id = l.ddt_ricezione_id and r.prezzo_unitario > 0
      join private.avanzi_cantiere a on a.ddt_riga_id = r.id and not a.manuale and not a.senza_valore
     where l.fattura_ricevuta_id = p_fattura and private.avanzi_fattura_della_riga(r.id) = p_fattura
     group by a.order_id) z;
  if v_resi is null then return p_base; end if;

  v_quote := case when jsonb_array_length(coalesce(nullif(p_base->'allocations', 'null'::jsonb), '[]'::jsonb)) > 0 then p_base->'allocations'
    when p_base->>'order_id' is not null then jsonb_build_array(jsonb_build_object('order_id', p_base->>'order_id', 'importo', v_totale, 'pct', 100))
    else '[]'::jsonb end;
  for q in
    select e.value || jsonb_build_object('importo', abs(c.importo))
      from private.ce_quote_attive(v_totale, v_quote) c
      join lateral (select x.value from jsonb_array_elements(v_quote) x where x.value->>'order_id' = c.order_id::text limit 1) e on true
  loop
    v_quota := (q->>'importo')::numeric;
    v_sposta := least(coalesce((v_resi->>(q->>'order_id'))::numeric, 0), v_quota);
    v_mosso := v_mosso + v_sposta;
    v_resi := v_resi || jsonb_build_object(q->>'order_id', coalesce((v_resi->>(q->>'order_id'))::numeric, 0) - v_sposta);
    if v_quota - v_sposta > 0 then
      v_nuove := v_nuove || jsonb_build_array(q || jsonb_build_object('importo', v_quota - v_sposta, 'pct', round((v_quota - v_sposta) / v_totale * 100, 4)));
    end if;
  end loop;
  if v_mosso <= 0 then return p_base; end if;
  return p_base || jsonb_build_object('order_id', null, 'allocations', v_nuove,
    'quota_magazzino', coalesce((p_base->>'quota_magazzino')::numeric, 0) + v_mosso);
end $f$;

create or replace function private.avanzi_ricorda(p_costo uuid, p_fattura uuid, p_base jsonb, p_applicata jsonb)
returns void language plpgsql security definer set search_path to '' as $f$
begin
  if p_base = p_applicata then
    delete from private.avanzi_riparti where cost_id = p_costo;
  else
    insert into private.avanzi_riparti(cost_id, fattura_id, base, applicata) values (p_costo, p_fattura, p_base, p_applicata)
      on conflict (cost_id) do update set fattura_id = excluded.fattura_id, base = excluded.base, applicata = excluded.applicata, updated_at = now();
  end if;
end $f$;

-- Rimette in pari una fattura coi rientri. Se la divide già l'automatismo delle bolle, ci pensa lui (qui sotto impara
-- a contare i rientri); altrimenti si parte dalla divisione scelta a mano.
create or replace function private.avanzi_allinea(p_fattura uuid)
returns text language plpgsql security definer set search_path to '' as $f$
declare
  v_esito text; c public.company_costs%rowtype; st private.avanzi_riparti%rowtype; v_costo uuid;
  v_attuale jsonb; v_base jsonb; v_prossimo jsonb;
begin
  v_esito := private.fattura_ddt_allinea(p_fattura);
  if v_esito is null or v_esito in ('allineata', 'da_completare', 'senza_costo') then return v_esito; end if;
  select company_cost_id into v_costo from public.fatture_ricevute where id = p_fattura;
  select * into st from private.avanzi_riparti where cost_id = v_costo;
  if st.cost_id is null and not exists (
    select 1 from public.fattura_ddt l join public.ddt_righe r on r.ddt_ricezione_id = l.ddt_ricezione_id
      join private.avanzi_cantiere a on a.ddt_riga_id = r.id and not a.manuale and not a.senza_valore where l.fattura_ricevuta_id = p_fattura) then return v_esito; end if;

  select * into c from public.company_costs where id = v_costo for update;
  -- Un costo che passa da un ordine, da una squadra esterna, da una fase o da più fatture si conta altrove.
  if not found or c.annullato_il is not null or c.purchase_order_id is not null or c.order_external_team_id is not null or c.order_work_phase_id is not null
    or exists (select 1 from public.fattura_ricevuta_ordini o where o.fattura_id = p_fattura)
    or exists (select 1 from public.fatture_ricevute f where f.company_cost_id = c.id and f.id <> p_fattura and not public.e_nota_credito_ricevuta(f.tipo_documento)) then
    return 'gestita_altrove';
  end if;
  v_attuale := private.avanzi_riparto_attuale(c);
  select * into st from private.avanzi_riparti where cost_id = c.id;
  if st.cost_id is null then
    v_base := v_attuale;
  elsif v_attuale = st.applicata then
    v_base := st.base;
  elsif exists (select 1 from private.fattura_ddt_ripartizioni p where p.cost_id = c.id and not p.bloccata and p.applicata = v_attuale) then
    v_base := v_attuale; -- «Dividi come le bolle»: la divisione riparte dalle bolle, i rientri restano.
  else
    -- Dopo i rientri qualcuno ha diviso la fattura a modo suo: vale la sua scelta, e i rientri già contati si fermano.
    update private.avanzi_cantiere a set manuale = true where not a.manuale and a.created_at <= st.updated_at
      and private.avanzi_fattura_della_riga(a.ddt_riga_id) = p_fattura;
    delete from private.avanzi_riparti where cost_id = c.id;
    v_base := v_attuale;
  end if;
  v_prossimo := private.avanzi_su_costo(p_fattura, v_base, c.amount);
  -- Prima si ricorda e poi si scrive: il trigger sul costo riconosce la nostra scrittura.
  perform private.avanzi_ricorda(c.id, p_fattura, v_base, v_prossimo);
  if v_prossimo = v_attuale then return 'allineata'; end if;
  update private.fattura_ddt_ripartizioni set applicata = v_prossimo, updated_at = now() where cost_id = c.id and not bloccata and applicata = v_attuale;
  update public.company_costs set order_id = (v_prossimo->>'order_id')::uuid, allocations = v_prossimo->'allocations',
    quota_magazzino = (v_prossimo->>'quota_magazzino')::numeric, updated_at = now() where id = c.id;
  return 'allineata';
end $f$;

-- Il prezzo di ciò che è rientrato, preso dalle sue righe di bolla. Se ne manca uno resta provvisorio.
create or replace function private.avanzi_valorizza(p_movimento uuid)
returns void language plpgsql security definer set search_path to '' as $f$
declare m public.warehouse_movements%rowtype; v_costo numeric; v_giorno date;
begin
  select case when bool_and(r.prezzo_unitario > 0) then round(sum(a.quantita * r.prezzo_unitario) / sum(a.quantita_magazzino), 4) end
    into v_costo from private.avanzi_cantiere a join public.ddt_righe r on r.id = a.ddt_riga_id where a.movimento_id = p_movimento and not a.senza_valore;
  if v_costo is null then return; end if;
  select * into m from public.warehouse_movements where id = p_movimento;
  -- Stesso ordine di blocco degli altri carichi: prima l'articolo, poi il movimento.
  perform 1 from public.warehouse_stock where id = m.stock_item_id for update;
  if m.unit_cost is not distinct from v_costo and not coalesce(m.costo_provvisorio, false) then return; end if;
  v_giorno := (m.created_at at time zone 'Europe/Rome')::date;
  -- Un periodo chiuso o stampato non si rivaluta.
  if exists (select 1 from public.contabilita_esercizi e where e.company_id = m.company_id and e.anno = extract(year from v_giorno)::integer
        and (e.chiuso_il is not null or v_giorno <= e.stampato_fino_al))
    or exists (select 1 from public.fiscalita_periodi p where p.company_id = m.company_id and p.mese = date_trunc('month', v_giorno)::date and p.stato = 'chiuso') then return; end if;
  update public.warehouse_movements set unit_cost = v_costo, costo_provvisorio = false where id = m.id;
  perform public.ddt_prezzo_stock(m.company_id, m.stock_item_id);
end $f$;

create or replace function private.avanzi_evento()
returns trigger language plpgsql security definer set search_path to '' as $f$
declare x uuid;
begin
  if tg_table_name = 'avanzi_cantiere' then
    -- Il carico è stato eliminato: il costo torna alla commessa.
    x := private.avanzi_fattura_della_riga(old.ddt_riga_id);
    if x is not null then perform private.avanzi_allinea(x); end if;
  elsif tg_table_name = 'ddt_righe' then
    for x in select distinct a.movimento_id from private.avanzi_cantiere a where a.ddt_riga_id = new.id order by 1 loop
      perform private.avanzi_valorizza(x);
    end loop;
    if found then
      x := private.avanzi_fattura_della_riga(new.id);
      if x is not null then perform private.avanzi_allinea(x); end if;
    end if;
  else
    for x in select distinct f.id from public.fatture_ricevute f
        join public.fattura_ddt l on l.fattura_ricevuta_id = f.id
        join public.ddt_righe r on r.ddt_ricezione_id = l.ddt_ricezione_id
        join private.avanzi_cantiere a on a.ddt_riga_id = r.id
       where f.company_cost_id = new.id order by 1 loop
      perform private.avanzi_allinea(x);
    end loop;
  end if;
  return null;
end $f$;

drop trigger if exists avanzi_prezzo_bolla on public.ddt_righe;
create trigger avanzi_prezzo_bolla after update of prezzo_unitario on public.ddt_righe
  for each row when (old.prezzo_unitario is distinct from new.prezzo_unitario) execute function private.avanzi_evento();
drop trigger if exists avanzi_carico_eliminato on private.avanzi_cantiere;
create trigger avanzi_carico_eliminato after delete on private.avanzi_cantiere for each row execute function private.avanzi_evento();
-- «z_»: dopo fattura_ddt_proteggi_scelta, che decide se la divisione è di una persona.
drop trigger if exists z_avanzi_costo on public.company_costs;
create trigger z_avanzi_costo after update of order_id, allocations, quota_magazzino, amount, annullato_il, purchase_order_id on public.company_costs
  for each row when ((old.order_id, old.allocations, old.quota_magazzino, old.amount, old.annullato_il, old.purchase_order_id)
    is distinct from (new.order_id, new.allocations, new.quota_magazzino, new.amount, new.annullato_il, new.purchase_order_id))
  execute function private.avanzi_evento();

-- Una nota di credito abbassa l'importo: la quota si ricalcola PRIMA del controllo che le quote non superino il costo,
-- altrimenti la nota verrebbe rifiutata.
create or replace function private.avanzi_importo_cambiato()
returns trigger language plpgsql security definer set search_path to '' as $f$
declare st private.avanzi_riparti%rowtype; v_nuovo jsonb; v_prima jsonb := private.avanzi_riparto_attuale(new);
begin
  if new.annullato_il is not null then return new; end if;
  select * into st from private.avanzi_riparti where cost_id = new.id;
  if not found or st.applicata <> v_prima then return new; end if;
  v_nuovo := private.avanzi_su_costo(st.fattura_id, st.base, new.amount);
  if v_nuovo = v_prima then return new; end if;
  update private.avanzi_riparti set applicata = v_nuovo, updated_at = now() where cost_id = new.id;
  update private.fattura_ddt_ripartizioni set applicata = v_nuovo, updated_at = now() where cost_id = new.id and not bloccata and applicata = v_prima;
  new.order_id := (v_nuovo->>'order_id')::uuid;
  new.allocations := v_nuovo->'allocations';
  new.quota_magazzino := (v_nuovo->>'quota_magazzino')::numeric;
  return new;
end $f$;
drop trigger if exists avanzi_importo_cambiato on public.company_costs;
create trigger avanzi_importo_cambiato before update of amount on public.company_costs
  for each row when (old.amount is distinct from new.amount) execute function private.avanzi_importo_cambiato();

-- Registrare una fattura o collegarla a una bolla conta anche i rientri già avvenuti.
create or replace function private.fattura_ddt_aggiorna_fattura()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if tg_table_name = 'fatture_ricevute' then
    perform private.avanzi_allinea(new.id);
  else
    if tg_op <> 'DELETE' then perform private.avanzi_allinea(new.fattura_ricevuta_id); end if;
    if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.fattura_ricevuta_id <> new.fattura_ricevuta_id) then perform private.avanzi_allinea(old.fattura_ricevuta_id); end if;
  end if;
  return null;
end $f$;

do $corpi$
declare c record; v_def text; v_nuova text; i int;
begin
  for c in select * from (values
    -- La divisione automatica dalle bolle tiene conto dei rientri.
    ('private.fattura_ddt_allinea(uuid)', array[
      'then piano->''costo'' else', 'then private.avanzi_su_costo(f.id,piano->''costo'',c.amount) else',
      '  if attuale=prossimo then return', '  perform private.avanzi_ricorda(c.id,f.id,case when (piano->>''completo'')::boolean then piano->''costo'' else prossimo end,prossimo);
  if attuale=prossimo then return']),
    -- Anche un rientro, quando il prezzo arriva dopo, rivaluta le uscite rimaste provvisorie.
    ('public.ddt_prezzo_stock(uuid,uuid)', array[
      'if m.consegna_ddt is not null then ha_carico_ddt:=true; end if;',
      'if m.consegna_ddt is not null or exists(select 1 from private.avanzi_cantiere av where av.movimento_id=m.id) then ha_carico_ddt:=true; end if;']),
    -- Un pezzo di recupero vale davvero 0 €: quando esce il suo costo non è «da definire».
    ('public.warehouse_movement_snapshot_unit_cost()', array[
      'and (v_da_definire or coalesce(new.unit_cost, 0) = 0) then',
      'and (v_da_definire or (coalesce(new.unit_cost, 0) = 0 and not exists (select 1 from private.avanzi_recupero a where a.stock_recupero = new.stock_item_id))) then']),
    -- La merce in attesa di fattura non comprende quella già tornata in magazzino, e una fattura divisa è «qui».
    ('public.commessa_merce_da_fatturare(uuid)', array[
      'coalesce(sum(coalesce(r.importo, r.quantita * r.prezzo_unitario)) filter (where not c.ha_fattura), 0)::numeric',
      'greatest(coalesce(sum(coalesce(r.importo, r.quantita * r.prezzo_unitario) - coalesce((select sum(a.quantita) from private.avanzi_cantiere a where a.ddt_riga_id = r.id and not a.senza_valore), 0) * coalesce(r.prezzo_unitario, 0)) filter (where not c.ha_fattura), 0), 0)::numeric',
      'and cc.order_id = p_order_id)', 'and (cc.order_id = p_order_id or cc.allocations @> jsonb_build_array(jsonb_build_object(''order_id'', p_order_id))
                        or exists (select 1 from private.avanzi_riparti ar where ar.cost_id = cc.id)))'])
  ) x(firma, cambi) loop
    if to_regprocedure(c.firma) is null then continue; end if;
    v_def := pg_get_functiondef(to_regprocedure(c.firma)); v_nuova := v_def;
    for i in 1 .. array_length(c.cambi, 1) by 2 loop
      if position(c.cambi[i + 1] in v_nuova) > 0 then continue; end if;
      if position(c.cambi[i] in v_nuova) = 0 then raise exception '% è cambiata: manca «%»', c.firma, left(c.cambi[i], 60); end if;
      v_nuova := replace(v_nuova, c.cambi[i], c.cambi[i + 1]);
    end loop;
    if v_nuova <> v_def then execute v_nuova; end if;
  end loop;
end $corpi$;

revoke all on function private.avanzi_riparto_attuale(public.company_costs), private.avanzi_fattura_della_riga(uuid), private.avanzi_su_costo(uuid, jsonb, numeric),
  private.avanzi_ricorda(uuid, uuid, jsonb, jsonb), private.avanzi_allinea(uuid), private.avanzi_valorizza(uuid), private.avanzi_evento(),
  private.avanzi_importo_cambiato(), private.fattura_ddt_aggiorna_fattura() from public, anon, authenticated;
