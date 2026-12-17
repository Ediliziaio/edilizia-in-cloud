-- PROPOSTA, NON APPLICATA. Area commercialista · Lotto 1.
--
-- 1. Lo studio con delega «Con approvazione» propone di ripartire il costo di una fattura
--    ricevuta sulle commesse (es. 10.000 € → 6.000 € cantiere A, 4.000 € cantiere B).
-- 2. Il responsabile dell'azienda la vede con il prima e il dopo e la approva da
--    Impostazioni → Persone → Commercialista, con la RPC di sempre `studio_decidi_richiesta`.
-- 3. All'approvazione il riparto si applica UNA volta, con la funzione che l'azienda usa già
--    (`fattura_collega_commesse`, corpo `private.commercial_raw_rpc_1093546`): stessi controlli
--    su importi, commesse e ordini d'acquisto. La fattura e il debito verso il fornitore non si
--    toccano: cambia solo `company_costs.allocations / order_id`.
-- 4. Se dopo la proposta l'azienda ha già cambiato il riparto, l'approvazione si ferma
--    («Il riparto è cambiato…»): niente sovrascritture. Un doppio clic trova la richiesta già
--    decisa e non ripete niente; e comunque il riparto si scrive, non si somma.
--
-- Più, in coda, la chiusura di un difetto trovato nell'audit del 17/12/2026: l'amministratore
-- di uno studio poteva cambiare da sé `status`, `contract_status` e `dpa_status` del proprio
-- studio (UPDATE su tutta la tabella per `authenticated`).
--
-- Prova prima di applicare (transazione annullata, impersonando un membro dello studio e poi
-- il titolare dell'azienda, CON la RETURNING dove si inserisce): vedi in fondo.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ─── Lo stato del riparto di una fattura, come lo vede chi decide ─────────────────────────
-- Ciò che la proposta fotografa e che l'approvazione confronta. Le quote hanno anche il codice
-- della commessa, per mostrarle senza altre letture.
CREATE OR REPLACE FUNCTION private.studio_riparto_stato(p_fattura uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT jsonb_build_object(
    'company_cost_id', c.id,
    'order_id', c.order_id,
    'allocations', coalesce(c.allocations, '[]'::jsonb),
    'quota_magazzino', c.quota_magazzino,
    'quote', coalesce((
      SELECT jsonb_agg(jsonb_build_object('order_id', o.id, 'commessa', o.order_code, 'importo', q.importo) ORDER BY o.order_code)
        FROM (
          SELECT (a->>'order_id')::uuid AS order_id, round((a->>'importo')::numeric, 2) AS importo
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(c.allocations) = 'array' THEN c.allocations ELSE '[]'::jsonb END) a
           WHERE nullif(a->>'order_id', '') IS NOT NULL
          UNION ALL
          SELECT c.order_id, round(abs(c.amount), 2)
           WHERE c.order_id IS NOT NULL AND coalesce(jsonb_array_length(c.allocations), 0) = 0
        ) q
        JOIN public.orders o ON o.id = q.order_id
    ), '[]'::jsonb))
  FROM public.fatture_ricevute f
  LEFT JOIN public.company_costs c ON c.id = f.company_cost_id AND c.company_id = f.company_id
  WHERE f.id = p_fattura;
$$;
REVOKE ALL ON FUNCTION private.studio_riparto_stato(uuid) FROM PUBLIC, anon, authenticated;

-- La sola parte che conta per decidere se il dato è cambiato (non i codici delle commesse).
CREATE OR REPLACE FUNCTION private.studio_riparto_impronta(p_stato jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT jsonb_build_object('order_id', p_stato->'order_id', 'allocations', coalesce(p_stato->'allocations', '[]'::jsonb),
                            'quota_magazzino', p_stato->'quota_magazzino');
$$;
REVOKE ALL ON FUNCTION private.studio_riparto_impronta(jsonb) FROM PUBLIC, anon, authenticated;

-- La delega che permette di proporre: attiva, «Con approvazione», studio attivo, ruolo che scrive.
CREATE OR REPLACE FUNCTION private.studio_puo_proporre(p_studio uuid, p_azienda uuid, p_utente uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.accountant_company_access a
    JOIN public.accountant_firm_members m ON m.firm_id = a.firm_id
    JOIN public.accountant_firms f ON f.id = a.firm_id
    WHERE a.firm_id = p_studio AND a.company_id = p_azienda AND a.status = 'active' AND a.access_mode = 'approval_required'
      AND m.user_id = p_utente AND m.status = 'active' AND m.role IN ('owner', 'admin', 'collaborator') AND f.status = 'active');
$$;
REVOKE ALL ON FUNCTION private.studio_puo_proporre(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ─── Le fatture che lo studio può proporre di ripartire ────────────────────────────────────
-- Una sola chiamata per la pagina, al massimo 30 righe. `bloccata` dice perché una fattura non
-- si ripartisce da qui (la regola è quella di `fattura_collega_commesse`).
CREATE OR REPLACE FUNCTION public.studio_fatture_da_ripartire(p_studio uuid, p_azienda uuid, p_cerca text DEFAULT NULL)
RETURNS TABLE (id uuid, numero text, data date, fornitore text, imponibile numeric, quote jsonb, bloccata text, in_attesa boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_cerca text := nullif(btrim(coalesce(p_cerca, '')), '');
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() OR NOT private.studio_puo_proporre(p_studio, p_azienda, auth.uid()) THEN
    RAISE EXCEPTION 'Per proporre un riparto serve una delega attiva Con approvazione.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT f.id, f.numero_fattura::text, f.data_fattura, s.name::text, abs(coalesce(f.imponibile_totale, f.totale_documento, 0)),
         private.studio_riparto_stato(f.id)->'quote',
         CASE
           WHEN f.stato = 'rifiutata' THEN 'Fattura rifiutata'
           WHEN f.purchase_order_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.fattura_ricevuta_ordini q WHERE q.fattura_id = f.id)
             THEN 'Collegata a un ordine d’acquisto'
           WHEN coalesce(c.quota_magazzino, 0) > 0 THEN 'Ha una quota a magazzino'
           WHEN c.purchase_order_id IS NOT NULL OR c.order_external_team_id IS NOT NULL THEN 'Il costo viene da un ordine o da una ditta'
         END,
         EXISTS (SELECT 1 FROM public.accountant_change_requests r
                  WHERE r.company_id = f.company_id AND r.resource_type = 'fattura_riparto' AND r.resource_id = f.id
                    AND r.status = 'pending' AND r.expires_at > now())
    FROM public.fatture_ricevute f
    LEFT JOIN public.suppliers s ON s.id = f.fornitore_id
    LEFT JOIN public.company_costs c ON c.id = f.company_cost_id AND c.company_id = f.company_id
   WHERE f.company_id = p_azienda
     AND coalesce(f.tipo_documento, '') NOT IN ('TD04', 'TD16', 'TD17', 'TD18', 'TD19', 'self_invoice')
     AND (v_cerca IS NULL OR f.numero_fattura ILIKE '%' || v_cerca || '%' OR s.name ILIKE '%' || v_cerca || '%')
   ORDER BY f.data_fattura DESC NULLS LAST, f.numero_fattura
   LIMIT 30;
END;
$$;
REVOKE ALL ON FUNCTION public.studio_fatture_da_ripartire(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_fatture_da_ripartire(uuid, uuid, text) TO authenticated;

-- ─── La proposta ───────────────────────────────────────────────────────────────────────────
-- p_quote: [{"order_id": "…", "importo": 6000}, …]. Una sola proposta in attesa per fattura.
CREATE OR REPLACE FUNCTION public.studio_proponi_riparto(p_studio uuid, p_fattura uuid, p_quote jsonb, p_motivo text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  f record;
  v_base numeric; v_tot numeric; v_n int; v_distinte int;
  v_stato jsonb; v_quote jsonb; v_id uuid;
BEGIN
  SELECT x.id, x.company_id, x.stato, x.numero_fattura, x.data_fattura, x.purchase_order_id,
         abs(coalesce(x.imponibile_totale, x.totale_documento, 0)) AS imponibile, s.name AS fornitore
    INTO f
    FROM public.fatture_ricevute x LEFT JOIN public.suppliers s ON s.id = x.fornitore_id
   WHERE x.id = p_fattura;
  -- Stesso messaggio se la fattura non c'è o è di un'azienda senza delega: non si rivela niente.
  IF v_user IS NULL OR public.utente_bloccato() OR f.id IS NULL OR NOT private.studio_puo_proporre(p_studio, f.company_id, v_user) THEN
    RAISE EXCEPTION 'Per proporre un riparto serve una delega attiva Con approvazione.' USING ERRCODE = '42501';
  END IF;
  IF length(v_motivo) > 1000 THEN RAISE EXCEPTION 'La motivazione è troppo lunga.' USING ERRCODE = '22023'; END IF;
  IF f.stato = 'rifiutata' THEN RAISE EXCEPTION 'La fattura è rifiutata: non è un costo.' USING ERRCODE = 'P0001'; END IF;
  IF f.purchase_order_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.fattura_ricevuta_ordini q WHERE q.fattura_id = f.id) THEN
    RAISE EXCEPTION 'La fattura è collegata a un ordine d’acquisto: la commessa viene da lì.' USING ERRCODE = 'P0001';
  END IF;

  IF p_quote IS NULL OR jsonb_typeof(p_quote) <> 'array' OR jsonb_array_length(p_quote) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Indica da 1 a 20 commesse.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_quote) q
              WHERE nullif(q->>'order_id', '') IS NULL OR coalesce(nullif(q->>'importo', '')::numeric, 0) <= 0) THEN
    RAISE EXCEPTION 'Ogni commessa ha bisogno di un importo.' USING ERRCODE = '22023';
  END IF;
  SELECT count(*), count(DISTINCT q->>'order_id'), round(sum((q->>'importo')::numeric), 2)
    INTO v_n, v_distinte, v_tot FROM jsonb_array_elements(p_quote) q;
  IF v_distinte <> v_n THEN RAISE EXCEPTION 'Una commessa compare due volte.' USING ERRCODE = '22023'; END IF;
  v_base := round(f.imponibile, 2);
  IF v_base = 0 THEN RAISE EXCEPTION 'La fattura non ha un importo da ripartire.' USING ERRCODE = '22023'; END IF;
  IF v_tot > v_base + 0.01 THEN
    RAISE EXCEPTION 'Le quote (% €) superano l’imponibile della fattura (% €).', v_tot, v_base USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_quote) q
              LEFT JOIN public.orders o ON o.id = (q->>'order_id')::uuid AND o.company_id = f.company_id AND o.deleted_at IS NULL
             WHERE o.id IS NULL) THEN
    RAISE EXCEPTION 'Una commessa non è di questa azienda.' USING ERRCODE = '42501';
  END IF;

  v_stato := private.studio_riparto_stato(f.id);
  IF coalesce((v_stato->>'quota_magazzino')::numeric, 0) > 0 THEN
    RAISE EXCEPTION 'Il costo ha una quota a magazzino: proponilo come richiesta libera.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.accountant_change_requests r
              WHERE r.company_id = f.company_id AND r.resource_type = 'fattura_riparto' AND r.resource_id = f.id
                AND r.status = 'pending' AND r.expires_at > now()) THEN
    RAISE EXCEPTION 'C’è già un riparto in attesa per questa fattura.' USING ERRCODE = 'P0001';
  END IF;

  SELECT jsonb_agg(jsonb_build_object('order_id', o.id, 'commessa', o.order_code, 'importo', round((q->>'importo')::numeric, 2)) ORDER BY o.order_code)
    INTO v_quote
    FROM jsonb_array_elements(p_quote) q JOIN public.orders o ON o.id = (q->>'order_id')::uuid;

  INSERT INTO public.accountant_change_requests (company_id, requested_by, firm_id, resource_type, resource_id, operation, payload)
  VALUES (f.company_id, v_user, p_studio, 'fattura_riparto', f.id, 'update',
          jsonb_strip_nulls(jsonb_build_object(
            'fattura', f.numero_fattura, 'data', f.data_fattura, 'fornitore', f.fornitore, 'imponibile', v_base,
            'quote', v_quote, 'totale', v_tot, 'prima', v_stato, 'motivo', v_motivo)))
  RETURNING id INTO v_id;

  INSERT INTO public.accountant_audit_log (user_id, firm_id, company_id, action, resource_type, resource_id, metadata)
  VALUES (v_user, p_studio, f.company_id, 'proposta_riparto', 'fattura_ricevuta', f.id,
          jsonb_build_object('richiesta', v_id, 'totale', v_tot, 'commesse', v_n));
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.studio_proponi_riparto(uuid, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_proponi_riparto(uuid, uuid, jsonb, text) TO authenticated;

-- ─── La decisione: il corpo di `studio_decidi_richiesta` con il ramo del riparto ───────────
-- Identico a quello in produzione al 17/12/2026 tranne: `fattura_riparto` fra i tipi che
-- ricontrollano la delega, e il suo ramo di applicazione. Nel registro dello studio finisce
-- anche la decisione, con chi l'ha presa.
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1269385(p_id uuid, p_decisione text, p_nota text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_r public.accountant_change_requests;
  v_quote jsonb;
  v_esito jsonb;
BEGIN
  IF v_user IS NULL OR public.utente_bloccato() OR p_decisione IS NULL
     OR p_decisione NOT IN('approved','rejected') OR length(coalesce(p_nota,''))>1000 THEN
    RAISE EXCEPTION 'Decisione non valida o accesso non autorizzato.' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_r FROM public.accountant_change_requests
  WHERE id=p_id AND public.can_manage_company_people(company_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Richiesta non disponibile.' USING ERRCODE='42501'; END IF;
  IF v_r.status <> 'pending' OR v_r.expires_at <= now() THEN
    RAISE EXCEPTION 'Richiesta già gestita o scaduta.';
  END IF;
  IF p_decisione='approved' AND v_r.requested_by=v_user THEN
    RAISE EXCEPTION 'La proposta deve essere approvata da un altro responsabile dell’azienda.';
  END IF;

  IF p_decisione='approved' AND v_r.resource_type IN ('proposta','commessa_descrizione','fattura_riparto') AND NOT EXISTS(
    SELECT 1 FROM public.accountant_company_access a
    JOIN public.accountant_firm_members m ON m.firm_id=a.firm_id
    JOIN public.accountant_firms f ON f.id=a.firm_id
    WHERE a.firm_id=v_r.firm_id AND a.company_id=v_r.company_id AND a.status='active' AND a.access_mode='approval_required'
      AND m.user_id=v_r.requested_by AND m.status='active' AND m.role IN('owner','admin','collaborator') AND f.status='active'
  ) THEN
    RAISE EXCEPTION 'La delega è cambiata. Puoi rifiutare questa richiesta.';
  END IF;

  IF p_decisione='approved' AND v_r.resource_type='commessa_descrizione' THEN
    IF v_r.operation<>'update' OR length(coalesce(v_r.payload->>'description','')) NOT BETWEEN 3 AND 3000 THEN
      RAISE EXCEPTION 'Descrizione proposta non valida.';
    END IF;
    UPDATE public.orders SET description=v_r.payload->>'description'
    WHERE id=v_r.resource_id AND company_id=v_r.company_id AND deleted_at IS NULL
      AND description IS NOT DISTINCT FROM (v_r.payload->>'precedente');
    IF NOT FOUND THEN RAISE EXCEPTION 'La commessa è cambiata. Chiedi una nuova proposta.'; END IF;
  END IF;

  IF p_decisione='approved' AND v_r.resource_type='fattura_riparto' THEN
    IF v_r.operation<>'update' OR v_r.resource_id IS NULL OR jsonb_typeof(v_r.payload->'quote')<>'array' THEN
      RAISE EXCEPTION 'Riparto proposto non valido.';
    END IF;
    -- La fattura deve essere ancora dell'azienda della richiesta.
    PERFORM 1 FROM public.fatture_ricevute WHERE id=v_r.resource_id AND company_id=v_r.company_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La fattura non è più disponibile. Puoi rifiutare questa richiesta.'; END IF;
    -- Il riparto deve essere ancora quello che lo studio ha visto: altrimenti si rivede.
    IF private.studio_riparto_impronta(private.studio_riparto_stato(v_r.resource_id))
       IS DISTINCT FROM private.studio_riparto_impronta(v_r.payload->'prima') THEN
      RAISE EXCEPTION 'Il riparto della fattura è cambiato dopo la proposta. Rifiutala e chiedi allo studio di rifarla sui dati di oggi.';
    END IF;
    SELECT jsonb_agg(jsonb_build_object('order_id', q->>'order_id', 'importo', q->'importo'))
      INTO v_quote FROM jsonb_array_elements(v_r.payload->'quote') q;
    -- Gli stessi controlli dell'azienda (importi, commesse, ordini, permesso di registrare i costi
    -- di chi approva): un errore qui annulla anche la decisione.
    v_esito := private.commercial_raw_rpc_1093546(v_r.resource_id, v_quote, 0, NULL);
  END IF;

  UPDATE public.accountant_change_requests
  SET status=p_decisione,decided_by=v_user,decided_at=now(),decision_note=nullif(btrim(coalesce(p_nota,'')),''),
      payload = CASE WHEN v_esito IS NULL THEN payload ELSE payload || jsonb_build_object('applicata', jsonb_build_object('il', now(), 'esito', v_esito)) END
  WHERE id=v_r.id;

  INSERT INTO public.accountant_audit_log (user_id, firm_id, company_id, action, resource_type, resource_id, metadata)
  VALUES (v_user, v_r.firm_id, v_r.company_id,
          CASE WHEN p_decisione='approved' THEN 'richiesta_approvata' ELSE 'richiesta_rifiutata' END,
          v_r.resource_type, v_r.resource_id,
          jsonb_strip_nulls(jsonb_build_object('richiesta', v_r.id, 'applicata', v_esito IS NOT NULL OR v_r.resource_type='commessa_descrizione')));
END;
$function$;

-- ─── Lo stato dello studio non lo cambia lo studio ────────────────────────────────────────
-- Prima: GRANT UPDATE su tutta `accountant_firms` per `authenticated` e una regola UPDATE senza
-- limiti di colonna: l'amministratore dello studio si riattivava o si approvava il contratto.
-- Dopo: dal browser si cambiano solo i dati anagrafici e il marchio. Prima di applicare,
-- elencare le colonne reali (`\d public.accountant_firms`) e allineare la lista: quelle qui
-- sotto vanno confrontate con ciò che `AccountantSettings.tsx` salva.
-- REVOKE UPDATE ON public.accountant_firms FROM authenticated;
-- GRANT UPDATE (name, email, phone, vat_number, address, brand_name, brand_logo_url, brand_primary_color, updated_at)
--   ON public.accountant_firms TO authenticated;

-- ─── Prova (da lanciare a mano, tutto si annulla) ─────────────────────────────────────────
-- begin;
-- set local request.jwt.claims = '{"sub":"<membro dello studio>","role":"authenticated"}';
-- set local role authenticated;
-- select * from public.studio_fatture_da_ripartire('<studio>', '<azienda>', null);
-- select public.studio_proponi_riparto('<studio>', '<fattura da 10.000>',
--   '[{"order_id":"<A>","importo":6000},{"order_id":"<B>","importo":4000}]', 'Riparto per SAL');
-- reset role;
-- set local request.jwt.claims = '{"sub":"<titolare azienda>","role":"authenticated"}';
-- set local role authenticated;
-- select public.studio_decidi_richiesta('<richiesta>', 'approved', null);
-- select allocations from public.company_costs where id = (select company_cost_id from public.fatture_ricevute where id = '<fattura>');
-- select public.studio_decidi_richiesta('<richiesta>', 'approved', null);  -- deve dire «già gestita»
-- rollback;
