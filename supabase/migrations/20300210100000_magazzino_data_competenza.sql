-- La conta di gennaio può valere per il 31 dicembre; la merce vale dal giorno in cui è arrivata.
--
-- Il taglio era il giorno di inserimento: un inventario fatto il 10 gennaio non correggeva le
-- rimanenze di fine anno, e una bolla del 28 dicembre registrata a gennaio restava fuori.
-- `warehouse_movements.data_competenza` porta il giorno vero:
--   - le rettifiche d'inventario prendono la data scelta per la conta;
--   - i NUOVI arrivi prendono la data di ricezione della bolla.
-- Le righe già scritte non si toccano: riempirle cambierebbe in silenzio valori già mostrati.
-- Un esercizio chiuso, o un giornale già stampato, non cambia mai: chi prova viene fermato.
SET LOCAL lock_timeout = '3s';

-- Vero se spostare le rimanenze dal giorno indicato in poi toccherebbe un periodo chiuso o stampato.
CREATE OR REPLACE FUNCTION private.magazzino_periodo_fermo(p_company uuid, p_dal date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from public.contabilita_esercizi e
                  where e.company_id = p_company
                    and ((e.chiuso_il is not null and p_dal <= make_date(e.anno, 12, 31))
                      or (e.stampato_fino_al is not null and p_dal <= e.stampato_fino_al)))
$$;
REVOKE ALL ON FUNCTION private.magazzino_periodo_fermo(uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.magazzino_data_competenza_guardia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_scritto date := (NEW.created_at AT TIME ZONE 'Europe/Rome')::date; v_prima date; v_azienda uuid;
BEGIN
  IF NEW.data_competenza = v_scritto THEN NEW.data_competenza := NULL; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.data_competenza IS NULL THEN RETURN NEW; END IF;
    v_prima := v_scritto;
  ELSE
    IF NEW.data_competenza IS NOT DISTINCT FROM OLD.data_competenza THEN RETURN NEW; END IF;
    v_prima := coalesce(OLD.data_competenza, v_scritto);
  END IF;
  IF NEW.data_competenza > (now() AT TIME ZONE 'Europe/Rome')::date THEN
    RAISE EXCEPTION 'La data del movimento non può essere futura.' USING ERRCODE = '22023';
  END IF;
  v_azienda := coalesce(NEW.company_id, (SELECT s.company_id FROM public.warehouse_stock s WHERE s.id = NEW.stock_item_id));
  IF private.magazzino_periodo_fermo(v_azienda, least(v_prima, coalesce(NEW.data_competenza, v_scritto))) THEN
    RAISE EXCEPTION 'A quella data l''esercizio è chiuso o il giornale è già stampato: scegli una data successiva.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.magazzino_data_competenza_guardia() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS magazzino_data_competenza_guardia ON public.warehouse_movements;
CREATE TRIGGER magazzino_data_competenza_guardia BEFORE INSERT OR UPDATE OF data_competenza ON public.warehouse_movements
  FOR EACH ROW EXECUTE FUNCTION private.magazzino_data_competenza_guardia();

-- ── Arrivi ────────────────────────────────────────────────────────────────────────────────────
-- La data di arrivo sta sul documento, e il movimento nasce prima del suo legame col documento: la
-- data si copia quando il legame viene scritto. Non ferma mai la merce: se il periodo è chiuso, o la
-- data è futura o più vecchia di un anno (quasi sempre letta male), vale il giorno di inserimento.
CREATE OR REPLACE FUNCTION private.magazzino_data_arrivo(p_movimento uuid, p_data date)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  update public.warehouse_movements m set data_competenza = p_data
   where m.id = p_movimento and m.movement_type = 'carico' and m.data_competenza is null
     and p_data < (m.created_at at time zone 'Europe/Rome')::date
     and p_data >= (m.created_at at time zone 'Europe/Rome')::date - 365
     and not private.magazzino_periodo_fermo(m.company_id, p_data)
$$;
REVOKE ALL ON FUNCTION private.magazzino_data_arrivo(uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.magazzino_data_arrivo_bolla()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  PERFORM private.magazzino_data_arrivo(NEW.movimento_id, (SELECT d.data_ricezione FROM public.ddt_ricezione d WHERE d.id = NEW.ddt_id));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.magazzino_data_arrivo_bolla() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS magazzino_data_arrivo_bolla ON public.ddt_consegne;
CREATE TRIGGER magazzino_data_arrivo_bolla AFTER INSERT ON public.ddt_consegne
  FOR EACH ROW WHEN (NEW.tipo = 'ingresso' AND NEW.movimento_id IS NOT NULL)
  EXECUTE FUNCTION private.magazzino_data_arrivo_bolla();

CREATE OR REPLACE FUNCTION private.magazzino_data_arrivo_ordine()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  PERFORM private.magazzino_data_arrivo(NEW.movimento_id, NEW.receipt_date);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.magazzino_data_arrivo_ordine() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS magazzino_data_arrivo_ordine ON public.warehouse_oda_scan_receipts_v3;
CREATE TRIGGER magazzino_data_arrivo_ordine AFTER INSERT OR UPDATE OF movimento_id ON public.warehouse_oda_scan_receipts_v3
  FOR EACH ROW WHEN (NEW.movimento_id IS NOT NULL)
  EXECUTE FUNCTION private.magazzino_data_arrivo_ordine();

-- ── Inventario ────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.warehouse_inventory_counts_v3 ADD COLUMN IF NOT EXISTS data_competenza date;
COMMENT ON COLUMN public.warehouse_inventory_counts_v3.data_competenza IS
  'Data per cui vale la conta (es. 31/12 per una conta di gennaio). Vuota = il giorno in cui si applica.';

-- La data che la rettifica può davvero prendere. Vuota (= oggi) se a quella data l'articolo non c'era
-- ancora, o se da allora la giacenza andrebbe sotto zero: la differenza è nata dopo.
CREATE OR REPLACE FUNCTION private.magazzino_data_rettifica(p_stock uuid, p_differenza numeric, p_data date)
RETURNS date LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE s public.warehouse_stock; v_minima numeric;
BEGIN
  IF p_data IS NULL OR p_data >= (now() AT TIME ZONE 'Europe/Rome')::date THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.warehouse_stock WHERE id = p_stock;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF (s.created_at AT TIME ZONE 'Europe/Rome')::date > p_data AND NOT EXISTS (
       SELECT 1 FROM public.warehouse_movements m WHERE m.stock_item_id = p_stock
          AND coalesce(m.data_competenza, (m.created_at AT TIME ZONE 'Europe/Rome')::date) <= p_data) THEN RETURN NULL; END IF;
  -- La giacenza più bassa toccata a fine giornata, da quella data a oggi.
  WITH giorni AS (
    SELECT coalesce(m.data_competenza, (m.created_at AT TIME ZONE 'Europe/Rome')::date) AS g,
           sum(CASE WHEN m.movement_type = 'carico' THEN m.quantity ELSE -m.quantity END) AS netto
      FROM public.warehouse_movements m WHERE m.stock_item_id = p_stock
       AND coalesce(m.data_competenza, (m.created_at AT TIME ZONE 'Europe/Rome')::date) > p_data
     GROUP BY 1),
  prima AS (SELECT s.quantity - sum(netto) OVER (ORDER BY g DESC) AS q FROM giorni)
  SELECT least(s.quantity, min(q)) INTO v_minima FROM prima;
  RETURN CASE WHEN v_minima + coalesce(p_differenza, 0) < 0 THEN NULL ELSE p_data END;
END $$;
REVOKE ALL ON FUNCTION private.magazzino_data_rettifica(uuid, numeric, date) FROM PUBLIC, anon;
-- Serve al corpo invoker della rettifica; lo schema private non è raggiungibile dal browser.
GRANT EXECUTE ON FUNCTION private.magazzino_data_rettifica(uuid, numeric, date) TO authenticated, service_role;

-- I due corpi gemelli della rettifica scrivono la data. Una rettifica retrodatata non sposta il costo
-- medio di allora: il suo prezzo è quello di oggi.
DO $$
DECLARE
  v_oid oid := to_regprocedure('public.warehouse_inventory_apply_v3(uuid,uuid)'); f regprocedure; d text; n int := 0;
  a1 constant text := 'performed_by,company_id,warehouse_id,unit_cost)';
  b1 constant text := 'performed_by,company_id,warehouse_id,unit_cost,data_competenza,valorizza_medio)';
  a2 constant text := 's.warehouse_id,s.unit_cost);';
  b2 constant text := 's.warehouse_id,s.unit_cost,private.magazzino_data_rettifica(s.id,a.difference,a.data_competenza),a.data_competenza IS NULL OR a.difference<0);';
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
            WHERE p.oid = v_oid OR (s.nspname = 'private' AND p.proname IN ('commercial_raw_rpc_' || v_oid, 'commercial_rls_rpc_' || v_oid)
                                    AND p.proargtypes = (SELECT o.proargtypes FROM pg_proc o WHERE o.oid = v_oid)) LOOP
    d := pg_get_functiondef(f);
    IF position('magazzino_data_rettifica' IN d) > 0 THEN n := n + 1; CONTINUE; END IF;
    IF position('INSERT INTO public.warehouse_movements' IN d) = 0 THEN CONTINUE; END IF; -- lo smistatore
    IF (length(d) - length(replace(d, a1, ''))) / length(a1) <> 2 OR (length(d) - length(replace(d, a2, ''))) / length(a2) <> 2 THEN
      RAISE EXCEPTION 'Rettifica d''inventario: % è cambiata, la migrazione va riscritta', f USING ERRCODE = '55000';
    END IF;
    EXECUTE replace(replace(d, a1, b1), a2, b2);
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Rettifica d''inventario: nessun corpo trovato' USING ERRCODE = '55000'; END IF;
END $$;

-- La conta di un articolo con la sua data. Quella senza data resta com'è: la usa l'app già installata.
CREATE OR REPLACE FUNCTION public.warehouse_inventory_count_v4(
  p_stock_item_id uuid, p_counted numeric, p_snapshot jsonb, p_serial_numbers jsonb, p_notes text, p_request_id uuid, p_data_competenza date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE v_esito jsonb; v_azienda uuid; v_data date := nullif(p_data_competenza, (now() AT TIME ZONE 'Europe/Rome')::date);
BEGIN
  v_esito := public.warehouse_inventory_count_v3(p_stock_item_id, p_counted, p_snapshot, p_serial_numbers, p_notes, p_request_id);
  SELECT company_id INTO v_azienda FROM public.warehouse_stock WHERE id = p_stock_item_id;
  IF v_data > (now() AT TIME ZONE 'Europe/Rome')::date THEN RAISE EXCEPTION 'La data della conta non può essere futura.' USING ERRCODE = '22023'; END IF;
  IF v_data IS NOT NULL AND private.magazzino_periodo_fermo(v_azienda, v_data) THEN
    RAISE EXCEPTION 'A quella data l''esercizio è chiuso o il giornale è già stampato: scegli una data successiva.' USING ERRCODE = '42501'; END IF;
  UPDATE public.warehouse_inventory_counts_v3 SET data_competenza = v_data
   WHERE id = (v_esito->>'id')::uuid AND NOT adjustment_applied AND data_competenza IS NULL;
  -- La stessa richiesta ripetuta risponde con la data salvata la prima volta.
  SELECT data_competenza INTO v_data FROM public.warehouse_inventory_counts_v3 WHERE id = (v_esito->>'id')::uuid;
  RETURN v_esito || jsonb_build_object('data_competenza', v_data,
    'data_applicabile', v_data IS NULL OR private.magazzino_data_rettifica(p_stock_item_id, (v_esito->>'difference')::numeric, v_data) IS NOT NULL);
END $$;
REVOKE ALL ON FUNCTION public.warehouse_inventory_count_v4(uuid, numeric, jsonb, jsonb, text, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.warehouse_inventory_count_v4(uuid, numeric, jsonb, jsonb, text, uuid, date) TO authenticated, service_role;
