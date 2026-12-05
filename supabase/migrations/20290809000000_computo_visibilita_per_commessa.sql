-- Stesso perimetro di orders_visibili, limitato alla PK della commessa del computo.
-- ALTER conserva ruolo authenticated, natura RESTRICTIVE e tutte le altre policy.
ALTER POLICY computo_uploads_commessa_visibile ON public.computo_uploads
  USING (order_id IS NULL OR EXISTS (
    SELECT 1 FROM public.orders_visibili o WHERE o.id = computo_uploads.order_id
  ))
  WITH CHECK (order_id IS NULL OR EXISTS (
    SELECT 1 FROM public.orders_visibili o WHERE o.id = computo_uploads.order_id
  ));
