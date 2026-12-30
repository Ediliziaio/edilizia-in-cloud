-- Matricola «Difettoso» o «Smaltito» (30/12/2026): il pezzo esce dalla giacenza con un movimento di
-- scarico, una volta sola. Da «Difettoso» a «Smaltito» cambia solo lo stato.
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.magazzino_matricola_fuori_uso(p_unit uuid, p_stato text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $f$
DECLARE u public.stock_units; w public.warehouse_stock; magazzino uuid;
BEGIN
  IF auth.uid() IS NULL OR p_stato IS NULL OR p_stato NOT IN ('defective', 'scrapped') THEN
    RAISE EXCEPTION 'Operazione non valida.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO u FROM public.stock_units WHERE id = p_unit;
  IF NOT FOUND OR coalesce(public.utente_bloccato(), true) OR coalesce(public.utente_sola_lettura(u.company_id), true) THEN
    RAISE EXCEPTION 'Operazione non autorizzata per questa azienda.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.warehouse_access_v2(u.company_id, 'can_edit_warehouse');
  -- Stesso ordine di blocco del prelievo: prima l'articolo, poi la matricola.
  SELECT * INTO w FROM public.warehouse_stock WHERE id = u.stock_item_id AND company_id = u.company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Articolo di magazzino non trovato.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO u FROM public.stock_units WHERE id = p_unit FOR UPDATE;
  magazzino := coalesce(u.warehouse_id, w.warehouse_id);
  IF magazzino IS NOT NULL THEN PERFORM public.warehouse_location_access_v2(u.company_id, magazzino); END IF;

  IF u.status = p_stato THEN RETURN jsonb_build_object('scaricato', false); END IF;
  IF u.status = 'defective' AND p_stato = 'scrapped' THEN
    UPDATE public.stock_units SET status = p_stato WHERE id = u.id;
    RETURN jsonb_build_object('scaricato', false);
  END IF;
  IF u.status <> 'available' THEN
    RAISE EXCEPTION 'Si può segnare solo una matricola disponibile in magazzino.' USING ERRCODE = 'PT409';
  END IF;
  IF w.quantity - coalesce(w.quantity_reserved, 0) < 1 THEN
    RAISE EXCEPTION 'La giacenza libera di questo articolo è zero: togli prima la prenotazione o controlla i movimenti.' USING ERRCODE = 'PT409';
  END IF;
  UPDATE public.stock_units SET status = p_stato WHERE id = u.id;
  INSERT INTO public.warehouse_movements(company_id, warehouse_id, stock_item_id, quantity, movement_type, performed_by, notes)
  VALUES (u.company_id, magazzino, w.id, 1, 'scarico', auth.uid(),
          'Matricola ' || u.serial_number || CASE p_stato WHEN 'defective' THEN ' difettosa' ELSE ' smaltita' END);
  UPDATE public.warehouse_stock SET quantity = quantity - 1, updated_at = now() WHERE id = w.id;
  RETURN jsonb_build_object('scaricato', true);
END $f$;

REVOKE ALL ON FUNCTION public.magazzino_matricola_fuori_uso(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magazzino_matricola_fuori_uso(uuid, text) TO authenticated, service_role;
