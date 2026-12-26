-- Le sezioni che un'azienda ha scelto di non vedere (26/12/2026). Una riga = una sezione spenta: nessuna riga, tutto acceso.
--
-- Non è un permesso e non sostituisce il piano: spegnere nasconde menu, schede e pagine, i dati restano dove sono.
-- L'elenco delle sezioni sta nell'app (src/lib/sezioni/catalogo.ts). Finché la tabella non c'è l'app mostra tutto.
-- Da applicare PRIMA di pubblicare il codice: poi spostare il file in supabase/migrations/ con la sua versione.
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.azienda_sezioni_spente (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sezione text NOT NULL,
  spenta_da_nome text,
  spenta_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, sezione),
  CONSTRAINT azienda_sezioni_spente_nome CHECK (sezione ~ '^[a-z_]{2,40}$')
);

ALTER TABLE public.azienda_sezioni_spente ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.azienda_sezioni_spente FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.azienda_sezioni_spente TO authenticated;
GRANT ALL ON public.azienda_sezioni_spente TO service_role;

-- La legge chiunque lavori nell'azienda (serve al menu) e il team della piattaforma. Si scrive solo con la funzione qui sotto.
DROP POLICY IF EXISTS azienda_sezioni_spente_select ON public.azienda_sezioni_spente;
CREATE POLICY azienda_sezioni_spente_select ON public.azienda_sezioni_spente FOR SELECT TO authenticated
  USING (public.user_can_access_company(company_id) OR public.admin_azienda_consentita(company_id));

DROP POLICY IF EXISTS blocco_utente_bloccato ON public.azienda_sezioni_spente;
CREATE POLICY blocco_utente_bloccato ON public.azienda_sezioni_spente AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.utente_bloccato())) WITH CHECK (NOT (SELECT public.utente_bloccato()));

CREATE OR REPLACE FUNCTION public.azienda_sezione_imposta(p_azienda uuid, p_sezione text, p_accesa boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_interno boolean := public.e_amministratore_di(p_azienda);
  v_nome text;
  v_righe integer;
BEGIN
  IF NOT coalesce(v_interno, false) AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Solo un amministratore può accendere o spegnere le sezioni.' USING ERRCODE = '42501';
  END IF;
  IF p_accesa IS NULL THEN
    RAISE EXCEPTION 'Manca la scelta.' USING ERRCODE = '22023';
  END IF;

  IF p_accesa THEN
    DELETE FROM public.azienda_sezioni_spente WHERE company_id = p_azienda AND sezione = p_sezione;
  ELSE
    -- All'azienda non si mostra il nome di chi lavora in piattaforma.
    IF v_interno THEN
      SELECT nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') INTO v_nome FROM public.profiles p WHERE p.id = auth.uid();
    ELSE
      v_nome := 'Edilizia in Cloud';
    END IF;
    INSERT INTO public.azienda_sezioni_spente (company_id, sezione, spenta_da_nome)
    VALUES (p_azienda, p_sezione, v_nome)
    ON CONFLICT (company_id, sezione) DO NOTHING;
  END IF;

  GET DIAGNOSTICS v_righe = ROW_COUNT;
  IF v_righe > 0 THEN
    INSERT INTO public.company_flag_audit_log (company_id, changed_by, field_name, old_value, new_value)
    VALUES (p_azienda, auth.uid(), 'sezioni_attive',
            jsonb_build_object('sezione', p_sezione, 'accesa', NOT p_accesa),
            jsonb_build_object('sezione', p_sezione, 'accesa', p_accesa));
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.azienda_sezione_imposta(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.azienda_sezione_imposta(uuid, text, boolean) TO authenticated, service_role;
