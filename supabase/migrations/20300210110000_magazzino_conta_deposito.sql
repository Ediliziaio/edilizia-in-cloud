-- La conta di un magazzino intero, di una zona o di una categoria.
--
-- Prima si contava un articolo alla volta. Ora la conta è una lista che si riprende quando si vuole,
-- dal telefono o dal computer, anche in più persone, e si applica una volta sola dopo il riepilogo.
-- Le regole restano quelle dell'inventario v3 (20290420125000), riusate così come sono: ogni riga è un
-- conteggio con la fotografia della giacenza; se la giacenza cambia dopo la conta, si riconta.
-- L'applicazione è tutto o niente: basta un articolo cambiato e non si muove nulla.
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.magazzino_conte (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  warehouse_id uuid NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  -- Senza chiave esterna di proposito: se la zona sparisce, la conta non deve diventare di tutto il magazzino.
  section_id uuid,
  article_family_id uuid,
  ambito text,
  data_competenza date,
  nascondi_attesa boolean NOT NULL DEFAULT false,
  con_esauriti boolean NOT NULL DEFAULT false,
  stato text NOT NULL DEFAULT 'aperta' CHECK (stato IN ('aperta', 'applicata', 'annullata')),
  created_by uuid, created_at timestamptz NOT NULL DEFAULT now(),
  chiusa_da uuid, chiusa_il timestamptz
);
CREATE TABLE IF NOT EXISTS public.magazzino_conte_righe (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  conta_id uuid NOT NULL REFERENCES public.magazzino_conte(id) ON DELETE CASCADE,
  stock_item_id uuid NOT NULL REFERENCES public.warehouse_stock(id) ON DELETE CASCADE,
  audit_id uuid REFERENCES public.warehouse_inventory_counts_v3(id) ON DELETE SET NULL,
  contata_da uuid, contata_il timestamptz,
  UNIQUE (conta_id, stock_item_id)
);
-- Una sola conta aperta per lo stesso ambito: chi la riapre la riprende.
CREATE UNIQUE INDEX IF NOT EXISTS magazzino_conte_una_aperta ON public.magazzino_conte
  (warehouse_id, coalesce(section_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(article_family_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE stato = 'aperta';
CREATE INDEX IF NOT EXISTS magazzino_conte_azienda ON public.magazzino_conte (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS magazzino_conte_righe_azienda ON public.magazzino_conte_righe (company_id);
CREATE INDEX IF NOT EXISTS magazzino_conte_righe_articolo ON public.magazzino_conte_righe (stock_item_id);
CREATE INDEX IF NOT EXISTS magazzino_conte_righe_audit ON public.magazzino_conte_righe (audit_id) WHERE audit_id IS NOT NULL;
-- Si passa solo dalle funzioni: la quantità attesa di una conta «al buio» non deve essere leggibile da qui.
ALTER TABLE public.magazzino_conte ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magazzino_conte_righe ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.magazzino_conte, public.magazzino_conte_righe FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.magazzino_conte, public.magazzino_conte_righe TO service_role;

-- Porta: permesso del magazzino e assegnazione al deposito della conta.
CREATE OR REPLACE FUNCTION private.magazzino_conta_porta(p_conta uuid, p_permesso text)
RETURNS public.magazzino_conte LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE c public.magazzino_conte;
BEGIN
  SELECT * INTO c FROM public.magazzino_conte WHERE id = p_conta;
  PERFORM public.warehouse_access_v2(c.company_id, p_permesso);
  PERFORM public.warehouse_location_access_v3(c.company_id, c.warehouse_id);
  RETURN c;
END $$;
REVOKE ALL ON FUNCTION private.magazzino_conta_porta(uuid, text) FROM PUBLIC, anon, authenticated;

-- Gli articoli dell'ambito entrano nella lista; quelli arrivati dopo si aggiungono quando la si riapre.
CREATE OR REPLACE FUNCTION private.magazzino_conta_righe_aggiorna(p_conta uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  insert into public.magazzino_conte_righe(company_id, conta_id, stock_item_id)
  select c.company_id, c.id, s.id
    from public.magazzino_conte c join public.warehouse_stock s on s.company_id = c.company_id and s.warehouse_id = c.warehouse_id
   where c.id = p_conta and c.stato = 'aperta'
     and (c.section_id is null or s.section_id = c.section_id)
     and (c.article_family_id is null or s.article_family_id = c.article_family_id)
     and (c.con_esauriti or s.quantity > 0)
  on conflict (conta_id, stock_item_id) do nothing
$$;
REVOKE ALL ON FUNCTION private.magazzino_conta_righe_aggiorna(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.magazzino_conta_apri(
  p_company uuid, p_warehouse uuid, p_section uuid, p_family uuid, p_data date, p_nascondi boolean, p_con_esauriti boolean, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE replay jsonb; result jsonb; v_id uuid; v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date; v_data date := nullif(p_data, (now() AT TIME ZONE 'Europe/Rome')::date); v_ambito text; v_ripresa boolean := false;
BEGIN
  PERFORM public.warehouse_access_v2(p_company, 'can_edit_warehouse');
  PERFORM public.warehouse_location_access_v3(p_company, p_warehouse);
  replay := public.warehouse_claim_v2(p_company, p_request_id, 'inventory-session-open', jsonb_build_object('warehouse', p_warehouse, 'section', p_section, 'family', p_family, 'data', p_data, 'nascondi', p_nascondi, 'esauriti', p_con_esauriti));
  IF replay IS NOT NULL THEN RETURN replay; END IF;
  IF v_data > v_oggi THEN RAISE EXCEPTION 'La data della conta non può essere futura.' USING ERRCODE = '22023'; END IF;
  IF v_data IS NOT NULL AND private.magazzino_periodo_fermo(p_company, v_data) THEN
    RAISE EXCEPTION 'A quella data l''esercizio è chiuso o il giornale è già stampato: scegli una data successiva.' USING ERRCODE = '42501'; END IF;
  IF p_section IS NOT NULL THEN
    SELECT name INTO v_ambito FROM public.warehouse_sections WHERE id = p_section AND company_id = p_company AND warehouse_id = p_warehouse;
    IF NOT FOUND THEN RAISE EXCEPTION 'Zona non trovata in questo magazzino.' USING ERRCODE = '22023'; END IF;
  END IF;
  IF p_family IS NOT NULL THEN
    SELECT concat_ws(' · ', v_ambito, nome) INTO v_ambito FROM public.article_families WHERE id = p_family AND company_id = p_company;
    IF NOT FOUND THEN RAISE EXCEPTION 'Categoria non trovata.' USING ERRCODE = '22023'; END IF;
  END IF;
  INSERT INTO public.magazzino_conte(company_id, warehouse_id, section_id, article_family_id, ambito, data_competenza, nascondi_attesa, con_esauriti, created_by)
  VALUES (p_company, p_warehouse, p_section, p_family, v_ambito, v_data, coalesce(p_nascondi, false), coalesce(p_con_esauriti, false), auth.uid())
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    v_ripresa := true;
    SELECT id INTO v_id FROM public.magazzino_conte WHERE warehouse_id = p_warehouse AND stato = 'aperta'
       AND section_id IS NOT DISTINCT FROM p_section AND article_family_id IS NOT DISTINCT FROM p_family;
    IF v_id IS NULL THEN RAISE EXCEPTION 'La conta è appena stata chiusa: riprova.' USING ERRCODE = 'PT409'; END IF;
  END IF;
  PERFORM private.magazzino_conta_righe_aggiorna(v_id);
  result := jsonb_build_object('id', v_id, 'ripresa', v_ripresa);
  UPDATE public.warehouse_operation_requests SET response = result WHERE company_id = p_company AND request_id = p_request_id;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.magazzino_conte_elenco(p_company uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  PERFORM public.warehouse_access_v2(p_company, 'can_view_warehouse');
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY (x.stato = 'aperta') DESC, x.created_at DESC), '[]'::jsonb) FROM (
    SELECT c.id, c.warehouse_id, w.name AS magazzino, c.ambito, c.data_competenza, c.nascondi_attesa, c.stato, c.created_at, c.chiusa_il,
           (SELECT count(*) FROM public.magazzino_conte_righe r WHERE r.conta_id = c.id) AS righe,
           (SELECT count(*) FROM public.magazzino_conte_righe r WHERE r.conta_id = c.id AND r.audit_id IS NOT NULL) AS contate
      FROM public.magazzino_conte c JOIN public.warehouses w ON w.id = c.warehouse_id
     WHERE c.company_id = p_company AND c.stato <> 'annullata' AND public.warehouse_location_allowed_v3(p_company, c.warehouse_id)
     ORDER BY (c.stato = 'aperta') DESC, c.created_at DESC LIMIT 30) x);
END $$;

-- La lista. Con p_riepilogo dice anche attesa e differenza; senza, in una conta «al buio», l'attesa non
-- parte nemmeno dal server. L'impronta è la giacenza vista da chi conta: serve a salvare.
CREATE OR REPLACE FUNCTION public.magazzino_conta_leggi(p_conta uuid, p_riepilogo boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE c public.magazzino_conte; v_attesa boolean; v_costi boolean; v_righe jsonb;
BEGIN
  c := private.magazzino_conta_porta(p_conta, CASE WHEN p_riepilogo THEN 'can_edit_warehouse' ELSE 'can_view_warehouse' END);
  PERFORM private.magazzino_conta_righe_aggiorna(c.id);
  v_attesa := p_riepilogo OR NOT c.nascondi_attesa OR c.stato = 'applicata';
  v_costi := p_riepilogo AND coalesce(private.vede_totali(c.company_id, 'costi'), false);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'stock_item_id', x.stock_item_id, 'nome', x.name, 'codice', x.internal_code, 'barcode', x.barcode, 'zona', x.zona,
      'unita', x.unita_misura, 'matricole', x.tracking_mode = 'serialized', 'impronta', x.impronta,
      'stato', CASE WHEN x.audit_id IS NULL THEN 'da_contare' WHEN x.adjustment_applied THEN 'applicata'
                    WHEN x.snapshot IS DISTINCT FROM x.stato_ora THEN 'da_ricontare' ELSE 'contata' END,
      'contata', x.counted_quantity, 'matricole_contate', x.serial_numbers, 'note', x.notes, 'contata_il', x.contata_il,
      'attesa', CASE WHEN v_attesa THEN coalesce(x.expected_quantity, x.quantity) END,
      'matricole_attese', CASE WHEN v_attesa AND x.tracking_mode = 'serialized' THEN
         (SELECT coalesce(jsonb_agg(u->>'serial_number' ORDER BY u->>'serial_number'), '[]'::jsonb) FROM jsonb_array_elements(x.stato_ora->'serials') u WHERE u->>'status' IN ('available', 'reserved')) END,
      'differenza', CASE WHEN v_attesa THEN x.difference END,
      'valore', CASE WHEN v_costi THEN round(x.difference * coalesce(x.unit_cost, 0), 2) END,
      'data_applicabile', CASE WHEN p_riepilogo AND c.stato = 'aperta' AND c.data_competenza IS NOT NULL AND x.difference <> 0
                               THEN private.magazzino_data_rettifica(x.stock_item_id, x.difference, c.data_competenza) IS NOT NULL END
    ) ORDER BY x.zona NULLS LAST, lower(x.name), x.id), '[]'::jsonb) INTO v_righe
  FROM (SELECT r.id, r.stock_item_id, r.audit_id, r.contata_il, s.name, s.internal_code, s.barcode, s.unita_misura, s.tracking_mode, s.quantity, s.unit_cost,
               z.name AS zona, a.counted_quantity, a.expected_quantity, a.difference, a.serial_numbers, a.notes, a.snapshot, a.adjustment_applied,
               st.stato_ora, md5(st.stato_ora::text) AS impronta
          FROM public.magazzino_conte_righe r JOIN public.warehouse_stock s ON s.id = r.stock_item_id
          LEFT JOIN public.warehouse_sections z ON z.id = s.section_id
          LEFT JOIN public.warehouse_inventory_counts_v3 a ON a.id = r.audit_id
          CROSS JOIN LATERAL (SELECT public.warehouse_inventory_state_v3(s.id) AS stato_ora) st
         WHERE r.conta_id = c.id AND (c.stato = 'aperta' OR r.audit_id IS NOT NULL)) x;
  RETURN jsonb_build_object('id', c.id, 'warehouse_id', c.warehouse_id, 'magazzino', (SELECT name FROM public.warehouses WHERE id = c.warehouse_id),
    'ambito', c.ambito, 'data_competenza', c.data_competenza, 'nascondi_attesa', c.nascondi_attesa, 'stato', c.stato,
    'created_at', c.created_at, 'chiusa_il', c.chiusa_il, 'costi_visibili', v_costi, 'righe', v_righe);
END $$;

-- Salva la conta di una riga. Riusa il conteggio v3: stesse regole su matricole, impegni e decimali.
CREATE OR REPLACE FUNCTION public.magazzino_conta_salva(p_riga uuid, p_quantita numeric, p_matricole jsonb, p_note text, p_impronta text, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE r public.magazzino_conte_righe; c public.magazzino_conte; replay jsonb; result jsonb; v_stato jsonb; v_conta jsonb;
BEGIN
  SELECT * INTO r FROM public.magazzino_conte_righe WHERE id = p_riga;
  c := private.magazzino_conta_porta(r.conta_id, 'can_edit_warehouse');
  replay := public.warehouse_claim_v2(c.company_id, p_request_id, 'inventory-session-save', jsonb_build_object('riga', p_riga, 'quantita', p_quantita, 'matricole', p_matricole, 'note', p_note, 'impronta', p_impronta));
  IF replay IS NOT NULL THEN RETURN replay; END IF;
  -- Condiviso: più persone contano insieme, ma chi applica aspetta e poi trova la conta chiusa.
  SELECT * INTO c FROM public.magazzino_conte WHERE id = c.id FOR SHARE;
  IF c.stato <> 'aperta' THEN RAISE EXCEPTION 'Questa conta è già chiusa.' USING ERRCODE = 'PT409'; END IF;
  SELECT * INTO r FROM public.magazzino_conte_righe WHERE id = p_riga FOR UPDATE;
  v_stato := public.warehouse_inventory_state_v3(r.stock_item_id);
  IF md5(v_stato::text) IS DISTINCT FROM p_impronta THEN
    RAISE EXCEPTION 'La giacenza è cambiata mentre contavi: riconta questo articolo.' USING ERRCODE = 'PT409'; END IF;
  v_conta := public.warehouse_inventory_count_v3(r.stock_item_id, p_quantita, v_stato, p_matricole, p_note, md5(p_request_id::text || ':conta')::uuid);
  UPDATE public.warehouse_inventory_counts_v3 SET data_competenza = c.data_competenza WHERE id = (v_conta->>'id')::uuid;
  UPDATE public.magazzino_conte_righe SET audit_id = (v_conta->>'id')::uuid, contata_da = auth.uid(), contata_il = now() WHERE id = r.id;
  -- La conta sostituita non resta in giro come rettifica da applicare.
  DELETE FROM public.warehouse_inventory_counts_v3 WHERE id = r.audit_id AND NOT adjustment_applied;
  result := jsonb_build_object('id', r.id, 'contata', p_quantita);
  UPDATE public.warehouse_operation_requests SET response = result WHERE company_id = c.company_id AND request_id = p_request_id;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.magazzino_conta_applica(p_conta uuid, p_anche_parziale boolean, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE c public.magazzino_conte; replay jsonb; result jsonb; r record; v_cambiati int; v_mancano int; v_rettifiche int := 0; v_contate int := 0;
BEGIN
  c := private.magazzino_conta_porta(p_conta, 'can_edit_warehouse');
  replay := public.warehouse_claim_v2(c.company_id, p_request_id, 'inventory-session-apply', jsonb_build_object('conta', p_conta, 'parziale', p_anche_parziale));
  IF replay IS NOT NULL THEN RETURN replay; END IF;
  -- Una volta sola: due applicazioni insieme si mettono in fila qui, e la seconda la trova chiusa.
  SELECT * INTO c FROM public.magazzino_conte WHERE id = p_conta FOR UPDATE;
  IF c.stato <> 'aperta' THEN RAISE EXCEPTION 'Questa conta è già chiusa.' USING ERRCODE = 'PT409'; END IF;
  -- Prima si fermano gli articoli, sempre nello stesso ordine, poi si guarda se sono cambiati.
  PERFORM s.id FROM public.warehouse_stock s JOIN public.magazzino_conte_righe x ON x.stock_item_id = s.id WHERE x.conta_id = c.id ORDER BY s.id FOR UPDATE OF s;
  SELECT count(*) FILTER (WHERE x.audit_id IS NULL),
         count(*) FILTER (WHERE x.audit_id IS NOT NULL AND (a.adjustment_applied OR a.snapshot IS DISTINCT FROM public.warehouse_inventory_state_v3(x.stock_item_id)))
    INTO v_mancano, v_cambiati
    FROM public.magazzino_conte_righe x LEFT JOIN public.warehouse_inventory_counts_v3 a ON a.id = x.audit_id WHERE x.conta_id = c.id;
  IF v_cambiati > 0 THEN
    RAISE EXCEPTION 'Articoli cambiati dopo la conta: %. Ricontali e riprova: non è stato rettificato niente.', v_cambiati USING ERRCODE = 'PT409'; END IF;
  IF v_mancano > 0 AND NOT coalesce(p_anche_parziale, false) THEN
    RAISE EXCEPTION 'Articoli ancora da contare: %.', v_mancano USING ERRCODE = 'PT409'; END IF;
  FOR r IN SELECT a.id, a.difference, s.tracking_mode FROM public.magazzino_conte_righe x
             JOIN public.warehouse_inventory_counts_v3 a ON a.id = x.audit_id JOIN public.warehouse_stock s ON s.id = x.stock_item_id
            WHERE x.conta_id = c.id ORDER BY s.id LOOP
    v_contate := v_contate + 1;
    IF r.difference = 0 AND r.tracking_mode IS DISTINCT FROM 'serialized' THEN
      UPDATE public.warehouse_inventory_counts_v3 SET adjustment_applied = true, applied_at = now() WHERE id = r.id;
    ELSE
      PERFORM public.warehouse_inventory_apply_v3(r.id, md5(p_request_id::text || ':' || r.id::text)::uuid);
      IF r.difference <> 0 THEN v_rettifiche := v_rettifiche + 1; END IF;
    END IF;
  END LOOP;
  IF v_contate = 0 THEN RAISE EXCEPTION 'Non hai ancora contato nessun articolo.' USING ERRCODE = '22023'; END IF;
  UPDATE public.magazzino_conte SET stato = 'applicata', chiusa_da = auth.uid(), chiusa_il = now() WHERE id = c.id;
  result := jsonb_build_object('id', c.id, 'contate', v_contate, 'rettifiche', v_rettifiche, 'non_contate', v_mancano);
  UPDATE public.warehouse_operation_requests SET response = result WHERE company_id = c.company_id AND request_id = p_request_id;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.magazzino_conta_annulla(p_conta uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE c public.magazzino_conte;
BEGIN
  PERFORM private.magazzino_conta_porta(p_conta, 'can_edit_warehouse');
  SELECT * INTO c FROM public.magazzino_conte WHERE id = p_conta FOR UPDATE;
  IF c.stato = 'annullata' THEN RETURN; END IF;
  IF c.stato <> 'aperta' THEN RAISE EXCEPTION 'Questa conta è già chiusa.' USING ERRCODE = 'PT409'; END IF;
  DELETE FROM public.warehouse_inventory_counts_v3 a USING public.magazzino_conte_righe x
   WHERE x.conta_id = c.id AND a.id = x.audit_id AND NOT a.adjustment_applied;
  UPDATE public.magazzino_conte SET stato = 'annullata', chiusa_da = auth.uid(), chiusa_il = now() WHERE id = c.id;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['magazzino_conta_apri(uuid,uuid,uuid,uuid,date,boolean,boolean,uuid)', 'magazzino_conte_elenco(uuid)', 'magazzino_conta_leggi(uuid,boolean)',
                           'magazzino_conta_salva(uuid,numeric,jsonb,text,text,uuid)', 'magazzino_conta_applica(uuid,boolean,uuid)', 'magazzino_conta_annulla(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
