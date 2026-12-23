-- Clienti Servizi: scadenza del contratto e storico di solleciti e promesse.
--
-- `scadenza` è il giorno in cui il contratto finisce se non si rinnova; `data_fine`
-- resta il giorno in cui è stato chiuso davvero. Passata la scadenza il contratto
-- continua finché qualcuno non lo rinnova o lo chiude: qui c'è solo l'avviso.
--
-- `aedix_service_followups` ha una riga per ogni sollecito preparato e per ogni data
-- promessa. È del cliente (contact_id), non del contratto: chi compra tre servizi riceve
-- un sollecito solo. `incassi` sono i mesi non saldati (aedix_service_billings) a cui si
-- riferisce: saldati quelli non conta più, e non ricompare con un altro debito, nemmeno
-- dello stesso mese. `da` e `fino` servono solo a scriverlo nello storico.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.aedix_service_clients ADD COLUMN IF NOT EXISTS scadenza date;
COMMENT ON COLUMN public.aedix_service_clients.scadenza IS 'Ultimo giorno del contratto se non viene rinnovato; null = senza scadenza';

CREATE TABLE IF NOT EXISTS public.aedix_service_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid NOT NULL REFERENCES public.marketing_contacts(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('sollecito', 'promessa')),
  giorno date NOT NULL,
  incassi uuid[] NOT NULL CHECK (cardinality(incassi) > 0),
  da date NOT NULL,
  fino date NOT NULL,
  -- sollecito: quanto si chiedeva e come è partito
  importo numeric,
  canale text CHECK (canale IN ('whatsapp', 'email', 'copia')),
  -- promessa: null = la data è stata tolta
  promessa_data date,
  nota text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT aedix_service_followups_mesi_check CHECK (da <= fino)
);
CREATE INDEX IF NOT EXISTS idx_aedix_service_followups_contatto ON public.aedix_service_followups(contact_id, created_at);

ALTER TABLE public.aedix_service_followups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.aedix_service_followups FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.aedix_service_followups TO authenticated;
GRANT ALL ON public.aedix_service_followups TO service_role;
DROP POLICY IF EXISTS "aedix_service_followups super admin" ON public.aedix_service_followups;
CREATE POLICY "aedix_service_followups super admin" ON public.aedix_service_followups
  FOR ALL TO authenticated USING ((SELECT public.is_super_admin())) WITH CHECK ((SELECT public.is_super_admin()));
DROP POLICY IF EXISTS blocco_utente_bloccato ON public.aedix_service_followups;
CREATE POLICY blocco_utente_bloccato ON public.aedix_service_followups
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.utente_bloccato())) WITH CHECK (NOT (SELECT public.utente_bloccato()));
