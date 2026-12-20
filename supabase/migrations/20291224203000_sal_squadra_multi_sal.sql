CREATE OR REPLACE FUNCTION private.sal_sub_da_fatturare(p_order uuid)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH contratti AS (
    SELECT c.id, c.company_id
    FROM public.contratti_subappalto c
    JOIN public.orders o ON o.id = c.order_id AND o.company_id = c.company_id
    WHERE c.order_id = p_order
  ), sal AS (
    SELECT s.id, s.contratto_id, greatest(0, s.importo_lordo) AS maturato,
           greatest(0, s.acconto_recuperato) AS recupero
    FROM contratti c
    JOIN public.sal_subappaltatori s ON s.contratto_id = c.id AND s.company_id = c.company_id
    WHERE s.stato IN ('verificato', 'pagato')
  ), documenti AS (
    -- La stessa riga di costo con riferimenti coincidenti vale una sola volta.
    -- Se rimanda a più destinazioni economiche, serve una ripartizione esplicita.
    SELECT DISTINCT cc.id, cc.company_id, cc.amount, cc.order_id, cc.allocations,
           cc.purchase_order_id, cc.order_external_team_id, c.id AS contratto_id,
           f.sal_subappaltatore_id AS sal_id, f.subappalto_acconto AS acconto
    FROM contratti c
    JOIN public.fatture_ricevute f ON f.contratto_subappalto_id = c.id AND f.company_id = c.company_id
    JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id
    WHERE coalesce(f.stato, '') NOT IN ('annullata', 'scartata', 'rifiutata')
      AND cc.annullato_il IS NULL
      AND (f.sal_subappaltatore_id IS NULL OR EXISTS (
        SELECT 1 FROM sal s WHERE s.id = f.sal_subappaltatore_id AND s.contratto_id = c.id
      ))
      AND NOT EXISTS (
        SELECT 1 FROM public.fatture_ricevute altra
        WHERE altra.company_id = f.company_id AND altra.company_cost_id = cc.id
          AND coalesce(altra.stato, '') NOT IN ('annullata', 'scartata', 'rifiutata')
          AND (altra.contratto_subappalto_id, altra.sal_subappaltatore_id, altra.subappalto_acconto)
            IS DISTINCT FROM (c.id, f.sal_subappaltatore_id, f.subappalto_acconto)
      )
  ), quote_squadra AS (
    -- Un incarico può avere più fatture e più SAL. Prima compensiamo le
    -- rettifiche sulla stessa destinazione, poi applichiamo un solo tetto.
    SELECT ot.id AS incarico, d.contratto_id, d.sal_id, d.acconto,
           greatest(0, sum(d.amount)) AS documentato,
           greatest(0, ot.total_cost / nullif(1 + coalesce(ot.vat_rate, 0) / 100, 0)) AS netto
    FROM documenti d
    JOIN public.order_external_teams ot ON ot.id = d.order_external_team_id AND ot.order_id = p_order
    WHERE d.purchase_order_id IS NULL
    GROUP BY ot.id, ot.total_cost, ot.vat_rate, d.contratto_id, d.sal_id, d.acconto
  ), plafond AS (
    SELECT q.*, sum(documentato) OVER (PARTITION BY incarico) AS totale
    FROM quote_squadra q
  ), contabilizzati AS (
    -- Quote della fattura già incluse nei costi diretti o negli ordini d'acquisto.
    SELECT d.contratto_id, d.sal_id, d.acconto,
           CASE WHEN d.purchase_order_id IS NOT NULL OR jsonb_array_length(r.riparto) = 0
                THEN d.amount ELSE d.amount * least(100, q.pct) / 100 END AS quota
    FROM documenti d
    CROSS JOIN LATERAL (
      SELECT CASE WHEN jsonb_typeof(d.allocations) = 'array' THEN d.allocations ELSE '[]'::jsonb END AS riparto
    ) r
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(CASE WHEN a->>'pct' ~ '^[0-9]+([.][0-9]+)?$' THEN (a->>'pct')::numeric END), 0) AS pct
      FROM jsonb_array_elements(r.riparto) a WHERE lower(a->>'order_id') = p_order::text
    ) q
    WHERE d.order_external_team_id IS NULL
      AND (
        (d.purchase_order_id IS NULL AND (q.pct > 0 OR (jsonb_array_length(r.riparto) = 0 AND d.order_id = p_order)))
        OR EXISTS (
          SELECT 1 FROM public.purchase_orders po WHERE po.id = d.purchase_order_id
            AND po.company_id = d.company_id AND po.order_id = p_order
            AND po.status IN ('inviato', 'confermato', 'parziale', 'ricevuto')
        )
      )

    UNION ALL

    -- Copertura parziale proporzionale senza arrotondare le singole quote.
    -- Nessun trasferimento di eccedenze da un SAL all'altro.
    SELECT contratto_id, sal_id, acconto,
           CASE WHEN totale <= netto THEN documentato ELSE documentato * netto / totale END
    FROM plafond
  ), coperture AS (
    SELECT contratto_id, sal_id, acconto, greatest(0, sum(quota)) AS coperto
    FROM contabilizzati
    GROUP BY contratto_id, sal_id, acconto
  ), residui AS (
    SELECT s.contratto_id, sum(greatest(0, s.maturato - coalesce(p.coperto, 0))) AS residuo,
           sum(s.recupero) AS recupero
    FROM sal s
    LEFT JOIN coperture p ON p.contratto_id = s.contratto_id AND p.sal_id = s.id AND NOT p.acconto
    GROUP BY s.contratto_id
  )
  SELECT coalesce(round(sum(greatest(0, r.residuo - coalesce(c.coperto, 0)
           - least(r.recupero, coalesce(a.coperto, 0)))), 2), 0)
  FROM residui r
  LEFT JOIN coperture c ON c.contratto_id = r.contratto_id AND c.sal_id IS NULL AND NOT c.acconto
  LEFT JOIN coperture a ON a.contratto_id = r.contratto_id AND a.sal_id IS NULL AND a.acconto;
$function$;
REVOKE ALL ON FUNCTION private.sal_sub_da_fatturare(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.sal_sub_da_fatturare(uuid) TO service_role;
