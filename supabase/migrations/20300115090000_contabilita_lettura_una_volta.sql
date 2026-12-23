-- La contabilità generale di un'azienda con migliaia di scritture non si apriva (22/12/2026).
--
-- Le regole di lettura chiamavano contabilita_puo_leggere(company_id) riga per riga: la
-- sottoselect non aiutava, perché conteneva la colonna della riga. Con 13.000 righe la sola
-- regola costava più dei secondi concessi a chi è collegato, e la pagina finiva in errore.
--
-- Qui le aziende leggibili si calcolano UNA volta per richiesta e la regola diventa un confronto
-- con quell'elenco. Chi vede cosa non cambia: decide sempre contabilita_puo_leggere, provata
-- solo sulle aziende con cui la persona ha un legame.
--
-- ALTER POLICY tiene ferme le tabelle fino al COMMIT: migrazione breve, attesa breve, da
-- applicare fuori dalle ore di lavoro.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.contabilita_aziende_leggibili()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $f$
  SELECT coalesce(array(
    SELECT c.id FROM (
      -- Un super admin può leggerle tutte; gli altri solo quelle a cui sono legati.
      SELECT co.id FROM public.companies co WHERE public.has_role(auth.uid(), 'super_admin'::public.app_role)
      UNION
      SELECT public.get_user_company_id(auth.uid())
      UNION
      SELECT m.company_id FROM public.multi_company_access m WHERE m.user_id = auth.uid()
      UNION
      SELECT a.company_id
        FROM public.accountant_company_access a
        JOIN public.accountant_firm_members fm ON fm.firm_id = a.firm_id
       WHERE fm.user_id = auth.uid()
    ) c
    WHERE c.id IS NOT NULL AND public.contabilita_puo_leggere(c.id)
  ), '{}'::uuid[])
$f$;
REVOKE ALL ON FUNCTION public.contabilita_aziende_leggibili() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contabilita_aziende_leggibili() TO authenticated, service_role;
COMMENT ON FUNCTION public.contabilita_aziende_leggibili() IS
  'Le aziende di cui chi chiama può leggere la contabilità generale. La usano le regole di lettura, una volta per richiesta.';

DO $m$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('contabilita_scritture', 'contabilita_scritture_leggi'),
    ('contabilita_righe', 'contabilita_righe_leggi'),
    ('contabilita_conti', 'contabilita_conti_leggi'),
    ('contabilita_escluse', 'contabilita_escluse_leggi'),
    ('contabilita_esercizi', 'contabilita_esercizi_leggi'),
    ('contabilita_revisioni', 'contabilita_revisioni_leggi'),
    ('contabilita_imposte_esercizio', 'contabilita_imposte_esercizio_lettura'),
    ('contabilita_cespiti_quote', 'contabilita_cespiti_quote_lettura'),
    ('contabilita_ratei_risconti', 'contabilita_ratei_risconti_lettura'),
    ('cg_rimanenze_magazzino', 'cg_rimanenze_magazzino_lettura'),
    ('iva_beni_sorvegliati', 'iva_beni_sorvegliati_leggi'),
    ('iva_codici', 'iva_codici_leggi'),
    ('iva_protocolli', 'iva_protocolli_leggi'),
    ('iva_sezionali', 'iva_sezionali_leggi')
  ) v(tabella, regola)
  LOOP
    -- Solo la regola che dipende ancora da contabilita_puo_leggere: già cambiata o diversa, non si tocca.
    IF EXISTS (SELECT 1 FROM pg_policies p
                WHERE p.schemaname = 'public' AND p.tablename = r.tabella AND p.policyname = r.regola
                  AND p.cmd = 'SELECT' AND p.qual LIKE '%contabilita_puo_leggere(%') THEN
      EXECUTE format('ALTER POLICY %I ON public.%I USING (company_id = ANY ((SELECT public.contabilita_aziende_leggibili())::uuid[]))',
                     r.regola, r.tabella);
    END IF;
  END LOOP;
END $m$;
