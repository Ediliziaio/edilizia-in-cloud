-- Proposta locale: da verificare su schema isolato, non applicata in remoto.
-- Riusa gli stessi movimenti e il registro richieste del magazzino esistente.
ALTER TABLE public.warehouse_oda_scan_receipts_v3 ALTER COLUMN order_item_id DROP NOT NULL;
ALTER TABLE public.warehouse_oda_scan_receipts_v3
  ADD COLUMN IF NOT EXISTS warehouse_id uuid REFERENCES public.warehouses(id),
  ADD COLUMN IF NOT EXISTS confirmed_by uuid,
  ADD COLUMN IF NOT EXISTS request_id uuid,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS movimento_id uuid REFERENCES public.warehouse_movements(id),
  ADD COLUMN IF NOT EXISTS ddt_ricezione_id uuid REFERENCES public.ddt_ricezione(id);

DO $patch$
DECLARE
  definizione text;
  prima text := $old$     IF item.order_item_id IS NOT NULL THEN
       INSERT INTO public.warehouse_oda_scan_receipts_v3(company_id,purchase_order_id,purchase_order_item_id,order_item_id,quantity_received) VALUES(c,p_oda_id,item.id,item.order_item_id,qty);

     END IF;$old$;
  dopo text := $new$     INSERT INTO public.warehouse_oda_scan_receipts_v3(company_id,purchase_order_id,purchase_order_item_id,order_item_id,quantity_received,receipt_date,warehouse_id,confirmed_by,request_id,notes,ddt_ricezione_id)
     VALUES(c,p_oda_id,item.id,item.order_item_id,qty,coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date),p_warehouse_id,auth.uid(),nullif(current_setting('app.oda_received_request',true),'')::uuid,nullif(current_setting('app.oda_received_note',true),''),p_ddt_ricezione_id) RETURNING id INTO v_ricezione;$new$;
  controllo_residuo text := $old$     IF qty>item.quantity-item.quantity_received THEN RAISE EXCEPTION 'La quantità supera il residuo della riga ODA.' USING ERRCODE='PT409'; END IF;$old$;
  aggiorna_commessa text := $old$   IF linked IS NOT NULL AND item.order_item_id IS NOT NULL THEN
     UPDATE public.order_items SET warehouse_reserved_quantity=least(coalesce(quantity,0),public.warehouse_effective_reserve_v2(fulfillment_status,quantity,warehouse_reserved_quantity)+qty),quantity_received=coalesce(quantity_received,0)+qty,fulfillment_status='received',last_goods_receipt_date=now() WHERE id=item.order_item_id;
   END IF;$old$;
  movimento text := $old$   VALUES(s.id,'carico',qty,'Carico da ODA '||po.oda_number||coalesce(' · DDT '||nullif(btrim(p_ddt_number),''),''),auth.uid(),c,p_warehouse_id,CASE WHEN linked IS NOT NULL THEN item.unit_price*(1-item.discount_percent/100) ELSE s.unit_cost END);$old$;
BEGIN
  SELECT pg_get_functiondef('public.receive_from_oda_via_scans(uuid,uuid,jsonb,text,uuid)'::regprocedure) INTO definizione;
  IF position('app.oda_received_request' IN definizione)=0 THEN
    IF position(prima IN definizione)=0 THEN RAISE EXCEPTION 'Ricezione scansioni diversa dalla versione attesa'; END IF;
    definizione := replace(definizione,prima,dopo);
    IF position(controllo_residuo IN definizione)=0 OR position(aggiorna_commessa IN definizione)=0 OR position(movimento IN definizione)=0 OR position('scan jsonb; qty numeric;' IN definizione)=0 OR position('FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP' IN definizione)=0 THEN
      RAISE EXCEPTION 'Controlli ricezione scansioni diversi dalla versione attesa';
    END IF;
    definizione := replace(definizione, controllo_residuo,
      $new$     IF nullif(current_setting('app.oda_received_request',true),'') IS NOT NULL AND
       (item.quantity IS NULL OR item.quantity < 0 OR nullif(scan->>'expected_received','') IS NULL OR (scan->>'expected_received')::numeric IS DISTINCT FROM coalesce(item.quantity_received,0)) THEN
       RAISE EXCEPTION 'La riga è cambiata: aggiorna la proposta prima di confermare.' USING ERRCODE='PT409'; END IF;
$new$ || replace(controllo_residuo, 'item.quantity-item.quantity_received', 'item.quantity-coalesce(item.quantity_received,0)'));
    definizione := replace(definizione, 'SET quantity_received=quantity_received+qty,received_date=current_date',
      'SET quantity_received=coalesce(quantity_received,0)+qty,received_date=coalesce(nullif(current_setting(''app.oda_received_date'',true),'''')::date,current_date)');
    definizione := replace(definizione, 'last_delivery_date=current_date,updated_at=now()',
      'last_delivery_date=greatest(last_delivery_date,coalesce(nullif(current_setting(''app.oda_received_date'',true),'''')::date,current_date)),updated_at=now()');
    definizione := replace(definizione, 'THEN current_date ELSE actual_delivery_date END',
      'THEN coalesce(nullif(current_setting(''app.oda_received_date'',true),'''')::date,current_date) ELSE actual_delivery_date END');
    -- Un carico nel deposito non dimostra né un trasferimento né un consumo
    -- della commessa che ha generato il fabbisogno.
    definizione := replace(definizione, aggiorna_commessa,
      replace(aggiorna_commessa,'IF linked IS NOT NULL AND item.order_item_id IS NOT NULL THEN',
        $new$IF linked IS NOT NULL AND item.order_item_id IS NOT NULL AND nullif(current_setting('app.oda_received_request',true),'') IS NULL THEN$new$));
    definizione := replace(definizione,'scan jsonb; qty numeric;','scan jsonb; qty numeric; v_ricezione uuid; v_movimento uuid;');
    definizione := replace(definizione,'FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP',E'FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP\n   v_ricezione:=NULL; v_movimento:=NULL;');
    definizione := replace(definizione,movimento,
      rtrim(movimento,';') || E' RETURNING id INTO v_movimento;\n   IF v_ricezione IS NOT NULL THEN UPDATE public.warehouse_oda_scan_receipts_v3 SET movimento_id=v_movimento WHERE id=v_ricezione AND company_id=c; END IF;');
    EXECUTE definizione;
  END IF;
  SELECT pg_get_functiondef('public.warehouse_receipt_totals_v4(uuid)'::regprocedure) INTO definizione;
  IF position('i.order_item_id IS NOT NULL AND NOT public.riga_e_su_misura(i.order_item_id)' IN definizione)>0 THEN
    EXECUTE replace(definizione,'i.order_item_id IS NOT NULL AND NOT public.riga_e_su_misura(i.order_item_id)','NOT public.riga_e_su_misura(i.order_item_id)');
  ELSIF position('NOT public.riga_e_su_misura(i.order_item_id)' IN definizione)=0 THEN
    RAISE EXCEPTION 'Totali ricezioni diversi dalla versione attesa';
  END IF;
  SELECT pg_get_functiondef('public.crea_costo_da_ricezione_oda()'::regprocedure) INTO definizione;
  IF position('ODA_AUTONOMA_SENZA_COSTO_COMMESSA' IN definizione)=0 THEN
    IF position('begin' IN lower(definizione))=0 THEN RAISE EXCEPTION 'Trigger costo OdA diverso dalla versione attesa'; END IF;
    definizione := regexp_replace(definizione, E'\\mbegin\\M',
      E'begin\n  -- ODA_AUTONOMA_SENZA_COSTO_COMMESSA\n  if nullif(current_setting(''app.oda_received_request'',true),'''') is not null then return new; end if;', 'i');
    EXECUTE definizione;
  END IF;
END
$patch$;

CREATE OR REPLACE FUNCTION public.warehouse_receive_oda_autonoma(
 p_oda_id uuid, p_warehouse_id uuid, p_scans jsonb, p_received_date date, p_request_id uuid, p_notes text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE company uuid; replay jsonb; result jsonb;
BEGIN
 IF p_received_date IS NULL OR p_received_date > current_date THEN
  RAISE EXCEPTION 'Indica una data di ricezione valida.' USING ERRCODE='22023';
 END IF;
 IF length(coalesce(p_notes,'')) > 2000 THEN RAISE EXCEPTION 'Note troppo lunghe.' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_scans) IS DISTINCT FROM 'array' OR jsonb_array_length(p_scans)=0 OR jsonb_array_length(p_scans)>500 THEN
  RAISE EXCEPTION 'Indica almeno una riga di ordine valida.' USING ERRCODE='22023';
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_scans) v WHERE nullif(v->>'oda_item_id','') IS NULL OR nullif(v->>'stock_item_id','') IS NULL OR nullif(v->>'expected_received','') IS NULL)
    OR (SELECT count(*) FROM jsonb_array_elements(p_scans)) <> (SELECT count(DISTINCT (v->>'oda_item_id')::uuid) FROM jsonb_array_elements(p_scans) v) THEN
  RAISE EXCEPTION 'Ogni riga deve essere associata una sola volta a un articolo e a un residuo verificato.' USING ERRCODE='22023';
 END IF;
 SELECT company_id INTO company FROM public.purchase_orders WHERE id=p_oda_id;
 PERFORM public.warehouse_access_v2(company,'can_edit_warehouse');
 PERFORM public.warehouse_location_access_v3(company,p_warehouse_id);
 replay:=public.warehouse_claim_v2(company,p_request_id,'oda-receive-autonoma',
   jsonb_build_object('oda',p_oda_id,'warehouse',p_warehouse_id,'scans',p_scans,'date',p_received_date,'notes',p_notes));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 PERFORM set_config('app.oda_received_request',p_request_id::text,true);
 PERFORM set_config('app.oda_received_date',p_received_date::text,true);
 PERFORM set_config('app.oda_received_note',coalesce(p_notes,''),true);
 SELECT to_jsonb(r) INTO result FROM public.receive_from_oda_via_scans(p_oda_id,p_warehouse_id,p_scans,NULL,NULL) r;
 PERFORM set_config('app.oda_received_request','',true);
 PERFORM set_config('app.oda_received_date','',true);
 PERFORM set_config('app.oda_received_note','',true);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=company AND request_id=p_request_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text) TO authenticated;
