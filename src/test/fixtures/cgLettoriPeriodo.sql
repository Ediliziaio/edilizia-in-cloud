-- Definizioni precedenti, riservate ai test su dati sintetici.
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_95023(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT (EXTRACT(year FROM CURRENT_DATE))::integer, p_mese_da integer DEFAULT 1, p_mese_a integer DEFAULT 12, p_modalita text DEFAULT 'consuntivo'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id uuid; v_raccordo jsonb;
  v_ricavi numeric(14,2) := 0; v_var_rim_lic numeric(14,2) := 0; v_pil numeric(14,2);
  v_acquisti numeric(14,2) := 0; v_var_rim_mag numeric(14,2) := 0; v_costo_mp numeric(14,2);
  v_costi_prod numeric(14,2) := 0; v_costo_vend numeric(14,2); v_i_margine numeric(14,2);
  v_costo_pers numeric(14,2) := 0; v_costo_pers_cedolini numeric(14,2) := 0; v_has_cedolini boolean := false;
  v_costi_comm numeric(14,2) := 0; v_costi_amm numeric(14,2) := 0;
  v_costi_non_class numeric(14,2) := 0;
  v_ebitda numeric(14,2); v_amm numeric(14,2) := 0; v_ebit numeric(14,2);
  v_oneri_trib numeric(14,2) := 0; v_ris_op numeric(14,2); v_oneri_fin numeric(14,2) := 0;
  v_prov_fin numeric(14,2) := 0; v_ris_gest numeric(14,2); v_ricavi_ex numeric(14,2) := 0;
  v_costi_ex numeric(14,2) := 0; v_utile_ai numeric(14,2); v_imposte numeric(14,2);
  v_fine jsonb; v_prima jsonb; v_voci_periodo jsonb; v_pil_periodo numeric;
  v_ires_pct numeric; v_irap_pct numeric; v_add_pct numeric; v_irap_personale boolean;
  v_utile numeric(14,2); v_aliquota numeric := 27.50;
BEGIN
  PERFORM public._cg_assert_lettura(p_company_id);
  v_company_id := COALESCE(p_company_id, public.get_my_company_id());
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'company_id non risolvibile'; END IF;
  IF v_company_id IS DISTINCT FROM public.get_my_company_id()
     AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Accesso negato: company_id non autorizzato';
  END IF;

  IF p_mese_da NOT BETWEEN 1 AND 12 OR p_mese_a NOT BETWEEN p_mese_da AND 12 THEN RAISE EXCEPTION 'Intervallo mesi non valido'; END IF;
  IF p_mese_da>1 THEN
    v_fine := private.commercial_raw_rpc_95023(v_company_id,p_anno,1,p_mese_a,p_modalita);
    v_prima := private.commercial_raw_rpc_95023(v_company_id,p_anno,1,p_mese_da-1,p_modalita);
    SELECT (e->>'valore')::numeric - COALESCE((SELECT (p->>'valore')::numeric FROM jsonb_array_elements(v_prima->'voci') p WHERE p->>'codice'='A'),0)
      INTO v_pil_periodo FROM jsonb_array_elements(v_fine->'voci') e WHERE e->>'codice'='A';
    SELECT jsonb_agg(
      (e.value - 'pct_pil') || jsonb_build_object('valore', round((e.value->>'valore')::numeric - COALESCE((p.value->>'valore')::numeric,0),2))
      || CASE WHEN e.value ? 'pct_pil' THEN jsonb_build_object('pct_pil',round(((e.value->>'valore')::numeric-COALESCE((p.value->>'valore')::numeric,0))/NULLIF(v_pil_periodo,0)*100,2)) ELSE '{}'::jsonb END
      ORDER BY e.ord)
    FROM jsonb_array_elements(v_fine->'voci') WITH ORDINALITY e(value,ord)
    LEFT JOIN LATERAL (SELECT value FROM jsonb_array_elements(COALESCE(v_prima->'voci','[]'::jsonb)) WHERE value->>'codice'=e.value->>'codice') p ON true INTO v_voci_periodo;
    RETURN jsonb_build_object('meta',(v_fine->'meta')||jsonb_build_object('mese_da',p_mese_da,'mese_a',p_mese_a,'criterio_periodo','differenza_progressivi'), 'voci',v_voci_periodo);
  END IF;

  perform private.fattura_collisioni_verifica_periodo(v_company_id,make_date(p_anno,p_mese_da,1),(make_date(p_anno,p_mese_a,1)+interval '1 month - 1 day')::date);
  SELECT COALESCE(sum(importo_imponibile), 0) INTO v_ricavi
  FROM private.cg_ricavi_classificati_fonti
  WHERE company_id = v_company_id AND anno = p_anno AND mese BETWEEN p_mese_da AND p_mese_a;

  v_var_rim_lic := private.cg_variazione_lavori_progressiva(v_company_id, p_anno, p_mese_a); v_var_rim_mag := private.cg_variazione_magazzino(v_company_id,
      make_date(p_anno, p_mese_da, 1), (make_date(p_anno, p_mese_a, 1) + interval '1 month' - interval '1 day')::date);
  SELECT coalesce(jsonb_object_agg(q.codice,q.importo),'{}'::jsonb) INTO v_raccordo
  FROM (SELECT r.codice,sum(r.importo) importo FROM private.cg_righe_da_contabilita(v_company_id,p_anno,p_mese_da,p_mese_a) r GROUP BY r.codice) q;
  v_ricavi := v_ricavi + coalesce((v_raccordo->>'01')::numeric,0);
  v_var_rim_lic := v_var_rim_lic + coalesce((v_raccordo->>'02')::numeric,0);
  v_pil := v_ricavi + v_var_rim_lic;

  WITH costi_base AS (
    SELECT macro_voce, sum(importo) AS tot
    FROM public.v_cg_costi_classificati
    WHERE company_id = v_company_id AND anno = p_anno AND mese BETWEEN p_mese_da AND p_mese_a
      AND macro_voce IS NOT NULL
    GROUP BY macro_voce
  ),
  override_anno AS (
    SELECT cv.macro_voce, sum(CASE WHEN o.mese IS NULL THEN round(o.importo_override*p_mese_a/12.0,2) ELSE o.importo_override END) AS tot
    FROM public.ce_riclassificato_overrides o
    JOIN public.cg_classificazione_voci cv ON cv.voce_chiave = o.voce_chiave AND cv.company_id = o.company_id
    WHERE o.company_id = v_company_id AND o.esercizio = p_anno
      AND (o.mese IS NULL OR o.mese BETWEEN p_mese_da AND p_mese_a)
    GROUP BY cv.macro_voce
  ),
  totali AS (
    SELECT cb.macro_voce, cb.tot + COALESCE(oa.tot, 0) AS valore
    FROM costi_base cb LEFT JOIN override_anno oa ON oa.macro_voce = cb.macro_voce
    UNION ALL
    SELECT oa.macro_voce, oa.tot FROM override_anno oa
    LEFT JOIN costi_base cb ON cb.macro_voce = oa.macro_voce WHERE cb.macro_voce IS NULL
  )
  SELECT
    COALESCE(sum(valore) FILTER (WHERE macro_voce='acquisti_materie'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_produttivi'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costo_personale'),     0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_commerciali'),   0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_amministrativi'),0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='oneri_tributari'),     0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='oneri_finanziari'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='proventi_finanziari'), 0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='ricavi_extra'),        0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_extra'),         0)
  INTO v_acquisti, v_costi_prod, v_costo_pers, v_costi_comm,
       v_costi_amm, v_oneri_trib, v_oneri_fin, v_prov_fin, v_ricavi_ex, v_costi_ex
  FROM totali;

  -- Costi NON classificati (macro_voce NULL): PRIMA venivano scartati → EBITDA/utile
  -- gonfiati. Ora sommati e sottratti dall'EBITDA (default gestionale conservativo),
  -- e mostrati come voce esplicita così l'utente sa che deve classificarli.
  SELECT COALESCE(sum(importo), 0) INTO v_costi_non_class
  FROM public.v_cg_costi_classificati
  WHERE company_id = v_company_id AND anno = p_anno AND mese BETWEEN p_mese_da AND p_mese_a
    AND macro_voce IS NULL;

  -- Ogni mese usa i cedolini emessi se presenti, altrimenti conserva i costi classificati.
  -- Le rettifiche manuali del CE sono già nella base e si mantengono.
  SELECT coalesce(sum(c.importo - coalesce(b.importo,0)),0), count(*) > 0
    INTO v_costo_pers_cedolini, v_has_cedolini
  FROM private.cg_personale_da_cedolini(v_company_id,p_anno,p_mese_da,p_mese_a) c
  LEFT JOIN LATERAL (
    SELECT sum(v.importo) importo FROM public.v_cg_costi_classificati v
     WHERE v.company_id=v_company_id AND v.anno=p_anno AND v.mese=c.mese AND v.macro_voce='costo_personale'
  ) b ON true;
  v_costo_pers := v_costo_pers + v_costo_pers_cedolini;

  -- Fondo alla fine del periodo (o alla dismissione) meno fondo prima: un solo calcolo con
  -- Stato patrimoniale e dettaglio (private.cg_cespite_ammortamento). I beni dismessi contano fino
  -- alla data di dismissione.
  SELECT COALESCE(sum(private.cg_cespite_ammortamento(c.costo_storico, c.aliquota_amm, c.vita_utile_mesi, c.data_acquisto,
           c.fondo_iniziale, c.fondo_iniziale_anno, c.data_dismissione,
           make_date(p_anno, p_mese_da, 1), (make_date(p_anno, p_mese_a, 1) + interval '1 month - 1 day')::date)), 0)
    INTO v_amm
    FROM public.cespiti c
   WHERE c.company_id = v_company_id AND c.data_acquisto IS NOT NULL
     AND (c.is_active OR c.data_dismissione IS NOT NULL);

  v_acquisti := v_acquisti + coalesce((v_raccordo->>'03')::numeric,0);
  v_var_rim_mag := coalesce(v_var_rim_mag,0) + coalesce((v_raccordo->>'04')::numeric,0);
  v_costi_prod := v_costi_prod + coalesce((v_raccordo->>'05')::numeric,0);
  v_costo_pers := v_costo_pers + coalesce((v_raccordo->>'06')::numeric,0);
  v_costi_amm := v_costi_amm + coalesce((v_raccordo->>'08')::numeric,0);
  v_amm := v_amm + coalesce((v_raccordo->>'09')::numeric,0);
  v_oneri_fin := v_oneri_fin + coalesce((v_raccordo->>'11')::numeric,0);
  v_prov_fin := v_prov_fin + coalesce((v_raccordo->>'12')::numeric,0);
  v_ricavi_ex := v_ricavi_ex + coalesce((v_raccordo->>'13')::numeric,0);
  v_costo_mp   := v_acquisti + COALESCE(v_var_rim_mag, 0);
  v_costo_vend := v_costo_mp + v_costi_prod;
  v_i_margine  := v_pil - v_costo_vend;
  v_ebitda     := v_i_margine - v_costo_pers - v_costi_comm - v_costi_amm - v_costi_non_class;
  v_ebit       := v_ebitda - v_amm;
  v_ris_op     := v_ebit - v_oneri_trib;
  v_ris_gest   := v_ris_op - v_oneri_fin + v_prov_fin;
  v_utile_ai   := v_ris_gest + v_ricavi_ex - v_costi_ex;
  SELECT ires_pct,irap_pct,addizionale_ires_pct,base_irap_include_personale
    INTO v_ires_pct,v_irap_pct,v_add_pct,v_irap_personale FROM public.cg_aliquote_imposte WHERE company_id=v_company_id;
  v_ires_pct:=COALESCE(v_ires_pct,24); v_irap_pct:=COALESCE(v_irap_pct,3.9); v_add_pct:=COALESCE(v_add_pct,0); v_irap_personale:=COALESCE(v_irap_personale,false);
  v_imposte := round(GREATEST(v_utile_ai,0)*v_ires_pct/100,2)
    + round(GREATEST(v_utile_ai,0)*v_add_pct/100,2)
    + round(GREATEST(v_ebit+CASE WHEN v_irap_personale THEN v_costo_pers ELSE 0 END,0)*v_irap_pct/100,2);
  v_aliquota:=CASE WHEN v_utile_ai>0 THEN round(v_imposte/v_utile_ai*100,2) ELSE 0 END;
  v_utile      := v_utile_ai - v_imposte;

  RETURN jsonb_build_object(
    'meta', jsonb_build_object(
      'company_id', v_company_id, 'anno', p_anno, 'mese_da', p_mese_da, 'mese_a', p_mese_a,
      'modalita', p_modalita, 'has_cedolini', v_has_cedolini, 'aliquota_imposte_pct', v_aliquota,
      'criterio_imposte','stima_gestionale_ires_irap_progressiva',
      'costi_non_classificati', v_costi_non_class, 'generato_il', now()),
    'voci', jsonb_build_array(
      jsonb_build_object('codice','01','label','Ricavi delle vendite','tipo','voce','valore', v_ricavi),
      jsonb_build_object('codice','02','label','Variazione rim. lav. in corso','tipo','voce','valore', v_var_rim_lic),
      jsonb_build_object('codice','A', 'label','PRODOTTO INTERNO LORDO','tipo','subtot','valore', v_pil),
      jsonb_build_object('codice','03','label','Acquisti materie','tipo','voce','valore', v_acquisti),
      jsonb_build_object('codice','04','label','Variazione rim. magazzino','tipo','voce','valore', v_var_rim_mag),
      jsonb_build_object('codice','B', 'label','COSTO MATERIE PRIME','tipo','subtot','valore', v_costo_mp),
      jsonb_build_object('codice','05','label','Costi produttivi','tipo','voce','valore', v_costi_prod),
      jsonb_build_object('codice','C', 'label','COSTO DEL VENDUTO','tipo','subtot','valore', v_costo_vend),
      jsonb_build_object('codice','D', 'label','I MARGINE OPERATIVO','tipo','subtot','valore', v_i_margine,
                        'pct_pil', round((v_i_margine/NULLIF(v_pil,0))*100, 2)),
      jsonb_build_object('codice','06','label','Costo del personale','tipo','voce','valore', v_costo_pers),
      jsonb_build_object('codice','07','label','Costi commerciali','tipo','voce','valore', v_costi_comm),
      jsonb_build_object('codice','08','label','Costi amministrativi','tipo','voce','valore', v_costi_amm),
      jsonb_build_object('codice','08b','label','Costi non classificati','tipo','voce','valore', v_costi_non_class),
      jsonb_build_object('codice','E', 'label','MOL / EBITDA','tipo','subtot_grasso','valore', v_ebitda,
                        'pct_pil', round((v_ebitda/NULLIF(v_pil,0))*100, 2)),
      jsonb_build_object('codice','09','label','Ammortamenti','tipo','voce','valore', v_amm),
      jsonb_build_object('codice','F', 'label','EBIT','tipo','subtot_grasso','valore', v_ebit,
                        'pct_pil', round((v_ebit/NULLIF(v_pil,0))*100, 2)),
      jsonb_build_object('codice','10','label','Oneri tributari','tipo','voce','valore', v_oneri_trib),
      jsonb_build_object('codice','G', 'label','RISULTATO OPERATIVO','tipo','subtot','valore', v_ris_op),
      jsonb_build_object('codice','11','label','Oneri finanziari','tipo','voce','valore', v_oneri_fin),
      jsonb_build_object('codice','12','label','Proventi finanziari','tipo','voce','valore', v_prov_fin),
      jsonb_build_object('codice','H', 'label','RISULTATO GESTIONALE','tipo','subtot_grasso','valore', v_ris_gest,
                        'pct_pil', round((v_ris_gest/NULLIF(v_pil,0))*100, 2)),
      jsonb_build_object('codice','13','label','Ricavi extra-gest.','tipo','voce','valore', v_ricavi_ex),
      jsonb_build_object('codice','14','label','Costi extra-gest.','tipo','voce','valore', v_costi_ex),
      jsonb_build_object('codice','I', 'label','UTILE ANTE IMPOSTE','tipo','subtot','valore', v_utile_ai),
      jsonb_build_object('codice','15','label','Imposte (stimate)','tipo','voce','valore', v_imposte),
      jsonb_build_object('codice','L', 'label','UTILE BILANCIO','tipo','subtot_grasso','valore', v_utile,
                        'pct_pil', round((v_utile/NULLIF(v_pil,0))*100, 2))
    )
  );
END;
$function$;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_95023(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT (EXTRACT(year FROM CURRENT_DATE))::integer, p_mese_da integer DEFAULT 1, p_mese_a integer DEFAULT 12, p_modalita text DEFAULT 'consuntivo'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id uuid; v_raccordo jsonb;
  v_ricavi numeric(14,2) := 0; v_var_rim_lic numeric(14,2) := 0; v_pil numeric(14,2);
  v_acquisti numeric(14,2) := 0; v_var_rim_mag numeric(14,2) := 0; v_costo_mp numeric(14,2);
  v_costi_prod numeric(14,2) := 0; v_costo_vend numeric(14,2); v_i_margine numeric(14,2);
  v_costo_pers numeric(14,2) := 0; v_costo_pers_cedolini numeric(14,2) := 0; v_has_cedolini boolean := false;
  v_costi_comm numeric(14,2) := 0; v_costi_amm numeric(14,2) := 0;
  v_costi_non_class numeric(14,2) := 0;
  v_ebitda numeric(14,2); v_amm numeric(14,2) := 0; v_ebit numeric(14,2);
  v_oneri_trib numeric(14,2) := 0; v_ris_op numeric(14,2); v_oneri_fin numeric(14,2) := 0;
  v_prov_fin numeric(14,2) := 0; v_ris_gest numeric(14,2); v_ricavi_ex numeric(14,2) := 0;
  v_costi_ex numeric(14,2) := 0; v_utile_ai numeric(14,2); v_imposte numeric(14,2);
  v_fine jsonb; v_prima jsonb; v_voci_periodo jsonb; v_pil_periodo numeric;
  v_ires_pct numeric; v_irap_pct numeric; v_add_pct numeric; v_irap_personale boolean;
  v_utile numeric(14,2); v_aliquota numeric := 27.50;
BEGIN
  PERFORM private._cg_assert_lettura(p_company_id);
  v_company_id := COALESCE(p_company_id, public.get_my_company_id());
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'company_id non risolvibile'; END IF;
  IF v_company_id IS DISTINCT FROM public.get_my_company_id()
     AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Accesso negato: company_id non autorizzato';
  END IF;

  IF p_mese_da NOT BETWEEN 1 AND 12 OR p_mese_a NOT BETWEEN p_mese_da AND 12 THEN RAISE EXCEPTION 'Intervallo mesi non valido'; END IF;
  IF p_mese_da>1 THEN
    v_fine := private.commercial_rls_rpc_95023(v_company_id,p_anno,1,p_mese_a,p_modalita);
    v_prima := private.commercial_rls_rpc_95023(v_company_id,p_anno,1,p_mese_da-1,p_modalita);
    SELECT (e->>'valore')::numeric - COALESCE((SELECT (p->>'valore')::numeric FROM jsonb_array_elements(v_prima->'voci') p WHERE p->>'codice'='A'),0)
      INTO v_pil_periodo FROM jsonb_array_elements(v_fine->'voci') e WHERE e->>'codice'='A';
    SELECT jsonb_agg(
      (e.value - 'pct_pil') || jsonb_build_object('valore', round((e.value->>'valore')::numeric - COALESCE((p.value->>'valore')::numeric,0),2))
      || CASE WHEN e.value ? 'pct_pil' THEN jsonb_build_object('pct_pil',round(((e.value->>'valore')::numeric-COALESCE((p.value->>'valore')::numeric,0))/NULLIF(v_pil_periodo,0)*100,2)) ELSE '{}'::jsonb END
      ORDER BY e.ord)
    FROM jsonb_array_elements(v_fine->'voci') WITH ORDINALITY e(value,ord)
    LEFT JOIN LATERAL (SELECT value FROM jsonb_array_elements(COALESCE(v_prima->'voci','[]'::jsonb)) WHERE value->>'codice'=e.value->>'codice') p ON true INTO v_voci_periodo;
    RETURN jsonb_build_object('meta',(v_fine->'meta')||jsonb_build_object('mese_da',p_mese_da,'mese_a',p_mese_a,'criterio_periodo','differenza_progressivi'), 'voci',v_voci_periodo);
  END IF;

  perform private.fattura_collisioni_verifica_lettura(v_company_id,'ce',make_date(p_anno,p_mese_da,1),(make_date(p_anno,p_mese_a,1)+interval '1 month - 1 day')::date);
  perform company_id, anno, mese, importo_imponibile from public.v_cg_ricavi_classificati where false;
  SELECT COALESCE(sum(importo_imponibile), 0) INTO v_ricavi
  FROM ( SELECT company_id,
    data,
    segno::numeric * imponibile AS importo_imponibile,
    segno::numeric * iva AS iva_amount,
    document_type AS invoice_type,
    EXTRACT(year FROM data)::integer AS anno,
    EXTRACT(month FROM data)::integer AS mese,
    cliente_id,
    order_id,
    'invoice'::text AS source
   FROM ( SELECT i.id,
    i.company_id,
    'invoices'::text AS origine,
    i.invoice_number AS numero,
    i.issue_date AS data,
        CASE
            WHEN i.document_type = 'credit_note'::text THEN '-1'::integer
            ELSE 1
        END AS segno,
    COALESCE(i.total, 0::numeric) - COALESCE(i.tax_amount, 0::numeric) AS imponibile,
    COALESCE(i.tax_amount, 0::numeric) AS iva,
    GREATEST(COALESCE(i.total, 0::numeric) - COALESCE(i.paid_amount, 0::numeric), 0::numeric) AS residuo,
    i.client_id AS cliente_id,
    i.client_company_name AS controparte,
    i.order_id,
    i.document_type
   FROM public.invoices i
  WHERE (i.status <> ALL (ARRAY['cancelled'::text, 'draft'::text, 'annullata'::text, 'bozza'::text])) AND i.issue_date IS NOT NULL AND i.deleted_at IS NULL
UNION ALL
 SELECT d.id,
    d.company_id,
    'documenti_fiscali'::text AS origine,
    d.numero,
    d.data_emissione AS data,
        CASE
            WHEN d.tipo = 'nota_credito'::text THEN '-1'::integer
            ELSE 1
        END AS segno,
    COALESCE(d.imponibile_totale, 0::numeric) AS imponibile,
    COALESCE(d.iva_totale, 0::numeric) AS iva,
        CASE
            WHEN d.stato = 'pagata'::text THEN 0::numeric
            ELSE GREATEST(COALESCE(d.totale_da_pagare, d.totale_documento, 0::numeric) - COALESCE(d.importo_pagato, 0::numeric), 0::numeric)
        END AS residuo,
    NULL::uuid AS cliente_id,
    d.cliente_snapshot ->> 'ragione_sociale'::text AS controparte,
    d.ordine_id AS order_id,
        CASE
            WHEN d.tipo = 'nota_credito'::text THEN 'credit_note'::text
            ELSE 'invoice'::text
        END AS document_type
   FROM public.documenti_fiscali d
  WHERE d.deleted_at IS NULL AND d.data_emissione IS NOT NULL AND (d.stato <> ALL (ARRAY['bozza'::text, 'annullata'::text, 'rifiutata'::text])) AND upper(btrim(COALESCE(d.sdi_stato, ''::text))) <> 'NS'::text AND (d.tipo = ANY (ARRAY['fattura'::text, 'fattura_pa'::text, 'fattura_riepilogativa'::text, 'nota_credito'::text, 'nota_debito'::text]))) f) ricavi
  WHERE company_id = v_company_id AND anno = p_anno AND mese BETWEEN p_mese_da AND p_mese_a;

  v_var_rim_lic := private.cg_variazione_lavori_progressiva(v_company_id, p_anno, p_mese_a); v_var_rim_mag := private.cg_variazione_magazzino(v_company_id,
      make_date(p_anno, p_mese_da, 1), (make_date(p_anno, p_mese_a, 1) + interval '1 month' - interval '1 day')::date);
  SELECT coalesce(jsonb_object_agg(q.codice,q.importo),'{}'::jsonb) INTO v_raccordo
  FROM (SELECT r.codice,sum(r.importo) importo FROM private.cg_righe_da_contabilita(v_company_id,p_anno,p_mese_da,p_mese_a) r GROUP BY r.codice) q;
  v_ricavi := v_ricavi + coalesce((v_raccordo->>'01')::numeric,0);
  v_var_rim_lic := v_var_rim_lic + coalesce((v_raccordo->>'02')::numeric,0);
  v_pil := v_ricavi + v_var_rim_lic;

  WITH costi_base AS (
    SELECT macro_voce, sum(importo) AS tot
    FROM public.v_cg_costi_classificati
    WHERE company_id = v_company_id AND anno = p_anno AND mese BETWEEN p_mese_da AND p_mese_a
      AND macro_voce IS NOT NULL
    GROUP BY macro_voce
  ),
  override_anno AS (
    SELECT cv.macro_voce, sum(CASE WHEN o.mese IS NULL THEN round(o.importo_override*p_mese_a/12.0,2) ELSE o.importo_override END) AS tot
    FROM public.ce_riclassificato_overrides o
    JOIN public.cg_classificazione_voci cv ON cv.voce_chiave = o.voce_chiave AND cv.company_id = o.company_id
    WHERE o.company_id = v_company_id AND o.esercizio = p_anno
      AND (o.mese IS NULL OR o.mese BETWEEN p_mese_da AND p_mese_a)
    GROUP BY cv.macro_voce
  ),
  totali AS (
    SELECT cb.macro_voce, cb.tot + COALESCE(oa.tot, 0) AS valore
    FROM costi_base cb LEFT JOIN override_anno oa ON oa.macro_voce = cb.macro_voce
    UNION ALL
    SELECT oa.macro_voce, oa.tot FROM override_anno oa
    LEFT JOIN costi_base cb ON cb.macro_voce = oa.macro_voce WHERE cb.macro_voce IS NULL
  )
  SELECT
    COALESCE(sum(valore) FILTER (WHERE macro_voce='acquisti_materie'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_produttivi'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costo_personale'),     0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_commerciali'),   0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_amministrativi'),0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='oneri_tributari'),     0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='oneri_finanziari'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='proventi_finanziari'), 0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='ricavi_extra'),        0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_extra'),         0)
  INTO v_acquisti, v_costi_prod, v_costo_pers, v_costi_comm,
       v_costi_amm, v_oneri_trib, v_oneri_fin, v_prov_fin, v_ricavi_ex, v_costi_ex
  FROM totali;

  -- Costi NON classificati (macro_voce NULL): PRIMA venivano scartati → EBITDA/utile
  -- gonfiati. Ora sommati e sottratti dall'EBITDA (default gestionale conservativo),
  -- e mostrati come voce esplicita così l'utente sa che deve classificarli.
  SELECT COALESCE(sum(importo), 0) INTO v_costi_non_class
  FROM public.v_cg_costi_classificati
  WHERE company_id = v_company_id AND anno = p_anno AND mese BETWEEN p_mese_da AND p_mese_a
    AND macro_voce IS NULL;

  -- Ogni mese usa i cedolini emessi se presenti, altrimenti conserva i costi classificati.
  -- Le rettifiche manuali del CE sono già nella base e si mantengono.
  SELECT coalesce(sum(c.importo - coalesce(b.importo,0)),0), count(*) > 0
    INTO v_costo_pers_cedolini, v_has_cedolini
  FROM private.cg_personale_da_cedolini(v_company_id,p_anno,p_mese_da,p_mese_a) c
  LEFT JOIN LATERAL (
    SELECT sum(v.importo) importo FROM public.v_cg_costi_classificati v
     WHERE v.company_id=v_company_id AND v.anno=p_anno AND v.mese=c.mese AND v.macro_voce='costo_personale'
  ) b ON true;
  v_costo_pers := v_costo_pers + v_costo_pers_cedolini;

  -- Fondo alla fine del periodo (o alla dismissione) meno fondo prima: un solo calcolo con
  -- Stato patrimoniale e dettaglio (private.cg_cespite_ammortamento). I beni dismessi contano fino
  -- alla data di dismissione.
  SELECT COALESCE(sum(private.cg_cespite_ammortamento(c.costo_storico, c.aliquota_amm, c.vita_utile_mesi, c.data_acquisto,
           c.fondo_iniziale, c.fondo_iniziale_anno, c.data_dismissione,
           make_date(p_anno, p_mese_da, 1), (make_date(p_anno, p_mese_a, 1) + interval '1 month - 1 day')::date)), 0)
    INTO v_amm
    FROM public.cespiti c
   WHERE c.company_id = v_company_id AND c.data_acquisto IS NOT NULL
     AND (c.is_active OR c.data_dismissione IS NOT NULL);

  v_acquisti := v_acquisti + coalesce((v_raccordo->>'03')::numeric,0);
  v_var_rim_mag := coalesce(v_var_rim_mag,0) + coalesce((v_raccordo->>'04')::numeric,0);
  v_costi_prod := v_costi_prod + coalesce((v_raccordo->>'05')::numeric,0);
  v_costo_pers := v_costo_pers + coalesce((v_raccordo->>'06')::numeric,0);
  v_costi_amm := v_costi_amm + coalesce((v_raccordo->>'08')::numeric,0);
  v_amm := v_amm + coalesce((v_raccordo->>'09')::numeric,0);
  v_oneri_fin := v_oneri_fin + coalesce((v_raccordo->>'11')::numeric,0);
  v_prov_fin := v_prov_fin + coalesce((v_raccordo->>'12')::numeric,0);
  v_ricavi_ex := v_ricavi_ex + coalesce((v_raccordo->>'13')::numeric,0);
  v_costo_mp   := v_acquisti + COALESCE(v_var_rim_mag, 0);
  v_costo_vend := v_costo_mp + v_costi_prod;
  v_i_margine  := v_pil - v_costo_vend;
  v_ebitda     := v_i_margine - v_costo_pers - v_costi_comm - v_costi_amm - v_costi_non_class;
  v_ebit       := v_ebitda - v_amm;
  v_ris_op     := v_ebit - v_oneri_trib;
  v_ris_gest   := v_ris_op - v_oneri_fin + v_prov_fin;
  v_utile_ai   := v_ris_gest + v_ricavi_ex - v_costi_ex;
  SELECT ires_pct,irap_pct,addizionale_ires_pct,base_irap_include_personale
    INTO v_ires_pct,v_irap_pct,v_add_pct,v_irap_personale FROM public.cg_aliquote_imposte WHERE company_id=v_company_id;
  v_ires_pct:=COALESCE(v_ires_pct,24); v_irap_pct:=COALESCE(v_irap_pct,3.9); v_add_pct:=COALESCE(v_add_pct,0); v_irap_personale:=COALESCE(v_irap_personale,false);
  v_imposte := round(GREATEST(v_utile_ai,0)*v_ires_pct/100,2)
    + round(GREATEST(v_utile_ai,0)*v_add_pct/100,2)
    + round(GREATEST(v_ebit+CASE WHEN v_irap_personale THEN v_costo_pers ELSE 0 END,0)*v_irap_pct/100,2);
  v_aliquota:=CASE WHEN v_utile_ai>0 THEN round(v_imposte/v_utile_ai*100,2) ELSE 0 END;
  v_utile      := v_utile_ai - v_imposte;

  RETURN jsonb_build_object(
    'meta', jsonb_build_object(
      'company_id', v_company_id, 'anno', p_anno, 'mese_da', p_mese_da, 'mese_a', p_mese_a,
      'modalita', p_modalita, 'has_cedolini', v_has_cedolini, 'aliquota_imposte_pct', v_aliquota,
      'criterio_imposte','stima_gestionale_ires_irap_progressiva',
      'costi_non_classificati', v_costi_non_class, 'generato_il', now()),
    'voci', jsonb_build_array(
      jsonb_build_object('codice','01','label','Ricavi delle vendite','tipo','voce','valore', v_ricavi),
      jsonb_build_object('codice','02','label','Variazione rim. lav. in corso','tipo','voce','valore', v_var_rim_lic),
      jsonb_build_object('codice','A', 'label','PRODOTTO INTERNO LORDO','tipo','subtot','valore', v_pil),
      jsonb_build_object('codice','03','label','Acquisti materie','tipo','voce','valore', v_acquisti),
      jsonb_build_object('codice','04','label','Variazione rim. magazzino','tipo','voce','valore', v_var_rim_mag),
      jsonb_build_object('codice','B', 'label','COSTO MATERIE PRIME','tipo','subtot','valore', v_costo_mp),
      jsonb_build_object('codice','05','label','Costi produttivi','tipo','voce','valore', v_costi_prod),
      jsonb_build_object('codice','C', 'label','COSTO DEL VENDUTO','tipo','subtot','valore', v_costo_vend),
      jsonb_build_object('codice','D', 'label','I MARGINE OPERATIVO','tipo','subtot','valore', v_i_margine,
                        'pct_pil', round((v_i_margine/NULLIF(v_pil,0))*100, 2)),
      jsonb_build_object('codice','06','label','Costo del personale','tipo','voce','valore', v_costo_pers),
      jsonb_build_object('codice','07','label','Costi commerciali','tipo','voce','valore', v_costi_comm),
      jsonb_build_object('codice','08','label','Costi amministrativi','tipo','voce','valore', v_costi_amm),
      jsonb_build_object('codice','08b','label','Costi non classificati','tipo','voce','valore', v_costi_non_class),
      jsonb_build_object('codice','E', 'label','MOL / EBITDA','tipo','subtot_grasso','valore', v_ebitda,
                        'pct_pil', round((v_ebitda/NULLIF(v_pil,0))*100, 2)),
      jsonb_build_object('codice','09','label','Ammortamenti','tipo','voce','valore', v_amm),
      jsonb_build_object('codice','F', 'label','EBIT','tipo','subtot_grasso','valore', v_ebit,
                        'pct_pil', round((v_ebit/NULLIF(v_pil,0))*100, 2)),
      jsonb_build_object('codice','10','label','Oneri tributari','tipo','voce','valore', v_oneri_trib),
      jsonb_build_object('codice','G', 'label','RISULTATO OPERATIVO','tipo','subtot','valore', v_ris_op),
      jsonb_build_object('codice','11','label','Oneri finanziari','tipo','voce','valore', v_oneri_fin),
      jsonb_build_object('codice','12','label','Proventi finanziari','tipo','voce','valore', v_prov_fin),
      jsonb_build_object('codice','H', 'label','RISULTATO GESTIONALE','tipo','subtot_grasso','valore', v_ris_gest,
                        'pct_pil', round((v_ris_gest/NULLIF(v_pil,0))*100, 2)),
      jsonb_build_object('codice','13','label','Ricavi extra-gest.','tipo','voce','valore', v_ricavi_ex),
      jsonb_build_object('codice','14','label','Costi extra-gest.','tipo','voce','valore', v_costi_ex),
      jsonb_build_object('codice','I', 'label','UTILE ANTE IMPOSTE','tipo','subtot','valore', v_utile_ai),
      jsonb_build_object('codice','15','label','Imposte (stimate)','tipo','voce','valore', v_imposte),
      jsonb_build_object('codice','L', 'label','UTILE BILANCIO','tipo','subtot_grasso','valore', v_utile,
                        'pct_pil', round((v_utile/NULLIF(v_pil,0))*100, 2))
    )
  );
END;
$function$;
CREATE OR REPLACE FUNCTION private.cg_tfr_mesi_cedolini(p_company uuid, p_anno integer, p_mese integer)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select count(distinct c.mese)::integer from public.cedolini c
   where c.company_id = p_company and c.anno = p_anno and c.mese <= p_mese
     and c.stato in ('emesso', 'pagato')
$function$;
CREATE OR REPLACE FUNCTION private.cg_tfr_rivalutazione_anni(p_company uuid, p_fino_anno integer)
 RETURNS TABLE(anno integer, fondo_inizio numeric, coefficiente_pct numeric, stimato boolean, rivalutazione numeric, imposta numeric, fondo_fine numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_base integer;
  v_fondo numeric := 0;
  v_liq numeric;
  v_acc numeric;
  v_ced boolean;
  y integer;
begin
  select pn.esercizio, coalesce(pn.fondo_tfr, 0) into v_base, v_fondo
    from public.patrimonio_netto pn
   where pn.company_id = p_company and pn.esercizio <= p_fino_anno
   order by pn.esercizio desc limit 1;
  v_base := coalesce(v_base, p_fino_anno);
  v_fondo := coalesce(v_fondo, 0);

  for y in greatest(v_base, p_fino_anno - 10) .. p_fino_anno loop
    select coalesce(sum(m.importo), 0) into v_liq
      from public.cg_tfr_movimenti m
     where m.company_id = p_company and m.annullato_il is null
       and m.data >= make_date(y, 1, 1) and m.data <= make_date(y, 12, 31);

    select coalesce(sum(round(coalesce(c.lordo, 0) / 13.5, 2)), 0), count(*) > 0 into v_acc, v_ced
      from public.cedolini c
      left join public.cg_tfr_destinazioni d on d.employee_id = c.employee_id and d.company_id = p_company
                                            and d.destinazione <> 'azienda'
     where c.company_id = p_company and c.anno = y and c.stato in ('emesso', 'pagato')
       and (d.employee_id is null or make_date(c.anno, c.mese, 1) < date_trunc('month', d.dal)::date);
    -- Anche chi versa tutto ai fondi ha cedolini: l'anno conta se ce n'è almeno uno.
    v_ced := v_ced or exists (select 1 from public.cedolini c
                               where c.company_id = p_company and c.anno = y and c.stato in ('emesso', 'pagato'));

    anno := y;
    fondo_inizio := v_fondo;
    select k.coefficiente_pct, k.stimato into coefficiente_pct, stimato from private.cg_tfr_coefficiente_anno(y) k;
    rivalutazione := case when v_ced then round(greatest(v_fondo - v_liq, 0) * coefficiente_pct / 100, 2) else 0 end;
    imposta := round(rivalutazione * 0.17, 2);
    fondo_fine := v_fondo + v_acc + rivalutazione - imposta - v_liq;
    return next;
    v_fondo := fondo_fine;
  end loop;
end $function$;
CREATE OR REPLACE FUNCTION private.cg_tfr_rivalutazione_mesi(p_company uuid, p_anno integer, p_da integer, p_a integer)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select round(r.rivalutazione * private.cg_tfr_mesi_cedolini(p_company, p_anno, p_a) / 12.0, 2)
         - round(r.rivalutazione * private.cg_tfr_mesi_cedolini(p_company, p_anno, p_da - 1) / 12.0, 2)
      from private.cg_tfr_rivalutazione_anni(p_company, p_anno) r
     where r.anno = p_anno), 0)
$function$;
CREATE OR REPLACE FUNCTION private.cg_personale_da_cedolini(p_company uuid, p_anno integer, p_da integer, p_al integer)
 RETURNS TABLE(mese integer, importo numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT c.mese::int,
    sum(coalesce(c.lordo,0)+coalesce(c.contributi_datore,0)+round(coalesce(c.lordo,0)/13.5,2))
      + private.cg_tfr_rivalutazione_mesi($1,$2,c.mese,c.mese)
  FROM public.cedolini c
  WHERE c.company_id=$1 AND c.anno=$2 AND c.mese BETWEEN $3 AND $4 AND c.stato IN ('emesso','pagato')
  GROUP BY c.mese
  HAVING sum(coalesce(c.lordo,0)+coalesce(c.contributi_datore,0))>0
$function$;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_95177(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT (EXTRACT(year FROM CURRENT_DATE))::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id uuid;
  v_mese int;
  v_mese_data jsonb; v_fine jsonb; v_prima jsonb; v_voci_periodo jsonb; v_pil_periodo numeric;
  v_mesi jsonb := '[]'::jsonb;
BEGIN
  PERFORM public._cg_assert_lettura(p_company_id);
  v_company_id := COALESCE(p_company_id, public.get_my_company_id());
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'company_id non risolvibile';
  END IF;
  IF v_company_id IS DISTINCT FROM public.get_my_company_id()
     AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Accesso negato';
  END IF;
  PERFORM public._cg_assert_enabled(v_company_id);

  -- 12 chiamate: una per mese. Riusa la RPC base che applica override e
  -- classificazione corretta. La performance è ~100-200ms su demo.
  FOR v_mese IN 1..12 LOOP
    v_fine := public.cg_get_conto_economico_riclassificato(v_company_id,p_anno,1,v_mese,'consuntivo');
    SELECT (e->>'valore')::numeric - COALESCE((SELECT (p->>'valore')::numeric FROM jsonb_array_elements(COALESCE(v_prima->'voci','[]'::jsonb)) p WHERE p->>'codice'='A'),0)
      INTO v_pil_periodo FROM jsonb_array_elements(v_fine->'voci') e WHERE e->>'codice'='A';
    SELECT jsonb_agg(
      (e.value - 'pct_pil') || jsonb_build_object('valore', round((e.value->>'valore')::numeric - COALESCE((p.value->>'valore')::numeric,0),2))
      || CASE WHEN e.value ? 'pct_pil' THEN jsonb_build_object('pct_pil',round(((e.value->>'valore')::numeric-COALESCE((p.value->>'valore')::numeric,0))/NULLIF(v_pil_periodo,0)*100,2)) ELSE '{}'::jsonb END
      ORDER BY e.ord)
    FROM jsonb_array_elements(v_fine->'voci') WITH ORDINALITY e(value,ord)
    LEFT JOIN LATERAL (SELECT value FROM jsonb_array_elements(COALESCE(v_prima->'voci','[]'::jsonb)) WHERE value->>'codice'=e.value->>'codice') p ON true INTO v_voci_periodo;
    v_mese_data:=jsonb_build_object('voci',v_voci_periodo);
    v_prima:=v_fine;
    v_mesi := v_mesi || jsonb_build_array(jsonb_build_object(
      'mese', v_mese,
      'voci', v_mese_data->'voci'
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'meta', jsonb_build_object(
      'company_id', v_company_id,
      'anno', p_anno,
      'generato_il', now()
    ),
    'mesi', v_mesi
  );
END;
$function$;
CREATE FUNCTION public.cg_get_conto_economico_riclassificato(uuid,int,int,int,text) returns jsonb
language sql stable as $$ select private.commercial_raw_rpc_95023($1,$2,$3,$4,$5) $$;
