-- Difetto 102 (28/12): un servizio o un noleggio senza riga d'ordine non è quella merce, quindi non
-- aspetta che le ricezioni senza bolla dello stesso fornitore siano collegate. Applicata il 28/12.
-- La funzione si cerca per contenuto: il numero nel nome cambia da un database all'altro.
SET LOCAL lock_timeout = '3s';
DO $patch$
DECLARE f record; def text; trovate int := 0;
  a text := 'IF EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po_guardia';
BEGIN
  FOR f IN SELECT p.oid FROM pg_proc p
            WHERE p.pronamespace = 'private'::regnamespace AND p.proname ~ '^commercial_raw_rpc_[0-9]+$'
              AND (position(a IN p.prosrc) > 0 OR position('RICEZIONE_AUTONOMA_SERVIZIO_V1' IN p.prosrc) > 0)
  LOOP
    trovate := trovate + 1;
    def := pg_get_functiondef(f.oid);
    IF position('RICEZIONE_AUTONOMA_SERVIZIO_V1' IN def) = 0 THEN
      def := replace(def, a,
        'IF NOT (coalesce(x->>''tipo'','''') = ''servizio'' AND r.purchase_order_item_id IS NULL) /* RICEZIONE_AUTONOMA_SERVIZIO_V1 */ AND EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po_guardia');
      EXECUTE def;
    END IF;
  END LOOP;
  IF trovate = 0 THEN RAISE EXCEPTION 'Funzione di conferma diversa da quella attesa'; END IF;
END
$patch$;
