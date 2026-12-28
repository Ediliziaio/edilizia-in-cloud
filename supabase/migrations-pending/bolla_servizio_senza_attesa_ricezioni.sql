-- Difetto 102 (28/12): un servizio o un noleggio senza riga d'ordine non è quella merce, quindi non
-- aspetta che le ricezioni senza bolla dello stesso fornitore siano collegate. NON APPLICATA: serve il sì
-- del titolare. Si applica con apply_migration e poi si sposta in supabase/migrations.
DO $patch$
DECLARE def text;
  a text := 'IF EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po_guardia';
BEGIN
  SELECT pg_get_functiondef('private.commercial_raw_rpc_1162442'::regproc) INTO def;
  IF position('RICEZIONE_AUTONOMA_SERVIZIO_V1' IN def) = 0 THEN
    IF position(a IN def) = 0 THEN RAISE EXCEPTION 'Funzione di conferma diversa da quella attesa'; END IF;
    def := replace(def, a,
      'IF NOT (coalesce(x->>''tipo'','''') = ''servizio'' AND r.purchase_order_item_id IS NULL) /* RICEZIONE_AUTONOMA_SERVIZIO_V1 */ AND EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po_guardia');
    EXECUTE def;
  END IF;
END
$patch$;
