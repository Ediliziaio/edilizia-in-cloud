-- Definizioni di produzione al 07/12/2026 (pg_get_functiondef), usate dalle prove
-- dei segni di comando del Magazzino. Impronte attese del corpo:
--   commercial_raw_rpc_1242295 (warehouse_transfer_v3)        e895f55d273fd7be375d45c717cfa7d6
--   commercial_raw_rpc_1242302 (warehouse_inventory_apply_v3) ee2f65abf829e0f7421b8508c8f80e9a
--   warehouse_rettifica_giacenza                              c7fa04bdf63f60cf38d166d962142cd9
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1242295(p_company_id uuid, p_from_warehouse_id uuid, p_to_warehouse_id uuid, p_transfer_date date, p_notes text, p_items jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE replay jsonb; result jsonb; src public.warehouse_stock; dst public.warehouse_stock; unit public.stock_units;
 row jsonb; qty numeric; root_id uuid; tid uuid:=gen_random_uuid(); dest uuid; serial text; idx integer:=0; from_name text; to_name text;
BEGIN
 PERFORM public.warehouse_access_v2(p_company_id,'can_edit_warehouse');
 IF p_from_warehouse_id IS NULL OR p_to_warehouse_id IS NULL OR p_from_warehouse_id=p_to_warehouse_id THEN
   RAISE EXCEPTION 'Scegli due magazzini diversi.' USING ERRCODE='22023'; END IF;
 SELECT name INTO from_name FROM public.warehouses WHERE id=p_from_warehouse_id AND company_id=p_company_id AND is_active;
 SELECT name INTO to_name FROM public.warehouses WHERE id=p_to_warehouse_id AND company_id=p_company_id AND is_active;
 PERFORM public.warehouse_location_access_v3(p_company_id,p_from_warehouse_id);
 PERFORM public.warehouse_location_access_v3(p_company_id,p_to_warehouse_id);
 IF from_name IS NULL OR to_name IS NULL THEN RAISE EXCEPTION 'Magazzino non accessibile.' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)=0 OR jsonb_array_length(p_items)>500 THEN
   RAISE EXCEPTION 'Aggiungi almeno un articolo.' USING ERRCODE='22023'; END IF;
 IF (SELECT count(DISTINCT v->>'stock_item_id') FROM jsonb_array_elements(p_items) v)<>jsonb_array_length(p_items) THEN
   RAISE EXCEPTION 'Un articolo può comparire una sola volta nel trasferimento.' USING ERRCODE='22023'; END IF;
 replay:=public.warehouse_claim_v2(p_company_id,p_request_id,'transfer',jsonb_build_object('from',p_from_warehouse_id,'to',p_to_warehouse_id,'date',p_transfer_date,'notes',p_notes,'items',p_items));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 -- Unisce anche i trasferimenti incrociati e la creazione delle schede destinazione.
 PERFORM pg_advisory_xact_lock(hashtextextended('warehouse-transfer-v3:'||p_company_id::text,0));
 PERFORM s.id FROM public.warehouse_stock s WHERE s.company_id=p_company_id AND (s.id IN (SELECT (v->>'stock_item_id')::uuid FROM jsonb_array_elements(p_items) v)
   OR s.id IN (SELECT l.destination_stock_id FROM public.warehouse_transfer_links_v3 l JOIN jsonb_array_elements(p_items) v ON l.source_stock_id=coalesce((SELECT root_stock_id FROM public.warehouse_stock_identity_v3 WHERE stock_item_id=(v->>'stock_item_id')::uuid),(v->>'stock_item_id')::uuid) WHERE l.company_id=p_company_id AND l.destination_warehouse_id=p_to_warehouse_id)) ORDER BY s.id FOR UPDATE;
 INSERT INTO public.warehouse_transfers(id,company_id,from_warehouse_id,to_warehouse_id,status,transfer_date,notes,created_by)
 VALUES(tid,p_company_id,p_from_warehouse_id,p_to_warehouse_id,'ricevuto',coalesce(p_transfer_date,current_date),p_notes,auth.uid());
 FOR row IN SELECT * FROM jsonb_array_elements(p_items) LOOP
   SELECT * INTO src FROM public.warehouse_stock WHERE id=(row->>'stock_item_id')::uuid AND warehouse_id=p_from_warehouse_id AND company_id=p_company_id;
   qty:=(row->>'quantity')::numeric;
   IF src.id IS NULL THEN RAISE EXCEPTION 'Articolo non presente nel magazzino di partenza.' USING ERRCODE='P0002'; END IF;
   IF qty IS NULL OR qty::text IN ('NaN','Infinity','-Infinity') OR qty<=0 THEN RAISE EXCEPTION 'Quantità non valida.' USING ERRCODE='22023'; END IF;
   IF (src.tracking_mode='serialized' OR public.unita_confrontabile(src.unita_misura)='pz') AND qty<>trunc(qty) THEN
     RAISE EXCEPTION 'Per questo articolo servono unità intere.' USING ERRCODE='22023'; END IF;
   IF qty>src.quantity_available THEN RAISE EXCEPTION 'Disponibile cambiato per %: utilizzabili %, richiesti %.',src.name,src.quantity_available,qty USING ERRCODE='PT409'; END IF;
   INSERT INTO public.warehouse_stock_identity_v3 VALUES(src.id,src.id,p_company_id) ON CONFLICT DO NOTHING;
   SELECT root_stock_id INTO root_id FROM public.warehouse_stock_identity_v3 WHERE stock_item_id=src.id AND company_id=p_company_id;
   INSERT INTO public.warehouse_transfer_links_v3 VALUES(p_company_id,root_id,src.warehouse_id,src.id) ON CONFLICT DO NOTHING;
   SELECT destination_stock_id INTO dest FROM public.warehouse_transfer_links_v3 WHERE company_id=p_company_id AND source_stock_id=root_id AND destination_warehouse_id=p_to_warehouse_id;
   IF dest IS NULL THEN
     -- Nessun abbinamento per nome; la provenienza rimane esplicita. Codici
     -- univoci aziendali e ubicazione non vengono duplicati in un altro deposito.
     INSERT INTO public.warehouse_stock(company_id,warehouse_id,name,description,quantity,unit_cost,vat_rate,supplier_id,min_stock_level,tracking_mode,requires_warranty,default_warranty_months,unita_misura,article_family_id,prezzo_da_definire)
     VALUES(p_company_id,p_to_warehouse_id,src.name,src.description,0,src.unit_cost,src.vat_rate,src.supplier_id,0,src.tracking_mode,src.requires_warranty,src.default_warranty_months,src.unita_misura,src.article_family_id,src.prezzo_da_definire) RETURNING id INTO dest;
     INSERT INTO public.warehouse_transfer_links_v3 VALUES(p_company_id,root_id,p_to_warehouse_id,dest);
     INSERT INTO public.warehouse_stock_identity_v3 VALUES(dest,root_id,p_company_id);
   END IF;
   SELECT * INTO dst FROM public.warehouse_stock WHERE id=dest AND company_id=p_company_id AND warehouse_id=p_to_warehouse_id;
   IF dst.id IS NULL OR dst.tracking_mode<>src.tracking_mode OR public.unita_confrontabile(dst.unita_misura)<>public.unita_confrontabile(src.unita_misura) THEN
     RAISE EXCEPTION 'Scheda di destinazione non coerente: verifica la provenienza.' USING ERRCODE='PT409'; END IF;
   IF src.tracking_mode='serialized' THEN
     IF jsonb_typeof(row->'serial_numbers') IS DISTINCT FROM 'array' OR jsonb_array_length(row->'serial_numbers')<>qty OR
       (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(row->'serial_numbers'))<>qty THEN
       RAISE EXCEPTION 'Scegli un seriale distinto per ogni pezzo.' USING ERRCODE='22023'; END IF;
     PERFORM id FROM public.stock_units WHERE stock_item_id=src.id ORDER BY id FOR UPDATE;
     FOR serial IN SELECT jsonb_array_elements_text(row->'serial_numbers') LOOP
       SELECT * INTO unit FROM public.stock_units WHERE company_id=p_company_id AND stock_item_id=src.id AND warehouse_id=p_from_warehouse_id AND serial_number=serial;
       IF unit.id IS NULL OR unit.status<>'available' THEN RAISE EXCEPTION 'Seriale % non disponibile per il trasferimento.',serial USING ERRCODE='PT409'; END IF;
       UPDATE public.stock_units SET stock_item_id=dest,warehouse_id=p_to_warehouse_id,section_id=NULL,updated_at=now() WHERE id=unit.id;
     END LOOP;
   ELSIF coalesce(row->'serial_numbers','[]'::jsonb) NOT IN ('[]'::jsonb,'null'::jsonb) THEN
     RAISE EXCEPTION 'Articolo senza matricole: rimuovi i seriali.' USING ERRCODE='22023';
   END IF;
   INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost,costo_provvisorio)
   VALUES(src.id,'scarico',qty,'Trasferimento verso '||to_name,auth.uid(),p_company_id,p_from_warehouse_id,src.unit_cost,src.prezzo_da_definire),
     (dest,'carico',qty,'Trasferimento da '||from_name,auth.uid(),p_company_id,p_to_warehouse_id,src.unit_cost,src.prezzo_da_definire);
   UPDATE public.warehouse_stock SET quantity=quantity-qty,updated_at=now() WHERE id=src.id;
   UPDATE public.warehouse_stock SET quantity=quantity+qty,updated_at=now() WHERE id=dest;
   INSERT INTO public.warehouse_transfer_items(transfer_id,stock_item_id,destination_stock_item_id,quantity,quantity_received,sort_order,serial_numbers)
   VALUES(tid,src.id,dest,qty,qty,idx,row->'serial_numbers');
   idx:=idx+1;
 END LOOP;
 result:=jsonb_build_object('transfer_id',tid,'status','ricevuto','righe',idx);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=p_company_id AND request_id=p_request_id;
 RETURN result;
END $function$;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1242302(p_audit_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE a public.warehouse_inventory_counts_v3;s public.warehouse_stock;u public.stock_units;replay jsonb;result jsonb;direction text;amount numeric;
BEGIN
 SELECT * INTO a FROM public.warehouse_inventory_counts_v3 WHERE id=p_audit_id;
 PERFORM public.warehouse_access_v2(a.company_id,'can_edit_warehouse');
 PERFORM public.warehouse_location_access_v3(a.company_id,(SELECT warehouse_id FROM public.warehouse_stock WHERE id=a.stock_item_id));
 replay:=public.warehouse_claim_v2(a.company_id,p_request_id,'inventory-apply',jsonb_build_object('audit',p_audit_id));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT * INTO a FROM public.warehouse_inventory_counts_v3 WHERE id=p_audit_id FOR UPDATE;
 IF NOT a.adjustment_applied THEN
   SELECT * INTO s FROM public.warehouse_stock WHERE id=a.stock_item_id AND company_id=a.company_id FOR UPDATE;
   PERFORM id FROM public.stock_units WHERE stock_item_id=s.id ORDER BY id FOR UPDATE;
   IF public.warehouse_inventory_state_v3(s.id) IS DISTINCT FROM a.snapshot THEN
     RAISE EXCEPTION 'Sono avvenuti movimenti dopo il conteggio. Registra un nuovo conteggio: nessuna rettifica applicata.' USING ERRCODE='PT409'; END IF;
   IF a.counted_quantity<s.quantity_reserved THEN RAISE EXCEPTION 'Quantità inferiore agli impegni: rettifica non applicata.' USING ERRCODE='PT409'; END IF;
   IF s.tracking_mode='serialized' THEN
     FOR u IN SELECT * FROM public.stock_units WHERE stock_item_id=s.id AND warehouse_id=s.warehouse_id AND status IN ('available','reserved','inventory_missing') ORDER BY id LOOP
       direction:=NULL;
       IF a.serial_numbers ? u.serial_number AND u.status='inventory_missing' THEN
         direction:='carico'; UPDATE public.stock_units SET status='available',updated_at=now() WHERE id=u.id;
       ELSIF NOT a.serial_numbers ? u.serial_number AND u.status='available' THEN
         direction:='scarico'; UPDATE public.stock_units SET status='inventory_missing',updated_at=now() WHERE id=u.id;
       END IF;
       IF direction IS NOT NULL THEN
         INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)
         VALUES(s.id,direction,1,'Rettifica inventario · S/N '||u.serial_number,auth.uid(),s.company_id,s.warehouse_id,s.unit_cost);
       END IF;
     END LOOP;
   ELSIF a.difference<>0 THEN
     INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)
     VALUES(s.id,CASE WHEN a.difference>0 THEN 'carico' ELSE 'scarico' END,abs(a.difference),'Rettifica inventario',auth.uid(),s.company_id,s.warehouse_id,s.unit_cost);
   END IF;
   UPDATE public.warehouse_stock SET quantity=a.counted_quantity,updated_at=now() WHERE id=s.id;
   UPDATE public.warehouse_inventory_counts_v3 SET adjustment_applied=true,applied_at=now() WHERE id=a.id;
 END IF;
 result:=jsonb_build_object('id',a.id,'adjustment_applied',true,'quantity',a.counted_quantity,'difference',a.difference);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=a.company_id AND request_id=p_request_id;
 RETURN result;
END $function$;
CREATE OR REPLACE FUNCTION public.warehouse_rettifica_giacenza(p_stock_item_id uuid, p_quantita_contata integer, p_quantita_vista integer, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_prima integer; v_company uuid; v_warehouse uuid; v_nome text; v_diff integer; v_mov uuid;
begin
  if auth.uid() is null then
    raise exception 'Accesso negato' using errcode = '42501';
  end if;
  if p_quantita_contata is null or p_quantita_contata < 0 then
    raise exception 'La giacenza non può essere negativa' using errcode = '22023';
  end if;

  select quantity, company_id, warehouse_id, name
    into v_prima, v_company, v_warehouse, v_nome
    from public.warehouse_stock
   where id = p_stock_item_id
   for update;
  if not found then
    raise exception 'Articolo di magazzino non trovato' using errcode = 'P0002';
  end if;

  -- qualcuno ha caricato o scaricato mentre il modulo era aperto
  if p_quantita_vista is not null and v_prima <> p_quantita_vista then
    raise exception 'La giacenza di "%" è cambiata nel frattempo: ora è %, non %. Riapri l''articolo e ricontrolla.',
      coalesce(v_nome, '—'), v_prima, p_quantita_vista using errcode = 'PT409';
  end if;

  v_diff := p_quantita_contata - v_prima;
  if v_diff = 0 then
    return jsonb_build_object('ok', true, 'movimento_id', null, 'giacenza_prima', v_prima, 'giacenza_dopo', v_prima);
  end if;

  update public.warehouse_stock
     set quantity = quantity + v_diff, updated_at = now()
   where id = p_stock_item_id;

  -- il tipo di movimento ammette solo carico/scarico: la rettifica è uno dei due, con la nota che lo dice
  insert into public.warehouse_movements (stock_item_id, movement_type, quantity, notes, performed_by, company_id, warehouse_id)
  values (p_stock_item_id, case when v_diff > 0 then 'carico' else 'scarico' end, abs(v_diff),
          'Rettifica giacenza da ' || v_prima || ' a ' || p_quantita_contata
            || coalesce(' — ' || nullif(btrim(coalesce(p_note, '')), ''), ''),
          auth.uid(), v_company, v_warehouse)
  returning id into v_mov;

  return jsonb_build_object('ok', true, 'movimento_id', v_mov, 'giacenza_prima', v_prima, 'giacenza_dopo', p_quantita_contata);
end;
$function$;
