-- I lotti stanno in una tabella sola: `stock_lotti`.
--
-- La schermata e il carico scrivono in `stock_lotti`; scadenze e FIFO/LIFO leggevano
-- `warehouse_lot_batches`, che è vuota: nessun avviso di scadenza è mai potuto partire.
-- Ora leggono `stock_lotti`. L'altra tabella resta, senza scritture, per non rompere chi la cita.
SET LOCAL lock_timeout = '3s';

INSERT INTO public.stock_lotti(id, company_id, codice_lotto, descrizione, articolo, quantita, unita_misura, data_scadenza, note, stock_item_id, supplier_id, warehouse_id, created_at)
SELECT b.id, b.company_id, b.lot_number, s.name, s.name, b.quantity, coalesce(s.unita_misura, 'pz'), b.expiry_date, b.notes, b.stock_item_id, b.supplier_id, s.warehouse_id,
       coalesce(b.received_date::timestamp AT TIME ZONE 'Europe/Rome', now())
  FROM public.warehouse_lot_batches b JOIN public.warehouse_stock s ON s.id = b.stock_item_id
ON CONFLICT (id) DO NOTHING;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.warehouse_lot_batches FROM anon, authenticated;
COMMENT ON TABLE public.warehouse_lot_batches IS 'Dismessa il 31/12/2026: i lotti stanno in stock_lotti. Non scriverci.';

-- Quanto resta di ogni lotto, da quando c'è e quanto è costato.
--   - resta: le matricole ancora in casa; senza matricole, la quantità del lotto ma mai più della
--     giacenza dell'articolo (le uscite non dicono da quale lotto escono);
--   - costo: quello delle matricole, o del carico con lo stesso numero di lotto. Se non si sa resta
--     vuoto. Non si salva in stock_lotti, che chiunque in azienda può leggere.
CREATE OR REPLACE FUNCTION private.magazzino_lotti_residui(p_company uuid)
RETURNS TABLE(id uuid, codice text, stock_item_id uuid, warehouse_id uuid, residuo numeric, arrivo date, costo numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select l.id, l.codice_lotto, l.stock_item_id, coalesce(s.warehouse_id, l.warehouse_id),
         case when u.tutte > 0 then u.in_casa when s.id is null then l.quantita else least(l.quantita, greatest(s.quantity, 0)) end,
         coalesce(u.arrivo, m.arrivo, (l.created_at at time zone 'Europe/Rome')::date),
         coalesce(u.costo, m.costo)
    from public.stock_lotti l
    left join public.warehouse_stock s on s.id = l.stock_item_id and s.company_id = l.company_id
    left join lateral (
      select count(*) tutte, count(*) filter (where x.status in ('available', 'reserved')) in_casa,
             min(x.purchase_date) arrivo, avg(x.purchase_price) filter (where x.purchase_price > 0) costo
        from public.stock_units x where x.lotto_id = l.id) u on true
    left join lateral (
      select min(coalesce(k.data_competenza, (k.created_at at time zone 'Europe/Rome')::date)) arrivo,
             sum(k.quantity * k.unit_cost) filter (where k.unit_cost > 0) / nullif(sum(k.quantity) filter (where k.unit_cost > 0), 0) costo
        from public.warehouse_movements k
       where k.stock_item_id = l.stock_item_id and k.movement_type = 'carico' and k.lot_number = l.codice_lotto) m on true
   where l.company_id = p_company
$$;
REVOKE ALL ON FUNCTION private.magazzino_lotti_residui(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.wh_get_lotti_in_scadenza(p_company_id uuid DEFAULT NULL::uuid, p_days_ahead integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_company_id uuid := COALESCE(p_company_id, public.get_my_company_id());
  v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_limite date := v_oggi + p_days_ahead;
  v_costi boolean;
BEGIN
  PERFORM public.warehouse_access_v2(v_company_id,'can_view_warehouse');
  v_costi := coalesce(public.has_permission_for_company(auth.uid(),'can_view_costs',v_company_id), false);
  RETURN (
    WITH lotti AS (
      SELECT l.id, l.codice_lotto, l.data_scadenza, x.residuo, coalesce(x.costo, ws.unit_cost, 0) AS costo,
             coalesce(ws.name, l.articolo, l.descrizione) AS articolo, ws.internal_code,
             coalesce(s.name, l.fornitore) AS fornitore, l.data_scadenza - v_oggi AS giorni,
             CASE WHEN l.data_scadenza < v_oggi THEN 'scaduto' WHEN l.data_scadenza - v_oggi <= 7 THEN 'urgente'
                  WHEN l.data_scadenza - v_oggi <= 30 THEN 'attenzione' ELSE 'ok' END AS severita
        FROM private.magazzino_lotti_residui(v_company_id) x
        JOIN public.stock_lotti l ON l.id = x.id
        LEFT JOIN public.warehouse_stock ws ON ws.id = x.stock_item_id
        LEFT JOIN public.suppliers s ON s.id = l.supplier_id
       WHERE l.data_scadenza <= v_limite AND x.residuo > 0
         AND (x.warehouse_id IS NULL OR public.warehouse_location_allowed_v3(v_company_id, x.warehouse_id)))
    SELECT jsonb_build_object(
      'meta', jsonb_build_object('company_id', v_company_id, 'days_ahead', p_days_ahead, 'data_riferimento', v_oggi, 'data_limite', v_limite, 'generato_il', now()),
      'kpi', jsonb_build_object('totale', count(*), 'scaduti', count(*) FILTER (WHERE severita = 'scaduto'),
        'urgenti', count(*) FILTER (WHERE severita = 'urgente'), 'attenzione', count(*) FILTER (WHERE severita = 'attenzione'),
        'valore_a_rischio', CASE WHEN v_costi THEN coalesce(sum(round(residuo * costo, 2)), 0) END),
      'lotti', coalesce(jsonb_agg(jsonb_build_object('id', id, 'lot_number', codice_lotto, 'articolo', articolo, 'internal_code', internal_code,
        'fornitore', fornitore, 'expiry_date', data_scadenza, 'giorni_residui', giorni, 'quantity', residuo,
        'unit_cost', CASE WHEN v_costi THEN costo END, 'valore', CASE WHEN v_costi THEN round(residuo * costo, 2) END,
        'severita', severita) ORDER BY data_scadenza, articolo), '[]'::jsonb))
      FROM lotti);
END $function$;

-- Metodo «media» = la scheda, cioè lo stesso totale delle rimanenze a oggi.
-- FIFO: esce prima il più vecchio, quindi resta il più nuovo; LIFO il contrario. La parte di giacenza
-- senza un lotto col costo vale il medio della scheda.
CREATE OR REPLACE FUNCTION public.wh_get_valorizzazione(p_company_id uuid DEFAULT NULL::uuid, p_method text DEFAULT 'media'::text, p_warehouse_id uuid DEFAULT NULL::uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_company_id uuid := COALESCE(p_company_id, public.get_my_company_id());
BEGIN
  PERFORM public.warehouse_access_v2(v_company_id,'can_view_warehouse');
  PERFORM public.warehouse_access_v2(v_company_id,'can_view_costs');
  IF p_method NOT IN ('media','fifo','lifo') THEN
    RAISE EXCEPTION 'Metodo non valido: %. Usare media, fifo o lifo.', p_method;
  END IF;
  RETURN (
    WITH articoli AS (
      SELECT ws.id, ws.name, ws.internal_code, ws.unita_misura, coalesce(ws.quantity, 0) AS q, greatest(coalesce(ws.unit_cost, 0), 0) AS medio, ws.warehouse_id, ws.prezzo_da_definire
        FROM public.warehouse_stock ws
       WHERE ws.company_id = v_company_id AND public.warehouse_location_allowed_v3(v_company_id, ws.warehouse_id)
         AND (p_warehouse_id IS NULL OR ws.warehouse_id = p_warehouse_id)),
    strati AS (
      SELECT l.stock_item_id, l.residuo, l.costo,
             sum(l.residuo) OVER (PARTITION BY l.stock_item_id ORDER BY
               CASE WHEN p_method = 'fifo' THEN l.arrivo END DESC, CASE WHEN p_method = 'lifo' THEN l.arrivo END ASC, l.id
               ROWS UNBOUNDED PRECEDING) - l.residuo AS sotto
        FROM private.magazzino_lotti_residui(v_company_id) l
       WHERE l.stock_item_id IS NOT NULL AND l.residuo > 0 AND l.costo IS NOT NULL),
    coperti AS (
      SELECT a.id, sum(greatest(least(s.residuo, a.q - s.sotto), 0)) AS q, sum(greatest(least(s.residuo, a.q - s.sotto), 0) * s.costo) AS valore
        FROM articoli a JOIN strati s ON s.stock_item_id = a.id GROUP BY a.id),
    righe AS (
      SELECT a.*, c.id IS NOT NULL AS ha_lotti, coalesce(c.q, 0) AS coperta,
             round(CASE WHEN p_method = 'media' OR c.id IS NULL THEN greatest(a.q, 0) * a.medio
                        ELSE c.valore + greatest(a.q - c.q, 0) * a.medio END, 2) AS valore
        FROM articoli a LEFT JOIN coperti c ON c.id = a.id)
    SELECT jsonb_build_object(
      'meta', jsonb_build_object('company_id', v_company_id, 'method', p_method, 'warehouse_id', p_warehouse_id, 'generato_il', now()),
      'kpi', jsonb_build_object('valore_totale', coalesce(sum(valore), 0), 'n_articoli', count(*) FILTER (WHERE q > 0),
        'n_articoli_con_lotti', count(*) FILTER (WHERE ha_lotti AND q > 0), 'qty_totale', coalesce(sum(q), 0)),
      'articoli', coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'internal_code', internal_code, 'quantity', q, 'unita_misura', unita_misura,
        'unit_cost', round(CASE WHEN q > 0 THEN valore / q ELSE medio END, 2), 'valore', valore, 'ha_lotti', ha_lotti, 'prezzo_da_definire', prezzo_da_definire,
        'copertura_lotti_incompleta', ha_lotti AND coperta < q, 'warehouse_id', warehouse_id) ORDER BY valore DESC, lower(name)), '[]'::jsonb))
      FROM righe);
END $function$;
