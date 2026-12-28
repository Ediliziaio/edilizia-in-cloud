-- Uscita già pagata + fattura arrivata dopo: il costo prende imponibile e IVA della fattura.
--
-- Prima «Collega a una fattura arrivata dopo» cambiava solo numero, data e fornitore. Un bonifico di
-- 13.260 € (fattura 12.000 + IVA 2.640, ritenuta 1.380) restava un costo di 13.260 € senza IVA; le rate
-- della fattura restavano «stornate» e la fattura non risultava pagata.
--
-- Ora, se il pagato coincide col totale O col netto a pagare (ritenuta), il costo diventa l'imponibile.
-- Se gli importi sono davvero diversi e il collegamento è forzato, l'importo dell'uscita non si tocca.
-- «Annulla collegamento» rimette tutto com'era. I collegamenti già fatti non vengono modificati.
-- Solo funzioni: nessuna riga scritta. Idempotente.

create or replace function private.uscita_differenza_fattura(f public.fatture_ricevute, p_pagato numeric)
returns numeric language sql stable security invoker set search_path to '' as $$
  select round(least(abs(abs(coalesce(f.totale_documento, 0)) - p_pagato),
                     abs(abs(coalesce(nullif(f.netto_a_pagare, 0), f.totale_documento, 0)) - p_pagato)), 2)
$$;
revoke all on function private.uscita_differenza_fattura(public.fatture_ricevute, numeric) from public, anon, authenticated;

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
         private.uscita_differenza_fattura(f, v_lordo),
         private.uscita_differenza_fattura(f, v_lordo) <= greatest(1, v_lordo * 0.03),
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
            private.uscita_differenza_fattura(f, v_lordo), f.data_fattura DESC NULLS LAST
   LIMIT 30;
END $function$;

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
  v_nota text; v_prima jsonb; v_coincide boolean; v_imponibile numeric; v_allinea boolean; v_rate jsonb;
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
  v_diff := private.uscita_differenza_fattura(f, v_lordo);
  IF v_diff > greatest(1, v_lordo * 0.03) AND NOT coalesce(p_forza, false) THEN
    RAISE EXCEPTION 'IMPORTO_DIVERSO: l''uscita vale % € e la fattura % €: collega comunque solo se è la stessa spesa.',
      to_char(v_lordo, 'FM999G999G990D00'), to_char(abs(coalesce(f.totale_documento, 0)), 'FM999G999G990D00')
      USING errcode = 'P0001';
  END IF;

  v_coincide := v_diff <= greatest(1, v_lordo * 0.03);
  -- Stessa regola della contabilizzazione: il costo è l'imponibile, l'IVA si ricava dai totali.
  v_imponibile := abs(coalesce(f.imponibile_totale, f.totale_documento - f.iva_totale));
  v_allinea := v_coincide AND coalesce(v_imponibile, 0) > 0 AND f.iva_totale IS NOT NULL
    AND coalesce(u.quota_magazzino, 0) = 0
    AND NOT EXISTS (SELECT 1 FROM public.note_credito_storni s WHERE s.fattura_id = f.id);

  v_prima := jsonb_build_object(
    'amount', u.amount, 'vat_rate', u.vat_rate, 'is_paid', u.is_paid, 'paid_date', u.paid_date, 'due_date', u.due_date,
    'fattura_pagata_il', f.pagata_il, 'fattura_pagamento_da', f.pagamento_segnato_da, 'fattura_pagamento_at', f.pagamento_segnato_at,
    'senza_fattura', u.senza_fattura, 'supplier_id', u.supplier_id, 'documento_riferimento', u.documento_riferimento,
    'documento_data', u.documento_data, 'order_id', u.order_id, 'notes', u.notes);

  -- 1. Il costo doppio della fattura esce dai conti (annullo logico, ripristinabile).
  IF k.id IS NOT NULL THEN
    PERFORM public.costo_annulla(k.id, 'Sostituito dall''uscita già pagata collegata alla fattura '
      || coalesce(f.numero_fattura, 's/n'));
    v_annullato := k.id;
    SELECT annullato_dati->'rate' INTO v_rate FROM public.company_costs WHERE id = k.id;
  END IF;

  -- 2. L'uscita diventa il costo della fattura: il pagamento resta com'è.
  v_nota := 'Collegata alla fattura ' || coalesce(f.numero_fattura, 's/n')
    || CASE WHEN f.data_fattura IS NOT NULL THEN ' del ' || to_char(f.data_fattura, 'DD/MM/YYYY') ELSE '' END
    || CASE WHEN v_diff > 0.01 THEN ' (differenza di ' || to_char(v_diff, 'FM999G999G990D00') || ' € rispetto all''uscita)' ELSE '' END;
  UPDATE public.company_costs
     SET senza_fattura = false,
         amount = CASE WHEN v_allinea THEN v_imponibile ELSE amount END,
         vat_rate = CASE WHEN v_allinea THEN round(abs(f.iva_totale) / v_imponibile * 100) ELSE vat_rate END,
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

  -- L'annullo del vecchio costo ha chiuso le rate della fattura: ora seguono l'uscita.
  IF jsonb_array_length(coalesce(v_rate, '[]'::jsonb)) > 0 THEN
    PERFORM set_config('rate_fornitori.da_storno', 'on', true);
    UPDATE public.rate_fornitori r
       SET stato = CASE WHEN coalesce(u.is_paid, false) THEN 'pagata' ELSE x->>'stato' END,
           pagata_il = CASE WHEN coalesce(u.is_paid, false) THEN u.paid_date END
      FROM jsonb_array_elements(v_rate) x
     WHERE r.id = (x->>'id')::uuid AND r.company_cost_id = u.id AND r.stato = 'stornata';
    PERFORM set_config('rate_fornitori.da_storno', 'off', true);
  END IF;
  IF coalesce(u.is_paid, false) THEN
    UPDATE public.fatture_ricevute
       SET pagata_il = coalesce(u.paid_date, (now() AT TIME ZONE 'Europe/Rome')::date),
           pagamento_segnato_da = coalesce(pagamento_segnato_da, auth.uid()),
           pagamento_segnato_at = coalesce(pagamento_segnato_at, now())
     WHERE id = f.id AND pagata_il IS NULL;
  END IF;

  INSERT INTO private.uscite_collegamenti_fattura
    (company_id, cost_id, fattura_id, costo_fattura_annullato, fattura_stato_prima, fattura_costo_prima,
     costo_prima, differenza_importo, creato_da)
  VALUES (u.company_id, u.id, f.id, v_annullato, f.stato, f.company_cost_id, v_prima, v_diff, auth.uid())
  RETURNING id INTO v_link;

  RETURN jsonb_build_object('collegata', true, 'gia_collegata', false, 'collegamento', v_link,
    'costo', u.id, 'fattura', f.id, 'costo_annullato', v_annullato, 'differenza', v_diff);
END $function$;

CREATE OR REPLACE FUNCTION public.uscita_scollega_fattura(p_costo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '3s'
AS $function$
DECLARE f public.fatture_ricevute; u public.company_costs; l private.uscite_collegamenti_fattura; p jsonb; k public.company_costs;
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
  -- Il lock per azienda non protegge le modifiche dirette alle singole schede.
  SELECT * INTO STRICT u FROM public.company_costs
   WHERE id = p_costo AND company_id = l.company_id FOR UPDATE;
  SELECT * INTO STRICT f FROM public.fatture_ricevute
   WHERE id = l.fattura_id AND company_id = l.company_id FOR UPDATE;
  PERFORM private.uscita_collega_autorizza(u.id, u.company_id);
  IF l.stato_dopo IS NULL OR l.stato_dopo IS DISTINCT FROM private.uscita_stato_collegamento(u,f) THEN
    RAISE EXCEPTION 'Dati modificati o collegamento storico. Verifica uscita e fattura prima di scollegarle.'
      USING ERRCODE = 'P0001';
  END IF;
  IF l.costo_fattura_annullato IS NOT NULL THEN
    SELECT * INTO STRICT k FROM public.company_costs
      WHERE id = l.costo_fattura_annullato AND company_id = l.company_id FOR UPDATE;
    IF k.annullato_il IS NULL THEN
      RAISE EXCEPTION 'Costo già ripristinato. Verifica la fattura prima di scollegarla.';
    END IF;
  END IF;
  p := l.costo_prima;

  -- Le rate tornano chiuse, com'erano dopo l'annullo: le riapre costo_ripristina.
  IF l.costo_fattura_annullato IS NOT NULL AND p ? 'amount' THEN
    PERFORM set_config('rate_fornitori.da_storno', 'on', true);
    UPDATE public.rate_fornitori r SET stato = 'stornata'
      FROM jsonb_array_elements(coalesce(k.annullato_dati->'rate', '[]'::jsonb)) x
     WHERE r.id = (x->>'id')::uuid AND r.company_cost_id = u.id AND r.stato <> 'stornata';
    PERFORM set_config('rate_fornitori.da_storno', 'off', true);
  END IF;
  PERFORM set_config('rate_fornitori.da_rata', 'on', true);

  UPDATE public.company_costs
     SET senza_fattura = coalesce((p->>'senza_fattura')::boolean, true),
         amount = CASE WHEN p ? 'amount' THEN (p->>'amount')::numeric ELSE amount END,
         vat_rate = CASE WHEN p ? 'amount' THEN (p->>'vat_rate')::numeric ELSE vat_rate END,
         is_paid = CASE WHEN p ? 'amount' THEN u.is_paid ELSE is_paid END,
         paid_date = CASE WHEN p ? 'amount' THEN u.paid_date ELSE paid_date END,
         due_date = CASE WHEN p ? 'amount' THEN (p->>'due_date')::date ELSE due_date END,
         supplier_id = (p->>'supplier_id')::uuid,
         documento_riferimento = p->>'documento_riferimento',
         documento_data = (p->>'documento_data')::date,
         order_id = (p->>'order_id')::uuid,
         notes = p->>'notes',
         updated_at = now()
   WHERE id = u.id;
  PERFORM set_config('rate_fornitori.da_rata', 'off', true);

  UPDATE public.fatture_ricevute
     SET company_cost_id = l.fattura_costo_prima,
         stato = coalesce(l.fattura_stato_prima, 'non_letta'),
         pagata_il = CASE WHEN p ? 'amount' THEN (p->>'fattura_pagata_il')::date ELSE pagata_il END,
         pagamento_segnato_da = CASE WHEN p ? 'amount' THEN (p->>'fattura_pagamento_da')::uuid ELSE pagamento_segnato_da END,
         pagamento_segnato_at = CASE WHEN p ? 'amount' THEN (p->>'fattura_pagamento_at')::timestamptz ELSE pagamento_segnato_at END,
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

revoke all on function public.uscita_fatture_candidate(uuid, text) from public, anon;
grant execute on function public.uscita_fatture_candidate(uuid, text) to authenticated, service_role;
revoke all on function public.uscita_collega_fattura(uuid, uuid, boolean) from public, anon;
grant execute on function public.uscita_collega_fattura(uuid, uuid, boolean) to authenticated, service_role;
revoke all on function public.uscita_scollega_fattura(uuid) from public, anon;
grant execute on function public.uscita_scollega_fattura(uuid) to authenticated, service_role;
