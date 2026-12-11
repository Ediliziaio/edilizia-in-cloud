-- SAL del subappaltatore anche senza un contratto di subappalto scritto (10/12/2026).
--
-- Prima: il SAL di una ditta si registrava solo dentro un contratto (`sal_subappaltatori.contratto_id` è
-- obbligatorio, e da lì vengono ritenuta, pagamenti, fatture e garanzie). Una ditta che lavora senza
-- contratto scritto — Fratelli Lazzaro su MAZZOLARI VILLA 2, Impresa Vulcano — non poteva avere un SAL:
-- «Vai prima nel tab Contratti per creare il contratto di subappalto».
--
-- Ora: `subappalto_lavori_senza_contratto(ditta, commessa)` restituisce il contratto attivo della ditta su
-- quella commessa, se c'è; altrimenti ne crea uno «senza documento»: importo 0 (quindi nessun tetto ai SAL,
-- come già per ogni contratto a importo 0 in `sal_sub_registra_con_garanzia`), ritenuta 0 se non indicata,
-- `senza_documento = true` perché l'interfaccia lo dica e non lo tratti come un contratto da firmare.
-- Tutto il resto (SAL, pagamenti, ritenute, fatture) resta quello dei contratti.
--
-- La funzione gira coi diritti di chi la chiama: crea il contratto solo chi potrebbe crearlo a mano
-- (regola `ufficio_scrivi`: costi, documenti mensili subappaltatori, modifica commesse, non sola lettura).

ALTER TABLE public.contratti_subappalto ADD COLUMN IF NOT EXISTS senza_documento boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.contratti_subappalto.senza_documento IS
  'Creato per registrare SAL di una ditta che lavora senza contratto scritto: nessun importo, nessun documento da firmare.';

CREATE OR REPLACE FUNCTION public.subappalto_lavori_senza_contratto(p_subappaltatore uuid, p_order uuid, p_ritenuta_pct numeric DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $f$
DECLARE
  v_company uuid;
  v_id uuid;
BEGIN
  IF p_subappaltatore IS NULL OR p_order IS NULL THEN
    RAISE EXCEPTION 'Scegli la ditta e la commessa' USING errcode = '22023';
  END IF;
  IF p_ritenuta_pct IS NOT NULL AND (p_ritenuta_pct < 0 OR p_ritenuta_pct > 100) THEN
    RAISE EXCEPTION 'Ritenuta non valida' USING errcode = '22023';
  END IF;
  SELECT s.company_id INTO v_company FROM public.subappaltatori_sicurezza s WHERE s.id = p_subappaltatore;
  IF v_company IS NULL THEN RAISE EXCEPTION 'Ditta non trovata' USING errcode = 'P0002'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = p_order AND o.company_id = v_company AND o.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Commessa non trovata in questa azienda' USING errcode = 'P0002';
  END IF;

  -- Due clic insieme non fanno due contratti.
  PERFORM pg_advisory_xact_lock(hashtextextended('subappalto_senza_contratto:' || p_subappaltatore || ':' || p_order, 0));

  -- Se un contratto attivo c'è già (scritto o no), il SAL va lì.
  SELECT c.id INTO v_id FROM public.contratti_subappalto c
   WHERE c.subappaltatore_id = p_subappaltatore AND c.order_id = p_order AND c.company_id = v_company AND c.stato = 'attivo'
   ORDER BY c.senza_documento, c.created_at DESC
   LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  INSERT INTO public.contratti_subappalto (company_id, subappaltatore_id, order_id, descrizione_lavori,
         importo_contrattuale, oneri_sicurezza, ritenuta_garanzia_pct, stato, data_inizio, senza_documento, note)
  VALUES (v_company, p_subappaltatore, p_order, 'Lavori senza contratto scritto',
         0, 0, coalesce(p_ritenuta_pct, 0), 'attivo', current_date, true,
         'Creato per registrare i SAL senza un contratto di subappalto scritto.')
  RETURNING id INTO v_id;
  RETURN v_id;
END
$f$;
REVOKE ALL ON FUNCTION public.subappalto_lavori_senza_contratto(uuid, uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.subappalto_lavori_senza_contratto(uuid, uuid, numeric) TO authenticated;
