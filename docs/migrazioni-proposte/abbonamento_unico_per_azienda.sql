-- PROPOSTA, NON APPLICATA (25/12/2026). Sta fuori da supabase/migrations/ apposta: lì andrebbe in produzione al primo push.
--
-- Un solo abbonamento per azienda, garantito dal database. Il webhook di Stripe funziona anche senza (cerca la riga e
-- la aggiorna, `_shared/registraAbbonamento.ts`); l'indice chiude il caso di due eventi che la creano nello stesso istante.
-- Al 25/12/2026 nessuna azienda ha più di una riga: se nel frattempo ne è nata una, ci si ferma e non si cancella niente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $$
DECLARE doppie int;
BEGIN
  SELECT count(*) INTO doppie
    FROM (SELECT company_id FROM public.company_subscriptions GROUP BY company_id HAVING count(*) > 1) d;
  IF doppie > 0 THEN
    RAISE EXCEPTION '% aziende hanno più righe in company_subscriptions: vanno guardate a mano prima di creare l''indice', doppie;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS company_subscriptions_company_id_unico
  ON public.company_subscriptions (company_id);
