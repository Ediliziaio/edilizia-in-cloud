-- Storico dei pagamenti dei contratti di servizio.
--
-- aedix_service_billings ha una riga per mese e una sola data di incasso: un mese
-- pagato in due volte finiva tutto nella data dell'ultimo pagamento, e «Incassato
-- nel mese» contava 500 € invece dei 100 entrati davvero.
--
-- Qui c'è una riga per ogni pagamento. La scrive un trigger quando cambia
-- l'incassato, così vale per chiunque lo modifichi:
--   * l'incassato sale   -> un pagamento della differenza, alla data di incasso;
--   * l'incassato scende -> si tolgono i pagamenti dall'ultimo (è un «annulla»);
--   * cambia solo la data -> si corregge la data dell'ultimo pagamento.
-- La somma dei pagamenti di un mese è sempre uguale al suo incassato.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.aedix_service_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_id uuid NOT NULL REFERENCES public.aedix_service_billings(id) ON DELETE CASCADE,
  -- Ripetuto dal mese: porta la tabella nel backup dell'azienda, come le sorelle.
  service_client_id uuid NOT NULL REFERENCES public.aedix_service_clients(id) ON DELETE CASCADE,
  importo numeric NOT NULL CHECK (importo > 0),
  data date NOT NULL,
  -- clock_timestamp: due pagamenti nella stessa transazione restano in ordine.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_aedix_service_payments_billing ON public.aedix_service_payments(billing_id, created_at);
CREATE INDEX IF NOT EXISTS idx_aedix_service_payments_client ON public.aedix_service_payments(service_client_id);
CREATE INDEX IF NOT EXISTS idx_aedix_service_payments_data ON public.aedix_service_payments(data);

ALTER TABLE public.aedix_service_payments ENABLE ROW LEVEL SECURITY;
-- Dal browser si legge soltanto: lo storico lo scrive il trigger.
REVOKE ALL ON public.aedix_service_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.aedix_service_payments TO authenticated;
GRANT ALL ON public.aedix_service_payments TO service_role;
DROP POLICY IF EXISTS "aedix_service_payments super admin legge" ON public.aedix_service_payments;
CREATE POLICY "aedix_service_payments super admin legge" ON public.aedix_service_payments
  FOR SELECT TO authenticated USING ((SELECT public.is_super_admin()));

CREATE OR REPLACE FUNCTION public.trg_aedix_service_billings_storico_pagamenti()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE
  v_giorno date := COALESCE(NEW.data_incasso, NEW.periodo);
  v_prima numeric := 0;
  v_diff numeric;
  v_ultimo record;
  v_tolto boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Quello che lo storico ha già, non OLD: resta giusto anche se partiva disallineato.
    SELECT COALESCE(sum(p.importo), 0) INTO v_prima FROM public.aedix_service_payments p WHERE p.billing_id = NEW.id;
    IF NEW.service_client_id IS DISTINCT FROM OLD.service_client_id THEN
      UPDATE public.aedix_service_payments SET service_client_id = NEW.service_client_id WHERE billing_id = NEW.id;
    END IF;
  END IF;
  v_diff := GREATEST(COALESCE(NEW.importo_incassato, 0), 0) - v_prima;

  IF v_diff > 0 THEN
    INSERT INTO public.aedix_service_payments (billing_id, service_client_id, importo, data)
    VALUES (NEW.id, NEW.service_client_id, v_diff, v_giorno);
    RETURN NULL;
  END IF;

  WHILE v_diff < 0 LOOP
    SELECT p.id, p.importo INTO v_ultimo FROM public.aedix_service_payments p
     WHERE p.billing_id = NEW.id ORDER BY p.created_at DESC, p.id DESC LIMIT 1;
    EXIT WHEN NOT FOUND;
    IF v_ultimo.importo <= -v_diff THEN
      DELETE FROM public.aedix_service_payments WHERE id = v_ultimo.id;
      v_tolto := true;
      v_diff := v_diff + v_ultimo.importo;
    ELSE
      UPDATE public.aedix_service_payments SET importo = importo + v_diff WHERE id = v_ultimo.id;
      v_diff := 0;
    END IF;
  END LOOP;

  -- Se un pagamento è stato tolto, la data scritta era la sua: non va data a quello prima.
  IF TG_OP = 'UPDATE' AND NOT v_tolto AND v_giorno IS DISTINCT FROM COALESCE(OLD.data_incasso, OLD.periodo) THEN
    UPDATE public.aedix_service_payments SET data = v_giorno
     WHERE id = (SELECT p.id FROM public.aedix_service_payments p
                  WHERE p.billing_id = NEW.id ORDER BY p.created_at DESC, p.id DESC LIMIT 1);
  ELSIF v_tolto THEN
    -- Tolto un pagamento, la data del mese torna a quella dell'ultimo rimasto (nessuno: vuota).
    -- Altrimenti un «annulla» successivo la riporterebbe su un pagamento che non è il suo.
    -- Il trigger rientra con differenza zero e la stessa data: non cambia altro.
    UPDATE public.aedix_service_billings b SET data_incasso = u.data
      FROM (SELECT (SELECT p.data FROM public.aedix_service_payments p
                     WHERE p.billing_id = NEW.id ORDER BY p.created_at DESC, p.id DESC LIMIT 1) AS data) u
     WHERE b.id = NEW.id AND b.data_incasso IS DISTINCT FROM u.data;
  END IF;
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.trg_aedix_service_billings_storico_pagamenti() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS aedix_service_billings_storico_pagamenti ON public.aedix_service_billings;
CREATE TRIGGER aedix_service_billings_storico_pagamenti
  AFTER INSERT OR UPDATE OF importo_incassato, data_incasso, periodo, service_client_id ON public.aedix_service_billings
  FOR EACH ROW EXECUTE FUNCTION public.trg_aedix_service_billings_storico_pagamenti();

-- Gli incassi già registrati: un pagamento solo, con la data che hanno. Se un mese
-- vecchio era stato pagato in due volte, la prima data non esiste più da nessuna parte.
INSERT INTO public.aedix_service_payments (billing_id, service_client_id, importo, data, created_at)
SELECT b.id, b.service_client_id, b.importo_incassato, COALESCE(b.data_incasso, b.periodo), b.created_at
  FROM public.aedix_service_billings b
 WHERE b.importo_incassato > 0
   AND NOT EXISTS (SELECT 1 FROM public.aedix_service_payments p WHERE p.billing_id = b.id);
