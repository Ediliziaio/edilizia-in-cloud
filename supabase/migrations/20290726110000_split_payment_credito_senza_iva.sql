-- L14, catena a valle — Su una fattura in split payment il credito è il solo
-- imponibile (30/11/2026)
--
-- Trovato misurando, non ragionando: `auto_create_scadenza_from_invoice` scrive la
-- scadenza di una fattura importata con `amount = NEW.total`, cioè imponibile + IVA.
-- Ma in scissione dei pagamenti l'IVA la versa il committente allo Stato (art. 17-ter
-- DPR 633/72; DM 23 gennaio 2015 art. 1 c. 2 e art. 4 c. 1): dal cliente non arriverà
-- mai. Il credito nello scadenzario era gonfiato dell'IVA.
--
-- In produzione, il 30/11/2026: **Green Sport Srl**, cinque fatture importate da XML
-- (numeri 7, 9, 12, 15, 17, dal 19/02 al 03/04/2026), tutte in scissione dei
-- pagamenti, tutte con la scadenza pari al totale documento. Credito inesistente:
-- 2.409,18 + 4.393,47 + 126,19 + 363,00 + 206,53 = **7.498,37 €**, nessun incasso
-- registrato. È l'unica azienda con fatture emesse in split payment sulla piattaforma.
--
-- Il VP4 invece era già giusto, anche per le importate, e l'ho verificato: la vista
-- `fatture_vendite_iva` mette `'I'` nell'esigibilità del documento, ma il riepilogo
-- che costruisce porta `"esigibilita": "S"` per riga (viene da
-- `external_tax_summary`), e il motore legge prima la riga. Sulla fattura 7 di Green
-- Sport il riepilogo della vista dice S su 2.409,18 € di imposta. Qui non c'è niente
-- da correggere.
--
-- Le fatture native (`documenti_fiscali`) non hanno questo difetto: il browser calcola
-- `totale_da_pagare` già al netto dell'IVA in scissione (`calcolaTotaliDocumento` in
-- src/lib/fatturazione/calcoli.ts) e `sync_scadenza_da_documento_fiscale` usa quello.
-- Provato dal vivo su Edilizia Scavolo, in una transazione annullata: fattura PA
-- 10.000 + 2.200 in scissione più una ordinaria 1.000 + 220 → VP2 +11.000,
-- VP4 +220, scadenza della PA 10.000, scadenza dell'ordinaria 1.220.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. Quanta imposta, su questa fattura, la versa il committente
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.iva_split_payment_imposta(p_riepilogo jsonb)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT coalesce(sum(coalesce(public.num_da_json(r.value ->> 'imposta'), 0)), 0)
    FROM jsonb_array_elements(
           CASE WHEN jsonb_typeof(p_riepilogo) = 'array' THEN p_riepilogo ELSE '[]'::jsonb END) r
   WHERE public.iva_imposta_versata_dal_cessionario(r.value ->> 'esigibilita');
$function$;

COMMENT ON FUNCTION public.iva_split_payment_imposta(jsonb) IS
  'Imposta, nelle righe di un riepilogo IVA, che è versata dal cessionario in scissione dei pagamenti: quella che dal cliente non arriverà mai, e che quindi non è credito.';

REVOKE ALL ON FUNCTION public.iva_split_payment_imposta(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_split_payment_imposta(jsonb) TO authenticated, service_role;

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. Il trigger delle scadenze delle fatture importate
-- ───────────────────────────────────────────────────────────────────────────────
-- Sostituzione testuale sul corpo di produzione, con la guardia che ferma la
-- migrazione se un punto non è più quello atteso. Otto punti, un solo concetto:
-- dove c'era il totale documento ora c'è il netto incassabile.

DO $scadenze$
DECLARE
  d text := pg_get_functiondef('public.auto_create_scadenza_from_invoice()'::regprocedure);
  n text;
  coppie text[][] := ARRAY[
    -- Il netto, calcolato una volta prima di tutto il resto.
    ARRAY[E'  v_differenza numeric;\nBEGIN',
          E'  v_differenza numeric;\n  v_netto numeric;\nBEGIN'],
    ARRAY[E'  IF COALESCE(NEW.total, 0) <= 0 THEN\n    RETURN NEW;\n  END IF;',
          E'  IF COALESCE(NEW.total, 0) <= 0 THEN\n    RETURN NEW;\n  END IF;\n\n'
          || E'  -- In scissione dei pagamenti (art. 17-ter DPR 633/72) l''IVA la versa il\n'
          || E'  -- committente allo Stato: dal cliente arriva il solo imponibile, e il credito\n'
          || E'  -- da incassare è quello. Prima qui c''era NEW.total, IVA compresa.\n'
          || E'  v_netto := greatest(COALESCE(NEW.total, 0)\n'
          || E'                      - public.iva_split_payment_imposta(NEW.external_tax_summary), 0);'],
    -- Pagata: il confronto è col netto, o una fattura incassata per intero resta aperta.
    ARRAY[E'COALESCE(NEW.paid_amount, 0) >= COALESCE(NEW.total, 0) - 0.01)',
          E'COALESCE(NEW.paid_amount, 0) >= v_netto - 0.01)'],
    -- L'aggiornamento della scadenza unica.
    ARRAY[E'          amount = COALESCE(NEW.total, 0),',
          E'          amount = v_netto,'],
    -- La differenza che va sull''ultima rata aperta.
    ARRAY[E'          SELECT COALESCE(NEW.total, 0) - sum(amount) INTO v_differenza',
          E'          SELECT v_netto - sum(amount) INTO v_differenza'],
    -- Il piano a rate dell''XML si confronta col netto.
    ARRAY[E'    v_resto := CASE WHEN v_pagata THEN COALESCE(NEW.total, 0) WHEN v_stato = ''parziale'' THEN NEW.paid_amount ELSE 0 END;\n'
          || E'    FOR v_rata IN SELECT * FROM public.rate_scadenze_fattura(NEW.piano_pagamento, NEW.total) LOOP',
          E'    v_resto := CASE WHEN v_pagata THEN v_netto WHEN v_stato = ''parziale'' THEN NEW.paid_amount ELSE 0 END;\n'
          || E'    FOR v_rata IN SELECT * FROM public.rate_scadenze_fattura(NEW.piano_pagamento, v_netto) LOOP'],
    -- La scadenza unica, quando il piano non si spezza.
    ARRAY[E'    COALESCE(NEW.total, 0), COALESCE(NEW.due_date, NEW.issue_date + 30, current_date + 30),',
          E'    v_netto, COALESCE(NEW.due_date, NEW.issue_date + 30, current_date + 30),'],
    ARRAY[E'    CASE WHEN v_pagata THEN COALESCE(NEW.total, 0) WHEN v_stato = ''parziale'' THEN NEW.paid_amount ELSE 0 END,\n    v_metodo,',
          E'    CASE WHEN v_pagata THEN v_netto WHEN v_stato = ''parziale'' THEN NEW.paid_amount ELSE 0 END,\n    v_metodo,']
  ];
  i integer;
BEGIN
  IF to_regprocedure('public.iva_split_payment_imposta(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'manca public.iva_split_payment_imposta: è creata in testa a questa stessa migrazione';
  END IF;
  -- Già applicata: la migrazione si rigioca senza fare niente.
  IF position('v_netto' in d) > 0 THEN
    RETURN;
  END IF;
  n := d;
  FOR i IN 1 .. array_length(coppie, 1) LOOP
    IF position(coppie[i][1] in n) = 0 THEN
      RAISE EXCEPTION 'auto_create_scadenza_from_invoice: il punto % non è più quello atteso. Rileggere la funzione prima di sostituire.', i;
    END IF;
    n := replace(n, coppie[i][1], coppie[i][2]);
  END LOOP;
  EXECUTE n;
END $scadenze$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. Le scadenze già scritte col credito gonfiato
-- ───────────────────────────────────────────────────────────────────────────────
--
-- Cinque righe, una sola azienda, nessun incasso registrato: si tocca l'importo e
-- nient'altro. Condizioni strette perché la bonifica non possa allargarsi:
-- scadenza generata dal trigger, mai incassata nemmeno in parte, importo ancora
-- pari al totale documento, e la fattura in scissione dei pagamenti. Chi avesse
-- già corretto a mano non viene toccato.
--
-- `lock_timeout` e `statement_timeout` sono quelli in testa al file: meglio
-- fallire che bloccare la produzione (CLAUDE.md, «Migrazioni che toccano i dati»).

UPDATE public.scadenze s
   SET amount = round(greatest(coalesce(i.total, 0)
                 - public.iva_split_payment_imposta(i.external_tax_summary), 0), 2),
       updated_at = now()
  FROM public.invoices i
 WHERE i.id = s.invoice_id
   AND i.deleted_at IS NULL
   AND s.is_auto_generated AND s.auto_source = 'invoice'
   AND s.status IN ('da_pagare', 'parziale')
   AND coalesce(s.paid_amount, 0) = 0
   AND public.iva_split_payment_imposta(i.external_tax_summary) > 0.005
   AND abs(s.amount - coalesce(i.total, 0)) < 0.005;
