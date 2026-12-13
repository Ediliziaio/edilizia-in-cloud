-- Un intervento può riferirsi soltanto a una manutenzione della stessa azienda.
-- Conserva il comportamento storico: eliminando l'impianto, il ticket rimane.
-- Sostituisce la FK esistente mantenendone il nome: una seconda relazione
-- verso impianti_cliente renderebbe ambigue le letture annidate di PostgREST.
CREATE UNIQUE INDEX IF NOT EXISTS impianti_cliente_id_company_uidx
  ON public.impianti_cliente(id, company_id);

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.tickets'::regclass
      AND conname = 'tickets_impianto_id_fkey'
      AND confrelid = 'public.impianti_cliente'::regclass
      AND array_length(conkey, 1) = 2
  ) THEN
    ALTER TABLE public.tickets DROP CONSTRAINT IF EXISTS tickets_impianto_id_fkey;
    ALTER TABLE public.tickets ADD CONSTRAINT tickets_impianto_id_fkey
      FOREIGN KEY (impianto_id, company_id)
      REFERENCES public.impianti_cliente(id, company_id)
      ON DELETE SET NULL (impianto_id) NOT VALID;
  END IF;
END $$;

ALTER TABLE public.tickets VALIDATE CONSTRAINT tickets_impianto_id_fkey;
NOTIFY pgrst, 'reload schema';
