-- I preferiti del menu, uguali su tutti i dispositivi della stessa persona (25/12/2026).
--
-- NON applicata: aspetta il sì alla pubblicazione. Va applicata PRIMA del codice o insieme: finché la tabella non c'è
-- l'app tiene i preferiti sul dispositivo e non dà errori; quando arriva, li carica da sola al primo avvio.
-- Applicazione: apply_migration, riallineare la versione, poi spostare il file in supabase/migrations.
--
-- Solo indirizzi interni («/azienda/ordini», «/azienda/ordini/<id>»), mai nomi. «Aperti di recente» resta sul
-- dispositivo: cambia a ogni pagina, e sarebbe una scrittura per ogni clic.
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.menu_preferiti (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  voci text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (user_id, company_id),
  CONSTRAINT menu_preferiti_misura CHECK (cardinality(voci) <= 50 AND length(array_to_string(voci, '')) <= 10000)
);
CREATE INDEX IF NOT EXISTS menu_preferiti_company_idx ON public.menu_preferiti (company_id);

ALTER TABLE public.menu_preferiti ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.menu_preferiti FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.menu_preferiti TO authenticated;
GRANT ALL ON public.menu_preferiti TO service_role;

-- Ognuno i suoi, e basta: nemmeno l'amministratore vede quelli degli altri.
DROP POLICY IF EXISTS menu_preferiti_propri ON public.menu_preferiti;
CREATE POLICY menu_preferiti_propri ON public.menu_preferiti FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.user_can_access_company(company_id));

-- Come su tutte le altre tabelle: un utente bloccato non legge e non scrive.
DROP POLICY IF EXISTS blocco_utente_bloccato ON public.menu_preferiti;
CREATE POLICY blocco_utente_bloccato ON public.menu_preferiti AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.utente_bloccato())) WITH CHECK (NOT (SELECT public.utente_bloccato()));
