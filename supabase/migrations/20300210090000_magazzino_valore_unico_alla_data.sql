-- Un solo calcolo del valore del magazzino a una data (31/12/2026).
--
-- Fino a oggi erano due. La contabilità (`magazzino_valore_al`) ricostruiva il costo medio alla
-- data; il controllo di gestione (`private.cg_rimanenze_al`) moltiplicava la quantità di allora per
-- il costo di OGGI, e tagliava i giorni a Londra invece che a Roma. Bastava un acquisto a prezzo
-- diverso a gennaio per avere due rimanenze al 31/12.
--
-- Ora c'è `private.magazzino_giacenza_al`, riga per riga, e tutti sommano quelle righe:
--   - quantità = giacenza di oggi − movimenti successivi alla data;
--   - costo = quello della scheda se l'articolo non si è più mosso, altrimenti il medio rifatto sui
--     carichi fino alla data, con la regola di `magazzino_valorizza_medio` (un carico senza prezzo,
--     o con valorizza_medio = false, non sposta il medio);
--   - valore = quantità × costo, al centesimo: così la stampa, riga per riga, fa il totale.
-- Il giorno di un movimento è `data_competenza` se c'è, altrimenti il giorno in cui è stato scritto.
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.warehouse_movements ADD COLUMN IF NOT EXISTS data_competenza date;
COMMENT ON COLUMN public.warehouse_movements.data_competenza IS
  'Giorno in cui il movimento vale per le rimanenze, se diverso da quello in cui è stato scritto (created_at). Vuota = il giorno di created_at a Roma.';

CREATE OR REPLACE FUNCTION private.magazzino_giacenza_al(p_company uuid, p_data date)
RETURNS TABLE(stock_item_id uuid, nome text, codice text, warehouse_id uuid, magazzino text,
              quantita numeric, unita text, costo numeric, valore numeric, senza_costo boolean, ricostruito boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
#variable_conflict use_column
DECLARE
  mv record; v_art uuid; q numeric := 0; med numeric;
  v_ids uuid[] := '{}'; v_medi numeric[] := '{}';
BEGIN
  IF p_data IS NULL THEN RAISE EXCEPTION 'Data mancante' USING ERRCODE = '22023'; END IF;
  -- Il medio di chi si è mosso dopo la data: una lettura sola, in ordine, invece di una per articolo.
  FOR mv IN
    WITH mossi AS MATERIALIZED (
      SELECT DISTINCT m.stock_item_id AS id FROM public.warehouse_movements m
       WHERE m.company_id = p_company
         AND coalesce(m.data_competenza, (m.created_at AT TIME ZONE 'Europe/Rome')::date) > p_data)
    SELECT m.stock_item_id, m.movement_type, m.quantity, m.unit_cost, m.valorizza_medio
      FROM public.warehouse_movements m JOIN mossi ON mossi.id = m.stock_item_id
     WHERE m.company_id = p_company
       AND coalesce(m.data_competenza, (m.created_at AT TIME ZONE 'Europe/Rome')::date) <= p_data
     ORDER BY m.stock_item_id, coalesce(m.data_competenza, (m.created_at AT TIME ZONE 'Europe/Rome')::date), m.created_at, m.id
  LOOP
    IF v_art IS DISTINCT FROM mv.stock_item_id THEN
      IF v_art IS NOT NULL THEN v_ids := v_ids || v_art; v_medi := v_medi || med; END IF;
      v_art := mv.stock_item_id; q := 0; med := NULL;
    END IF;
    IF mv.movement_type = 'carico' THEN
      IF coalesce(mv.valorizza_medio, true) AND mv.quantity > 0 AND coalesce(mv.unit_cost, 0) > 0 THEN
        med := public.magazzino_medio_ponderato(q, med, mv.quantity, mv.unit_cost);
      END IF;
      q := q + mv.quantity;
    ELSE
      q := q - mv.quantity;
    END IF;
  END LOOP;
  IF v_art IS NOT NULL THEN v_ids := v_ids || v_art; v_medi := v_medi || med; END IF;

  RETURN QUERY
  WITH dopo AS (
    SELECT m.stock_item_id AS id, sum(CASE WHEN m.movement_type = 'carico' THEN m.quantity ELSE -m.quantity END) AS netto
      FROM public.warehouse_movements m
     WHERE m.company_id = p_company
       AND coalesce(m.data_competenza, (m.created_at AT TIME ZONE 'Europe/Rome')::date) > p_data
     GROUP BY 1),
  medi AS (SELECT * FROM unnest(v_ids, v_medi) AS t(id, medio)),
  righe AS (
    SELECT s.id, s.name, s.internal_code, s.warehouse_id, w.name AS deposito,
           coalesce(s.quantity, 0) - coalesce(d.netto, 0) AS q_al, s.unita_misura,
           CASE WHEN d.id IS NULL THEN coalesce(s.unit_cost, 0) ELSE coalesce(x.medio, s.unit_cost, 0) END AS c,
           d.id IS NOT NULL AS mosso
      FROM public.warehouse_stock s
      LEFT JOIN dopo d ON d.id = s.id
      LEFT JOIN medi x ON x.id = s.id
      LEFT JOIN public.warehouses w ON w.id = s.warehouse_id
     WHERE s.company_id = p_company)
  SELECT r.id, r.name::text, r.internal_code::text, r.warehouse_id, r.deposito::text, r.q_al, r.unita_misura::text,
         greatest(r.c, 0), round(r.q_al * greatest(r.c, 0), 2), r.c <= 0, r.mosso
    FROM righe r WHERE r.q_al > 0;
END $$;
REVOKE ALL ON FUNCTION private.magazzino_giacenza_al(uuid, date) FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION private.magazzino_giacenza_al(uuid, date) IS
  'Le rimanenze di magazzino a fine giornata, articolo per articolo. È l''unico calcolo: contabilità, controllo di gestione e stampa sommano queste righe. Non controlla i permessi: lo fa chi la chiama.';

CREATE OR REPLACE FUNCTION public.magazzino_valore_al(p_company uuid, p_data date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND NOT public.contabilita_puo_leggere(p_company) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT jsonb_build_object('data', p_data, 'valore', coalesce(sum(g.valore), 0), 'articoli', count(*),
            'senza_costo', count(*) FILTER (WHERE g.senza_costo), 'ricostruiti', count(*) FILTER (WHERE g.ricostruito))
            FROM private.magazzino_giacenza_al(p_company, p_data) g);
END $$;
REVOKE ALL ON FUNCTION public.magazzino_valore_al(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magazzino_valore_al(uuid, date) TO authenticated, service_role;

-- Stessi diritti di prima: la eseguono anche i corpi invoker del conto economico e dello stato patrimoniale.
CREATE OR REPLACE FUNCTION private.cg_rimanenze_al(p_company uuid, p_rif date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select coalesce(sum(g.valore), 0)::numeric(14,2) from private.magazzino_giacenza_al(p_company, p_rif) g
$$;

CREATE OR REPLACE FUNCTION private.cg_variazione_magazzino(p_company uuid, p_dal date, p_al date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select case
    when (select min(coalesce(w.data_competenza, (w.created_at at time zone 'Europe/Rome')::date))
            from public.warehouse_movements w where w.company_id = p_company) < p_dal
      then private.cg_rimanenze_al(p_company, p_dal - 1) - private.cg_rimanenze_al(p_company, p_al)
    else 0 end::numeric(14,2)
$$;

-- La stampa. Chi legge la contabilità vede tutto il magazzino (è il totale del bilancio); chi lavora
-- in magazzino vede i depositi a cui è assegnato. Costi e valori solo a chi può vederli: agli altri
-- arrivano vuoti, mai zero.
CREATE OR REPLACE FUNCTION public.magazzino_rimanenze_al(p_company uuid, p_data date, p_warehouse uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_tutto boolean := public.contabilita_puo_leggere(p_company); v_costi boolean; v_limitato boolean := false;
BEGIN
  IF NOT coalesce(v_tutto, false) THEN
    PERFORM public.warehouse_access_v2(p_company, 'can_view_warehouse');
    v_limitato := EXISTS (SELECT 1 FROM public.warehouse_assignments a JOIN public.warehouses x ON x.id = a.warehouse_id
                           WHERE a.user_id = auth.uid() AND a.active AND x.company_id = p_company);
  END IF;
  IF p_data IS NULL OR p_data > (now() AT TIME ZONE 'Europe/Rome')::date THEN
    RAISE EXCEPTION 'Scegli una data fino a oggi.' USING ERRCODE = '22023';
  END IF;
  v_costi := coalesce(private.vede_totali(p_company, 'costi'), false)
          OR coalesce(public.can_accountant_access_company(p_company, NULL), false);
  RETURN (
    SELECT jsonb_build_object('data', p_data, 'costi_visibili', v_costi, 'parziale', v_limitato,
      'articoli', count(*),
      'valore', CASE WHEN v_costi THEN coalesce(sum(g.valore), 0) END,
      'senza_costo', CASE WHEN v_costi THEN count(*) FILTER (WHERE g.senza_costo) END,
      'righe', coalesce(jsonb_agg(jsonb_build_object(
        'id', g.stock_item_id, 'nome', g.nome, 'codice', g.codice, 'warehouse_id', g.warehouse_id, 'magazzino', g.magazzino,
        'quantita', g.quantita, 'unita', g.unita,
        'costo', CASE WHEN v_costi THEN g.costo END, 'valore', CASE WHEN v_costi THEN g.valore END,
        'senza_costo', CASE WHEN v_costi THEN g.senza_costo END) ORDER BY g.magazzino NULLS LAST, lower(g.nome), g.stock_item_id), '[]'::jsonb))
      FROM private.magazzino_giacenza_al(p_company, p_data) g
     WHERE (p_warehouse IS NULL OR g.warehouse_id = p_warehouse)
       AND (NOT v_limitato OR public.warehouse_location_allowed_v3(p_company, g.warehouse_id)));
END $$;
REVOKE ALL ON FUNCTION public.magazzino_rimanenze_al(uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magazzino_rimanenze_al(uuid, date, uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.magazzino_rimanenze_al(uuid, date, uuid) IS
  'Le rimanenze a una data, riga per riga, per la stampa PDF ed Excel. Stesse righe di contabilità e controllo di gestione.';
