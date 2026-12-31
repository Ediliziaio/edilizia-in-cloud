-- Uscite di magazzino, bolle e prelievi: le definizioni vere di produzione (31/12/2026), copie interne comprese.
-- Permessi e contorno sono finti e si comandano con le impostazioni `test.*`.
create role anon; create role authenticated; create role service_role;
create schema auth; create schema private;
grant usage on schema auth, public, private to anon, authenticated, service_role;
create type public.app_role as enum ('employee','company_admin','super_admin');

create table public.companies(id uuid primary key, magazzino_prelievo_conferma boolean);
create table public.profiles(id uuid primary key, company_id uuid, first_name text, last_name text);
create table public.warehouses(id uuid primary key, company_id uuid, name text, is_active boolean default true);
create table public.warehouse_sections(id uuid primary key, company_id uuid, warehouse_id uuid, name text);
create table public.staff_permissions(user_id uuid, company_id uuid, magazzino_campo text);
create table public.anagrafiche_native(id uuid primary key, company_id uuid, cliente_id uuid, ragione_sociale text, nome text, cognome text, partita_iva text,
  codice_fiscale text, indirizzo_via text, indirizzo_cap text, indirizzo_comune text, indirizzo_provincia text);
create table public.orders(id uuid primary key, company_id uuid, order_code text, customer_id uuid, deleted_at timestamptz, status text default 'in_corso',
  assigned_to uuid, destination_warehouse_id uuid, indirizzo_lavori text, work_address text);
create view public.orders_visibili as select * from public.orders;
create table public.warehouse_stock(id uuid primary key, company_id uuid, warehouse_id uuid, section_id uuid, name text, description text, internal_code text, barcode text,
  unita_misura text, tracking_mode text default 'fungible', quantity numeric check (quantity >= 0), quantity_reserved numeric default 0,
  quantity_available numeric generated always as (greatest(0::numeric, quantity - quantity_reserved)) stored,
  unit_cost numeric, prezzo_da_definire boolean default false, vat_rate numeric, updated_at timestamptz default now());
create table public.order_items(id uuid primary key, order_id uuid, stock_item_id uuid, status text, fulfillment_status text, quantity numeric, warehouse_reserved_quantity numeric);
create table public.stock_units(id uuid primary key default gen_random_uuid(), company_id uuid, stock_item_id uuid, warehouse_id uuid, serial_number text, status text default 'available',
  reserved_order_id uuid, reserved_order_item_id uuid, delivered_to_order_id uuid, delivered_order_item_id uuid, delivered_shipment_id uuid, delivered_at timestamptz, updated_at timestamptz);
create table public.warehouse_uscite(id uuid primary key default gen_random_uuid(), company_id uuid, warehouse_id uuid, numero text, numero_seq integer, anno integer, data date default current_date,
  destinatario_tipo text, customer_id uuid, order_id uuid, destinatario_libero jsonb, cliente_snapshot jsonb, vettore jsonb, note text, righe jsonb default '[]',
  stato text check (stato in ('registrata','ddt_creato','annullata')), documento_id uuid, created_by uuid, created_at timestamptz default now(), updated_at timestamptz default now());
create table public.warehouse_movements(id uuid primary key default gen_random_uuid(), stock_item_id uuid, order_item_id uuid, movement_type text, quantity numeric, notes text, performed_by uuid,
  created_at timestamptz default clock_timestamp(), order_id uuid, lot_number text, unit_cost numeric, company_id uuid, warehouse_id uuid, uscita_id uuid, rientro_commessa boolean default false,
  da_prelievo boolean default false, valorizza_medio boolean default true, medio_prima numeric, costo_provvisorio boolean default false, phase_id uuid, rendiconto_id uuid, consumo_id uuid);
create table public.warehouse_return_allocations(id uuid primary key default gen_random_uuid(), outbound_movement_id uuid not null references public.warehouse_movements(id),
  return_movement_id uuid not null references public.warehouse_movements(id), stock_unit_id uuid references public.stock_units(id), quantity numeric not null check (quantity > 0), unique(return_movement_id, outbound_movement_id));
create table public.warehouse_unit_exits(stock_unit_id uuid not null references public.stock_units(id), movement_id uuid not null references public.warehouse_movements(id),
  returned_by uuid references public.warehouse_movements(id), primary key(stock_unit_id, movement_id));
create unique index on public.warehouse_unit_exits(stock_unit_id) where returned_by is null;
create table public.warehouse_scan_events(company_id uuid, user_id uuid, warehouse_id uuid, scanned_code text, scan_type text, resolved_stock_item_id uuid, resolution_status text, order_id uuid, quantity numeric);
create table public.warehouse_operation_requests(company_id uuid, request_id uuid, actor_id uuid, operation text, payload jsonb, response jsonb, created_at timestamptz default now(), primary key(company_id, request_id));
create table public.documenti_fiscali(id uuid primary key default gen_random_uuid(), company_id uuid, tipo text, numero text, numero_progressivo integer, anno integer, data_emissione date, stato text,
  ordine_id uuid, anagrafica_id uuid, cliente_snapshot jsonb, righe jsonb, note_documento text, ddt_causale_trasporto text, ddt_aspetto_beni text, ddt_numero_colli integer, ddt_peso text,
  ddt_mezzo_trasporto text, ddt_porto text, ddt_vettore jsonb, ddt_indirizzo_consegna jsonb, ddt_fatturato boolean default false, ddt_fattura_id uuid, deleted_at timestamptz);
create table public.prelievi_campo(id uuid primary key default gen_random_uuid(), company_id uuid, warehouse_id uuid, order_id uuid, operaio_id uuid, data timestamptz default now(), righe jsonb default '[]',
  note text, stato text default 'richiesto', approvato_da uuid, approvato_at timestamptz, motivo_rifiuto text, created_at timestamptz default now(), ddt_richiesto boolean default false, documento_id uuid, documento_numero text);
create table public.order_work_phases(id uuid primary key, order_id uuid);
create table public.rapportino_materiali_regolarizzati(rapportino_id uuid, chiave text, movimento_id uuid, ignorato boolean, quantita_netta numeric, primary key(rapportino_id, chiave));
create table public.materiali_finti(rapportino_id uuid, chiave text, data_lavoro date, nome text, quantita numeric, unita text, fase_id text, fornitore text, provenienza text, order_id uuid);
create table public.rendiconti_giornalieri(id uuid primary key, order_id uuid, stato text, numero integer, data date);
create table public.appalto_rendiconto_righe(id uuid primary key default gen_random_uuid(), rendiconto_giornaliero_id uuid, order_id uuid, consumo_id uuid, prelievo_stock_id uuid, fase_id uuid,
  quantita numeric, unita_misura text, costo_interno numeric);
create table private.commercial_rpc_versions(signature text primary key, original_definition text);
create table private.commessa_importi_lettori_verificati(funzione text primary key, motivo text, verificato_il date, body_md5 text);

create function auth.uid() returns uuid stable language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function public.get_my_company_id() returns uuid stable security definer language sql as $$ select company_id from public.profiles where id = auth.uid() $$;
create function public.get_user_company_id(u uuid) returns uuid stable security definer language sql as $$ select company_id from public.profiles where id = u $$;
create function public.has_permission_for_company(u uuid, p text, c uuid) returns boolean stable security definer language sql as $$
  select exists(select 1 from public.profiles x where x.id = u and x.company_id = c) and strpos(coalesce(current_setting('test.negati', true), ''), p) = 0 $$;
create function public.has_permission(u uuid, p text) returns boolean stable language sql as $$ select public.has_permission_for_company(u, p, public.get_user_company_id(u)) $$;
create function public.e_super_admin_dentro(uuid) returns boolean stable language sql as $$ select false $$;
create function public.user_can_write_accountant_company(uuid) returns boolean stable language sql as $$ select false $$;
create function public.puo_gestire_documento_fiscale(uuid, text) returns boolean stable language sql as $$ select true $$;
create function public.can_see_order(o uuid, uuid, uuid) returns boolean stable language sql as $$ select strpos(coalesce(current_setting('test.commesse_nascoste', true), ''), o::text) = 0 $$;
create function public.puo_vedere_commessa(o uuid) returns boolean stable language sql as $$ select public.can_see_order(o, null, null) $$;
create function public.campo_lavoro_su_commessa(o uuid) returns boolean stable language sql as $$ select public.can_see_order(o, null, null) $$;
create function public.utente_bloccato() returns boolean stable language sql as $$ select false $$;
create function public.utente_e_cliente_esterno() returns boolean stable language sql as $$ select false $$;
create function public.utente_sola_lettura(uuid) returns boolean stable language sql as $$ select false $$;
create function public.fulfillment_status_holds_reserve(p text) returns boolean immutable language sql as $$ select p = 'received' $$;
create function private.authorization_magazzino_assert(uuid, text) returns void language sql as $$ select $$;
create function public.warehouse_location_access_v2(c uuid, w uuid) returns void language plpgsql as $$ begin
  if not exists(select 1 from public.warehouses where id = w and company_id = c) then raise exception 'Non sei assegnato a questo magazzino.' using errcode = '42501'; end if; end $$;
create function public.warehouse_location_access_v3(uuid, uuid) returns void language sql as $$ select public.warehouse_location_access_v2($1, $2) $$;
create function private.campo_magazzino_livello(c uuid) returns text stable language sql as $$ select case when c = public.get_my_company_id() then 'prelievi' else 'nessuno' end $$;
create function private.campo_magazzino_ubicazione(uuid, uuid) returns boolean stable language sql as $$ select true $$;
create function private.rendiconto_giornaliero_puo_scrivere(o uuid) returns uuid stable language sql as $$ select company_id from public.orders where id = o $$;
create function public.materiali_da_regolarizzare(p uuid) returns table(rapportino_id uuid, chiave text, data_lavoro date, nome text, quantita numeric, unita text, fase_id text, fornitore text, provenienza text)
  stable security definer language sql as $$ select m.rapportino_id, m.chiave, m.data_lavoro, m.nome, m.quantita, m.unita, m.fase_id, m.fornitore, m.provenienza from public.materiali_finti m
    where m.order_id = p and not exists(select 1 from public.rapportino_materiali_regolarizzati r where r.rapportino_id = m.rapportino_id and r.chiave = m.chiave) $$;
create function public.magazzino_prezzo_acquisto_riga(uuid, numeric) returns numeric stable language sql as $$ select null::numeric $$;
create function public.magazzino_medio_ponderato(g numeric, m numeric, e numeric, p numeric) returns numeric immutable language sql as $$
  select case when coalesce(e,0)<=0 or coalesce(p,0)<=0 then coalesce(m,0) when coalesce(g,0)<=0 or coalesce(m,0)<=0 then round(p,4) else round((g*m+e*p)/nullif(g+e,0),4) end $$;
create sequence public.numeri_ddt;
create function public.genera_numero_documento_native(uuid, text, integer) returns text language sql as $$ select 'DDT-'||$3||'-'||nextval('public.numeri_ddt') $$;

CREATE OR REPLACE FUNCTION public.unita_confrontabile(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case k
    when '' then 'pz' when 'pz.' then 'pz' when 'pezzi' then 'pz' when 'pezzo' then 'pz' when 'cad' then 'pz' when 'cad.' then 'pz' when 'n' then 'pz' when 'nr' then 'pz'
    when 'sacchi' then 'sacco' when 'confezioni' then 'confezione' when 'conf.' then 'confezione' when 'conf' then 'confezione' when 'rotoli' then 'rotolo' when 'secchi' then 'secchio'
    when 'bancali' then 'bancale' when 'm²' then 'mq' when 'm2' then 'mq' when 'm³' then 'mc' when 'm3' then 'mc'
    when 'litri' then 'l' when 'litro' then 'l' when 'corpo' then 'a corpo' when 'ac' then 'a corpo' when 'a.c.' then 'a corpo'
    else k end
  from (select lower(btrim(coalesce(p, ''))) k) x
$function$;
CREATE OR REPLACE FUNCTION public.ddt_unita(v text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
 select case lower(btrim(coalesce(v,''))) when 'm²' then 'mq' when 'm2' then 'mq' when 'm³' then 'mc' when 'm3' then 'mc' when 'm' then 'ml' when 'n' then 'pz' when 'nr' then 'pz' when 'n.' then 'pz' when 'pcs' then 'pz' when 'pezzi' then 'pz' else lower(btrim(coalesce(v,''))) end
$function$;
CREATE OR REPLACE FUNCTION public.warehouse_effective_reserve_v2(p_status text, p_quantity numeric, p_explicit numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN public.fulfillment_status_holds_reserve(p_status) THEN greatest(coalesce(p_explicit,p_quantity,0),0) ELSE 0 END
$function$;
CREATE OR REPLACE FUNCTION public.warehouse_access_v2(p_company uuid, p_permission text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_company IS NULL OR NOT (
    coalesce(public.has_permission_for_company(auth.uid(), p_permission, p_company), false)
    OR coalesce(public.e_super_admin_dentro(p_company), false)
  ) THEN RAISE EXCEPTION 'Operazione non autorizzata per questa azienda.' USING ERRCODE='42501'; END IF;
  IF p_permission='can_view_warehouse' THEN
    PERFORM private.authorization_magazzino_assert(p_company,'can_view_warehouse.1');
  END IF;
END $function$;
CREATE OR REPLACE FUNCTION public.warehouse_claim_v2(p_company uuid, p_request uuid, p_operation text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.warehouse_operation_requests;
BEGIN
  IF p_request IS NULL THEN RAISE EXCEPTION 'Manca la chiave della richiesta.' USING ERRCODE='22023'; END IF;
  INSERT INTO public.warehouse_operation_requests(company_id,request_id,actor_id,operation,payload)
    VALUES(p_company,p_request,auth.uid(),p_operation,p_payload) ON CONFLICT DO NOTHING;
  SELECT * INTO r FROM public.warehouse_operation_requests WHERE company_id=p_company AND request_id=p_request FOR UPDATE;
  IF r.actor_id IS DISTINCT FROM auth.uid() OR r.operation IS DISTINCT FROM p_operation OR r.payload IS DISTINCT FROM p_payload THEN
    RAISE EXCEPTION 'Chiave già usata per un’altra operazione o dati diversi.' USING ERRCODE='PT409';
  END IF;
  RETURN r.response;
END $function$;
CREATE OR REPLACE FUNCTION public.warehouse_reservation_guard_v2()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE old_id uuid; new_id uuid; old_qty numeric:=0; new_qty numeric:=0; sid uuid; delta numeric; w public.warehouse_stock;
  company uuid; old_company uuid;
BEGIN
  IF TG_OP<>'INSERT' THEN
    old_id:=OLD.stock_item_id;
    SELECT company_id INTO old_company FROM public.orders WHERE id=OLD.order_id;
    old_qty:=public.warehouse_effective_reserve_v2(OLD.fulfillment_status,OLD.quantity,OLD.warehouse_reserved_quantity);
  END IF;
  IF TG_OP<>'DELETE' THEN
    new_id:=NEW.stock_item_id;
    SELECT company_id INTO company FROM public.orders WHERE id=NEW.order_id;
    IF NEW.status='installato' THEN NEW.fulfillment_status:='delivered'; NEW.warehouse_reserved_quantity:=0; END IF;
    IF NEW.warehouse_reserved_quantity IS NOT NULL AND (
      NEW.warehouse_reserved_quantity::text IN ('NaN','Infinity','-Infinity') OR NEW.warehouse_reserved_quantity<0
      OR NEW.warehouse_reserved_quantity>coalesce(NEW.quantity,0)
    ) THEN RAISE EXCEPTION 'Quantità prenotata non valida.' USING ERRCODE='22023'; END IF;
    new_qty:=public.warehouse_effective_reserve_v2(NEW.fulfillment_status,NEW.quantity,NEW.warehouse_reserved_quantity);
  END IF;
  FOR sid IN SELECT id FROM public.warehouse_stock WHERE id IN (old_id,new_id) ORDER BY id FOR UPDATE LOOP
    SELECT * INTO w FROM public.warehouse_stock WHERE id=sid;
    IF (sid=old_id AND w.company_id IS DISTINCT FROM old_company) OR (sid=new_id AND w.company_id IS DISTINCT FROM company) THEN
      RAISE EXCEPTION 'Articolo di un’altra azienda.' USING ERRCODE='42501';
    END IF;
    IF sid=new_id AND (w.tracking_mode='serialized' OR public.unita_confrontabile(w.unita_misura)='pz') AND new_qty<>trunc(new_qty) THEN
      RAISE EXCEPTION 'Per questo articolo si prenotano unità intere.' USING ERRCODE='22023'; END IF;
    delta:=CASE WHEN sid=new_id THEN new_qty ELSE 0 END-CASE WHEN sid=old_id THEN old_qty ELSE 0 END;
    IF coalesce(w.quantity_reserved,0)+delta<0 OR coalesce(w.quantity_reserved,0)+delta>coalesce(w.quantity,0) THEN
      RAISE EXCEPTION 'Prenotazione non disponibile: liberi %, richiesti %.', w.quantity-w.quantity_reserved,delta USING ERRCODE='PT409';
    END IF;
    UPDATE public.warehouse_stock SET quantity_reserved=coalesce(quantity_reserved,0)+delta,updated_at=now() WHERE id=sid;
  END LOOP;
  IF new_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.warehouse_stock WHERE id=new_id) THEN
    RAISE EXCEPTION 'Articolo di magazzino non trovato.' USING ERRCODE='P0002';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.magazzino_valorizza_medio()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_giacenza numeric;
  v_medio numeric;
  v_nuovo numeric;
begin
  if new.movement_type <> 'carico'
     or not coalesce(new.valorizza_medio, true)
     or coalesce(new.quantity, 0) <= 0
     or coalesce(new.unit_cost, 0) <= 0
     or new.stock_item_id is null then
    return new;
  end if;

  select ws.unit_cost into v_medio
    from public.warehouse_stock ws
   where ws.id = new.stock_item_id
     for update;
  if not found then
    return new;
  end if;

  select coalesce(sum(case when m.movement_type = 'carico' then m.quantity else -m.quantity end), 0)
    into v_giacenza
    from public.warehouse_movements m
   where m.stock_item_id = new.stock_item_id;

  -- Congelato sulla riga: dopo l'aggiornamento della scheda il medio di prima
  -- non è più leggibile da nessuna parte, e l'AFTER ne ha bisogno.
  new.medio_prima := v_medio;

  v_nuovo := public.magazzino_medio_ponderato(v_giacenza, v_medio, new.quantity, new.unit_cost);

  if v_nuovo is not null and abs(v_nuovo - coalesce(v_medio, 0)) > 0.00005 then
    update public.warehouse_stock
       set unit_cost = v_nuovo, updated_at = now()
     where id = new.stock_item_id;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.warehouse_movement_snapshot_unit_cost()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_prezzo numeric;
  v_costo numeric;
  v_da_definire boolean;
  v_trovato boolean;
  v_fotografato boolean := false;
begin
  if new.unit_cost is null then
    if new.movement_type = 'carico'
       and new.order_item_id is not null
       and not coalesce(new.rientro_commessa, false) then
      v_prezzo := public.magazzino_prezzo_acquisto_riga(new.order_item_id, new.quantity);
      if coalesce(v_prezzo, 0) > 0 then
        new.unit_cost := round(v_prezzo, 4);
        return new;
      end if;
    end if;
  elsif new.movement_type is distinct from 'scarico' then
    return new;
  end if;

  select ws.unit_cost, coalesce(ws.prezzo_da_definire, false)
    into v_costo, v_da_definire
    from public.warehouse_stock ws
   where ws.id = new.stock_item_id
     and (new.company_id is null or ws.company_id = new.company_id);
  v_trovato := found;

  if new.unit_cost is null then
    new.unit_cost := v_costo;
    v_fotografato := true;
  end if;

  if v_trovato
     and new.movement_type = 'scarico'
     and not coalesce(new.rientro_commessa, false)
     and coalesce(new.valorizza_medio, true)
     and (v_fotografato or new.unit_cost is not distinct from v_costo)
     and (v_da_definire or coalesce(new.unit_cost, 0) = 0) then
    new.costo_provvisorio := true;
  end if;
  return new;
end;
$function$;
create function private.warehouse_effective_reserve_v2(text, numeric, numeric) returns numeric immutable security definer language sql as $$ select public.warehouse_effective_reserve_v2($1,$2,$3) $$;
create function private.warehouse_access_v2(uuid, text) returns void security definer language sql as $$ select public.warehouse_access_v2($1,$2) $$;
create function private.warehouse_claim_v2(uuid, uuid, text, jsonb) returns jsonb security definer language sql as $$ select public.warehouse_claim_v2($1,$2,$3,$4) $$;
create function private.warehouse_location_access_v2(uuid, uuid) returns void security definer language sql as $$ select public.warehouse_location_access_v2($1,$2) $$;
create function private.warehouse_location_access_v3(uuid, uuid) returns void security definer language sql as $$ select public.warehouse_location_access_v2($1,$2) $$;
create trigger prenotazioni before insert or update or delete on public.order_items for each row execute function public.warehouse_reservation_guard_v2();
create trigger a_costo before insert on public.warehouse_movements for each row execute function public.warehouse_movement_snapshot_unit_cost();
create trigger b_medio before insert on public.warehouse_movements for each row execute function public.magazzino_valorizza_medio();

-- I corpi veri, nelle due copie, e davanti lo smistamento.
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1242201(p_warehouse_id uuid, p_destinatario jsonb, p_scans jsonb, p_request_id uuid, p_vettore jsonb DEFAULT NULL::jsonb, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE company uuid; target_order public.orders; target_customer uuid;
  kind text:=coalesce(p_destinatario->>'tipo','libero'); replay jsonb; result jsonb;
  scan jsonb; item public.warehouse_stock; line public.order_items; unit public.stock_units;
  stock_id uuid; line_id uuid; qty numeric; requested numeric; own numeric; remaining numeric; take numeric;
  serial text; serials jsonb; movement uuid; exit_id uuid:=gen_random_uuid();
  seq integer; year integer:=extract(year from current_date); code text; lines jsonb:='[]'; n integer:=0; units integer:=0;
BEGIN
  SELECT company_id INTO company FROM public.warehouses WHERE id=p_warehouse_id AND is_active;
  PERFORM public.warehouse_access_v2(company,'can_edit_warehouse');
  PERFORM public.warehouse_location_access_v2(company,p_warehouse_id);
  IF kind NOT IN ('cliente','cantiere','libero') THEN RAISE EXCEPTION 'Destinatario non valido.' USING ERRCODE='22023'; END IF;
  IF nullif(p_destinatario->>'order_id','') IS NOT NULL THEN
    SELECT * INTO target_order FROM public.orders WHERE id=(p_destinatario->>'order_id')::uuid AND company_id=company AND deleted_at IS NULL;
    IF target_order.id IS NULL OR NOT public.can_see_order(target_order.id,target_order.assigned_to,target_order.destination_warehouse_id) THEN
      RAISE EXCEPTION 'Commessa non accessibile.' USING ERRCODE='42501'; END IF;
  END IF;
  IF kind='cantiere' AND target_order.id IS NULL THEN RAISE EXCEPTION 'Scegli la commessa.' USING ERRCODE='22023'; END IF;
  IF nullif(p_destinatario->>'customer_id','') IS NOT NULL THEN
    SELECT id INTO target_customer FROM public.anagrafiche_native WHERE id=(p_destinatario->>'customer_id')::uuid AND company_id=company;
    IF target_customer IS NULL THEN RAISE EXCEPTION 'Cliente non accessibile.' USING ERRCODE='42501'; END IF;
  END IF;
  IF kind='cliente' AND target_customer IS NULL THEN RAISE EXCEPTION 'Scegli il cliente.' USING ERRCODE='22023'; END IF;
  IF kind='libero' AND nullif(btrim(p_destinatario->'libero'->>'ragione_sociale'),'') IS NULL THEN RAISE EXCEPTION 'Indica la destinazione.' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(p_scans) IS DISTINCT FROM 'array' OR jsonb_array_length(p_scans)=0 OR jsonb_array_length(p_scans)>500 THEN
    RAISE EXCEPTION 'Elenco articoli non valido.' USING ERRCODE='22023'; END IF;
  replay:=public.warehouse_claim_v2(company,p_request_id,'uscita',jsonb_build_object('warehouse',p_warehouse_id,'destinatario',p_destinatario,'scans',p_scans,'vettore',p_vettore,'note',p_note));
  IF replay IS NOT NULL THEN RETURN replay; END IF;

  -- Le righe della sola commessa di destinazione precedono i lock sullo stock,
  -- come avviene in un UPDATE ordinario delle prenotazioni.
  PERFORM id FROM public.order_items WHERE order_id=target_order.id AND stock_item_id IN
    (SELECT (s->>'stock_item_id')::uuid FROM jsonb_array_elements(p_scans) s) ORDER BY id FOR UPDATE;
  PERFORM id FROM public.warehouse_stock WHERE company_id=company AND warehouse_id=p_warehouse_id AND id IN
    (SELECT (s->>'stock_item_id')::uuid FROM jsonb_array_elements(p_scans) s) ORDER BY id FOR UPDATE;
  FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP
    qty:=(scan->>'quantity')::numeric;
    IF qty IS NULL OR qty::text IN ('NaN','Infinity','-Infinity') OR qty<=0 OR qty>2147483647 THEN
      RAISE EXCEPTION 'Quantità non valida.' USING ERRCODE='22023'; END IF;
    SELECT * INTO item FROM public.warehouse_stock WHERE id=(scan->>'stock_item_id')::uuid AND company_id=company AND warehouse_id=p_warehouse_id;
    IF item.id IS NULL THEN RAISE EXCEPTION 'Articolo non presente nel magazzino scelto.' USING ERRCODE='P0002'; END IF;
    IF (item.tracking_mode='serialized' OR public.unita_confrontabile(item.unita_misura) IN ('pz','cad')) AND qty<>trunc(qty) THEN
      RAISE EXCEPTION 'Per questo articolo servono unità intere.' USING ERRCODE='22023'; END IF;
  END LOOP;
  FOR stock_id,requested IN SELECT (s->>'stock_item_id')::uuid,sum((s->>'quantity')::numeric) FROM jsonb_array_elements(p_scans) s GROUP BY 1 LOOP
    SELECT * INTO item FROM public.warehouse_stock WHERE id=stock_id;
    SELECT coalesce(sum(public.warehouse_effective_reserve_v2(r.fulfillment_status,r.quantity,r.warehouse_reserved_quantity)),0)
      INTO own FROM public.order_items r WHERE r.order_id=target_order.id AND r.stock_item_id=stock_id;
    IF item.quantity_reserved>item.quantity OR own>item.quantity_reserved THEN
      RAISE EXCEPTION 'Prenotazioni incoerenti: verifica il magazzino prima del prelievo.' USING ERRCODE='PT409'; END IF;
    IF requested>item.quantity-item.quantity_reserved+own THEN
      RAISE EXCEPTION 'Disponibilità cambiata per %: utilizzabili %, richiesti %.',item.name,item.quantity-item.quantity_reserved+own,requested USING ERRCODE='PT409'; END IF;
  END LOOP;

  PERFORM pg_advisory_xact_lock(hashtextextended('warehouse_uscite:'||company::text,0));
  SELECT coalesce(max(numero_seq),0)+1 INTO seq FROM public.warehouse_uscite WHERE company_id=company AND anno=year;
  code:='U-'||year||'-'||lpad(seq::text,4,'0');
  INSERT INTO public.warehouse_uscite(id,company_id,warehouse_id,numero,numero_seq,anno,destinatario_tipo,customer_id,order_id,destinatario_libero,cliente_snapshot,vettore,note,stato,created_by)
    VALUES(exit_id,company,p_warehouse_id,code,seq,year,kind,target_customer,target_order.id,p_destinatario->'libero',p_destinatario->'cliente_snapshot',p_vettore,p_note,'registrata',auth.uid());

  FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP
    stock_id:=(scan->>'stock_item_id')::uuid; qty:=(scan->>'quantity')::numeric; line_id:=nullif(scan->>'order_item_id','')::uuid;
    SELECT * INTO item FROM public.warehouse_stock WHERE id=stock_id;
    IF line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_items WHERE id=line_id AND order_id=target_order.id AND stock_item_id=stock_id) THEN
      RAISE EXCEPTION 'Riga non coerente con articolo e commessa.' USING ERRCODE='42501'; END IF;
    IF line_id IS NULL THEN
      SELECT CASE WHEN count(*)=1 THEN (array_agg(id))[1] ELSE NULL END INTO line_id FROM public.order_items WHERE order_id=target_order.id AND stock_item_id=stock_id;
    END IF;
    -- Consuma solo gli impegni della propria commessa, senza cambiare il
    -- quantitativo contrattuale. Il trigger libera esattamente il delta.
    remaining:=qty;
    FOR line IN SELECT * FROM public.order_items WHERE order_id=target_order.id AND stock_item_id=stock_id ORDER BY id LOOP
      take:=least(remaining,public.warehouse_effective_reserve_v2(line.fulfillment_status,line.quantity,line.warehouse_reserved_quantity));
      IF take>0 THEN
        UPDATE public.order_items SET warehouse_reserved_quantity=public.warehouse_effective_reserve_v2(line.fulfillment_status,line.quantity,line.warehouse_reserved_quantity)-take WHERE id=line.id;
        remaining:=remaining-take;
      END IF;
      EXIT WHEN remaining=0;
    END LOOP;
    serials:=coalesce(scan->'serial_numbers','[]'::jsonb);
    IF item.tracking_mode='serialized' THEN
      IF jsonb_typeof(serials) IS DISTINCT FROM 'array' OR jsonb_array_length(serials)<>qty OR
         (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(serials) t(value) WHERE nullif(btrim(value),'') IS NOT NULL)<>qty THEN
        RAISE EXCEPTION 'Seleziona un seriale distinto per ogni pezzo.' USING ERRCODE='22023'; END IF;
      PERFORM id FROM public.stock_units WHERE company_id=company AND stock_item_id=stock_id AND serial_number IN (SELECT jsonb_array_elements_text(serials)) ORDER BY id FOR UPDATE;
      FOR serial IN SELECT jsonb_array_elements_text(serials) LOOP
        SELECT * INTO unit FROM public.stock_units WHERE company_id=company AND stock_item_id=stock_id AND warehouse_id=p_warehouse_id AND serial_number=serial FOR UPDATE;
        IF unit.id IS NULL OR NOT(unit.status='available' OR (unit.status='reserved' AND unit.reserved_order_id=target_order.id)) THEN
          RAISE EXCEPTION 'Seriale % non disponibile per questa commessa.',serial USING ERRCODE='PT409'; END IF;
        movement:=gen_random_uuid();
        INSERT INTO public.warehouse_movements(id,stock_item_id,order_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,order_id,uscita_id,unit_cost,da_prelievo)
          VALUES(movement,stock_id,line_id,'scarico',1,'Uscita '||code||' · S/N '||serial,auth.uid(),company,p_warehouse_id,target_order.id,exit_id,item.unit_cost,true);
        INSERT INTO public.warehouse_unit_exits(stock_unit_id,movement_id) VALUES(unit.id,movement);
        UPDATE public.stock_units SET status='shipped',reserved_order_id=NULL,reserved_order_item_id=NULL,delivered_to_order_id=target_order.id,delivered_order_item_id=line_id,delivered_at=now(),updated_at=now() WHERE id=unit.id;
        units:=units+1; n:=n+1;
      END LOOP;
    ELSE
      IF serials<>'null'::jsonb AND jsonb_array_length(serials)>0 THEN RAISE EXCEPTION 'Articolo senza matricole: rimuovi i seriali.' USING ERRCODE='22023'; END IF;
      INSERT INTO public.warehouse_movements(stock_item_id,order_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,order_id,uscita_id,unit_cost,da_prelievo)
        VALUES(stock_id,line_id,'scarico',qty,'Uscita '||code,auth.uid(),company,p_warehouse_id,target_order.id,exit_id,item.unit_cost,true);
      n:=n+1;
    END IF;
    UPDATE public.warehouse_stock SET quantity=quantity-qty,updated_at=now() WHERE id=stock_id;
    INSERT INTO public.warehouse_scan_events(company_id,user_id,warehouse_id,scanned_code,scan_type,resolved_stock_item_id,resolution_status,order_id,quantity)
      VALUES(company,auth.uid(),p_warehouse_id,coalesce(scan->>'raw_code',''),'scarico',stock_id,'matched',target_order.id,qty);
    lines:=lines||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'numero_linea',jsonb_array_length(lines)+1,'codice_articolo',coalesce(item.internal_code,''),'descrizione',item.name,
      'quantita',qty,'unita_misura',coalesce(item.unita_misura,'pz'),'prezzo_unitario',item.unit_cost,'imponibile',qty*item.unit_cost,'aliquota_iva',coalesce(item.vat_rate,22)::text,'imposta',0,'totale_riga',qty*item.unit_cost));
  END LOOP;
  UPDATE public.warehouse_uscite SET righe=lines,updated_at=now() WHERE id=exit_id;
  result:=jsonb_build_object('uscita_id',exit_id,'numero',code,'created_movements',n,'updated_units',units,'errors','[]'::jsonb);
  UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=company AND request_id=p_request_id;
  RETURN result;
END $function$;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1242201(p_warehouse_id uuid, p_destinatario jsonb, p_scans jsonb, p_request_id uuid, p_vettore jsonb DEFAULT NULL::jsonb, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE company uuid; target_order public.orders; target_customer uuid;
  kind text:=coalesce(p_destinatario->>'tipo','libero'); replay jsonb; result jsonb;
  scan jsonb; item public.warehouse_stock; line public.order_items; unit public.stock_units;
  stock_id uuid; line_id uuid; qty numeric; requested numeric; own numeric; remaining numeric; take numeric;
  serial text; serials jsonb; movement uuid; exit_id uuid:=gen_random_uuid();
  seq integer; year integer:=extract(year from current_date); code text; lines jsonb:='[]'; n integer:=0; units integer:=0;
BEGIN
  SELECT company_id INTO company FROM public.warehouses WHERE id=p_warehouse_id AND is_active;
  PERFORM private.warehouse_access_v2(company,'can_edit_warehouse');
  PERFORM private.warehouse_location_access_v2(company,p_warehouse_id);
  IF kind NOT IN ('cliente','cantiere','libero') THEN RAISE EXCEPTION 'Destinatario non valido.' USING ERRCODE='22023'; END IF;
  IF nullif(p_destinatario->>'order_id','') IS NOT NULL THEN
    SELECT (jsonb_populate_record(NULL::public.orders,to_jsonb(visible_order))).* INTO target_order FROM public.orders_visibili visible_order WHERE visible_order.id=(p_destinatario->>'order_id')::uuid AND visible_order.company_id=company AND visible_order.deleted_at IS NULL;
    IF target_order.id IS NULL OR NOT public.can_see_order(target_order.id,target_order.assigned_to,target_order.destination_warehouse_id) THEN
      RAISE EXCEPTION 'Commessa non accessibile.' USING ERRCODE='42501'; END IF;
  END IF;
  IF kind='cantiere' AND target_order.id IS NULL THEN RAISE EXCEPTION 'Scegli la commessa.' USING ERRCODE='22023'; END IF;
  IF nullif(p_destinatario->>'customer_id','') IS NOT NULL THEN
    SELECT id INTO target_customer FROM public.anagrafiche_native WHERE id=(p_destinatario->>'customer_id')::uuid AND company_id=company;
    IF target_customer IS NULL THEN RAISE EXCEPTION 'Cliente non accessibile.' USING ERRCODE='42501'; END IF;
  END IF;
  IF kind='cliente' AND target_customer IS NULL THEN RAISE EXCEPTION 'Scegli il cliente.' USING ERRCODE='22023'; END IF;
  IF kind='libero' AND nullif(btrim(p_destinatario->'libero'->>'ragione_sociale'),'') IS NULL THEN RAISE EXCEPTION 'Indica la destinazione.' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(p_scans) IS DISTINCT FROM 'array' OR jsonb_array_length(p_scans)=0 OR jsonb_array_length(p_scans)>500 THEN
    RAISE EXCEPTION 'Elenco articoli non valido.' USING ERRCODE='22023'; END IF;
  replay:=private.warehouse_claim_v2(company,p_request_id,'uscita',jsonb_build_object('warehouse',p_warehouse_id,'destinatario',p_destinatario,'scans',p_scans,'vettore',p_vettore,'note',p_note));
  IF replay IS NOT NULL THEN RETURN replay; END IF;

  -- Le righe della sola commessa di destinazione precedono i lock sullo stock,
  -- come avviene in un UPDATE ordinario delle prenotazioni.
  PERFORM id FROM public.order_items WHERE order_id=target_order.id AND stock_item_id IN
    (SELECT (s->>'stock_item_id')::uuid FROM jsonb_array_elements(p_scans) s) ORDER BY id FOR UPDATE;
  PERFORM id FROM public.warehouse_stock WHERE company_id=company AND warehouse_id=p_warehouse_id AND id IN
    (SELECT (s->>'stock_item_id')::uuid FROM jsonb_array_elements(p_scans) s) ORDER BY id FOR UPDATE;
  FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP
    qty:=(scan->>'quantity')::numeric;
    IF qty IS NULL OR qty::text IN ('NaN','Infinity','-Infinity') OR qty<=0 OR qty>2147483647 THEN
      RAISE EXCEPTION 'Quantità non valida.' USING ERRCODE='22023'; END IF;
    SELECT * INTO item FROM public.warehouse_stock WHERE id=(scan->>'stock_item_id')::uuid AND company_id=company AND warehouse_id=p_warehouse_id;
    IF item.id IS NULL THEN RAISE EXCEPTION 'Articolo non presente nel magazzino scelto.' USING ERRCODE='P0002'; END IF;
    IF (item.tracking_mode='serialized' OR public.unita_confrontabile(item.unita_misura) IN ('pz','cad')) AND qty<>trunc(qty) THEN
      RAISE EXCEPTION 'Per questo articolo servono unità intere.' USING ERRCODE='22023'; END IF;
  END LOOP;
  FOR stock_id,requested IN SELECT (s->>'stock_item_id')::uuid,sum((s->>'quantity')::numeric) FROM jsonb_array_elements(p_scans) s GROUP BY 1 LOOP
    SELECT * INTO item FROM public.warehouse_stock WHERE id=stock_id;
    SELECT coalesce(sum(private.warehouse_effective_reserve_v2(r.fulfillment_status,r.quantity,r.warehouse_reserved_quantity)),0)
      INTO own FROM public.order_items r WHERE r.order_id=target_order.id AND r.stock_item_id=stock_id;
    IF item.quantity_reserved>item.quantity OR own>item.quantity_reserved THEN
      RAISE EXCEPTION 'Prenotazioni incoerenti: verifica il magazzino prima del prelievo.' USING ERRCODE='PT409'; END IF;
    IF requested>item.quantity-item.quantity_reserved+own THEN
      RAISE EXCEPTION 'Disponibilità cambiata per %: utilizzabili %, richiesti %.',item.name,item.quantity-item.quantity_reserved+own,requested USING ERRCODE='PT409'; END IF;
  END LOOP;

  PERFORM pg_advisory_xact_lock(hashtextextended('warehouse_uscite:'||company::text,0));
  SELECT coalesce(max(numero_seq),0)+1 INTO seq FROM public.warehouse_uscite WHERE company_id=company AND anno=year;
  code:='U-'||year||'-'||lpad(seq::text,4,'0');
  INSERT INTO public.warehouse_uscite(id,company_id,warehouse_id,numero,numero_seq,anno,destinatario_tipo,customer_id,order_id,destinatario_libero,cliente_snapshot,vettore,note,stato,created_by)
    VALUES(exit_id,company,p_warehouse_id,code,seq,year,kind,target_customer,target_order.id,p_destinatario->'libero',p_destinatario->'cliente_snapshot',p_vettore,p_note,'registrata',auth.uid());

  FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP
    stock_id:=(scan->>'stock_item_id')::uuid; qty:=(scan->>'quantity')::numeric; line_id:=nullif(scan->>'order_item_id','')::uuid;
    SELECT * INTO item FROM public.warehouse_stock WHERE id=stock_id;
    IF line_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_items WHERE id=line_id AND order_id=target_order.id AND stock_item_id=stock_id) THEN
      RAISE EXCEPTION 'Riga non coerente con articolo e commessa.' USING ERRCODE='42501'; END IF;
    IF line_id IS NULL THEN
      SELECT CASE WHEN count(*)=1 THEN (array_agg(id))[1] ELSE NULL END INTO line_id FROM public.order_items WHERE order_id=target_order.id AND stock_item_id=stock_id;
    END IF;
    -- Consuma solo gli impegni della propria commessa, senza cambiare il
    -- quantitativo contrattuale. Il trigger libera esattamente il delta.
    remaining:=qty;
    FOR line IN SELECT * FROM public.order_items WHERE order_id=target_order.id AND stock_item_id=stock_id ORDER BY id LOOP
      take:=least(remaining,private.warehouse_effective_reserve_v2(line.fulfillment_status,line.quantity,line.warehouse_reserved_quantity));
      IF take>0 THEN
        UPDATE public.order_items SET warehouse_reserved_quantity=private.warehouse_effective_reserve_v2(line.fulfillment_status,line.quantity,line.warehouse_reserved_quantity)-take WHERE id=line.id;
        remaining:=remaining-take;
      END IF;
      EXIT WHEN remaining=0;
    END LOOP;
    serials:=coalesce(scan->'serial_numbers','[]'::jsonb);
    IF item.tracking_mode='serialized' THEN
      IF jsonb_typeof(serials) IS DISTINCT FROM 'array' OR jsonb_array_length(serials)<>qty OR
         (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(serials) t(value) WHERE nullif(btrim(value),'') IS NOT NULL)<>qty THEN
        RAISE EXCEPTION 'Seleziona un seriale distinto per ogni pezzo.' USING ERRCODE='22023'; END IF;
      PERFORM id FROM public.stock_units WHERE company_id=company AND stock_item_id=stock_id AND serial_number IN (SELECT jsonb_array_elements_text(serials)) ORDER BY id FOR UPDATE;
      FOR serial IN SELECT jsonb_array_elements_text(serials) LOOP
        SELECT * INTO unit FROM public.stock_units WHERE company_id=company AND stock_item_id=stock_id AND warehouse_id=p_warehouse_id AND serial_number=serial FOR UPDATE;
        IF unit.id IS NULL OR NOT(unit.status='available' OR (unit.status='reserved' AND unit.reserved_order_id=target_order.id)) THEN
          RAISE EXCEPTION 'Seriale % non disponibile per questa commessa.',serial USING ERRCODE='PT409'; END IF;
        movement:=gen_random_uuid();
        INSERT INTO public.warehouse_movements(id,stock_item_id,order_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,order_id,uscita_id,unit_cost,da_prelievo)
          VALUES(movement,stock_id,line_id,'scarico',1,'Uscita '||code||' · S/N '||serial,auth.uid(),company,p_warehouse_id,target_order.id,exit_id,item.unit_cost,true);
        INSERT INTO public.warehouse_unit_exits(stock_unit_id,movement_id) VALUES(unit.id,movement);
        UPDATE public.stock_units SET status='shipped',reserved_order_id=NULL,reserved_order_item_id=NULL,delivered_to_order_id=target_order.id,delivered_order_item_id=line_id,delivered_at=now(),updated_at=now() WHERE id=unit.id;
        units:=units+1; n:=n+1;
      END LOOP;
    ELSE
      IF serials<>'null'::jsonb AND jsonb_array_length(serials)>0 THEN RAISE EXCEPTION 'Articolo senza matricole: rimuovi i seriali.' USING ERRCODE='22023'; END IF;
      INSERT INTO public.warehouse_movements(stock_item_id,order_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,order_id,uscita_id,unit_cost,da_prelievo)
        VALUES(stock_id,line_id,'scarico',qty,'Uscita '||code,auth.uid(),company,p_warehouse_id,target_order.id,exit_id,item.unit_cost,true);
      n:=n+1;
    END IF;
    UPDATE public.warehouse_stock SET quantity=quantity-qty,updated_at=now() WHERE id=stock_id;
    INSERT INTO public.warehouse_scan_events(company_id,user_id,warehouse_id,scanned_code,scan_type,resolved_stock_item_id,resolution_status,order_id,quantity)
      VALUES(company,auth.uid(),p_warehouse_id,coalesce(scan->>'raw_code',''),'scarico',stock_id,'matched',target_order.id,qty);
    lines:=lines||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'numero_linea',jsonb_array_length(lines)+1,'codice_articolo',coalesce(item.internal_code,''),'descrizione',item.name,
      'quantita',qty,'unita_misura',coalesce(item.unita_misura,'pz'),'prezzo_unitario',item.unit_cost,'imponibile',qty*item.unit_cost,'aliquota_iva',coalesce(item.vat_rate,22)::text,'imposta',0,'totale_riga',qty*item.unit_cost));
  END LOOP;
  UPDATE public.warehouse_uscite SET righe=lines,updated_at=now() WHERE id=exit_id;
  result:=jsonb_build_object('uscita_id',exit_id,'numero',code,'created_movements',n,'updated_units',units,'errors','[]'::jsonb);
  UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=company AND request_id=p_request_id;
  RETURN result;
END $function$;
create function public.warehouse_register_uscita_v2(p_warehouse_id uuid, p_destinatario jsonb, p_scans jsonb, p_request_id uuid, p_vettore jsonb default null, p_note text default null) returns jsonb language plpgsql as $$ begin if current_setting('test.ristretto', true) = 'si' then return private.commercial_rls_rpc_1242201($1,$2,$3,$4,$5,$6); else return private.commercial_raw_rpc_1242201($1,$2,$3,$4,$5,$6); end if; end $$;
insert into private.commercial_rpc_versions select 'warehouse_register_uscita_v2(uuid,jsonb,jsonb,uuid,jsonb,text)', replace(pg_get_functiondef(p.oid), 'private.commercial_raw_rpc_1242201(', 'public.warehouse_register_uscita_v2(') from pg_proc p where p.proname = 'commercial_raw_rpc_1242201';
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_243452(p_warehouse_id uuid, p_destinatario jsonb, p_scans jsonb, p_vettore jsonb DEFAULT NULL::jsonb, p_note text DEFAULT NULL::text)
 RETURNS TABLE(uscita_id uuid, numero text, created_movements integer, updated_units integer, errors jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE
  v_company_id uuid := public.get_my_company_id();
  v_year integer := EXTRACT(YEAR FROM CURRENT_DATE)::integer;
  v_seq integer; v_numero text; v_uscita_id uuid;
  v_tipo text := COALESCE(p_destinatario->>'tipo', 'libero');
  v_customer_id uuid := NULLIF(p_destinatario->>'customer_id','')::uuid;
  v_order_id uuid := NULLIF(p_destinatario->>'order_id','')::uuid;
  v_scan jsonb; v_item_id uuid; v_qty numeric; v_serials jsonb; v_serial text;
  v_tracking text; v_item_name text; v_internal_code text; v_unit_cost numeric;
  v_current_qty numeric;
  v_movements integer := 0; v_units integer := 0; v_errors jsonb := '[]'::jsonb;
  v_righe jsonb := '[]'::jsonb; v_line integer := 0; v_serial_list text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'No company context'; END IF;
  PERFORM 1 FROM public.warehouses WHERE id = p_warehouse_id AND company_id = v_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Magazzino non valido per la company'; END IF;

  IF NOT (COALESCE(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_company_id), false)
          OR COALESCE(public.e_super_admin_dentro(v_company_id), false)) THEN
    RAISE EXCEPTION 'Il tuo ruolo non permette di scaricare il magazzino.' USING ERRCODE = '42501';
  END IF;
  IF v_tipo NOT IN ('cliente', 'cantiere', 'libero') THEN
    RAISE EXCEPTION 'Tipo destinatario non valido';
  END IF;
  IF (v_tipo = 'cantiere' AND v_order_id IS NULL) OR
     (v_order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.orders o
       WHERE o.id = v_order_id AND o.company_id = v_company_id AND o.deleted_at IS NULL)) THEN
    RAISE EXCEPTION 'Commessa non valida per la company';
  END IF;
  IF (v_tipo = 'cliente' AND v_customer_id IS NULL) OR
     (v_customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.anagrafiche_native c
       WHERE c.id = v_customer_id AND c.company_id = v_company_id)) THEN
    RAISE EXCEPTION 'Cliente non valido per la company';
  END IF;
  IF p_scans IS NULL OR jsonb_typeof(p_scans) <> 'array' THEN
    RAISE EXCEPTION 'Elenco articoli non valido';
  END IF;
  IF jsonb_array_length(p_scans) = 0 THEN RAISE EXCEPTION 'Nessun articolo da scaricare'; END IF;
  -- Serializza il progressivo aziendale, mantenendo il lock fino al commit.
  PERFORM pg_advisory_xact_lock(hashtextextended('warehouse_uscite:' || v_company_id::text, 0));
  SELECT COALESCE(MAX(numero_seq),0)+1 INTO v_seq
    FROM public.warehouse_uscite WHERE company_id = v_company_id AND anno = v_year;
  v_numero := 'U-' || v_year || '-' || lpad(v_seq::text, 4, '0');

  INSERT INTO public.warehouse_uscite (
    company_id, warehouse_id, numero, numero_seq, anno, destinatario_tipo,
    customer_id, order_id, destinatario_libero, cliente_snapshot, vettore, note, stato, created_by
  ) VALUES (
    v_company_id, p_warehouse_id, v_numero, v_seq, v_year, v_tipo,
    v_customer_id, v_order_id, p_destinatario->'libero', p_destinatario->'cliente_snapshot',
    p_vettore, NULLIF(p_note,''), 'registrata', auth.uid()
  ) RETURNING id INTO v_uscita_id;

  FOR v_scan IN SELECT * FROM jsonb_array_elements(p_scans)
  LOOP
    BEGIN
      v_item_id := (v_scan->>'stock_item_id')::uuid;
      v_qty := (v_scan->>'quantity')::numeric;
      IF v_qty IS NULL OR v_qty <= 0 OR v_qty > 2147483647 OR v_qty <> trunc(v_qty) THEN
        RAISE EXCEPTION 'Quantità non valida: inserire un intero positivo';
      END IF;
      v_serials := v_scan->'serial_numbers';
      -- FOR UPDATE: il controllo qui sotto vale solo se nel frattempo nessun
      -- altro può portare via la stessa merce.
      SELECT tracking_mode, name, internal_code, unit_cost, quantity
        INTO v_tracking, v_item_name, v_internal_code, v_unit_cost, v_current_qty
        FROM public.warehouse_stock WHERE id = v_item_id AND company_id = v_company_id AND warehouse_id = p_warehouse_id
        FOR UPDATE;
      IF NOT FOUND THEN
        v_errors := v_errors || jsonb_build_object('stock_item_id', v_item_id, 'error', 'item_not_found'); CONTINUE;
      END IF;

      -- GUARDIA (P1c): non registrare uno scarico maggiore della giacenza disponibile,
      -- altrimenti lo stock viene clampato a 0 ma il ledger registra la quantità piena
      -- → warehouse_stock ≠ somma movimenti. Se insufficiente, salto la riga con errore.
      IF COALESCE(v_current_qty,0) < v_qty THEN
        v_errors := v_errors || jsonb_build_object('stock_item_id', v_item_id, 'error', 'insufficient_stock',
                     'available', COALESCE(v_current_qty,0), 'requested', v_qty);
        CONTINUE;
      END IF;

      IF v_tracking = 'serialized' THEN
        IF v_serials IS NULL OR jsonb_typeof(v_serials) <> 'array' THEN
          RAISE EXCEPTION 'Selezionare i numeri di serie';
        END IF;
        IF jsonb_array_length(v_serials) <> v_qty OR
           (SELECT count(DISTINCT x) FROM jsonb_array_elements_text(v_serials) x WHERE NULLIF(btrim(x), '') IS NOT NULL) <> v_qty THEN
          RAISE EXCEPTION 'Selezionare un numero di serie distinto per ogni pezzo';
        END IF;
      END IF;

      INSERT INTO public.warehouse_movements(
        stock_item_id, movement_type, quantity, notes, performed_by, company_id, warehouse_id, order_id, uscita_id
      ) VALUES (
        v_item_id, 'scarico', v_qty::integer, 'Uscita ' || v_numero, auth.uid(), v_company_id, p_warehouse_id, v_order_id, v_uscita_id
      );
      v_movements := v_movements + 1;

      -- Niente GREATEST: con la riga bloccata la sottrazione non può andare
      -- sotto zero, e se ci andasse il CHECK deve fermare la transazione, non
      -- lasciare una giacenza finta.
      UPDATE public.warehouse_stock SET quantity = quantity - v_qty, updated_at = now() WHERE id = v_item_id;

      IF v_tracking = 'serialized' AND v_serials IS NOT NULL AND jsonb_array_length(v_serials) > 0 THEN
        FOR v_serial IN SELECT * FROM jsonb_array_elements_text(v_serials)
        LOOP
          UPDATE public.stock_units SET status = 'shipped', delivered_to_order_id = v_order_id, delivered_at = now()
           WHERE company_id = v_company_id AND stock_item_id = v_item_id AND serial_number = v_serial AND status = 'available' AND warehouse_id = p_warehouse_id;
          IF FOUND THEN v_units := v_units + 1;
          ELSE v_errors := v_errors || jsonb_build_object('serial_number', v_serial, 'error', 'serial_not_available'); END IF;
        END LOOP;
      END IF;

      INSERT INTO public.warehouse_scan_events(
        company_id, user_id, warehouse_id, scanned_code, scan_type, resolved_stock_item_id, resolution_status, order_id, quantity
      ) VALUES (
        v_company_id, auth.uid(), p_warehouse_id, COALESCE(v_scan->>'raw_code',''), 'scarico', v_item_id, 'matched', v_order_id, v_qty
      );

      v_line := v_line + 1; v_serial_list := NULL;
      IF v_tracking = 'serialized' AND v_serials IS NOT NULL AND jsonb_array_length(v_serials) > 0 THEN
        SELECT string_agg(s, ', ') INTO v_serial_list FROM jsonb_array_elements_text(v_serials) s;
      END IF;
      v_righe := v_righe || jsonb_build_array(jsonb_build_object(
        'id', gen_random_uuid()::text, 'numero_linea', v_line,
        'codice_articolo', COALESCE(v_internal_code, ''),
        'descrizione', v_item_name || CASE WHEN v_serial_list IS NOT NULL THEN ' (S/N: ' || v_serial_list || ')' ELSE '' END,
        'quantita', v_qty, 'unita_misura', 'pz', 'prezzo_unitario', COALESCE(v_unit_cost, 0),
        'imponibile', COALESCE(v_unit_cost, 0) * v_qty, 'aliquota_iva', '22', 'imposta', 0,
        'totale_riga', COALESCE(v_unit_cost, 0) * v_qty
      ));
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('scan', v_scan, 'error', SQLERRM);
    END;
  END LOOP;

  -- I blocchi per riga raccolgono gli errori, ma nessuna uscita parziale deve
  -- essere confermata: l'eccezione annulla testata, giacenza, movimenti e seriali.
  IF jsonb_array_length(v_errors) > 0 THEN
    RAISE EXCEPTION 'Uscita non registrata: controllare disponibilità, magazzino, quantità e numeri di serie'
      USING DETAIL = v_errors::text;
  END IF;
  UPDATE public.warehouse_uscite SET righe = v_righe, updated_at = now() WHERE id = v_uscita_id;
  RETURN QUERY SELECT v_uscita_id, v_numero, v_movements, v_units, v_errors;
END;
$function$;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_243452(p_warehouse_id uuid, p_destinatario jsonb, p_scans jsonb, p_vettore jsonb DEFAULT NULL::jsonb, p_note text DEFAULT NULL::text)
 RETURNS TABLE(uscita_id uuid, numero text, created_movements integer, updated_units integer, errors jsonb)
 LANGUAGE plpgsql
 SET search_path TO 'public'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE
  v_company_id uuid := public.get_my_company_id();
  v_year integer := EXTRACT(YEAR FROM CURRENT_DATE)::integer;
  v_seq integer; v_numero text; v_uscita_id uuid;
  v_tipo text := COALESCE(p_destinatario->>'tipo', 'libero');
  v_customer_id uuid := NULLIF(p_destinatario->>'customer_id','')::uuid;
  v_order_id uuid := NULLIF(p_destinatario->>'order_id','')::uuid;
  v_scan jsonb; v_item_id uuid; v_qty numeric; v_serials jsonb; v_serial text;
  v_tracking text; v_item_name text; v_internal_code text; v_unit_cost numeric;
  v_current_qty numeric;
  v_movements integer := 0; v_units integer := 0; v_errors jsonb := '[]'::jsonb;
  v_righe jsonb := '[]'::jsonb; v_line integer := 0; v_serial_list text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'No company context'; END IF;
  PERFORM 1 FROM public.warehouses WHERE id = p_warehouse_id AND company_id = v_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Magazzino non valido per la company'; END IF;

  IF NOT (COALESCE(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_company_id), false)
          OR COALESCE(public.e_super_admin_dentro(v_company_id), false)) THEN
    RAISE EXCEPTION 'Il tuo ruolo non permette di scaricare il magazzino.' USING ERRCODE = '42501';
  END IF;
  IF v_tipo NOT IN ('cliente', 'cantiere', 'libero') THEN
    RAISE EXCEPTION 'Tipo destinatario non valido';
  END IF;
  IF (v_tipo = 'cantiere' AND v_order_id IS NULL) OR
     (v_order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.orders o
       WHERE o.id = v_order_id AND o.company_id = v_company_id AND o.deleted_at IS NULL)) THEN
    RAISE EXCEPTION 'Commessa non valida per la company';
  END IF;
  IF (v_tipo = 'cliente' AND v_customer_id IS NULL) OR
     (v_customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.anagrafiche_native c
       WHERE c.id = v_customer_id AND c.company_id = v_company_id)) THEN
    RAISE EXCEPTION 'Cliente non valido per la company';
  END IF;
  IF p_scans IS NULL OR jsonb_typeof(p_scans) <> 'array' THEN
    RAISE EXCEPTION 'Elenco articoli non valido';
  END IF;
  IF jsonb_array_length(p_scans) = 0 THEN RAISE EXCEPTION 'Nessun articolo da scaricare'; END IF;
  -- Serializza il progressivo aziendale, mantenendo il lock fino al commit.
  PERFORM pg_advisory_xact_lock(hashtextextended('warehouse_uscite:' || v_company_id::text, 0));
  SELECT COALESCE(MAX(numero_seq),0)+1 INTO v_seq
    FROM public.warehouse_uscite WHERE company_id = v_company_id AND anno = v_year;
  v_numero := 'U-' || v_year || '-' || lpad(v_seq::text, 4, '0');

  INSERT INTO public.warehouse_uscite (
    company_id, warehouse_id, numero, numero_seq, anno, destinatario_tipo,
    customer_id, order_id, destinatario_libero, cliente_snapshot, vettore, note, stato, created_by
  ) VALUES (
    v_company_id, p_warehouse_id, v_numero, v_seq, v_year, v_tipo,
    v_customer_id, v_order_id, p_destinatario->'libero', p_destinatario->'cliente_snapshot',
    p_vettore, NULLIF(p_note,''), 'registrata', auth.uid()
  ) RETURNING id INTO v_uscita_id;

  FOR v_scan IN SELECT * FROM jsonb_array_elements(p_scans)
  LOOP
    BEGIN
      v_item_id := (v_scan->>'stock_item_id')::uuid;
      v_qty := (v_scan->>'quantity')::numeric;
      IF v_qty IS NULL OR v_qty <= 0 OR v_qty > 2147483647 OR v_qty <> trunc(v_qty) THEN
        RAISE EXCEPTION 'Quantità non valida: inserire un intero positivo';
      END IF;
      v_serials := v_scan->'serial_numbers';
      -- FOR UPDATE: il controllo qui sotto vale solo se nel frattempo nessun
      -- altro può portare via la stessa merce.
      SELECT tracking_mode, name, internal_code, unit_cost, quantity
        INTO v_tracking, v_item_name, v_internal_code, v_unit_cost, v_current_qty
        FROM public.warehouse_stock WHERE id = v_item_id AND company_id = v_company_id AND warehouse_id = p_warehouse_id
        FOR UPDATE;
      IF NOT FOUND THEN
        v_errors := v_errors || jsonb_build_object('stock_item_id', v_item_id, 'error', 'item_not_found'); CONTINUE;
      END IF;

      -- GUARDIA (P1c): non registrare uno scarico maggiore della giacenza disponibile,
      -- altrimenti lo stock viene clampato a 0 ma il ledger registra la quantità piena
      -- → warehouse_stock ≠ somma movimenti. Se insufficiente, salto la riga con errore.
      IF COALESCE(v_current_qty,0) < v_qty THEN
        v_errors := v_errors || jsonb_build_object('stock_item_id', v_item_id, 'error', 'insufficient_stock',
                     'available', COALESCE(v_current_qty,0), 'requested', v_qty);
        CONTINUE;
      END IF;

      IF v_tracking = 'serialized' THEN
        IF v_serials IS NULL OR jsonb_typeof(v_serials) <> 'array' THEN
          RAISE EXCEPTION 'Selezionare i numeri di serie';
        END IF;
        IF jsonb_array_length(v_serials) <> v_qty OR
           (SELECT count(DISTINCT x) FROM jsonb_array_elements_text(v_serials) x WHERE NULLIF(btrim(x), '') IS NOT NULL) <> v_qty THEN
          RAISE EXCEPTION 'Selezionare un numero di serie distinto per ogni pezzo';
        END IF;
      END IF;

      INSERT INTO public.warehouse_movements(
        stock_item_id, movement_type, quantity, notes, performed_by, company_id, warehouse_id, order_id, uscita_id
      ) VALUES (
        v_item_id, 'scarico', v_qty::integer, 'Uscita ' || v_numero, auth.uid(), v_company_id, p_warehouse_id, v_order_id, v_uscita_id
      );
      v_movements := v_movements + 1;

      -- Niente GREATEST: con la riga bloccata la sottrazione non può andare
      -- sotto zero, e se ci andasse il CHECK deve fermare la transazione, non
      -- lasciare una giacenza finta.
      UPDATE public.warehouse_stock SET quantity = quantity - v_qty, updated_at = now() WHERE id = v_item_id;

      IF v_tracking = 'serialized' AND v_serials IS NOT NULL AND jsonb_array_length(v_serials) > 0 THEN
        FOR v_serial IN SELECT * FROM jsonb_array_elements_text(v_serials)
        LOOP
          UPDATE public.stock_units SET status = 'shipped', delivered_to_order_id = v_order_id, delivered_at = now()
           WHERE company_id = v_company_id AND stock_item_id = v_item_id AND serial_number = v_serial AND status = 'available' AND warehouse_id = p_warehouse_id;
          IF FOUND THEN v_units := v_units + 1;
          ELSE v_errors := v_errors || jsonb_build_object('serial_number', v_serial, 'error', 'serial_not_available'); END IF;
        END LOOP;
      END IF;

      INSERT INTO public.warehouse_scan_events(
        company_id, user_id, warehouse_id, scanned_code, scan_type, resolved_stock_item_id, resolution_status, order_id, quantity
      ) VALUES (
        v_company_id, auth.uid(), p_warehouse_id, COALESCE(v_scan->>'raw_code',''), 'scarico', v_item_id, 'matched', v_order_id, v_qty
      );

      v_line := v_line + 1; v_serial_list := NULL;
      IF v_tracking = 'serialized' AND v_serials IS NOT NULL AND jsonb_array_length(v_serials) > 0 THEN
        SELECT string_agg(s, ', ') INTO v_serial_list FROM jsonb_array_elements_text(v_serials) s;
      END IF;
      v_righe := v_righe || jsonb_build_array(jsonb_build_object(
        'id', gen_random_uuid()::text, 'numero_linea', v_line,
        'codice_articolo', COALESCE(v_internal_code, ''),
        'descrizione', v_item_name || CASE WHEN v_serial_list IS NOT NULL THEN ' (S/N: ' || v_serial_list || ')' ELSE '' END,
        'quantita', v_qty, 'unita_misura', 'pz', 'prezzo_unitario', COALESCE(v_unit_cost, 0),
        'imponibile', COALESCE(v_unit_cost, 0) * v_qty, 'aliquota_iva', '22', 'imposta', 0,
        'totale_riga', COALESCE(v_unit_cost, 0) * v_qty
      ));
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('scan', v_scan, 'error', SQLERRM);
    END;
  END LOOP;

  -- I blocchi per riga raccolgono gli errori, ma nessuna uscita parziale deve
  -- essere confermata: l'eccezione annulla testata, giacenza, movimenti e seriali.
  IF jsonb_array_length(v_errors) > 0 THEN
    RAISE EXCEPTION 'Uscita non registrata: controllare disponibilità, magazzino, quantità e numeri di serie'
      USING DETAIL = v_errors::text;
  END IF;
  UPDATE public.warehouse_uscite SET righe = v_righe, updated_at = now() WHERE id = v_uscita_id;
  RETURN QUERY SELECT v_uscita_id, v_numero, v_movements, v_units, v_errors;
END;
$function$;
create function public.register_warehouse_uscita(p_warehouse_id uuid, p_destinatario jsonb, p_scans jsonb, p_vettore jsonb default null, p_note text default null) returns table(uscita_id uuid, numero text, created_movements integer, updated_units integer, errors jsonb) language plpgsql as $$ begin if current_setting('test.ristretto', true) = 'si' then return query select * from private.commercial_rls_rpc_243452($1,$2,$3,$4,$5); else return query select * from private.commercial_raw_rpc_243452($1,$2,$3,$4,$5); end if; end $$;
insert into private.commercial_rpc_versions select 'register_warehouse_uscita(uuid,jsonb,jsonb,jsonb,text)', replace(pg_get_functiondef(p.oid), 'private.commercial_raw_rpc_243452(', 'public.register_warehouse_uscita(') from pg_proc p where p.proname = 'commercial_raw_rpc_243452';
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_243454(p_uscita_id uuid, p_ddt_extra jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(documento_id uuid, numero_ddt text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE
  v_company_id uuid := public.get_my_company_id();
  v_u public.warehouse_uscite%ROWTYPE;
  v_year integer := EXTRACT(YEAR FROM CURRENT_DATE)::integer;
  v_numero_ddt text; v_progressivo integer; v_documento_id uuid;
  v_indirizzo text;
  v_causale text;
  v_snapshot jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'No company context'; END IF;
  IF NOT public.puo_gestire_documento_fiscale(v_company_id, 'ddt') THEN
    RAISE EXCEPTION 'Non hai il permesso di creare DDT (servono magazzino, commesse o «Fatturazione»).' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_u FROM public.warehouse_uscite WHERE id = p_uscita_id AND company_id = v_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uscita non trovata'; END IF;
  -- Il solo permesso di consultare il magazzino non autorizza a creare documenti.
  IF NOT (coalesce(public.has_permission_for_company(auth.uid(),'can_edit_warehouse',v_company_id),false)
      OR coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',v_company_id),false)
      OR coalesce(public.has_permission_for_company(auth.uid(),'can_view_billing',v_company_id),false)
      OR coalesce(public.user_can_write_accountant_company(v_company_id),false)
      OR coalesce(public.e_super_admin_dentro(v_company_id),false)) THEN
    RAISE EXCEPTION 'Non hai il permesso di creare DDT.' USING ERRCODE='42501';
  END IF;
  IF NOT (coalesce(public.has_permission_for_company(auth.uid(),'can_view_billing',v_company_id),false)
      OR coalesce(public.user_can_write_accountant_company(v_company_id),false)) THEN
    PERFORM public.warehouse_location_access_v3(v_company_id,v_u.warehouse_id);
  END IF;
  IF v_u.documento_id IS NOT NULL THEN
    RETURN QUERY SELECT v_u.documento_id, (SELECT numero FROM public.documenti_fiscali WHERE id = v_u.documento_id);
    RETURN;
  END IF;
  IF jsonb_array_length(COALESCE(v_u.righe,'[]'::jsonb)) = 0 THEN RAISE EXCEPTION 'Uscita senza righe'; END IF;

  v_numero_ddt := public.genera_numero_documento_native(v_company_id, 'ddt'::text, v_year);
  v_progressivo := COALESCE(NULLIF(split_part(v_numero_ddt, '-', array_length(string_to_array(v_numero_ddt, '-'), 1)), '')::integer, 1);

  -- Indirizzo di consegna: quello scritto ora, poi lo snapshot del
  -- destinatario (senza pezzi vuoti), poi il destinatario libero, poi — per un
  -- cantiere — l'indirizzo dei lavori della commessa.
  v_indirizzo := COALESCE(
    NULLIF(btrim(p_ddt_extra->>'indirizzo_consegna'), ''),
    NULLIF(btrim(concat_ws(', ',
      NULLIF(btrim(v_u.cliente_snapshot->>'indirizzo_via'), ''),
      NULLIF(btrim(concat_ws(' ',
        NULLIF(btrim(v_u.cliente_snapshot->>'indirizzo_cap'), ''),
        NULLIF(btrim(v_u.cliente_snapshot->>'indirizzo_comune'), ''))), ''),
      NULLIF(btrim(v_u.cliente_snapshot->>'indirizzo_provincia'), ''))), ''),
    NULLIF(btrim(v_u.destinatario_libero->>'indirizzo'), ''),
    CASE WHEN v_u.order_id IS NOT NULL THEN
      (SELECT NULLIF(btrim(COALESCE(NULLIF(btrim(o.indirizzo_lavori), ''), NULLIF(btrim(o.work_address), ''))), '')
         FROM public.orders o WHERE o.id = v_u.order_id AND o.company_id = v_company_id)
    END
  );

  -- Il destinatario del documento: lo snapshot dell'uscita; se manca, la
  -- commessa (cantiere) o i dati scritti a mano (libero).
  v_snapshot := v_u.cliente_snapshot;
  IF v_snapshot IS NULL OR v_snapshot = '{}'::jsonb THEN
    IF v_u.order_id IS NOT NULL THEN
      SELECT jsonb_strip_nulls(jsonb_build_object(
               'ragione_sociale', COALESCE(
                 NULLIF(btrim(concat_ws(' ', NULLIF(btrim(c.first_name), ''), NULLIF(btrim(c.last_name), ''))), ''),
                 'Commessa ' || o.order_code),
               'indirizzo_via', NULLIF(btrim(COALESCE(NULLIF(btrim(o.indirizzo_lavori), ''), o.work_address)), ''),
               'indirizzo_nazione', 'IT',
               'tipo_cliente', 'B2B'))
        INTO v_snapshot
        FROM public.orders o
        LEFT JOIN public.profiles c ON c.id = o.customer_id
       WHERE o.id = v_u.order_id AND o.company_id = v_company_id;
    ELSIF v_u.destinatario_libero IS NOT NULL THEN
      v_snapshot := jsonb_strip_nulls(jsonb_build_object(
        'ragione_sociale', v_u.destinatario_libero->>'ragione_sociale',
        'partita_iva', v_u.destinatario_libero->>'partita_iva',
        'indirizzo_via', v_u.destinatario_libero->>'indirizzo',
        'indirizzo_nazione', 'IT'));
    END IF;
  END IF;
  v_snapshot := COALESCE(v_snapshot, '{}'::jsonb);

  -- Materiale portato su un proprio cantiere non è una vendita.
  v_causale := COALESCE(
    NULLIF(btrim(p_ddt_extra->>'causale_trasporto'), ''),
    CASE WHEN v_u.destinatario_tipo = 'cantiere' THEN 'trasferimento_cantiere' ELSE 'vendita' END
  );

  INSERT INTO public.documenti_fiscali (
    company_id, tipo, numero, numero_progressivo, anno, data_emissione, stato,
    ordine_id, anagrafica_id, cliente_snapshot, righe, note_documento,
    ddt_causale_trasporto, ddt_aspetto_beni, ddt_numero_colli, ddt_peso,
    ddt_mezzo_trasporto, ddt_porto, ddt_vettore, ddt_indirizzo_consegna
  ) VALUES (
    v_company_id, 'ddt', v_numero_ddt, v_progressivo, v_year, CURRENT_DATE, 'bozza',
    v_u.order_id,
    CASE WHEN v_u.destinatario_tipo = 'cliente' THEN v_u.customer_id
         ELSE (SELECT a.id FROM public.anagrafiche_native a
                WHERE a.id = v_u.customer_id AND a.company_id = v_company_id) END,
    v_snapshot, v_u.righe,
    NULLIF(concat_ws(' · ', NULLIF(btrim(p_ddt_extra->>'note_documento'), ''), v_u.note), ''),
    v_causale,
    NULLIF(btrim(p_ddt_extra->>'aspetto_beni'), ''),
    NULLIF(NULLIF(btrim(p_ddt_extra->>'numero_colli'), '')::integer, 0),
    NULLIF(btrim(p_ddt_extra->>'peso'), ''),
    NULLIF(btrim(p_ddt_extra->>'mezzo_trasporto'), ''),
    COALESCE(NULLIF(btrim(p_ddt_extra->>'porto'), ''), 'Franco'),
    COALESCE(v_u.vettore, CASE WHEN NULLIF(btrim(p_ddt_extra->>'vettore'), '') IS NOT NULL THEN jsonb_build_object('descrizione', p_ddt_extra->>'vettore') END),
    CASE WHEN v_indirizzo IS NOT NULL THEN jsonb_build_object('indirizzo', v_indirizzo) END
  ) RETURNING id INTO v_documento_id;

  UPDATE public.warehouse_uscite SET documento_id = v_documento_id, stato = 'ddt_creato', updated_at = now() WHERE id = p_uscita_id;
  UPDATE public.warehouse_movements SET notes = 'Uscita ' || v_u.numero || ' · DDT ' || v_numero_ddt WHERE uscita_id = p_uscita_id;

  RETURN QUERY SELECT v_documento_id, v_numero_ddt;
END;
$function$;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_243454(p_uscita_id uuid, p_ddt_extra jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(documento_id uuid, numero_ddt text)
 LANGUAGE plpgsql
 SET search_path TO 'public'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE
  v_company_id uuid := public.get_my_company_id();
  v_u public.warehouse_uscite%ROWTYPE;
  v_year integer := EXTRACT(YEAR FROM CURRENT_DATE)::integer;
  v_numero_ddt text; v_progressivo integer; v_documento_id uuid;
  v_indirizzo text;
  v_causale text;
  v_snapshot jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'No company context'; END IF;
  IF NOT public.puo_gestire_documento_fiscale(v_company_id, 'ddt') THEN
    RAISE EXCEPTION 'Non hai il permesso di creare DDT (servono magazzino, commesse o «Fatturazione»).' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_u FROM public.warehouse_uscite WHERE id = p_uscita_id AND company_id = v_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uscita non trovata'; END IF;
  -- Il solo permesso di consultare il magazzino non autorizza a creare documenti.
  IF NOT (coalesce(public.has_permission_for_company(auth.uid(),'can_edit_warehouse',v_company_id),false)
      OR coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',v_company_id),false)
      OR coalesce(public.has_permission_for_company(auth.uid(),'can_view_billing',v_company_id),false)
      OR coalesce(public.user_can_write_accountant_company(v_company_id),false)
      OR coalesce(public.e_super_admin_dentro(v_company_id),false)) THEN
    RAISE EXCEPTION 'Non hai il permesso di creare DDT.' USING ERRCODE='42501';
  END IF;
  IF NOT (coalesce(public.has_permission_for_company(auth.uid(),'can_view_billing',v_company_id),false)
      OR coalesce(public.user_can_write_accountant_company(v_company_id),false)) THEN
    PERFORM private.warehouse_location_access_v3(v_company_id,v_u.warehouse_id);
  END IF;
  IF v_u.documento_id IS NOT NULL THEN
    RETURN QUERY SELECT v_u.documento_id, (SELECT numero FROM public.documenti_fiscali WHERE id = v_u.documento_id);
    RETURN;
  END IF;
  IF jsonb_array_length(COALESCE(v_u.righe,'[]'::jsonb)) = 0 THEN RAISE EXCEPTION 'Uscita senza righe'; END IF;

  v_numero_ddt := public.genera_numero_documento_native(v_company_id, 'ddt'::text, v_year);
  v_progressivo := COALESCE(NULLIF(split_part(v_numero_ddt, '-', array_length(string_to_array(v_numero_ddt, '-'), 1)), '')::integer, 1);

  -- Indirizzo di consegna: quello scritto ora, poi lo snapshot del
  -- destinatario (senza pezzi vuoti), poi il destinatario libero, poi — per un
  -- cantiere — l'indirizzo dei lavori della commessa.
  v_indirizzo := COALESCE(
    NULLIF(btrim(p_ddt_extra->>'indirizzo_consegna'), ''),
    NULLIF(btrim(concat_ws(', ',
      NULLIF(btrim(v_u.cliente_snapshot->>'indirizzo_via'), ''),
      NULLIF(btrim(concat_ws(' ',
        NULLIF(btrim(v_u.cliente_snapshot->>'indirizzo_cap'), ''),
        NULLIF(btrim(v_u.cliente_snapshot->>'indirizzo_comune'), ''))), ''),
      NULLIF(btrim(v_u.cliente_snapshot->>'indirizzo_provincia'), ''))), ''),
    NULLIF(btrim(v_u.destinatario_libero->>'indirizzo'), ''),
    CASE WHEN v_u.order_id IS NOT NULL THEN
      (SELECT NULLIF(btrim(COALESCE(NULLIF(btrim(o.indirizzo_lavori), ''), NULLIF(btrim(o.work_address), ''))), '')
         FROM public.orders o WHERE o.id = v_u.order_id AND o.company_id = v_company_id)
    END
  );

  -- Il destinatario del documento: lo snapshot dell'uscita; se manca, la
  -- commessa (cantiere) o i dati scritti a mano (libero).
  v_snapshot := v_u.cliente_snapshot;
  IF v_snapshot IS NULL OR v_snapshot = '{}'::jsonb THEN
    IF v_u.order_id IS NOT NULL THEN
      SELECT jsonb_strip_nulls(jsonb_build_object(
               'ragione_sociale', COALESCE(
                 NULLIF(btrim(concat_ws(' ', NULLIF(btrim(c.first_name), ''), NULLIF(btrim(c.last_name), ''))), ''),
                 'Commessa ' || o.order_code),
               'indirizzo_via', NULLIF(btrim(COALESCE(NULLIF(btrim(o.indirizzo_lavori), ''), o.work_address)), ''),
               'indirizzo_nazione', 'IT',
               'tipo_cliente', 'B2B'))
        INTO v_snapshot
        FROM public.orders o
        LEFT JOIN public.profiles c ON c.id = o.customer_id
       WHERE o.id = v_u.order_id AND o.company_id = v_company_id;
    ELSIF v_u.destinatario_libero IS NOT NULL THEN
      v_snapshot := jsonb_strip_nulls(jsonb_build_object(
        'ragione_sociale', v_u.destinatario_libero->>'ragione_sociale',
        'partita_iva', v_u.destinatario_libero->>'partita_iva',
        'indirizzo_via', v_u.destinatario_libero->>'indirizzo',
        'indirizzo_nazione', 'IT'));
    END IF;
  END IF;
  v_snapshot := COALESCE(v_snapshot, '{}'::jsonb);

  -- Materiale portato su un proprio cantiere non è una vendita.
  v_causale := COALESCE(
    NULLIF(btrim(p_ddt_extra->>'causale_trasporto'), ''),
    CASE WHEN v_u.destinatario_tipo = 'cantiere' THEN 'trasferimento_cantiere' ELSE 'vendita' END
  );

  INSERT INTO public.documenti_fiscali (
    company_id, tipo, numero, numero_progressivo, anno, data_emissione, stato,
    ordine_id, anagrafica_id, cliente_snapshot, righe, note_documento,
    ddt_causale_trasporto, ddt_aspetto_beni, ddt_numero_colli, ddt_peso,
    ddt_mezzo_trasporto, ddt_porto, ddt_vettore, ddt_indirizzo_consegna
  ) VALUES (
    v_company_id, 'ddt', v_numero_ddt, v_progressivo, v_year, CURRENT_DATE, 'bozza',
    v_u.order_id,
    CASE WHEN v_u.destinatario_tipo = 'cliente' THEN v_u.customer_id
         ELSE (SELECT a.id FROM public.anagrafiche_native a
                WHERE a.id = v_u.customer_id AND a.company_id = v_company_id) END,
    v_snapshot, v_u.righe,
    NULLIF(concat_ws(' · ', NULLIF(btrim(p_ddt_extra->>'note_documento'), ''), v_u.note), ''),
    v_causale,
    NULLIF(btrim(p_ddt_extra->>'aspetto_beni'), ''),
    NULLIF(NULLIF(btrim(p_ddt_extra->>'numero_colli'), '')::integer, 0),
    NULLIF(btrim(p_ddt_extra->>'peso'), ''),
    NULLIF(btrim(p_ddt_extra->>'mezzo_trasporto'), ''),
    COALESCE(NULLIF(btrim(p_ddt_extra->>'porto'), ''), 'Franco'),
    COALESCE(v_u.vettore, CASE WHEN NULLIF(btrim(p_ddt_extra->>'vettore'), '') IS NOT NULL THEN jsonb_build_object('descrizione', p_ddt_extra->>'vettore') END),
    CASE WHEN v_indirizzo IS NOT NULL THEN jsonb_build_object('indirizzo', v_indirizzo) END
  ) RETURNING id INTO v_documento_id;

  UPDATE public.warehouse_uscite SET documento_id = v_documento_id, stato = 'ddt_creato', updated_at = now() WHERE id = p_uscita_id;
  UPDATE public.warehouse_movements SET notes = 'Uscita ' || v_u.numero || ' · DDT ' || v_numero_ddt WHERE uscita_id = p_uscita_id;

  RETURN QUERY SELECT v_documento_id, v_numero_ddt;
END;
$function$;
create function public.create_ddt_from_uscita(p_uscita_id uuid, p_ddt_extra jsonb default null) returns table(documento_id uuid, numero_ddt text) language plpgsql as $$ begin if current_setting('test.ristretto', true) = 'si' then return query select * from private.commercial_rls_rpc_243454($1,$2); else return query select * from private.commercial_raw_rpc_243454($1,$2); end if; end $$;
insert into private.commercial_rpc_versions select 'create_ddt_from_uscita(uuid,jsonb)', replace(pg_get_functiondef(p.oid), 'private.commercial_raw_rpc_243454(', 'public.create_ddt_from_uscita(') from pg_proc p where p.proname = 'commercial_raw_rpc_243454';
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_754032(p_prelievo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_p public.prelievi_campo;
  v_year int := extract(year from current_date)::int;
  v_numero text;
  v_prog int;
  v_doc uuid;
  v_cust uuid;
  v_ana record;
  v_snapshot jsonb;
  v_anagrafica uuid;
  v_righe jsonb;
begin
  if v_uid is null then raise exception 'Non autenticato'; end if;
  v_company := public.get_user_company_id(v_uid);
  if not public.has_permission(v_uid, 'can_edit_warehouse') then
    raise exception 'Non puoi generare il DDT';
  end if;
  select * into v_p from public.prelievi_campo where id = p_prelievo_id and company_id = v_company;
  if not found then raise exception 'Prelievo non trovato'; end if;
  if v_p.documento_id is not null then
    return jsonb_build_object('documento_id', v_p.documento_id, 'numero', v_p.documento_numero);
  end if;
  if v_p.stato <> 'consegnato' then raise exception 'Il DDT si genera su un prelievo consegnato'; end if;
  if coalesce(jsonb_array_length(v_p.righe), 0) = 0 then raise exception 'Prelievo senza righe'; end if;

  if v_p.order_id is not null then
    select customer_id into v_cust from public.orders where id = v_p.order_id and company_id = v_company;
  end if;
  if v_cust is not null then
    select id, ragione_sociale, nome, cognome, partita_iva, codice_fiscale,
           indirizzo_via, indirizzo_cap, indirizzo_comune, indirizzo_provincia
      into v_ana
      from public.anagrafiche_native where company_id = v_company and cliente_id = v_cust limit 1;
    if found then
      v_anagrafica := v_ana.id;
      v_snapshot := jsonb_strip_nulls(jsonb_build_object(
        'ragione_sociale', v_ana.ragione_sociale, 'nome', v_ana.nome, 'cognome', v_ana.cognome,
        'partita_iva', v_ana.partita_iva, 'codice_fiscale', v_ana.codice_fiscale,
        'indirizzo_via', v_ana.indirizzo_via, 'indirizzo_cap', v_ana.indirizzo_cap,
        'indirizzo_comune', v_ana.indirizzo_comune, 'indirizzo_provincia', v_ana.indirizzo_provincia));
    else
      declare v_fn text; v_ln text;
      begin
        select first_name, last_name into v_fn, v_ln from public.profiles where id = v_cust;
        v_snapshot := jsonb_strip_nulls(jsonb_build_object(
          'ragione_sociale', nullif(trim(concat_ws(' ', v_fn, v_ln)), ''),
          'nome', v_fn, 'cognome', v_ln));
      end;
    end if;
  end if;
  if v_snapshot is null or v_snapshot = '{}'::jsonb then
    v_snapshot := jsonb_build_object('ragione_sociale', 'Trasferimento a cantiere');
  end if;

  select jsonb_agg(jsonb_build_object(
           'numero_linea', ord,
           'descrizione', coalesce(r->>'name', 'Articolo'),
           'quantita', coalesce((r->>'quantita')::numeric, 0),
           'unita_misura', coalesce(nullif(r->>'unita',''), 'pz'),
           'prezzo_unitario', 0, 'imponibile', 0, 'aliquota_iva', '0', 'imposta', 0, 'totale_riga', 0))
    into v_righe
    from (select value r, row_number() over () ord from jsonb_array_elements(v_p.righe)) t;

  v_numero := public.genera_numero_documento_native(v_company, 'ddt'::text, v_year);
  v_prog := coalesce(nullif(split_part(v_numero, '-', array_length(string_to_array(v_numero, '-'), 1)), '')::int, 1);

  insert into public.documenti_fiscali (
    company_id, tipo, numero, numero_progressivo, anno, data_emissione, stato,
    ordine_id, anagrafica_id, cliente_snapshot, righe, note_documento,
    ddt_causale_trasporto, ddt_porto
  ) values (
    v_company, 'ddt', v_numero, v_prog, v_year, current_date, 'bozza',
    v_p.order_id, v_anagrafica, v_snapshot, v_righe,
    nullif(concat_ws(' · ', 'Prelievo da cantiere', v_p.note), ''),
    'Trasferimento a cantiere', 'Franco'
  ) returning id into v_doc;

  update public.prelievi_campo set documento_id = v_doc, documento_numero = v_numero where id = p_prelievo_id;
  return jsonb_build_object('documento_id', v_doc, 'numero', v_numero);
end $function$;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_754032(p_prelievo_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_p public.prelievi_campo;
  v_year int := extract(year from current_date)::int;
  v_numero text;
  v_prog int;
  v_doc uuid;
  v_cust uuid;
  v_ana record;
  v_snapshot jsonb;
  v_anagrafica uuid;
  v_righe jsonb;
begin
  if v_uid is null then raise exception 'Non autenticato'; end if;
  v_company := public.get_user_company_id(v_uid);
  if not public.has_permission(v_uid, 'can_edit_warehouse') then
    raise exception 'Non puoi generare il DDT';
  end if;
  select * into v_p from public.prelievi_campo where id = p_prelievo_id and company_id = v_company;
  if not found then raise exception 'Prelievo non trovato'; end if;
  if v_p.documento_id is not null then
    return jsonb_build_object('documento_id', v_p.documento_id, 'numero', v_p.documento_numero);
  end if;
  if v_p.stato <> 'consegnato' then raise exception 'Il DDT si genera su un prelievo consegnato'; end if;
  if coalesce(jsonb_array_length(v_p.righe), 0) = 0 then raise exception 'Prelievo senza righe'; end if;

  if v_p.order_id is not null then
    select customer_id into v_cust from public.orders where id = v_p.order_id and company_id = v_company;
  end if;
  if v_cust is not null then
    select id, ragione_sociale, nome, cognome, partita_iva, codice_fiscale,
           indirizzo_via, indirizzo_cap, indirizzo_comune, indirizzo_provincia
      into v_ana
      from public.anagrafiche_native where company_id = v_company and cliente_id = v_cust limit 1;
    if found then
      v_anagrafica := v_ana.id;
      v_snapshot := jsonb_strip_nulls(jsonb_build_object(
        'ragione_sociale', v_ana.ragione_sociale, 'nome', v_ana.nome, 'cognome', v_ana.cognome,
        'partita_iva', v_ana.partita_iva, 'codice_fiscale', v_ana.codice_fiscale,
        'indirizzo_via', v_ana.indirizzo_via, 'indirizzo_cap', v_ana.indirizzo_cap,
        'indirizzo_comune', v_ana.indirizzo_comune, 'indirizzo_provincia', v_ana.indirizzo_provincia));
    else
      declare v_fn text; v_ln text;
      begin
        select first_name, last_name into v_fn, v_ln from public.profiles where id = v_cust;
        v_snapshot := jsonb_strip_nulls(jsonb_build_object(
          'ragione_sociale', nullif(trim(concat_ws(' ', v_fn, v_ln)), ''),
          'nome', v_fn, 'cognome', v_ln));
      end;
    end if;
  end if;
  if v_snapshot is null or v_snapshot = '{}'::jsonb then
    v_snapshot := jsonb_build_object('ragione_sociale', 'Trasferimento a cantiere');
  end if;

  select jsonb_agg(jsonb_build_object(
           'numero_linea', ord,
           'descrizione', coalesce(r->>'name', 'Articolo'),
           'quantita', coalesce((r->>'quantita')::numeric, 0),
           'unita_misura', coalesce(nullif(r->>'unita',''), 'pz'),
           'prezzo_unitario', 0, 'imponibile', 0, 'aliquota_iva', '0', 'imposta', 0, 'totale_riga', 0))
    into v_righe
    from (select value r, row_number() over () ord from jsonb_array_elements(v_p.righe)) t;

  v_numero := public.genera_numero_documento_native(v_company, 'ddt'::text, v_year);
  v_prog := coalesce(nullif(split_part(v_numero, '-', array_length(string_to_array(v_numero, '-'), 1)), '')::int, 1);

  insert into public.documenti_fiscali (
    company_id, tipo, numero, numero_progressivo, anno, data_emissione, stato,
    ordine_id, anagrafica_id, cliente_snapshot, righe, note_documento,
    ddt_causale_trasporto, ddt_porto
  ) values (
    v_company, 'ddt', v_numero, v_prog, v_year, current_date, 'bozza',
    v_p.order_id, v_anagrafica, v_snapshot, v_righe,
    nullif(concat_ws(' · ', 'Prelievo da cantiere', v_p.note), ''),
    'Trasferimento a cantiere', 'Franco'
  ) returning id into v_doc;

  update public.prelievi_campo set documento_id = v_doc, documento_numero = v_numero where id = p_prelievo_id;
  return jsonb_build_object('documento_id', v_doc, 'numero', v_numero);
end $function$;
create function public.prelievo_campo_genera_ddt(p_prelievo_id uuid) returns jsonb language plpgsql as $$ begin if current_setting('test.ristretto', true) = 'si' then return private.commercial_rls_rpc_754032($1); else return private.commercial_raw_rpc_754032($1); end if; end $$;
insert into private.commercial_rpc_versions select 'prelievo_campo_genera_ddt(uuid)', replace(pg_get_functiondef(p.oid), 'private.commercial_raw_rpc_754032(', 'public.prelievo_campo_genera_ddt(') from pg_proc p where p.proname = 'commercial_raw_rpc_754032';
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1152717(p_order_id uuid, p_righe jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1152717(p_order_id uuid, p_righe jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;
create function public.materiali_scarica_magazzino(p_order_id uuid, p_righe jsonb) returns integer language plpgsql as $$ begin if current_setting('test.ristretto', true) = 'si' then return private.commercial_rls_rpc_1152717($1,$2); else return private.commercial_raw_rpc_1152717($1,$2); end if; end $$;
insert into private.commercial_rpc_versions select 'materiali_scarica_magazzino(uuid,jsonb)', replace(pg_get_functiondef(p.oid), 'private.commercial_raw_rpc_1152717(', 'public.materiali_scarica_magazzino(') from pg_proc p where p.proname = 'commercial_raw_rpc_1152717';
CREATE OR REPLACE FUNCTION public._prelievo_campo_scarica(p_company uuid, p_warehouse uuid, p_order uuid, p_righe jsonb, p_uid uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_riga jsonb;
  v_stock public.warehouse_stock;
  v_qta numeric;
begin
  set local lock_timeout = '3s';
  for v_riga in select value from jsonb_array_elements(p_righe) order by value->>'stock_item_id' loop
    v_qta := (v_riga->>'quantita')::numeric;
    if v_qta is null or v_qta <= 0 or v_qta = 'NaN'::numeric then
      raise exception 'Indica una quantità positiva per ogni articolo' using errcode = '22023';
    end if;
    select * into v_stock from public.warehouse_stock s
    where s.id = (v_riga->>'stock_item_id')::uuid and s.company_id = p_company for update;
    if not found then raise exception 'Articolo non trovato in magazzino'; end if;
    if (p_warehouse is not null and v_stock.warehouse_id is distinct from p_warehouse)
      or (v_riga ? 'warehouse_id' and v_stock.warehouse_id is distinct from (v_riga->>'warehouse_id')::uuid) then
      raise exception 'L''articolo % è stato spostato in un altro magazzino', v_stock.name;
    end if;
    if coalesce(v_stock.quantity_available, v_stock.quantity, 0) < v_qta then
      raise exception 'Giacenza insufficiente per %. Disponibili %, richiesti %',
        v_stock.name, coalesce(v_stock.quantity_available, v_stock.quantity, 0), v_qta;
    end if;
    update public.warehouse_stock set quantity = quantity - v_qta, updated_at = now() where id = v_stock.id;
    insert into public.warehouse_movements(stock_item_id, movement_type, quantity, performed_by, company_id, warehouse_id, order_id, notes)
      values (v_stock.id, 'scarico', v_qta, p_uid, p_company, v_stock.warehouse_id, p_order,
              coalesce(nullif(p_note, ''), 'Prelievo da cantiere'));
  end loop;
end;
$function$;
CREATE OR REPLACE FUNCTION private.campo_magazzino_preleva(p_azienda uuid, p_cantiere uuid, p_magazzino uuid, p_righe jsonb, p_note text, p_richiesta_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_id uuid := coalesce(p_richiesta_id, gen_random_uuid());
  v_stato text;
  v_righe jsonb;
  v_numero int;
  v_magazzini int;
  v_magazzino uuid;
  v_note text := nullif(btrim(p_note), '');
  v_configurato boolean;
begin
  set local lock_timeout = '3s';
  if private.campo_magazzino_livello(p_azienda) <> 'prelievi' then
    raise exception 'Prelievi non autorizzati' using errcode = '42501';
  end if;

  if p_richiesta_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_id::text, 0));
  end if;
  -- Il retry di una richiesta già registrata restituisce l'esito salvato.
  select p.stato into v_stato from public.prelievi_campo p
  where p.id = v_id and p.company_id = p_azienda and p.operaio_id = v_uid;
  if found then return jsonb_build_object('id', v_id, 'stato', v_stato); end if;

  select exists (
    select 1 from public.staff_permissions s where s.user_id = v_uid and s.company_id = p_azienda and s.magazzino_campo is not null
  ) into v_configurato;
  if p_richiesta_id is not null or v_configurato or p_cantiere is not null then
    if not exists (
      select 1 from public.orders o where o.id = p_cantiere and o.company_id = p_azienda and o.deleted_at is null
        and coalesce(lower(btrim(o.status::text)), '') not in ('completato', 'chiuso', 'annullato', 'completed', 'cancelled')
        and (public.campo_lavoro_su_commessa(o.id) or (p_richiesta_id is null and not v_configurato))
    ) then
      raise exception 'Scegli un cantiere aperto che ti è stato assegnato' using errcode = '42501';
    end if;
  end if;
  if jsonb_typeof(p_righe) is distinct from 'array' then
    raise exception 'Aggiungi almeno un articolo' using errcode = '22023';
  end if;
  if jsonb_array_length(p_righe) not between 1 and 100 then
    raise exception 'Aggiungi da 1 a 100 articoli per prelievo' using errcode = '22023';
  end if;

  -- Nome, unità, ubicazione e disponibilità provengono dalle schede reali.
  -- Il conteggio finale respinge righe duplicate e righe non valide.
  with richieste as (
    select (r->>'stock_item_id')::uuid as id, sum((r->>'quantita')::numeric) as qta
    from jsonb_array_elements(p_righe) r
    where case when jsonb_typeof(r->'quantita') = 'number' then (r->>'quantita')::numeric > 0 else false end
    group by (r->>'stock_item_id')::uuid
  )
  select jsonb_agg(
           jsonb_build_object('stock_item_id', s.id, 'name', s.name, 'unita', s.unita_misura,
                              'quantita', r.qta, 'warehouse_id', s.warehouse_id) order by s.id
         ), count(*), count(distinct coalesce(s.warehouse_id::text, '')), min(s.warehouse_id::text)::uuid
    into v_righe, v_numero, v_magazzini, v_magazzino
    from richieste r
    join public.warehouse_stock s on s.id = r.id and s.company_id = p_azienda
    where private.campo_magazzino_ubicazione(p_azienda, s.warehouse_id)
      and (p_richiesta_id is null and p_magazzino is null or s.warehouse_id is not distinct from p_magazzino)
      and r.qta <= coalesce(s.quantity_available, s.quantity, 0);

  if v_numero <> jsonb_array_length(p_righe) then
    raise exception 'Controlla gli articoli, il magazzino e le quantità disponibili' using errcode = '22023';
  end if;

  select case when c.magazzino_prelievo_conferma is false then 'consegnato' else 'richiesto' end
    into v_stato from public.companies c where c.id = p_azienda;
  insert into public.prelievi_campo(id, company_id, warehouse_id, order_id, operaio_id, righe, note, stato, approvato_da, approvato_at)
  values (v_id, p_azienda, case when v_magazzini = 1 then v_magazzino end, p_cantiere, v_uid, v_righe, v_note, v_stato,
          case when v_stato = 'consegnato' then v_uid end, case when v_stato = 'consegnato' then now() end)
  on conflict (id) do nothing;
  if not found then
    select p.stato into v_stato from public.prelievi_campo p
    where p.id = v_id and p.company_id = p_azienda and p.operaio_id = v_uid;
    if not found then raise exception 'Prelievo non autorizzato' using errcode = '42501'; end if;
  elsif v_stato = 'consegnato' then
    perform public._prelievo_campo_scarica(p_azienda, p_magazzino, p_cantiere, v_righe, v_uid, v_note);
  end if;
  return jsonb_build_object('id', v_id, 'stato', v_stato);
end;
$function$;
CREATE OR REPLACE FUNCTION public.campo_magazzino_preleva(p_azienda uuid, p_cantiere uuid, p_magazzino uuid, p_righe jsonb, p_note text, p_richiesta_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if p_richiesta_id is null then raise exception 'Identificativo prelievo mancante' using errcode = '22023'; end if;
  return private.campo_magazzino_preleva(p_azienda, p_cantiere, p_magazzino, p_righe, p_note, p_richiesta_id);
end;
$function$;
CREATE OR REPLACE FUNCTION private.campo_magazzino_decidi(p_prelievo_id uuid, p_approva boolean, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_azienda uuid := public.get_my_company_id();
  v_uid uuid := auth.uid();
  v_prelievo public.prelievi_campo;
  v_stato text := case when p_approva then 'consegnato' else 'rifiutato' end;
begin
  if v_uid is null or v_azienda is null or public.utente_bloccato() or public.utente_sola_lettura(v_azienda)
     or not public.has_permission_for_company(v_uid, 'can_edit_warehouse', v_azienda) then
    raise exception 'Gestione dei prelievi non autorizzata' using errcode = '42501';
  end if;
  select * into v_prelievo from public.prelievi_campo
    where id = p_prelievo_id and company_id = v_azienda for update;
  if not found or v_prelievo.stato <> 'richiesto' then raise exception 'Prelievo non trovato o già gestito'; end if;

  if p_approva then
    perform public._prelievo_campo_scarica(v_azienda, v_prelievo.warehouse_id, v_prelievo.order_id,
                                            v_prelievo.righe, v_prelievo.operaio_id, v_prelievo.note);
  end if;
  update public.prelievi_campo
  set stato = v_stato, approvato_da = v_uid, approvato_at = now(),
      motivo_rifiuto = case when not p_approva then nullif(btrim(p_motivo), '') end
  where id = v_prelievo.id;
  return jsonb_build_object('id', v_prelievo.id, 'stato', v_stato);
end;
$function$;
CREATE OR REPLACE FUNCTION private.sincronizza_prelievi_rendiconto(doc uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  g public.rendiconti_giornalieri%rowtype;
  s public.warehouse_stock%rowtype;
  azienda uuid;
  x record;
begin
  if not exists(select from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=doc and consumo_id is not null)
    and not exists(select from public.warehouse_movements where rendiconto_id=doc) then return; end if;
  select * into strict g from public.rendiconti_giornalieri where id=doc for update;
  azienda:=private.rendiconto_giornaliero_puo_scrivere(g.order_id);
  perform public.warehouse_access_v2(azienda,'can_edit_warehouse');
  perform public.warehouse_access_v2(azienda,'can_edit_orders');
  for s in select * from public.warehouse_stock where company_id=azienda and id in (
    select prelievo_stock_id from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=doc
    union select stock_item_id from public.warehouse_movements where rendiconto_id=doc
  ) order by id for update loop
    perform public.warehouse_location_access_v2(azienda,s.warehouse_id);
    if s.tracking_mode is distinct from 'fungible' then raise exception 'Seleziona un materiale senza matricola'; end if;
  end loop;
  if exists(select from public.appalto_rendiconto_righe r left join public.warehouse_stock a
    on a.id=r.prelievo_stock_id and a.company_id=azienda
    where r.rendiconto_giornaliero_id=doc and r.consumo_id is not null and (
      a.id is null or r.order_id is distinct from g.order_id or r.quantita is null or r.quantita<=0 or r.quantita>='Infinity'::numeric
      or nullif(btrim(a.unita_misura),'') is null or nullif(btrim(r.unita_misura),'') is null
      or public.ddt_unita(public.unita_confrontabile(a.unita_misura)) is distinct from public.ddt_unita(public.unita_confrontabile(r.unita_misura))
      or (public.unita_confrontabile(a.unita_misura) in ('pz','cad') and trunc(r.quantita)<>r.quantita)
      or (r.fase_id is not null and not exists(select from public.order_work_phases f where f.id=r.fase_id and f.order_id=g.order_id))
    )) then raise exception 'Controlla articolo, fase, quantità e unità di misura del prelievo' using errcode='23514'; end if;

  -- Prima i rientri, poi i prelievi. Una conferma ripetuta ha differenza zero.
  for x in
    with effetti as (
      select r.consumo_id,r.prelievo_stock_id articolo,r.fase_id fase,a.warehouse_id deposito,r.quantita q,0::numeric valore
      from public.appalto_rendiconto_righe r join public.warehouse_stock a on a.id=r.prelievo_stock_id
      where r.rendiconto_giornaliero_id=doc and g.stato='confermato'
      union all
      select m.consumo_id,m.stock_item_id,m.phase_id,m.warehouse_id,
        case when movement_type='scarico' then -quantity else quantity end,
        case when movement_type='scarico' then quantity else -quantity end * m.unit_cost
      from public.warehouse_movements m where m.rendiconto_id=doc
    ) select consumo_id,articolo,fase,deposito,sum(q) delta,sum(valore) costo
      from effetti group by 1,2,3,4 having sum(q)<>0 order by 5,1
  loop
    select * into strict s from public.warehouse_stock where company_id=azienda and id=x.articolo and warehouse_id=x.deposito;
    if x.delta>0 and s.quantity-coalesce(s.quantity_reserved,0)<x.delta then
      raise exception 'Disponibilità insufficiente per %',s.name using errcode='23514';
    end if;
    insert into public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,order_id,
      company_id,warehouse_id,unit_cost,rientro_commessa,phase_id,rendiconto_id,consumo_id)
    values(s.id,case when x.delta>0 then 'scarico' else 'carico' end,abs(x.delta),
      'Rendiconto n. '||g.numero||' del '||g.data,auth.uid(),g.order_id,azienda,s.warehouse_id,
      case when x.delta>0 then s.unit_cost else x.costo/(
        select sum(case when movement_type='scarico' then quantity else -quantity end) from public.warehouse_movements
        where rendiconto_id=doc and consumo_id=x.consumo_id and stock_item_id=s.id and warehouse_id=x.deposito
          and phase_id is not distinct from x.fase) end,x.delta<0,x.fase,doc,x.consumo_id);
    update public.warehouse_stock set quantity=quantity-x.delta,updated_at=clock_timestamp() where id=s.id;
  end loop;
  -- Proiezione del costo netto sul rendiconto. Nessun nuovo costo di acquisto.
  if g.stato='confermato' then
    update public.appalto_rendiconto_righe r set costo_interno=c.netto
    from (select consumo_id,round(sum((case when movement_type='scarico' then quantity else -quantity end)*unit_cost),2) netto
      from public.warehouse_movements where rendiconto_id=doc group by consumo_id) c
    where r.rendiconto_giornaliero_id=doc and r.consumo_id=c.consumo_id and r.costo_interno is distinct from c.netto;
  end if;
end $function$;
insert into private.commessa_importi_lettori_verificati select 'private.commercial_rls_rpc_1242201', 'prova', current_date, md5(prosrc) from pg_proc where proname = 'commercial_rls_rpc_1242201';
