-- Un preventivo bagno non può citare il sopralluogo, l'ambiente o la pianta di un'altra azienda.
-- La chiave esterna controlla solo che la riga esista. Un trigger, non una regola: non tocca SELECT né
-- INSERT … RETURNING. Il 23/12/2026 le righe già sbagliate erano zero.
set local lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.bgn_progetti_collegamenti_stessa_azienda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.surveys s WHERE s.id = NEW.survey_id AND s.company_id IS DISTINCT FROM NEW.company_id)
     OR EXISTS (SELECT 1 FROM public.survey_areas a JOIN public.surveys s ON s.id = a.survey_id
                 WHERE a.id = NEW.survey_area_id
                   AND (s.company_id IS DISTINCT FROM NEW.company_id
                        OR (NEW.survey_id IS NOT NULL AND a.survey_id <> NEW.survey_id)))
     OR EXISTS (SELECT 1 FROM public.planimetrie p WHERE p.id = NEW.planimetria_id AND p.company_id IS DISTINCT FROM NEW.company_id)
  THEN
    RAISE EXCEPTION 'Il sopralluogo o la pianta collegati non appartengono a questo preventivo.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Una funzione di trigger non ha bisogno di EXECUTE.
REVOKE ALL ON FUNCTION public.bgn_progetti_collegamenti_stessa_azienda() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bgn_progetti_collegamenti_stessa_azienda ON public.bgn_progetti;
CREATE TRIGGER bgn_progetti_collegamenti_stessa_azienda
  BEFORE INSERT OR UPDATE OF company_id, survey_id, survey_area_id, planimetria_id ON public.bgn_progetti
  FOR EACH ROW EXECUTE FUNCTION public.bgn_progetti_collegamenti_stessa_azienda();
