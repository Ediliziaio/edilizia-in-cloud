-- Riga d'ordine già ricevuta in parte, con sconto fisso o sconto finale (30/12/2026): la quantità si
-- può rettificare con un comando apposta. Lo sconto fisso di riga va in proporzione alla quantità, lo
-- sconto finale si ridistribuisce sulle righe. Resta in cronologia (procurement_document_events).
-- Tutte le altre modifiche di prezzo e sconto sulle righe ricevute restano vietate.
SET LOCAL lock_timeout = '3s';

DO $mig$
DECLARE
  def text;
  p record;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    ('private.oda_sconto_serializza()'::regprocedure,
     $v$if tg_op='UPDATE' and old.quantity_received>0 and$v$,
     $n$if tg_op='UPDATE' and coalesce(current_setting('app.oda_rettifica',true),'') <> id_ordine::text /* RETTIFICA_V1 */ and old.quantity_received>0 and$n$),
    ('private.oda_ripartisci_sconto(uuid)'::regprocedure,
     $v$if exists(select 1 from public.purchase_order_items i join private.oda_quote_sconto$v$,
     $n$if coalesce(current_setting('app.oda_rettifica',true),'') <> o.id::text /* RETTIFICA_V1 */ and exists(select 1 from public.purchase_order_items i join private.oda_quote_sconto$n$)
  ) AS t(funzione, vecchio, nuovo) LOOP
    def := pg_get_functiondef(p.funzione);
    CONTINUE WHEN position('RETTIFICA_V1' in def) > 0;
    IF position(p.vecchio in def) = 0 THEN
      RAISE EXCEPTION 'Testo da sostituire non trovato in %', p.funzione;
    END IF;
    EXECUTE replace(def, p.vecchio, p.nuovo);
  END LOOP;
END $mig$;

CREATE OR REPLACE FUNCTION public.oda_rettifica_quantita(p_riga uuid, p_quantita numeric, p_updated_at timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $f$
DECLARE o public.purchase_orders; r public.purchase_order_items; id_ordine uuid; fisso numeric;
BEGIN
  IF auth.uid() IS NULL OR p_quantita IS NULL OR p_quantita <= 0 OR p_quantita > 1000000000 THEN
    RAISE EXCEPTION 'Indica una quantità maggiore di zero.' USING ERRCODE = '22023';
  END IF;
  SELECT purchase_order_id INTO id_ordine FROM public.purchase_order_items WHERE id = p_riga;
  SELECT * INTO o FROM public.purchase_orders WHERE id = id_ordine FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ordine non disponibile' USING ERRCODE = '42501'; END IF;
  IF o.updated_at IS DISTINCT FROM p_updated_at THEN
    RAISE EXCEPTION 'Ordine aggiornato: riaprilo prima di rettificare la quantità' USING ERRCODE = 'PT409';
  END IF;
  IF o.status NOT IN ('inviato', 'confermato', 'parziale') THEN
    RAISE EXCEPTION 'Ordine non modificabile in questo stato' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.purchase_order_items WHERE id = p_riga AND purchase_order_id = o.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Riga non disponibile' USING ERRCODE = '42501'; END IF;
  IF p_quantita < coalesce(r.quantity_received, 0) THEN
    RAISE EXCEPTION 'La quantità non può essere inferiore a quella già ricevuta.' USING ERRCODE = '22023';
  END IF;
  fisso := CASE WHEN r.discount_fixed > 0 THEN round(r.discount_fixed * p_quantita / r.quantity, 2) ELSE 0 END;

  PERFORM set_config('app.oda_rettifica', o.id::text, true);
  UPDATE public.purchase_order_items SET quantity = p_quantita, discount_fixed = fisso
   WHERE id = r.id AND company_id = o.company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Non hai il permesso di modificare questo ordine' USING ERRCODE = '42501'; END IF;
  PERFORM set_config('app.oda_rettifica', '', true);

  IF o.status = 'parziale' AND NOT EXISTS (
       SELECT 1 FROM public.purchase_order_items i
        WHERE i.purchase_order_id = o.id AND coalesce(i.quantity_received, 0) < i.quantity) THEN
    UPDATE public.purchase_orders SET status = 'ricevuto' WHERE id = o.id AND company_id = o.company_id;
  END IF;
  RETURN jsonb_build_object('quantita', p_quantita, 'sconto_fisso', fisso);
END $f$;

REVOKE ALL ON FUNCTION public.oda_rettifica_quantita(uuid, numeric, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.oda_rettifica_quantita(uuid, numeric, timestamptz) TO authenticated, service_role;
