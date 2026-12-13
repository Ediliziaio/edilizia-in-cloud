CREATE OR REPLACE FUNCTION public.fn_update_invoice_on_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_invoice_id uuid;
  v_total_paid numeric;
  v_invoice_total numeric;
  v_last_payment_date date;
  v_esterna boolean;
  v_provider text;
  v_differenza numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_invoice_id := OLD.invoice_id;
  ELSE
    v_invoice_id := NEW.invoice_id;
  END IF;

  SELECT total, external_provider IS NOT NULL, external_provider
    INTO v_invoice_total, v_esterna, v_provider
    FROM public.invoices
   WHERE id = v_invoice_id;

  -- Fattura importata: il pagato e lo stato arrivano dal gestionale esterno.
  -- L'incasso registrato in app viene spinto là da billing-payment-push e
  -- torna indietro col prossimo allineamento: qui non si tocca niente,
  -- altrimenti si sovrascrive il dato buono con una somma parziale.
  -- Da XML il gestionale non torna mai: si applica la sola differenza.
  IF v_esterna THEN
    IF v_provider = 'xml_import' THEN
      v_differenza := CASE TG_OP
        WHEN 'INSERT' THEN NEW.amount
        WHEN 'DELETE' THEN -OLD.amount
        ELSE NEW.amount - OLD.amount
      END;
      SELECT MAX(payment_date) INTO v_last_payment_date FROM public.invoice_payments WHERE invoice_id = v_invoice_id;
      UPDATE public.invoices SET
        paid_amount = GREATEST(0, COALESCE(paid_amount, 0) + v_differenza),
        payment_date = COALESCE(v_last_payment_date, payment_date),
        status = CASE
          WHEN status IN ('cancelled', 'credited', 'draft') THEN status
          WHEN COALESCE(paid_amount, 0) + v_differenza >= v_invoice_total - 0.01 THEN 'paid'
          WHEN status = 'paid' AND v_differenza < 0 THEN 'issued'
          ELSE status
        END,
        updated_at = now()
      WHERE id = v_invoice_id;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(amount), 0), MAX(payment_date)
    INTO v_total_paid, v_last_payment_date
    FROM public.invoice_payments
   WHERE invoice_id = v_invoice_id;

  UPDATE public.invoices
     SET paid_amount = v_total_paid,
         payment_date = v_last_payment_date,
         updated_at = now()
   WHERE id = v_invoice_id;

  IF v_total_paid >= v_invoice_total THEN
    UPDATE public.invoices SET status = 'paid'
     WHERE id = v_invoice_id AND status <> 'cancelled';
  ELSIF v_total_paid = 0 THEN
    UPDATE public.invoices SET status = 'issued'
     WHERE id = v_invoice_id AND status = 'paid';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER invoice_paid AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION public.fn_update_invoice_on_payment();
