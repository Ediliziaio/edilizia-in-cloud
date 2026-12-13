-- Magazzino L7 — prezzo vero e quota a magazzino (07/12/2026).
--
-- Tre difetti, misurati prima di correggere:
--
-- 1. Il prezzo della fattura non arrivava MAI a una riga di bolla consegnata a
--    magazzino. private.ddt_piano_prezzi_riferimento rifiutava con «consegna» ogni
--    riga senza una consegna in cantiere (`if not ha_cantiere or …`): 55 consegne a
--    magazzino, zero valorizzate, giacenza ferma al medio 0 €. Conta solo che la
--    quantità consegnata torni e che le destinazioni siano valide, qualunque siano.
--    Nello stesso piano, le righe di testo con Quantita «0.00000000» (non vuota) e
--    totale zero erano scambiate per merce senza prezzo: «quantita_prezzo».
--
-- 2. public.ddt_prezzo_stock (che ricostruisce il medio ponderato quando cambia il
--    prezzo di una riga di bolla) si fermava se la bolla era stata confermata in un
--    giorno diverso da quello di arrivo: «la data effettiva di ricezione non
--    coincide con la registrazione». È il caso normale (e con L6 lo è ancora di
--    più). L'ambiguità vera è solo un'uscita dell'articolo fra l'arrivo e la
--    conferma: il controllo resta per quel caso.
--
-- 3. Il rincaro (S9) si valutava solo all'inserimento del carico, col prezzo della
--    bolla: quando il prezzo vero arrivava dalla fattura nessuno lo guardava.
--
-- B7 — quota a magazzino: fattura_ddt_allinea la calcola già, ma le fatture le cui
-- bolle sono state completate con operazioni massive non sono mai state
-- ricalcolate (0 € su tutti i costi). Si riallineano qui SOLO le fatture tutte a
-- magazzino: quelle che andrebbero su commesse cambierebbero il margine di una
-- commessa e restano a chi le gestisce.

-- 1. Piano dei prezzi -------------------------------------------------------------
do $$
declare
  f regprocedure := 'private.ddt_piano_prezzi_riferimento(uuid,integer)'::regprocedure;
  src text := pg_get_functiondef(f);
  a1 text := 'if not ha_cantiere or not destinazioni_valide or consegnata<>bolla.quantita then';
  b1 text := 'if not destinazioni_valide or consegnata<>bolla.quantita then';
  a2 text := 'if voce.q is null and voce.um is null and voce.totale=0 and cardinality(voce.codici)=0 then continue; end if;';
  b2 text := 'if coalesce(voce.quantita,0)=0 and voce.um is null and voce.totale=0 and cardinality(voce.codici)=0 then continue; end if;';
begin
  if position(a1 in src)>0 then src := replace(src, a1, b1);
  elsif position(b1 in src)=0 then raise exception 'ddt_piano_prezzi_riferimento: controllo consegna non riconosciuto';
  end if;
  if position(a2 in src)>0 then src := replace(src, a2, b2);
  elsif position(b2 in src)=0 then raise exception 'ddt_piano_prezzi_riferimento: righe di testo non riconosciute';
  end if;
  execute src;
end $$;

-- 2. Ricostruzione del medio ---------------------------------------------------------
do $$
declare
  f regprocedure := 'public.ddt_prezzo_stock(uuid,uuid)'::regprocedure;
  src text := pg_get_functiondef(f);
  a text := 'if m.consegna_ddt is not null and (m.data_ricezione_ddt is null or m.data_ricezione_ddt::date<>(m.created_at at time zone ''Europe/Rome'')::date) then';
  b text := 'if m.consegna_ddt is not null and (m.data_ricezione_ddt is null or (m.data_ricezione_ddt::date<>(m.created_at at time zone ''Europe/Rome'')::date and exists(select 1 from public.warehouse_movements z where z.stock_item_id=p_stock and z.company_id=p_company and z.movement_type=''scarico'' and z.created_at<m.created_at and (z.created_at at time zone ''Europe/Rome'')::date>=m.data_ricezione_ddt::date))) then';
begin
  if position(a in src)>0 then execute replace(src, a, b);
  elsif position(b in src)=0 then raise exception 'ddt_prezzo_stock: controllo data non riconosciuto';
  end if;
end $$;

-- 3. Rincaro anche quando arriva il prezzo vero ------------------------------------
create or replace function public.magazzino_annota_rincaro()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_medio_prima numeric;
  v_attivo boolean;
  v_soglia numeric;
  v_minimo numeric;
  ws record;
begin
  if new.movement_type <> 'carico'
     or not coalesce(new.valorizza_medio, true)
     or coalesce(new.quantity, 0) <= 0
     or coalesce(new.unit_cost, 0) <= 0
     or new.stock_item_id is null then
    if tg_op = 'UPDATE' then delete from public.warehouse_rincari where movement_id = new.id; end if;
    return null;
  end if;

  v_medio_prima := new.medio_prima;
  if coalesce(v_medio_prima, 0) <= 0 then
    return null;
  end if;

  select coalesce(g.rincaro_acquisti_enabled, true),
         coalesce(g.rincaro_soglia_perc, 15),
         coalesce(g.rincaro_minimo_euro, 50)
    into v_attivo, v_soglia, v_minimo
    from public.company_governance_settings g
   where g.company_id = new.company_id;
  if not found then
    -- Nessuna riga di impostazioni: valgono i valori di partenza.
    v_attivo := true; v_soglia := 15; v_minimo := 50;
  end if;
  if not v_attivo then
    return null;
  end if;

  if not public.magazzino_e_rincaro(v_medio_prima, new.unit_cost, new.quantity, v_soglia, v_minimo) then
    -- Il prezzo vero della fattura può smentire il rincaro letto sulla bolla.
    if tg_op = 'UPDATE' then delete from public.warehouse_rincari where movement_id = new.id; end if;
    return null;
  end if;

  select s.warehouse_id, s.supplier_id into ws
    from public.warehouse_stock s where s.id = new.stock_item_id;

  insert into public.warehouse_rincari (
    company_id, stock_item_id, movement_id, warehouse_id, supplier_id,
    quantita, prezzo_pagato, medio_prima, scostamento_perc, spesa_in_piu
  ) values (
    new.company_id, new.stock_item_id, new.id,
    coalesce(new.warehouse_id, ws.warehouse_id), ws.supplier_id,
    new.quantity, new.unit_cost, round(v_medio_prima, 4),
    round((new.unit_cost - v_medio_prima) / v_medio_prima * 100, 2),
    round(new.quantity * (new.unit_cost - v_medio_prima), 2)
  )
  on conflict (movement_id) do update set
    quantita = excluded.quantita,
    prezzo_pagato = excluded.prezzo_pagato,
    scostamento_perc = excluded.scostamento_perc,
    spesa_in_piu = excluded.spesa_in_piu;

  return null;
end;
$function$;

revoke all on function public.magazzino_annota_rincaro() from public, anon, authenticated;

drop trigger if exists trg_warehouse_movimento_rincaro_prezzo_vero on public.warehouse_movements;
create trigger trg_warehouse_movimento_rincaro_prezzo_vero
  after update of unit_cost on public.warehouse_movements
  for each row when (old.unit_cost is distinct from new.unit_cost)
  execute function public.magazzino_annota_rincaro();

-- 4. Riallineamenti (piccoli: decine di righe) --------------------------------------
do $$
declare r record; n_quote int := 0; n_coda int := 0; n_stock int := 0;
begin
  set local lock_timeout = '3s';
  set local statement_timeout = '60s';

  -- B7: fatture tutte a magazzino, costo mai ripartito, nessuna scelta manuale.
  for r in
    select f.id
      from public.fatture_ricevute f
      join public.company_costs c on c.id = f.company_cost_id and c.company_id = f.company_id
     where exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id = f.id)
       and not coalesce(f.aggancio_oda_manuale, false)
       and c.order_id is null
       and jsonb_array_length(coalesce(c.allocations, '[]'::jsonb)) = 0
       and coalesce(c.quota_magazzino, 0) = 0
       and not exists (select 1 from private.fattura_ddt_ripartizioni p where p.fattura_id = f.id)
     order by f.id
  loop
    if (select (p->>'completo')::boolean and jsonb_array_length(p->'quote') = 0 and (p->>'magazzino')::numeric > 0
          from (select private.fattura_ddt_piano(r.id) p) x) then
      if private.fattura_ddt_allinea(r.id) = 'allineata' then n_quote := n_quote + 1; end if;
    end if;
  end loop;

  -- I prezzi: si rimettono in coda le fatture rimaste ferme a un controllo che
  -- adesso può passare (ci pensa il cron ddt-prezzi-fatture, 12 al minuto).
  for r in
    select v.fattura_id
      from private.fattura_prezzi_verifiche v
     where v.prossima_verifica is null
       and coalesce(v.esito->>'stato', '') in ('da_verificare', 'parziale')
       and coalesce(v.esito->>'motivo', '') not in ('xml', 'fornitore', 'sconto_documento', 'divisa')
     order by v.fattura_id
  loop
    perform private.ddt_prezzi_accoda(r.fattura_id, null);
    n_coda := n_coda + 1;
  end loop;

  -- Gli articoli fermi per la sola data di conferma.
  for r in
    select s.id, s.company_id from public.warehouse_stock s
     where s.costo_ricalcolo_sospeso like 'la data effettiva di ricezione%'
     order by s.id
  loop
    perform public.ddt_prezzo_stock(r.company_id, r.id);
    n_stock := n_stock + 1;
  end loop;

  raise notice 'L7: quote a magazzino %, fatture in coda prezzi %, articoli ricalcolati %', n_quote, n_coda, n_stock;
end $$;
