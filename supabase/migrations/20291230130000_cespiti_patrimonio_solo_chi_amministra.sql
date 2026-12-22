-- Cespiti e patrimonio netto: li modifica solo chi può scrivere la contabilità.
-- Prima bastava un permesso di sola visione della finanza. La lettura non cambia. Si può rilanciare.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DROP POLICY IF EXISTS cespiti_inserimento_contabilita ON public.cespiti;
CREATE POLICY cespiti_inserimento_contabilita ON public.cespiti AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.contabilita_puo_scrivere(company_id)));
DROP POLICY IF EXISTS cespiti_modifica_contabilita ON public.cespiti;
CREATE POLICY cespiti_modifica_contabilita ON public.cespiti AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((SELECT public.contabilita_puo_scrivere(company_id))) WITH CHECK ((SELECT public.contabilita_puo_scrivere(company_id)));

DROP POLICY IF EXISTS patrimonio_inserimento_contabilita ON public.patrimonio_netto;
CREATE POLICY patrimonio_inserimento_contabilita ON public.patrimonio_netto AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.contabilita_puo_scrivere(company_id)));
DROP POLICY IF EXISTS patrimonio_modifica_contabilita ON public.patrimonio_netto;
CREATE POLICY patrimonio_modifica_contabilita ON public.patrimonio_netto AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((SELECT public.contabilita_puo_scrivere(company_id))) WITH CHECK ((SELECT public.contabilita_puo_scrivere(company_id)));
