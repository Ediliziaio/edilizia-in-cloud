BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- Stessa visibilità degli altri conti di costo, compreso il percorso acquisti.
ALTER POLICY "Voci di cantiere: legge" ON public.conti_costo_voce_cantiere
  USING (company_id IN (SELECT unnest(public.aziende_costi_dettaglio())));

-- Conserva la versione installata (documenti correnti), firma e privilegi.
-- Una revoca delle tariffe non deve togliere i dati operativi della squadra.
DO $patch$
DECLARE
  def text := pg_get_functiondef('public.programmazione_persone_extra(uuid)'::regprocedure);
  prima text := $old$v_costi boolean := public.has_permission_for_company(auth.uid(), 'can_view_costs', p_company_id);$old$;
  dopo text := $new$v_costi boolean := public.has_permission_for_company(auth.uid(), 'can_view_costs', p_company_id)
    AND NOT private.authorization_azione_negata(auth.uid(), p_company_id, 'can_view_costs', 2, true)
    AND NOT private.authorization_azione_negata(auth.uid(), p_company_id, 'can_view_costs', 3, true)
    AND NOT private.authorization_azione_negata(auth.uid(), p_company_id, 'can_view_employees', 2, true);$new$;
BEGIN
  IF strpos(def, dopo) > 0 THEN RETURN; END IF;
  IF cardinality(string_to_array(def, prima)) <> 2 THEN
    RAISE EXCEPTION 'Verificare la definizione di programmazione_persone_extra';
  END IF;
  EXECUTE replace(def, prima, dopo);
END $patch$;
COMMIT;
