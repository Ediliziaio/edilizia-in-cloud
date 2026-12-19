-- L8 / F11 (07/12/2026): le rimanenze di magazzino si propongono alla data di chiusura, non a oggi.
--
-- `contabilita_rimanenze` proponeva i materiali dalla giacenza di OGGI (warehouse_stock ×
-- costo medio). Chi chiude il 2026 a febbraio 2027 si vedeva proporre il magazzino di febbraio.
-- Ora la proposta è la giacenza al 31/12 dell'esercizio, ricostruita dai movimenti:
--   - quantità alla data = giacenza di oggi − movimenti successivi (i movimenti ricostruiscono
--     la giacenza di ogni articolo: 196 su 196 al 07/12/2026);
--   - costo medio alla data = quello di oggi se l'articolo non si è più mosso; altrimenti il
--     medio ponderato rifatto sui carichi fino alla data (stessa regola di magazzino_valorizza_medio:
--     un carico con valorizza_medio = false non sposta il medio).
-- La funzione risponde a chi legge la contabilità dell'azienda (o al service role).
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.magazzino_valore_al(p_company uuid, p_data date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_fine timestamptz := ((p_data + 1)::timestamp AT TIME ZONE 'Europe/Rome');
  a record; mv record;
  v_valore numeric := 0; v_articoli int := 0; v_senza_costo int := 0; v_ricostruiti int := 0;
  q numeric; med numeric;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND NOT public.contabilita_puo_leggere(p_company) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_data IS NULL THEN RAISE EXCEPTION 'Data mancante' USING ERRCODE = '22023'; END IF;

  FOR a IN
    WITH dopo AS (
      SELECT m.stock_item_id, sum(CASE WHEN m.movement_type = 'carico' THEN m.quantity ELSE -m.quantity END) AS netto
        FROM public.warehouse_movements m JOIN public.warehouse_stock s ON s.id = m.stock_item_id
       WHERE s.company_id = p_company AND m.created_at >= v_fine
       GROUP BY 1)
    SELECT s.id, s.quantity - coalesce(d.netto, 0) AS q_al, s.unit_cost, d.stock_item_id IS NOT NULL AS mosso
      FROM public.warehouse_stock s LEFT JOIN dopo d ON d.stock_item_id = s.id
     WHERE s.company_id = p_company
  LOOP
    IF coalesce(a.q_al, 0) <= 0 THEN CONTINUE; END IF;
    IF NOT a.mosso THEN
      med := a.unit_cost;
    ELSE
      q := 0; med := NULL;
      FOR mv IN SELECT movement_type, quantity, unit_cost, valorizza_medio FROM public.warehouse_movements
                WHERE stock_item_id = a.id AND created_at < v_fine ORDER BY created_at, id LOOP
        IF mv.movement_type = 'carico' THEN
          IF coalesce(mv.valorizza_medio, true) AND mv.unit_cost IS NOT NULL THEN
            med := CASE WHEN q > 0 AND med IS NOT NULL AND q + mv.quantity > 0
                        THEN (q * med + mv.quantity * mv.unit_cost) / (q + mv.quantity) ELSE mv.unit_cost END;
          END IF;
          q := q + mv.quantity;
        ELSE
          q := q - mv.quantity;
        END IF;
      END LOOP;
      med := coalesce(med, a.unit_cost);
      v_ricostruiti := v_ricostruiti + 1;
    END IF;
    v_articoli := v_articoli + 1;
    IF coalesce(med, 0) <= 0 THEN v_senza_costo := v_senza_costo + 1; END IF;
    v_valore := v_valore + a.q_al * coalesce(med, 0);
  END LOOP;

  RETURN jsonb_build_object('data', p_data, 'valore', round(v_valore, 2), 'articoli', v_articoli,
    'senza_costo', v_senza_costo, 'ricostruiti', v_ricostruiti);
END $$;
REVOKE ALL ON FUNCTION public.magazzino_valore_al(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magazzino_valore_al(uuid, date) TO authenticated, service_role;
COMMENT ON FUNCTION public.magazzino_valore_al(uuid, date) IS
  'Valore del magazzino a fine giornata p_data (Europe/Rome), ricostruito dai movimenti. Lo usa contabilita_rimanenze per la proposta al 31/12.';

-- La proposta dei materiali in contabilita_rimanenze (i due corpi dietro il dispatcher).
DO $$
DECLARE f regprocedure; d text;
  vecchio constant text := 'SELECT round(coalesce(sum(greatest(quantity, 0) * coalesce(unit_cost, 0)), 0), 2) INTO v_prop_mat
    FROM public.warehouse_stock WHERE company_id = p_company;';
  nuovo constant text := '-- L8: giacenza al 31/12 dell''esercizio, non di oggi.
  v_prop_mat := round(coalesce((public.magazzino_valore_al(p_company, make_date(p_anno, 12, 31))->>''valore'')::numeric, 0), 2);';
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
            WHERE p.proname IN ('commercial_rls_rpc_' || to_regprocedure('public.contabilita_rimanenze(uuid,integer,boolean,numeric,numeric)')::oid,
                                'commercial_raw_rpc_' || to_regprocedure('public.contabilita_rimanenze(uuid,integer,boolean,numeric,numeric)')::oid,
                                'contabilita_rimanenze')
              AND p.prosrc LIKE '%' || vecchio || '%' LOOP
    d := replace(pg_get_functiondef(f), vecchio, nuovo);
    EXECUTE d;
  END LOOP;
END $$;
