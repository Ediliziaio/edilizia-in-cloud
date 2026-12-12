-- ════════════════════════════════════════════════════════════════════════════
-- Uscita senza fattura → «Collega a una fattura arrivata dopo»
-- ════════════════════════════════════════════════════════════════════════════
-- 12/12/2026. Un'uscita nata dalla banca (o registrata a mano) è già pagata: ha un
-- pagamento in prima nota e, se viene dalla banca, un movimento collegato. Quando poi
-- arriva la fattura, la stessa spesa rischia di contarsi due volte (l'uscita + il costo
-- che la fattura crea contabilizzandosi).
--
-- Il collegamento NON sposta nessun pagamento: l'uscita diventa il costo della fattura.
--   * l'uscita smette di essere «senza fattura» e prende numero e data della fattura;
--   * la fattura punta all'uscita (company_cost_id) ed è contabilizzata;
--   * se la fattura aveva già un costo suo, non ancora pagato, quel costo si ANNULLA
--     (costo_annulla: logico, mai cancellato) così non resta un debito doppio;
--   * prima_nota_entries, bank_transactions.linked_cost_id e riconciliazioni restano dove sono.
-- Niente da cancellare, e si può togliere: uscita_scollega_fattura rimette tutto com'era
-- (costo_ripristina per il costo annullato). Il collegamento sta in
-- private.uscite_collegamenti_fattura, con lo stato di prima.
--
-- Si ferma (e lo dice) se: la fattura è una nota di credito o rifiutata, è già collegata a
-- un'altra uscita, ha un costo già pagato o legato a un ordine, o gli importi differiscono
-- oltre il 3% (si può forzare con p_forza, la differenza resta scritta nelle note).
--
-- Idempotente. Funzioni nuove: REVOKE da PUBLIC/anon, GRANT ad authenticated.
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS private.uscite_collegamenti_fattura (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id              uuid NOT NULL,
  cost_id                 uuid NOT NULL,
  fattura_id              uuid NOT NULL,
  costo_fattura_annullato uuid,
  fattura_stato_prima     text,
  fattura_costo_prima     uuid,
  costo_prima             jsonb NOT NULL,
  differenza_importo      numeric,
  creato_da               uuid,
  creato_at               timestamptz NOT NULL DEFAULT now(),
  annullato_at            timestamptz,
  annullato_da            uuid
);
ALTER TABLE private.uscite_collegamenti_fattura ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.uscite_collegamenti_fattura FROM PUBLIC, anon, authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS uscite_collegamenti_fattura_costo_att
  ON private.uscite_collegamenti_fattura (cost_id) WHERE annullato_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uscite_collegamenti_fattura_fattura_att
  ON private.uscite_collegamenti_fattura (fattura_id) WHERE annullato_at IS NULL;

-- ── Chi può farlo ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.uscita_collega_autorizza(p_costo uuid, p_company uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(auth.jwt()->>'role', '') = 'service_role' THEN RETURN; END IF;
  IF auth.uid() IS NULL OR public.utente_sola_lettura(p_company) OR NOT public.puo_modificare_costo(p_costo) THEN
    RAISE EXCEPTION 'Non hai il permesso di collegare questa uscita a una fattura.' USING errcode = '42501';
  END IF;
END $function$;
REVOKE ALL ON FUNCTION private.uscita_collega_autorizza(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ── Le fatture che possono corrispondere all'uscita ─────────────────────────
CREATE OR REPLACE FUNCTION public.uscita_fatture_candidate(p_costo uuid, p_cerca text DEFAULT NULL)
 RETURNS TABLE (
   fattura_id uuid, numero_fattura text, data_fattura date, fornitore text, totale numeric,
   stato text, stesso_fornitore boolean, differenza numeric, importo_coincide boolean,
   costo_fattura_id uuid, costo_fattura_importo numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE c public.company_costs; v_lordo numeric; v_cerca text := nullif(btrim(coalesce(p_cerca, '')), '');
BEGIN
  SELECT * INTO c FROM public.company_costs WHERE id = p_costo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uscita non trovata.' USING errcode = 'P0002'; END IF;
  PERFORM private.uscita_collega_autorizza(c.id, c.company_id);
  v_lordo := round(c.amount * (1 + coalesce(c.vat_rate, 0) / 100), 2);

  RETURN QUERY
  SELECT f.id, f.numero_fattura, f.data_fattura, f.cedente_ragione_sociale,
         abs(coalesce(f.totale_documento, 0)), f.stato,
         (c.supplier_id IS NOT NULL AND f.fornitore_id = c.supplier_id),
         round(abs(abs(coalesce(f.totale_documento, 0)) - v_lordo), 2),
         abs(abs(coalesce(f.totale_documento, 0)) - v_lordo) <= greatest(1, v_lordo * 0.03),
         k.id, k.amount
    FROM public.fatture_ricevute f
    LEFT JOIN public.company_costs k ON k.id = f.company_cost_id AND k.company_id = f.company_id
   WHERE f.company_id = c.company_id
     AND coalesce(f.stato, '') <> 'rifiutata'
     AND coalesce(f.tipo_documento, '') NOT IN ('TD04', 'TD08', 'passive_credit_note')
     AND f.purchase_order_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM private.uscite_collegamenti_fattura l WHERE l.fattura_id = f.id AND l.annullato_at IS NULL)
     AND (f.company_cost_id IS NULL
          OR (k.id IS NOT NULL AND k.id <> c.id AND NOT coalesce(k.senza_fattura, false)
              AND k.purchase_order_id IS NULL AND k.annullato_il IS NULL
              AND private.costo_ostacoli_annullo(k.id) = '[]'::jsonb))
     AND (v_cerca IS NULL
          OR f.numero_fattura ILIKE '%' || v_cerca || '%'
          OR f.cedente_ragione_sociale ILIKE '%' || v_cerca || '%')
   ORDER BY (c.supplier_id IS NOT NULL AND f.fornitore_id = c.supplier_id) DESC,
            abs(abs(coalesce(f.totale_documento, 0)) - v_lordo), f.data_fattura DESC NULLS LAST
   LIMIT 30;
END $function$;
REVOKE ALL ON FUNCTION public.uscita_fatture_candidate(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.uscita_fatture_candidate(uuid, text) TO authenticated, service_role;

-- ── Collega ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.uscita_collega_fattura(p_costo uuid, p_fattura uuid, p_forza boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '3s'
AS $function$
DECLARE
  u public.company_costs; f public.fatture_ricevute; k public.company_costs;
  v_lordo numeric; v_diff numeric; v_ostacoli jsonb; v_link uuid; v_annullato uuid;
  v_nota text; v_prima jsonb;
BEGIN
  SELECT * INTO u FROM public.company_costs WHERE id = p_costo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uscita non trovata.' USING errcode = 'P0002'; END IF;
  PERFORM private.uscita_collega_autorizza(u.id, u.company_id);

  -- Stesso lucchetto dei pagamenti e degli annullamenti dei costi.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u.company_id::text, 2810));
  SELECT * INTO u FROM public.company_costs WHERE id = p_costo FOR UPDATE;
  SELECT * INTO f FROM public.fatture_ricevute WHERE id = p_fattura AND company_id = u.company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fattura non trovata.' USING errcode = 'P0002'; END IF;

  -- Già fatto: stessa uscita e stessa fattura, niente da rifare.
  IF EXISTS (SELECT 1 FROM private.uscite_collegamenti_fattura l
              WHERE l.cost_id = u.id AND l.fattura_id = f.id AND l.annullato_at IS NULL) THEN
    RETURN jsonb_build_object('collegata', true, 'gia_collegata', true, 'costo', u.id, 'fattura', f.id);
  END IF;

  IF NOT coalesce(u.senza_fattura, false) THEN
    RAISE EXCEPTION 'Questa uscita ha già una fattura.' USING errcode = 'P0001';
  END IF;
  IF u.annullato_il IS NOT NULL THEN
    RAISE EXCEPTION 'L''uscita è annullata: ripristinala prima di collegarla.' USING errcode = 'P0001';
  END IF;
  IF coalesce(f.stato, '') = 'rifiutata' OR coalesce(f.tipo_documento, '') IN ('TD04', 'TD08', 'passive_credit_note') THEN
    RAISE EXCEPTION 'Una fattura rifiutata o una nota di credito non si collega a un''uscita.' USING errcode = 'P0001';
  END IF;
  IF f.purchase_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'La fattura è su un ordine di acquisto: abbinala dall''ordine.' USING errcode = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM private.uscite_collegamenti_fattura l WHERE l.fattura_id = f.id AND l.annullato_at IS NULL) THEN
    RAISE EXCEPTION 'La fattura è già collegata a un''altra uscita.' USING errcode = '23505';
  END IF;

  -- Il costo che la fattura ha già (contabilizzata prima): si annulla solo se non è pagato.
  IF f.company_cost_id IS NOT NULL THEN
    SELECT * INTO k FROM public.company_costs WHERE id = f.company_cost_id AND company_id = f.company_id FOR UPDATE;
    IF FOUND THEN
      IF k.id = u.id THEN
        RAISE EXCEPTION 'La fattura è già collegata a questa uscita.' USING errcode = 'P0001';
      END IF;
      IF coalesce(k.senza_fattura, false) OR k.purchase_order_id IS NOT NULL THEN
        RAISE EXCEPTION 'La fattura ha già un costo collegato a un ordine o a un''altra uscita: abbinala da lì.' USING errcode = 'P0001';
      END IF;
      v_ostacoli := private.costo_ostacoli_annullo(k.id);
      IF jsonb_array_length(v_ostacoli) > 0 THEN
        RAISE EXCEPTION 'Il costo della fattura è già pagato o in banca, quindi non si può sostituire: %',
          (SELECT string_agg(x->>'testo', ' ') FROM jsonb_array_elements(v_ostacoli) x) USING errcode = 'P0001';
      END IF;
    END IF;
  END IF;

  v_lordo := round(u.amount * (1 + coalesce(u.vat_rate, 0) / 100), 2);
  v_diff := round(abs(abs(coalesce(f.totale_documento, 0)) - v_lordo), 2);
  IF v_diff > greatest(1, v_lordo * 0.03) AND NOT coalesce(p_forza, false) THEN
    RAISE EXCEPTION 'IMPORTO_DIVERSO: l''uscita vale % € e la fattura % €: collega comunque solo se è la stessa spesa.',
      to_char(v_lordo, 'FM999G999G990D00'), to_char(abs(coalesce(f.totale_documento, 0)), 'FM999G999G990D00')
      USING errcode = 'P0001';
  END IF;

  v_prima := jsonb_build_object(
    'senza_fattura', u.senza_fattura, 'supplier_id', u.supplier_id, 'documento_riferimento', u.documento_riferimento,
    'documento_data', u.documento_data, 'order_id', u.order_id, 'notes', u.notes);

  -- 1. Il costo doppio della fattura esce dai conti (annullo logico, ripristinabile).
  IF k.id IS NOT NULL THEN
    PERFORM public.costo_annulla(k.id, 'Sostituito dall''uscita già pagata collegata alla fattura '
      || coalesce(f.numero_fattura, 's/n'));
    v_annullato := k.id;
  END IF;

  -- 2. L'uscita diventa il costo della fattura: il pagamento resta com'è.
  v_nota := 'Collegata alla fattura ' || coalesce(f.numero_fattura, 's/n')
    || CASE WHEN f.data_fattura IS NOT NULL THEN ' del ' || to_char(f.data_fattura, 'DD/MM/YYYY') ELSE '' END
    || CASE WHEN v_diff > 0.01 THEN ' (differenza di ' || to_char(v_diff, 'FM999G999G990D00') || ' € rispetto all''uscita)' ELSE '' END;
  UPDATE public.company_costs
     SET senza_fattura = false,
         supplier_id = coalesce(supplier_id, f.fornitore_id, k.supplier_id),
         documento_riferimento = coalesce(f.numero_fattura, documento_riferimento),
         documento_data = coalesce(f.data_fattura, documento_data),
         order_id = CASE WHEN order_id IS NULL AND (allocations IS NULL OR allocations = '[]'::jsonb)
                         THEN k.order_id ELSE order_id END,
         notes = CASE WHEN coalesce(notes, '') = '' THEN v_nota ELSE notes || ' · ' || v_nota END,
         updated_at = now()
   WHERE id = u.id;

  -- 3. La fattura punta all'uscita.
  UPDATE public.fatture_ricevute
     SET company_cost_id = u.id, stato = 'contabilizzata', updated_at = now()
   WHERE id = f.id;

  INSERT INTO private.uscite_collegamenti_fattura
    (company_id, cost_id, fattura_id, costo_fattura_annullato, fattura_stato_prima, fattura_costo_prima,
     costo_prima, differenza_importo, creato_da)
  VALUES (u.company_id, u.id, f.id, v_annullato, f.stato, f.company_cost_id, v_prima, v_diff, auth.uid())
  RETURNING id INTO v_link;

  RETURN jsonb_build_object('collegata', true, 'gia_collegata', false, 'collegamento', v_link,
    'costo', u.id, 'fattura', f.id, 'costo_annullato', v_annullato, 'differenza', v_diff);
END $function$;
REVOKE ALL ON FUNCTION public.uscita_collega_fattura(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.uscita_collega_fattura(uuid, uuid, boolean) TO authenticated, service_role;

-- ── Scollega: rimette l'uscita e la fattura com'erano ───────────────────────
CREATE OR REPLACE FUNCTION public.uscita_scollega_fattura(p_costo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '3s'
AS $function$
DECLARE u public.company_costs; l private.uscite_collegamenti_fattura; p jsonb; k public.company_costs;
BEGIN
  SELECT * INTO u FROM public.company_costs WHERE id = p_costo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uscita non trovata.' USING errcode = 'P0002'; END IF;
  PERFORM private.uscita_collega_autorizza(u.id, u.company_id);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u.company_id::text, 2810));

  SELECT * INTO l FROM private.uscite_collegamenti_fattura
   WHERE cost_id = u.id AND annullato_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('scollegata', false, 'gia_scollegata', true, 'costo', u.id);
  END IF;
  p := l.costo_prima;

  UPDATE public.company_costs
     SET senza_fattura = coalesce((p->>'senza_fattura')::boolean, true),
         supplier_id = (p->>'supplier_id')::uuid,
         documento_riferimento = p->>'documento_riferimento',
         documento_data = (p->>'documento_data')::date,
         order_id = (p->>'order_id')::uuid,
         notes = p->>'notes',
         updated_at = now()
   WHERE id = u.id;

  UPDATE public.fatture_ricevute
     SET company_cost_id = l.fattura_costo_prima,
         stato = coalesce(l.fattura_stato_prima, 'non_letta'),
         updated_at = now()
   WHERE id = l.fattura_id AND company_id = u.company_id;

  IF l.costo_fattura_annullato IS NOT NULL THEN
    SELECT * INTO k FROM public.company_costs WHERE id = l.costo_fattura_annullato;
    IF FOUND AND k.annullato_il IS NOT NULL THEN
      PERFORM public.costo_ripristina(k.id);
    END IF;
  END IF;

  UPDATE private.uscite_collegamenti_fattura SET annullato_at = now(), annullato_da = auth.uid() WHERE id = l.id;
  RETURN jsonb_build_object('scollegata', true, 'gia_scollegata', false, 'costo', u.id, 'fattura', l.fattura_id,
    'costo_ripristinato', l.costo_fattura_annullato);
END $function$;
REVOKE ALL ON FUNCTION public.uscita_scollega_fattura(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.uscita_scollega_fattura(uuid) TO authenticated, service_role;

-- ── Quale fattura è collegata a un'uscita (per il dettaglio) ────────────────
CREATE OR REPLACE FUNCTION public.uscita_fattura_collegata(p_costo uuid)
 RETURNS TABLE (fattura_id uuid, numero_fattura text, data_fattura date, fornitore text, totale numeric,
                differenza numeric, collegata_at timestamptz)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE c public.company_costs;
BEGIN
  SELECT * INTO c FROM public.company_costs WHERE id = p_costo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Uscita non trovata.' USING errcode = 'P0002'; END IF;
  PERFORM private.uscita_collega_autorizza(c.id, c.company_id);
  RETURN QUERY
  SELECT f.id, f.numero_fattura, f.data_fattura, f.cedente_ragione_sociale, abs(coalesce(f.totale_documento, 0)),
         l.differenza_importo, l.creato_at
    FROM private.uscite_collegamenti_fattura l
    JOIN public.fatture_ricevute f ON f.id = l.fattura_id
   WHERE l.cost_id = c.id AND l.annullato_at IS NULL;
END $function$;
REVOKE ALL ON FUNCTION public.uscita_fattura_collegata(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.uscita_fattura_collegata(uuid) TO authenticated, service_role;
