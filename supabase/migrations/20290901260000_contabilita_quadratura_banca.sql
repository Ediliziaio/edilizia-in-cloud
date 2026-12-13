-- Quadratura banca: il conto Banca c/c della contabilità (06.01) si forma dai pagamenti e dagli incassi registrati,
-- non dall'estratto. Senza un confronto, nessuno si accorge che i due numeri si allontanano (CREA, 09/12/2026:
-- 856.274 € in contabilità contro 66.924 € in banca, con l'estratto fermo al 30/06). La funzione li mette a
-- confronto, conto per conto, e dice da quanti giorni l'estratto non si aggiorna.
CREATE OR REPLACE FUNCTION public.contabilita_quadratura_banca(p_company uuid, p_al date DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_al date := coalesce(p_al, (now() AT TIME ZONE 'Europe/Rome')::date);
  v_contabile numeric; v_banca numeric; v_conti jsonb;
BEGIN
  IF NOT (public.contabilita_puo_leggere(p_company) IS TRUE OR coalesce(auth.role(), '') = 'service_role') THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(sum(r.dare - r.avere), 0) INTO v_contabile
    FROM public.contabilita_righe r
    JOIN public.contabilita_conti c ON c.id = r.conto_id
    JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
   WHERE s.company_id = p_company AND coalesce(c.codice_standard, c.codice) = '06.01'
     AND s.data_registrazione <= v_al;

  SELECT coalesce(jsonb_agg(x ORDER BY x->>'nome'), '[]'::jsonb), coalesce(sum((x->>'saldo')::numeric), 0)
    INTO v_conti, v_banca
    FROM (
      SELECT jsonb_build_object(
        'id', a.id,
        'nome', coalesce(a.display_name, a.account_name, a.iban, 'Conto'),
        'iban', a.iban,
        'manuale', a.is_manual,
        'saldo', round(CASE WHEN a.is_manual THEN a.opening_balance + coalesce(t.somma, 0)
                            ELSE coalesce(a.current_balance, a.opening_balance + coalesce(t.somma, 0)) END, 2),
        'ultimo_movimento', t.ultimo,
        'giorni_fermo', CASE WHEN t.ultimo IS NULL THEN NULL ELSE v_al - t.ultimo END,
        'movimenti', coalesce(t.n, 0),
        'da_riconciliare', coalesce(t.da_ric, 0),
        'importo_da_riconciliare', round(coalesce(t.somma_da_ric, 0), 2)
      ) AS x
        FROM public.bank_accounts a
        LEFT JOIN LATERAL (
          SELECT count(*) AS n, sum(b.amount) AS somma, max(b.booking_date) AS ultimo,
                 count(*) FILTER (WHERE b.reconciliation_status IS DISTINCT FROM 'reconciled' AND b.chiuso_senza_documento IS NULL) AS da_ric,
                 sum(b.amount) FILTER (WHERE b.reconciliation_status IS DISTINCT FROM 'reconciled' AND b.chiuso_senza_documento IS NULL) AS somma_da_ric
            FROM public.bank_transactions b WHERE b.account_id = a.id AND b.booking_date <= v_al
        ) t ON true
       WHERE a.company_id = p_company AND coalesce(a.is_active, true)
    ) q;

  RETURN jsonb_build_object(
    'al', v_al, 'contabile', round(v_contabile, 2), 'banca', round(v_banca, 2),
    'differenza', round(v_contabile - v_banca, 2), 'conti', v_conti);
END
$function$;

REVOKE ALL ON FUNCTION public.contabilita_quadratura_banca(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contabilita_quadratura_banca(uuid, date) TO authenticated, service_role;
