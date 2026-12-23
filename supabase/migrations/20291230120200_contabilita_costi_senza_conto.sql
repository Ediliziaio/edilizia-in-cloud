-- Costi registrati su «Acquisto materiali» solo perché nessuno ha scelto il conto.
--
-- Una fattura senza conto, o con una categoria che il piano non riconosce («mezzi», «generali»,
-- «manodopera»…), finisce su 30.01 in silenzio. Questa funzione le elenca per fornitore, dal più pesante.
-- LEGGE SOLTANTO: non sposta nessun costo. Il conto lo conferma una persona, dal riquadro in Contabilità.
CREATE OR REPLACE FUNCTION public.contabilita_costi_senza_conto(p_company uuid, p_anno integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF public.contabilita_puo_leggere(p_company) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH fatture AS (
      SELECT f.id, f.fornitore_id, f.data_fattura, f.cedente_ragione_sociale AS nome,
             coalesce(f.fornitore_id::text, nullif(btrim(f.cedente_piva), ''), lower(btrim(f.cedente_ragione_sociale)), f.id::text) AS chiave,
             nullif(btrim(coalesce(cc.category, f.categoria_ai)), '') AS categoria,
             (SELECT coalesce(sum(r.dare - r.avere), 0) FROM public.contabilita_righe r
                JOIN public.contabilita_conti c ON c.id = r.conto_id
               WHERE r.scrittura_id = s.id AND coalesce(c.codice_standard, c.codice) = '30.01') AS importo
        FROM public.contabilita_scritture s
        JOIN public.fatture_ricevute f ON f.id = s.origine_id AND f.company_id = s.company_id
        LEFT JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id
       WHERE s.company_id = p_company AND s.esercizio = p_anno AND s.origine = 'fattura_ricevuta' AND s.storno_di IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         AND f.conto_generale_id IS NULL AND coalesce(f.conti_righe, '{}'::jsonb) = '{}'::jsonb
    ), da_vedere AS (
      SELECT * FROM fatture
       WHERE importo <> 0 AND (categoria IS NULL OR lower(categoria) !~ '(material|merc[ei]|materie)')
    ), gruppi AS (
      SELECT chiave, (array_agg(nome ORDER BY data_fattura DESC, id))[1] AS nome,
             -- La fattura da cui si apre la conferma: l'ultima, meglio se col fornitore già collegato.
             (array_agg(id ORDER BY (fornitore_id IS NULL), data_fattura DESC, id))[1] AS fattura_id,
             bool_or(fornitore_id IS NOT NULL) AS collegato, count(*) AS fatture, round(sum(importo), 2) AS importo,
             coalesce(jsonb_agg(DISTINCT categoria) FILTER (WHERE categoria IS NOT NULL), '[]'::jsonb) AS categorie
        FROM da_vedere GROUP BY chiave
    )
    SELECT jsonb_build_object(
      'fatture', coalesce(sum(g.fatture), 0), 'importo', coalesce(sum(g.importo), 0),
      'fornitori', coalesce(jsonb_agg(to_jsonb(g) - 'chiave' ORDER BY abs(g.importo) DESC, g.nome), '[]'::jsonb))
      FROM gruppi g);
END
$function$;
REVOKE ALL ON FUNCTION public.contabilita_costi_senza_conto(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contabilita_costi_senza_conto(uuid, integer) TO authenticated, service_role;
