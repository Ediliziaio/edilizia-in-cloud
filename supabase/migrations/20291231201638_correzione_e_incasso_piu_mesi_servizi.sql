-- Pagamenti dei contratti di servizio: correggerne uno solo e incassare più mesi insieme.
--
-- Segue 20291231201537 (storico dei pagamenti). Dal browser lo storico si legge
-- soltanto: per correggere l'importo o la data di un pagamento vecchio bisognava
-- azzerare il mese e riscriverli tutti. E un bonifico che salda tre mesi andava
-- segnato tre volte, col rischio di fermarsi a metà. Tutto o niente, solo super admin.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Riporta il mese a quello che dicono i suoi pagamenti. Il trigger dello storico
-- scatta con differenza zero e la stessa data: non cambia altro.
CREATE OR REPLACE FUNCTION private.aedix_riallinea_mese(p_billing_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE
  b public.aedix_service_billings%ROWTYPE;
  v_tot numeric;
  v_data date;
BEGIN
  SELECT * INTO b FROM public.aedix_service_billings WHERE id = p_billing_id FOR UPDATE;
  SELECT COALESCE(sum(p.importo), 0) INTO v_tot FROM public.aedix_service_payments p WHERE p.billing_id = p_billing_id;
  SELECT p.data INTO v_data FROM public.aedix_service_payments p WHERE p.billing_id = p_billing_id ORDER BY p.created_at DESC, p.id DESC LIMIT 1;
  UPDATE public.aedix_service_billings SET
    importo_incassato = v_tot,
    data_incasso = v_data,
    stato = CASE WHEN v_tot <= 0 AND COALESCE(b.importo_dovuto, 0) > 0 THEN 'dovuto' WHEN v_tot >= COALESCE(b.importo_dovuto, 0) THEN 'incassato' ELSE 'parziale' END,
    -- La provvigione del commerciale segue l'incassato, salvo già pagata o corretta a mano (come `conPagamento`).
    provvigione_importo = CASE
      WHEN b.provvigione_pct IS NOT NULL AND b.provvigione_stato IS DISTINCT FROM 'pagata'
       AND round(COALESCE(b.importo_incassato, 0) * b.provvigione_pct / 100) = round(COALESCE(b.provvigione_importo, 0))
      THEN round(v_tot * b.provvigione_pct / 100) ELSE b.provvigione_importo END,
    updated_at = now()
  WHERE id = p_billing_id;
END $f$;
REVOKE ALL ON FUNCTION private.aedix_riallinea_mese(uuid) FROM PUBLIC, anon, authenticated;

-- Corregge importo e data di un pagamento; con importo zero lo toglie.
-- `p_prima_*` è quello che c'era a schermo: se è cambiato, si ferma.
CREATE OR REPLACE FUNCTION public.aedix_correggi_pagamento(p_id uuid, p_importo numeric, p_data date, p_prima_importo numeric, p_prima_data date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE
  v_mese uuid;
BEGIN
  IF NOT COALESCE(public.is_super_admin(), false) THEN RAISE EXCEPTION 'Operazione riservata ai super admin' USING ERRCODE = '42501'; END IF;
  IF p_importo IS NULL OR p_importo < 0 OR p_importo <> round(p_importo, 2) OR p_data IS NULL THEN RAISE EXCEPTION 'Importo o data non validi'; END IF;
  SELECT billing_id INTO v_mese FROM public.aedix_service_payments WHERE id = p_id;
  -- Prima il mese, poi il pagamento: lo stesso ordine del trigger, così due modifiche insieme si mettono in fila.
  PERFORM 1 FROM public.aedix_service_billings WHERE id = v_mese FOR UPDATE;
  PERFORM 1 FROM public.aedix_service_payments WHERE id = p_id AND importo = p_prima_importo AND data = p_prima_data;
  IF NOT FOUND THEN RAISE EXCEPTION 'Questo pagamento è stato modificato nel frattempo: riprova con i dati aggiornati.'; END IF;
  IF p_importo = 0 THEN DELETE FROM public.aedix_service_payments WHERE id = p_id;
  ELSE UPDATE public.aedix_service_payments SET importo = p_importo, data = p_data WHERE id = p_id; END IF;
  PERFORM private.aedix_riallinea_mese(v_mese);
END $f$;

-- Un pagamento che copre più mesi. Ogni riga è un mese già registrato
-- {billing_id, prima, importo} oppure uno da registrare {service_client_id, periodo, dovuto, importo}.
-- Restituisce quello che serve ad annullare: i pagamenti creati e i mesi nati qui.
CREATE OR REPLACE FUNCTION public.aedix_incassa_mesi(p_righe jsonb, p_data date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE
  r record;
  v_mese uuid;
  v_pagamento uuid;
  v_pagamenti uuid[] := '{}';
  v_nuovi uuid[] := '{}';
BEGIN
  IF NOT COALESCE(public.is_super_admin(), false) THEN RAISE EXCEPTION 'Operazione riservata ai super admin' USING ERRCODE = '42501'; END IF;
  IF p_data IS NULL OR jsonb_typeof(p_righe) IS DISTINCT FROM 'array' OR jsonb_array_length(p_righe) = 0 THEN RAISE EXCEPTION 'Mancano i mesi o la data del pagamento'; END IF;
  FOR r IN SELECT * FROM jsonb_to_recordset(p_righe) AS x(billing_id uuid, prima numeric, service_client_id uuid, periodo date, dovuto numeric, importo numeric)
            ORDER BY x.billing_id, x.service_client_id, x.periodo LOOP
    IF r.importo IS NULL OR r.importo <= 0 OR r.importo <> round(r.importo, 2) THEN RAISE EXCEPTION 'Importo non valido'; END IF;
    v_mese := r.billing_id;
    IF v_mese IS NULL THEN
      INSERT INTO public.aedix_service_billings (service_client_id, periodo, importo_dovuto, importo_incassato, stato, provvigione_commerciale, righe_provvigione)
      SELECT c.id, date_trunc('month', r.periodo)::date, r.dovuto, 0, 'dovuto', c.commerciale, '[]'::jsonb
        FROM public.aedix_service_clients c WHERE c.id = r.service_client_id AND r.dovuto > 0
      ON CONFLICT (service_client_id, periodo) DO NOTHING RETURNING id INTO v_mese;
      v_nuovi := v_nuovi || v_mese;
    ELSE
      PERFORM 1 FROM public.aedix_service_billings WHERE id = v_mese AND importo_incassato = r.prima FOR UPDATE;
      IF NOT FOUND THEN v_mese := NULL; END IF;
    END IF;
    IF v_mese IS NULL THEN RAISE EXCEPTION 'Un mese è stato modificato nel frattempo: non ho registrato niente, riprova con i dati aggiornati.'; END IF;
    INSERT INTO public.aedix_service_payments (billing_id, service_client_id, importo, data)
    SELECT v_mese, b.service_client_id, r.importo, p_data FROM public.aedix_service_billings b WHERE b.id = v_mese RETURNING id INTO v_pagamento;
    v_pagamenti := v_pagamenti || v_pagamento;
    PERFORM private.aedix_riallinea_mese(v_mese);
  END LOOP;
  RETURN jsonb_build_object('pagamenti', to_jsonb(v_pagamenti), 'mesi_nuovi', to_jsonb(v_nuovi));
END $f$;

-- Annulla l'incasso appena fatto: toglie quei pagamenti e i mesi nati con loro.
CREATE OR REPLACE FUNCTION public.aedix_annulla_incasso(p_pagamenti uuid[], p_mesi_nuovi uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE
  v_mesi uuid[];
  v_mese uuid;
  v_tolti int;
BEGIN
  IF NOT COALESCE(public.is_super_admin(), false) THEN RAISE EXCEPTION 'Operazione riservata ai super admin' USING ERRCODE = '42501'; END IF;
  SELECT array_agg(DISTINCT billing_id ORDER BY billing_id) INTO v_mesi FROM public.aedix_service_payments WHERE id = ANY (p_pagamenti);
  PERFORM 1 FROM public.aedix_service_billings WHERE id = ANY (v_mesi) ORDER BY id FOR UPDATE;
  DELETE FROM public.aedix_service_payments WHERE id = ANY (p_pagamenti);
  GET DIAGNOSTICS v_tolti = ROW_COUNT;
  IF v_tolti = 0 OR v_tolti <> cardinality(p_pagamenti) THEN RAISE EXCEPTION 'Non annullato: i pagamenti sono stati modificati nel frattempo.'; END IF;
  FOREACH v_mese IN ARRAY v_mesi LOOP PERFORM private.aedix_riallinea_mese(v_mese); END LOOP;
  -- Un mese nato qui sparisce solo se nel frattempo non ci è entrato altro.
  DELETE FROM public.aedix_service_billings b WHERE b.id = ANY (p_mesi_nuovi) AND b.id = ANY (v_mesi)
     AND NOT EXISTS (SELECT 1 FROM public.aedix_service_payments p WHERE p.billing_id = b.id);
END $f$;

REVOKE ALL ON FUNCTION public.aedix_correggi_pagamento(uuid, numeric, date, numeric, date), public.aedix_incassa_mesi(jsonb, date), public.aedix_annulla_incasso(uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aedix_correggi_pagamento(uuid, numeric, date, numeric, date), public.aedix_incassa_mesi(jsonb, date), public.aedix_annulla_incasso(uuid[], uuid[]) TO authenticated;
