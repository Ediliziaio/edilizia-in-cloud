-- Stesso vincolo applicato alle altre tabelle operative in 20280918130000.
-- Le policy permissive di appartenenza non devono autorizzare scritture in sola lettura.
SET LOCAL lock_timeout = '3s';

DROP POLICY IF EXISTS sola_lettura_non_crea ON public.foto_cantiere;
CREATE POLICY sola_lettura_non_crea ON public.foto_cantiere
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.utente_sola_lettura(company_id));

DROP POLICY IF EXISTS sola_lettura_non_modifica ON public.foto_cantiere;
CREATE POLICY sola_lettura_non_modifica ON public.foto_cantiere
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT public.utente_sola_lettura(company_id))
  WITH CHECK (NOT public.utente_sola_lettura(company_id));

DROP POLICY IF EXISTS sola_lettura_non_elimina ON public.foto_cantiere;
CREATE POLICY sola_lettura_non_elimina ON public.foto_cantiere
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT public.utente_sola_lettura(company_id));
