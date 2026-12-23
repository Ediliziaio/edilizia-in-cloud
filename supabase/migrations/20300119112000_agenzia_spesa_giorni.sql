-- Revisione del 18/12/2026, D18: la spesa del mese giorno per giorno,
-- per il grafico «spesa cumulata contro budget» del report al cliente.
--
-- Va applicata DOPO 20300119110000_agenzia_identita_e_deleghe (usa private.agenzia_aziende()
-- nella versione con le deleghe; funziona anche con quella di prima).
--
-- Stesse fonti e stesse regole della Panoramica (agenzia_riepilogo_clienti), così il totale del
-- grafico è il numero «Spesa» della stessa pagina:
--   Meta    → mkt_spesa_giornaliera, canale 'meta' (una riga per giorno: la spesa di Meta sta sia
--             per inserzione sia per campagna in mkt_spesa_inserzione, qui è già contata una volta);
--   Google  → google_ads_insights_cache a livello campagna (ad_group_id e ad_id nulli);
--   a mano  → campaign_costs (i costi che l'admin inserisce con «Costi del mese»), nel loro giorno.
-- Chi non ha dato i permessi marketing (livello ≠ 'completo') non riceve righe.
-- Sola lettura: nessun lock, una sola azienda, al più 400 giorni (agenzia_periodo_valido).
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.agenzia_spesa_giorni(p_azienda uuid, p_dal date, p_al date)
RETURNS TABLE (giorno date, meta numeric, google numeric, altro numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
#variable_conflict use_column
BEGIN
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  IF NOT EXISTS (SELECT 1 FROM private.agenzia_aziende() x WHERE x.cid = p_azienda AND x.livello = 'completo') THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH g AS (SELECT d::date AS giorno FROM generate_series(p_dal::timestamp, p_al::timestamp, interval '1 day') d),
  met AS (
    SELECT s.giorno, sum(s.spesa)::numeric AS v FROM public.mkt_spesa_giornaliera s
     WHERE s.company_id = p_azienda AND s.canale = 'meta' AND s.giorno >= p_dal AND s.giorno <= p_al GROUP BY s.giorno
  ),
  goo AS (
    SELECT i.date_start AS giorno, (sum(coalesce(i.cost_micros, 0)) / 1e6)::numeric AS v FROM public.google_ads_insights_cache i
     WHERE i.company_id = p_azienda AND i.date_start >= p_dal AND i.date_start <= p_al
       AND i.ad_group_id IS NULL AND i.ad_id IS NULL GROUP BY i.date_start
  ),
  man AS (
    SELECT k.date AS giorno, sum(coalesce(k.spend_amount, 0))::numeric AS v FROM public.campaign_costs k
     WHERE k.company_id = p_azienda AND k.date >= p_dal AND k.date <= p_al GROUP BY k.date
  )
  SELECT g.giorno, coalesce(met.v, 0), coalesce(goo.v, 0), coalesce(man.v, 0)
    FROM g LEFT JOIN met ON met.giorno = g.giorno LEFT JOIN goo ON goo.giorno = g.giorno LEFT JOIN man ON man.giorno = g.giorno
   ORDER BY g.giorno;
END;
$function$;

REVOKE ALL ON FUNCTION public.agenzia_spesa_giorni(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agenzia_spesa_giorni(uuid, date, date) TO authenticated;
