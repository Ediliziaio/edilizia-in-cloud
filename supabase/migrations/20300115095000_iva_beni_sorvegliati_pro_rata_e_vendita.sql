-- Beni sotto sorveglianza IVA (art. 19-bis2 DPR 633/72, dal 2027 art. 59 del Testo unico).
--
-- 1. Il confronto si fa con il pro-rata DEFINITIVO dell'anno, quello della dichiarazione. Si usava il
--    provvisorio, che è la percentuale dell'anno prima.
-- 2. Bene comprato in un anno ed entrato in funzione in un altro: la prima rettifica porta tutta l'imposta
--    alla percentuale definitiva dell'anno di entrata in funzione, e da lì si confronta con quella. Si
--    continuava a confrontare con l'acquisto: un quinto all'anno di quello che era già stato restituito.
-- 3. Bene venduto: nell'anno della vendita la rettifica è in unica soluzione per gli anni che mancano. Il
--    prospetto teneva la quota annua, e l'IVA della vendita scritta nell'uscita non si salvava.
--
-- La stessa formula sta in src/lib/contabilita/rettificaDetrazione.ts: `rettificaDetrazioneDatabase.test.ts`
-- le confronta sugli stessi beni.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.iva_beni_sorvegliati
  ADD COLUMN IF NOT EXISTS cessione_imponibile boolean,
  ADD COLUMN IF NOT EXISTS imposta_cessione numeric(14,2);
ALTER TABLE public.iva_beni_sorvegliati DROP CONSTRAINT IF EXISTS iva_beni_sorvegliati_cessione_ck;
ALTER TABLE public.iva_beni_sorvegliati ADD CONSTRAINT iva_beni_sorvegliati_cessione_ck CHECK (
  (stato = 'ceduto' OR (cessione_imponibile IS NULL AND imposta_cessione IS NULL))
  AND (imposta_cessione IS NULL OR imposta_cessione >= 0));
COMMENT ON COLUMN public.iva_beni_sorvegliati.cessione_imponibile IS
  'Bene venduto: la vendita è soggetta a IVA. NULL = non ancora indicato, la rettifica non si calcola.';
COMMENT ON COLUMN public.iva_beni_sorvegliati.imposta_cessione IS
  'Bene venduto: IVA sulla vendita, tetto dell''aumento di detrazione.';

-- Due parametri in più: la firma vecchia si toglie, altrimenti la chiamata sarebbe ambigua.
DROP FUNCTION IF EXISTS public.iva_bene_sorvegliato_esci(uuid, text, date, text);
CREATE OR REPLACE FUNCTION public.iva_bene_sorvegliato_esci(
  p_id uuid, p_stato text, p_data_uscita date, p_motivo text,
  p_cessione_imponibile boolean DEFAULT NULL, p_imposta_cessione numeric DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.iva_beni_sorvegliati;
BEGIN
  SELECT * INTO b FROM public.iva_beni_sorvegliati WHERE id = p_id;
  IF NOT FOUND OR public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(b.company_id) THEN
    RAISE EXCEPTION 'Non hai il permesso di modificare questo bene' USING ERRCODE='42501';
  END IF;
  IF p_stato NOT IN ('ceduto','destinazione_mutata','dismesso','chiuso') THEN
    RAISE EXCEPTION 'Motivo di uscita non riconosciuto' USING ERRCODE='22023';
  END IF;
  IF p_data_uscita IS NULL OR nullif(btrim(p_motivo),'') IS NULL THEN
    RAISE EXCEPTION 'Indica la data e il motivo dell''uscita dalla sorveglianza' USING ERRCODE='22023';
  END IF;
  IF p_data_uscita < b.data_acquisto THEN
    RAISE EXCEPTION 'L''uscita non può essere prima dell''acquisto' USING ERRCODE='22023';
  END IF;
  IF p_stato = 'ceduto' AND coalesce(p_imposta_cessione, 0) < 0 THEN
    RAISE EXCEPTION 'L''IVA sulla vendita non può essere negativa' USING ERRCODE='22023';
  END IF;
  UPDATE public.iva_beni_sorvegliati
     SET stato = p_stato, data_uscita = p_data_uscita, motivo_uscita = btrim(p_motivo),
         cessione_imponibile = CASE WHEN p_stato = 'ceduto' THEN p_cessione_imponibile END,
         imposta_cessione = CASE WHEN p_stato = 'ceduto' AND p_cessione_imponibile THEN round(p_imposta_cessione, 2) END
   WHERE id = p_id;
  RETURN p_id;
END $function$;

CREATE OR REPLACE FUNCTION public.iva_bene_sorvegliato_riapri(p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.iva_beni_sorvegliati;
BEGIN
  SELECT * INTO b FROM public.iva_beni_sorvegliati WHERE id = p_id;
  IF NOT FOUND OR public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(b.company_id) THEN
    RAISE EXCEPTION 'Non hai il permesso di modificare questo bene' USING ERRCODE='42501';
  END IF;
  UPDATE public.iva_beni_sorvegliati
     SET stato = 'sorvegliato', data_uscita = NULL, motivo_uscita = NULL,
         cessione_imponibile = NULL, imposta_cessione = NULL
   WHERE id = p_id;
  RETURN p_id;
END $function$;

CREATE OR REPLACE FUNCTION public.iva_rettifica_detrazione_anno(p_company uuid, p_anno integer)
RETURNS TABLE (
  bene_id uuid, descrizione text, natura text, anno_inizio integer, anno_fine integer,
  anni_sorveglianza integer, anni_residui integer, imposta_acquisto numeric,
  percentuale_origine numeric, percentuale_anno numeric, scostamento_punti numeric,
  variazione_detrazione numeric, dovuta boolean, tipo text, motivo text
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_percentuale numeric;
BEGIN
  IF NOT public.contabilita_puo_leggere(p_company) AND coalesce(auth.role(),'') <> 'service_role' THEN
    RAISE EXCEPTION 'Non hai il permesso di leggere la contabilità di questa azienda' USING ERRCODE='42501';
  END IF;
  -- La definitiva dell'anno; finché non c'è, la provvisoria dà una stima.
  SELECT coalesce(i.pro_rata_definitivo_percentuale, i.pro_rata_percentuale) INTO v_percentuale
    FROM public.fiscalita_impostazioni_iva i
   WHERE i.company_id = p_company AND i.anno = p_anno;
  RETURN QUERY
  WITH beni AS (
    SELECT b.*, extract(year FROM b.data_entrata_funzione)::int AS anno_entrata,
           b.natura IN ('ammortizzabile','immateriale') AND b.data_entrata_funzione IS NOT NULL
             AND extract(year FROM b.data_entrata_funzione) <> extract(year FROM b.data_acquisto) AS anni_diversi,
           b.stato = 'ceduto' AND extract(year FROM b.data_uscita)::int = p_anno AS venduto
      FROM public.iva_beni_sorvegliati b
     WHERE b.company_id = p_company
       AND b.anno_inizio_sorveglianza IS NOT NULL
       AND p_anno BETWEEN b.anno_inizio_sorveglianza AND b.anno_fine_sorveglianza
       AND (b.stato = 'sorvegliato' OR extract(year FROM b.data_uscita)::int >= p_anno)
  ), confronto AS (
    SELECT b.*,
           -- La detrazione operata: quella dell'acquisto, o quella a cui l'ha portata la prima rettifica.
           CASE WHEN b.anni_diversi AND b.pro_rata_applicabile AND p_anno > b.anno_entrata
             THEN (SELECT i.pro_rata_definitivo_percentuale FROM public.fiscalita_impostazioni_iva i
                    WHERE i.company_id = p_company AND i.anno = b.anno_entrata)
             ELSE b.percentuale_detrazione_origine END AS operata,
           CASE WHEN b.venduto THEN CASE WHEN b.cessione_imponibile THEN 100 WHEN NOT b.cessione_imponibile THEN 0 END
             ELSE v_percentuale END AS dovuta_pct,
           b.anno_fine_sorveglianza - p_anno + 1 AS residui
      FROM beni b
  ), conti AS (
    SELECT c.*, c.operata - c.dovuta_pct AS punti,
           -c.imposta_acquisto * (c.operata - c.dovuta_pct) / 100 AS intera,
           -- Un bene con afferenza specifica non segue il pro-rata; la vendita invece lo riguarda.
           c.dovuta_pct IS NOT NULL AND c.operata IS NOT NULL AND (c.venduto OR c.pro_rata_applicabile) AS calcolabile,
           c.anni_diversi AND c.anno_entrata = p_anno AND NOT c.venduto AS prima_rettifica
      FROM confronto c
  )
  SELECT c.id, c.descrizione, c.natura, c.anno_inizio_sorveglianza, c.anno_fine_sorveglianza,
         c.anni_sorveglianza, c.residui, c.imposta_acquisto,
         coalesce(c.operata, c.percentuale_detrazione_origine), c.dovuta_pct,
         CASE WHEN c.calcolabile THEN c.punti END,
         CASE WHEN NOT c.calcolabile THEN NULL
           WHEN c.venduto THEN round(least(c.intera / c.anni_sorveglianza * c.residui,
             CASE WHEN c.cessione_imponibile AND c.intera > 0 THEN c.imposta_cessione END), 2)
           -- Art. 59 c. 3: acquisto ed entrata in funzione in anni diversi → la prima rettifica è «per tutta
           -- l'imposta relativa al bene», «anche se lo scostamento non è superiore a dieci punti».
           WHEN c.prima_rettifica THEN round(c.intera, 2)
           WHEN abs(c.punti) > 10 OR c.opzione_sotto_soglia THEN round(c.intera / c.anni_sorveglianza, 2)
           ELSE 0 END,
         c.calcolabile AND (c.venduto OR c.prima_rettifica OR abs(c.punti) > 10 OR c.opzione_sotto_soglia),
         CASE WHEN c.venduto THEN 'cessione' WHEN c.prima_rettifica AND c.calcolabile THEN 'prima_rettifica_entrata_funzione'
           ELSE 'variazione_pro_rata' END,
         CASE
           WHEN c.venduto AND c.cessione_imponibile IS NULL
             THEN 'Bene venduto: indica se la vendita è soggetta a IVA, la rettifica dipende da quello'
           WHEN NOT c.venduto AND v_percentuale IS NULL
             THEN 'Percentuale di detrazione dell''anno non impostata: la rettifica non si calcola'
           WHEN NOT c.venduto AND NOT c.pro_rata_applicabile
             THEN 'Bene con afferenza specifica: non si rettifica per variazione del pro-rata'
           WHEN c.operata IS NULL
             THEN 'Manca il pro-rata definitivo del ' || c.anno_entrata || ', l''anno di entrata in funzione: è con quello che si confronta'
           WHEN c.venduto
             THEN 'Vendita ' || CASE WHEN c.cessione_imponibile THEN 'soggetta a IVA' ELSE 'non soggetta a IVA' END
               || ': rettifica in unica soluzione per ' || c.residui || CASE WHEN c.residui = 1 THEN ' anno' ELSE ' anni' END
           WHEN c.prima_rettifica
             THEN 'Primo anno di entrata in funzione: rettifica su tutta l''imposta, soglia dei dieci punti esclusa'
           WHEN abs(c.punti) > 10 THEN 'Variazione superiore a dieci punti'
           WHEN c.opzione_sotto_soglia THEN 'Variazione entro i dieci punti, rettificata per opzione quinquennale'
           ELSE 'Variazione entro i dieci punti: nessuna rettifica dovuta'
         END
    FROM conti c
   ORDER BY c.data_acquisto, c.descrizione;
END $function$;

REVOKE ALL ON FUNCTION
  public.iva_bene_sorvegliato_esci(uuid, text, date, text, boolean, numeric),
  public.iva_bene_sorvegliato_riapri(uuid),
  public.iva_rettifica_detrazione_anno(uuid, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.iva_bene_sorvegliato_esci(uuid, text, date, text, boolean, numeric),
  public.iva_bene_sorvegliato_riapri(uuid),
  public.iva_rettifica_detrazione_anno(uuid, integer)
  TO authenticated, service_role;
