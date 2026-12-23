-- Il materiale usato in cantiere arriva ai costi con la sua lavorazione e, se l'ufficio lo
-- riconosce, con la sua riga di computo.
--
-- Il rapportino sa in che fase è stato usato il materiale (`materiali_usati[].fase_id`, 15.153
-- righe) e `materiali_da_regolarizzare` quella fase la restituisce già. Ma lo scarico di magazzino
-- che nasce da lì la buttava via: nasceva con `order_id` e basta. Due conseguenze, provate il
-- 09/12/2026 in transazioni annullate:
--
-- 1. Il costo arriva alla COMMESSA (costo_materiali_magazzino: 0 → 75,00 su DEMO2-0030) ma a
--    NESSUNA lavorazione, e nemmeno in «senza fase»: economiaFasi attribuisce per riga di computo,
--    e una riga che non c'è non si attribuisce. Il totale della commessa e la somma delle fasi non
--    tornano, senza che niente lo dica.
-- 2. L'unica chiave anti-duplicazione del sistema è `order_item_id` (costo_acquisti fa il join
--    `ON cop.order_item_id = wm.order_item_id`, e un NULL non si aggancia mai). Quindi lo stesso
--    materiale ordinato con un ODA e poi scritto a mano nel rapportino si paga DUE VOLTE. Nei dati
--    veri oggi non capita, ma niente lo impedisce.
--
-- Qui si aggiunge la colonna e la si riempie dove il dato c'è già. `order_item_id` sul movimento
-- esisteva: adesso chi scarica dal rapportino può passarlo, e da quel momento vale la regola di
-- v_ordine_marginalita — lo scarico di una riga già coperta da un ordine non si conta due volte.
-- Chi lo passa è il pannello, che propone la riga quando il nome somiglia (rigaDiContrattoSimile).
--
-- La colonna nuova va nel GRANT per colonna (authenticated ne ha 19 su 19): senza, un select("*")
-- dal browser fallirebbe per tutti.
--
-- Provato il 09/12/2026 su DEMO2-0025, impersonando un utente dell'ufficio, in transazioni
-- annullate: la fase del rapportino finisce sul movimento; una riga di contratto di un'ALTRA
-- commessa è rifiutata; una riga di questa commessa viene scritta. Un `fase_id` che non è un uuid
-- o non è più una fase della commessa lascia il movimento senza fase invece di rifiutarlo: il
-- costo deve passare comunque.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.warehouse_movements
  add column if not exists phase_id uuid references public.order_work_phases(id) on delete set null;

grant select, insert, update (phase_id) on public.warehouse_movements to authenticated;

-- I corpi sono due e uguali: quello con RLS (non definer) e quello legacy (definer). Si
-- sostituiscono entrambi, senza toccare la firma: `p_righe` è JSON, quindi l'`order_item_id`
-- nuovo entra per riga senza rifare la catena delle guardie.
do $migr$ begin
  -- Il numero è l'OID della funzione pubblica: cambia da database a database, quindi si calcola.
  execute replace($def$
create or replace function private.commercial_raw_rpc_@ID@(p_order_id uuid, p_righe jsonb)
returns integer language plpgsql security definer set search_path to '' as $fn$
declare
  v_company uuid; v_riga record; v_mat record; ws public.warehouse_stock; v_mov uuid; n integer := 0;
  v_fase uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id and o.deleted_at is null;
  if v_company is null or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.puo_vedere_commessa(p_order_id)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_company) then
    raise exception 'Non hai il permesso di scaricare il magazzino su questa commessa' using errcode = '42501';
  end if;
  if jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe) = 0 then
    raise exception 'Scegli almeno un materiale' using errcode = '22023';
  end if;
  for v_riga in select (e->>'rapportino_id')::uuid as rid, e->>'chiave' as chiave,
                       nullif(e->>'stock_item_id', '')::uuid as stock,
                       nullif(e->>'order_item_id', '')::uuid as riga_computo,
                       (e->>'quantita')::numeric as q
                  from jsonb_array_elements(p_righe) e loop
    select * into v_mat from public.materiali_da_regolarizzare(p_order_id) c where c.rapportino_id = v_riga.rid and c.chiave = v_riga.chiave limit 1;
    if v_mat.rapportino_id is null then continue; end if;
    if v_riga.q is null or v_riga.q <= 0 or v_riga.q <> trunc(v_riga.q) then
      raise exception 'Il magazzino conta pezzi interi: controlla la quantità di %', v_mat.nome using errcode = '22023';
    end if;
    -- La riga di computo la sceglie l'ufficio: deve essere di QUESTA commessa, o è un id di un'altra.
    if v_riga.riga_computo is not null and not exists (
         select 1 from public.order_items oi where oi.id = v_riga.riga_computo and oi.order_id = p_order_id) then
      raise exception 'La riga di contratto scelta per % non è di questa commessa', v_mat.nome using errcode = '42501';
    end if;
    -- La fase viene dal rapportino, non da chi scarica. Se non è più una fase di questa commessa
    -- (cancellata, o un dato vecchio) si lascia vuota invece di rifiutare: il costo deve passare.
    v_fase := null;
    if coalesce(v_mat.fase_id, '') ~ '^[0-9a-fA-F-]{36}$' then
      select f.id into v_fase from public.order_work_phases f
       where f.id = v_mat.fase_id::uuid and f.order_id = p_order_id;
    end if;
    select * into ws from public.warehouse_stock s where s.id = v_riga.stock and s.company_id = v_company for update;
    if ws.id is null then raise exception 'Scegli il prodotto di magazzino per %', v_mat.nome using errcode = '22023'; end if;
    if coalesce(ws.quantity, 0) < v_riga.q then
      raise exception 'Giacenza insufficiente per %: disponibili %, richiesti %', ws.name, coalesce(ws.quantity, 0), v_riga.q using errcode = '23514';
    end if;
    update public.warehouse_stock set quantity = quantity - v_riga.q, updated_at = now() where id = ws.id;
    insert into public.warehouse_movements (stock_item_id, order_item_id, phase_id, movement_type, quantity, notes, performed_by, order_id, company_id, warehouse_id)
    values (ws.id, v_riga.riga_computo, v_fase, 'scarico', v_riga.q, 'Dal rapportino del ' || to_char(v_mat.data_lavoro, 'DD/MM/YYYY') || ': ' || v_mat.nome, auth.uid(), p_order_id, v_company, ws.warehouse_id)
    returning id into v_mov;
    insert into public.rapportino_materiali_regolarizzati (rapportino_id, chiave, movimento_id, ignorato)
    values (v_riga.rid, v_riga.chiave, v_mov, false);
    n := n + 1;
  end loop;
  return n;
end;
$fn$
$def$, '@ID@', ('public.materiali_scarica_magazzino(uuid,jsonb)'::regprocedure::oid)::text);
end $migr$;

do $migr$ begin
  -- Il numero è l'OID della funzione pubblica: cambia da database a database, quindi si calcola.
  execute replace($def$
create or replace function private.commercial_rls_rpc_@ID@(p_order_id uuid, p_righe jsonb)
returns integer language plpgsql set search_path to '' as $fn$
declare
  v_company uuid; v_riga record; v_mat record; ws public.warehouse_stock; v_mov uuid; n integer := 0;
  v_fase uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id and o.deleted_at is null;
  if v_company is null or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.puo_vedere_commessa(p_order_id)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_company) then
    raise exception 'Non hai il permesso di scaricare il magazzino su questa commessa' using errcode = '42501';
  end if;
  if jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe) = 0 then
    raise exception 'Scegli almeno un materiale' using errcode = '22023';
  end if;
  for v_riga in select (e->>'rapportino_id')::uuid as rid, e->>'chiave' as chiave,
                       nullif(e->>'stock_item_id', '')::uuid as stock,
                       nullif(e->>'order_item_id', '')::uuid as riga_computo,
                       (e->>'quantita')::numeric as q
                  from jsonb_array_elements(p_righe) e loop
    select * into v_mat from public.materiali_da_regolarizzare(p_order_id) c where c.rapportino_id = v_riga.rid and c.chiave = v_riga.chiave limit 1;
    if v_mat.rapportino_id is null then continue; end if;
    if v_riga.q is null or v_riga.q <= 0 or v_riga.q <> trunc(v_riga.q) then
      raise exception 'Il magazzino conta pezzi interi: controlla la quantità di %', v_mat.nome using errcode = '22023';
    end if;
    if v_riga.riga_computo is not null and not exists (
         select 1 from public.order_items oi where oi.id = v_riga.riga_computo and oi.order_id = p_order_id) then
      raise exception 'La riga di contratto scelta per % non è di questa commessa', v_mat.nome using errcode = '42501';
    end if;
    v_fase := null;
    if coalesce(v_mat.fase_id, '') ~ '^[0-9a-fA-F-]{36}$' then
      select f.id into v_fase from public.order_work_phases f
       where f.id = v_mat.fase_id::uuid and f.order_id = p_order_id;
    end if;
    select * into ws from public.warehouse_stock s where s.id = v_riga.stock and s.company_id = v_company for update;
    if ws.id is null then raise exception 'Scegli il prodotto di magazzino per %', v_mat.nome using errcode = '22023'; end if;
    if coalesce(ws.quantity, 0) < v_riga.q then
      raise exception 'Giacenza insufficiente per %: disponibili %, richiesti %', ws.name, coalesce(ws.quantity, 0), v_riga.q using errcode = '23514';
    end if;
    update public.warehouse_stock set quantity = quantity - v_riga.q, updated_at = now() where id = ws.id;
    insert into public.warehouse_movements (stock_item_id, order_item_id, phase_id, movement_type, quantity, notes, performed_by, order_id, company_id, warehouse_id)
    values (ws.id, v_riga.riga_computo, v_fase, 'scarico', v_riga.q, 'Dal rapportino del ' || to_char(v_mat.data_lavoro, 'DD/MM/YYYY') || ': ' || v_mat.nome, auth.uid(), p_order_id, v_company, ws.warehouse_id)
    returning id into v_mov;
    insert into public.rapportino_materiali_regolarizzati (rapportino_id, chiave, movimento_id, ignorato)
    values (v_riga.rid, v_riga.chiave, v_mov, false);
    n := n + 1;
  end loop;
  return n;
end;
$fn$
$def$, '@ID@', ('public.materiali_scarica_magazzino(uuid,jsonb)'::regprocedure::oid)::text);
end $migr$;
