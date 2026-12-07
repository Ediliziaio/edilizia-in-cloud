-- Corpi letti in produzione il 07/12/2026 (pg_get_functiondef), prima della
-- chiusura 20290816030000. Le copie rls di trasferimento e rettifica hanno lo
-- stesso corpo della raw; la rls del rientro differisce in due righe, che il
-- test ricostruisce e controlla con l'impronta.
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_161401(p_company_id uuid, p_from_warehouse_id uuid, p_to_warehouse_id uuid, p_transfer_date date DEFAULT CURRENT_DATE, p_notes text DEFAULT NULL::text, p_items jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id          UUID := public.get_my_company_id();
  v_transfer_id         UUID;
  v_from_name           TEXT;
  v_to_name             TEXT;
  v_item                JSONB;
  v_idx                 INTEGER := 0;
  v_stock_item_id       UUID;
  v_qty                 NUMERIC;
  v_src                 RECORD;
  v_dest                RECORD;
  v_dest_stock_item_id  UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessione scaduta. Accedi di nuovo.';
  END IF;
  IF p_company_id IS NULL THEN
    RAISE EXCEPTION 'Azienda obbligatoria.';
  END IF;
  IF p_company_id IS DISTINCT FROM v_company_id
     AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Azienda non valida per l''operazione.';
  END IF;

  IF p_from_warehouse_id IS NULL OR p_to_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'Magazzino di origine e destinazione obbligatori.';
  END IF;
  IF p_from_warehouse_id = p_to_warehouse_id THEN
    RAISE EXCEPTION 'Origine e destinazione devono essere magazzini diversi.';
  END IF;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Nessun articolo da trasferire.';
  END IF;

  SELECT name INTO v_from_name FROM public.warehouses
   WHERE id = p_from_warehouse_id AND company_id = p_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Magazzino di origine non valido per l''azienda.';
  END IF;
  SELECT name INTO v_to_name FROM public.warehouses
   WHERE id = p_to_warehouse_id AND company_id = p_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Magazzino di destinazione non valido per l''azienda.';
  END IF;

  INSERT INTO public.warehouse_transfers (
    company_id, from_warehouse_id, to_warehouse_id, status,
    transfer_date, notes, created_by
  ) VALUES (
    p_company_id, p_from_warehouse_id, p_to_warehouse_id, 'confermato',
    COALESCE(p_transfer_date, CURRENT_DATE), NULLIF(p_notes, ''), auth.uid()
  )
  RETURNING id INTO v_transfer_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_stock_item_id := (v_item->>'stock_item_id')::UUID;
    v_qty           := COALESCE((v_item->>'quantity')::NUMERIC, 0);

    IF v_stock_item_id IS NULL THEN
      RAISE EXCEPTION 'Articolo non valido nella riga %.', v_idx + 1;
    END IF;
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Quantità non valida per l''articolo (riga %).', v_idx + 1;
    END IF;

    SELECT id, name, description, quantity, unit_cost, vat_rate, supplier_id,
           section_id, min_stock_level, barcode, internal_code, tracking_mode,
           requires_warranty, default_warranty_months
      INTO v_src
      FROM public.warehouse_stock
     WHERE id = v_stock_item_id
       AND company_id = p_company_id
       AND warehouse_id = p_from_warehouse_id
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Articolo non trovato nel magazzino di origine.';
    END IF;

    IF v_src.quantity < v_qty THEN
      RAISE EXCEPTION 'Giacenza insufficiente per "%": disponibili %, richiesti %.',
        v_src.name, v_src.quantity, v_qty;
    END IF;

    UPDATE public.warehouse_stock
       SET quantity = quantity - v_qty::INTEGER,
           updated_at = now()
     WHERE id = v_src.id;

    SELECT id, quantity INTO v_dest
      FROM public.warehouse_stock
     WHERE company_id = p_company_id
       AND warehouse_id = p_to_warehouse_id
       AND name = v_src.name
     FOR UPDATE;

    IF FOUND THEN
      v_dest_stock_item_id := v_dest.id;
      UPDATE public.warehouse_stock
         SET quantity = quantity + v_qty::INTEGER,
             updated_at = now()
       WHERE id = v_dest.id;
    ELSE
      INSERT INTO public.warehouse_stock (
        company_id, warehouse_id, name, description, quantity,
        unit_cost, vat_rate, supplier_id, section_id, min_stock_level,
        barcode, internal_code, tracking_mode, requires_warranty,
        default_warranty_months
      ) VALUES (
        p_company_id, p_to_warehouse_id, v_src.name, v_src.description, v_qty::INTEGER,
        COALESCE(v_src.unit_cost, 0), COALESCE(v_src.vat_rate, 22), v_src.supplier_id,
        v_src.section_id, COALESCE(v_src.min_stock_level, 0), v_src.barcode,
        v_src.internal_code, COALESCE(v_src.tracking_mode, 'fungible'),
        COALESCE(v_src.requires_warranty, false), v_src.default_warranty_months
      )
      RETURNING id INTO v_dest_stock_item_id;
    END IF;

    INSERT INTO public.warehouse_transfer_items (
      transfer_id, stock_item_id, quantity, sort_order
    ) VALUES (
      v_transfer_id, v_stock_item_id, v_qty, v_idx
    );

    INSERT INTO public.warehouse_movements (
      stock_item_id, movement_type, quantity, notes,
      performed_by, company_id, warehouse_id
    ) VALUES
      (v_stock_item_id, 'scarico', v_qty::INTEGER,
       'Trasferimento verso ' || COALESCE(v_to_name, ''),
       auth.uid(), p_company_id, p_from_warehouse_id),
      (v_dest_stock_item_id, 'carico', v_qty::INTEGER,
       'Trasferimento da ' || COALESCE(v_from_name, ''),
       auth.uid(), p_company_id, p_to_warehouse_id);

    v_idx := v_idx + 1;
  END LOOP;

  RETURN v_transfer_id;
END;
$function$
;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_161404(p_audit_id uuid, p_company_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id    UUID := public.get_my_company_id();
  v_stock_item_id UUID;
  v_difference    INTEGER;
  v_applied       BOOLEAN;
  v_warehouse_id  UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessione scaduta. Accedi di nuovo.';
  END IF;
  IF p_company_id IS NULL THEN
    RAISE EXCEPTION 'Azienda obbligatoria.';
  END IF;
  IF p_company_id IS DISTINCT FROM v_company_id
     AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Azienda non valida per l''operazione.';
  END IF;

  SELECT stock_item_id, difference, adjustment_applied
    INTO v_stock_item_id, v_difference, v_applied
    FROM public.inventory_audits
   WHERE id = p_audit_id AND company_id = p_company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rettifica non trovata o non accessibile.';
  END IF;
  IF v_applied THEN
    RAISE EXCEPTION 'Rettifica già applicata.';
  END IF;

  UPDATE public.inventory_audits
     SET adjustment_applied = true
   WHERE id = p_audit_id;

  IF v_difference = 0 THEN
    RETURN;
  END IF;

  SELECT warehouse_id INTO v_warehouse_id
    FROM public.warehouse_stock
   WHERE id = v_stock_item_id AND company_id = p_company_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Articolo di magazzino non trovato per la rettifica.';
  END IF;

  UPDATE public.warehouse_stock
     SET quantity = GREATEST(0, quantity + v_difference),
         updated_at = now()
   WHERE id = v_stock_item_id;

  INSERT INTO public.warehouse_movements (
    stock_item_id, movement_type, quantity, notes,
    performed_by, company_id, warehouse_id
  ) VALUES (
    v_stock_item_id,
    CASE WHEN v_difference > 0 THEN 'carico' ELSE 'scarico' END,
    abs(v_difference),
    'Rettifica inventariale — differenza: '
      || CASE WHEN v_difference > 0 THEN '+' ELSE '' END || v_difference::TEXT,
    auth.uid(), p_company_id, v_warehouse_id
  );
END;
$function$
;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1033118(p_riga uuid, p_quantita numeric, p_magazzino uuid DEFAULT NULL::uuid, p_gia_rientrati numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.order_items;
  o public.orders;
  ws public.warehouse_stock;
  v_magazzino uuid;
  v_scheda uuid;
  v_coperta numeric;
  v_valore numeric;
  v_rientrati numeric;
  v_posati numeric;
  v_comprato numeric;
  v_avanzano numeric;
  v_unita text;
  v_costo_uscita numeric;
begin
  select * into r from public.order_items where id = p_riga for update;
  if r.id is null then raise exception 'Articolo non trovato.' using errcode = 'P0002'; end if;
  select * into o from public.orders where id = r.order_id;
  if auth.uid() is null
     or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', o.company_id), false)
     or not public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id) then
    raise exception 'Non puoi modificare i materiali di questa commessa.' using errcode = '42501';
  end if;
  v_unita := public.unita_confrontabile(r.unita_misura);
  if v_unita = 'a corpo' then
    raise exception '«%» è a corpo: non ha pezzi da far rientrare. Carica in magazzino quello che avanza come articolo a sé.', r.name
      using errcode = '22023';
  end if;
  if coalesce(p_quantita, 0) <= 0 or p_quantita <> trunc(p_quantita) then
    raise exception 'Il magazzino conta pezzi interi: indica quanti ne rientrano.' using errcode = '22023';
  end if;

  select c.coperta, c.valore_oda into v_coperta, v_valore
    from public.oda_copertura_righe(o.id) c where c.order_item_id = r.id;
  if r.stock_item_id is null and coalesce(v_coperta, 0) <= 0 then
    raise exception '«%» non passa da un ordine d''acquisto né dal magazzino: il suo costo sta nelle fatture della commessa, correggilo lì.', r.name
      using errcode = '22023';
  end if;

  select coalesce(sum(m.quantity), 0) into v_rientrati
    from public.warehouse_movements m
   where m.order_item_id = r.id and m.order_id = o.id and m.movement_type = 'carico' and m.rientro_commessa
     and coalesce(m.notes, '') not like 'Divisione tra le fasi:%';
  if p_gia_rientrati is not null and p_gia_rientrati <> v_rientrati then
    raise exception 'Nel frattempo di «%» ne sono già rientrati %: ricarica la pagina e ricontrolla.', r.name, v_rientrati
      using errcode = 'PT409';
  end if;

  select coalesce(sum((e->>'quantita')::numeric), 0) into v_posati
    from public.campo_rapportini cr
    cross join lateral jsonb_array_elements(case when jsonb_typeof(cr.materiali_usati) = 'array' then cr.materiali_usati else '[]'::jsonb end) e
   where cr.order_id = o.id and cr.stato = 'approvato'
     and e->>'order_item_id' = r.id::text
     and coalesce(e->>'quantita', '') ~ '^[0-9]+([.][0-9]+)?$'
     and (coalesce(e->>'stock_item_id', '') = '' or e->>'stock_item_id' = coalesce(r.stock_item_id::text, ''))
     and (coalesce(btrim(e->>'unita'), '') = '' or public.unita_confrontabile(e->>'unita') = v_unita);

  v_comprato := greatest(coalesce(v_coperta, 0), coalesce(r.quantity, 0));
  v_avanzano := v_comprato - v_posati - v_rientrati;
  if p_quantita > v_avanzano then
    raise exception 'Di «%» ne avanzano %: comprati %, posati % (rapportini approvati), già rientrati %.',
      r.name, greatest(v_avanzano, 0), v_comprato, v_posati, v_rientrati using errcode = '22023';
  end if;

  if r.stock_item_id is not null then
    v_scheda := r.stock_item_id;
  else
    select w.id into v_magazzino from public.warehouses w
     where w.company_id = o.company_id and coalesce(w.is_active, true)
       and (w.id = p_magazzino or (p_magazzino is null and w.linked_order_id is null))
     order by (w.id = p_magazzino) desc nulls last, w.is_default desc nulls last, w.position nulls last, w.created_at
     limit 1;
    if v_magazzino is null then
      raise exception 'Nessun magazzino dell''azienda dove far rientrare la merce: creane uno in Magazzino.' using errcode = '22023';
    end if;
    select s.id into v_scheda from public.warehouse_stock s
     where s.company_id = o.company_id and s.warehouse_id = v_magazzino
       and lower(btrim(s.name)) = lower(btrim(r.name))
     order by s.created_at limit 1;
    if v_scheda is null then
      insert into public.warehouse_stock (company_id, warehouse_id, name, description, quantity, unit_cost, vat_rate, supplier_id)
      values (o.company_id, v_magazzino, r.name, 'Rientrato dalla commessa ' || coalesce(o.order_code, ''), 0,
              case when coalesce(v_coperta, 0) > 0 then round(v_valore / v_coperta, 4) else r.purchase_price end, r.vat_rate, r.supplier_id)
      returning id into v_scheda;
    end if;
  end if;

  select * into ws from public.warehouse_stock where id = v_scheda and company_id = o.company_id for update;
  if ws.id is null then
    raise exception 'La scheda di magazzino di «%» non c''è più: rientro non registrato.', r.name using errcode = 'P0002';
  end if;

  -- Il rientro vale quanto è costato uscire, non il medio di oggi: un acquisto
  -- fatto nel frattempo a un prezzo diverso creerebbe o distruggerebbe valore
  -- dal nulla, e la commessa si vedrebbe accreditare più (o meno) di quanto le
  -- era stato addebitato. Si prende la media degli scarichi di QUESTA riga su
  -- QUESTO articolo; se la merce non è mai passata dal magazzino, il prezzo
  -- dell'ordine d'acquisto; in ultima istanza il medio della scheda.
  select sum(m.quantity * m.unit_cost) / nullif(sum(m.quantity), 0)
    into v_costo_uscita
    from public.warehouse_movements m
   where m.order_item_id = r.id and m.stock_item_id = ws.id
     and m.movement_type = 'scarico' and coalesce(m.unit_cost, 0) > 0;
  if coalesce(v_costo_uscita, 0) <= 0 and coalesce(v_coperta, 0) > 0 then
    v_costo_uscita := v_valore / v_coperta;
  end if;
  if coalesce(v_costo_uscita, 0) <= 0 then
    v_costo_uscita := nullif(r.purchase_price, 0);
  end if;
  if coalesce(v_costo_uscita, 0) <= 0 then
    v_costo_uscita := ws.unit_cost;
  end if;

  update public.warehouse_stock set quantity = coalesce(quantity, 0) + p_quantita, updated_at = now() where id = ws.id;
  insert into public.warehouse_movements
    (stock_item_id, order_item_id, movement_type, quantity, notes, performed_by, order_id, company_id, warehouse_id, unit_cost, rientro_commessa)
  values (ws.id, r.id, 'carico', p_quantita,
          'Rientro dal cantiere: ' || p_quantita || ' ' || coalesce(nullif(r.unita_misura, ''), 'pz') || ' non posati',
          auth.uid(), o.id, o.company_id, ws.warehouse_id, round(v_costo_uscita, 4), true);

  return jsonb_build_object('stock_item_id', ws.id, 'warehouse_id', ws.warehouse_id, 'quantita', p_quantita,
                            'rientrati', v_rientrati + p_quantita, 'posati', v_posati, 'avanzano', v_avanzano - p_quantita,
                            'costo_unitario', round(v_costo_uscita, 4));
end
$function$
;
