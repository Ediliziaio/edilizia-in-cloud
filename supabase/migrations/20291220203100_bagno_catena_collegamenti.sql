-- Catena sopralluogo → pianta → preventivo bagno → render (18/12/2026).
--
-- Il preventivo bagno ricorda da quale sopralluogo, da quale ambiente e da quale pianta arrivano
-- i suoi numeri (superficie, perimetro, altezza del rivestimento): il passo «Dati bagno» mostra
-- la provenienza e li riallinea, il passo «Foto» propone le foto del sopralluogo e i render
-- fatti dal progetto.
--
-- Solo colonne facoltative: nessuna riga viene scritta, nessuna regola cambia. Le regole di
-- `bgn_progetti` restano quelle di prima e non leggono queste colonne. Il collegamento non dà
-- accesso a niente: sopralluogo e pianta si leggono sempre con le loro regole.
--
-- Finché questa migrazione non è applicata il wizard tiene il collegamento nel browser
-- (src/lib/bagni/collegamentoBagno.ts) e prova a salvarlo a ogni apertura.
--
-- NON APPLICATA dalla sessione che l'ha scritta: va applicata con apply_migration e poi
-- riallineata nel registro (vedi CLAUDE.md), prima del push.

ALTER TABLE public.bgn_progetti
  ADD COLUMN IF NOT EXISTS survey_id uuid REFERENCES public.surveys(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS survey_area_id uuid REFERENCES public.survey_areas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS planimetria_id uuid REFERENCES public.planimetrie(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS planimetria_locale_id text;

COMMENT ON COLUMN public.bgn_progetti.survey_id IS 'Il sopralluogo da cui nasce il preventivo bagno (facoltativo).';
COMMENT ON COLUMN public.bgn_progetti.survey_area_id IS 'L''ambiente del sopralluogo (il bagno) da cui arrivano le misure.';
COMMENT ON COLUMN public.bgn_progetti.planimetria_id IS 'La pianta letta dallo schizzo: perimetro, superficie e render dal progetto.';
COMMENT ON COLUMN public.bgn_progetti.planimetria_locale_id IS 'L''id del locale dentro la pianta (la stanza del render).';

CREATE INDEX IF NOT EXISTS bgn_progetti_survey_idx ON public.bgn_progetti (survey_id) WHERE survey_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bgn_progetti_planimetria_idx ON public.bgn_progetti (planimetria_id) WHERE planimetria_id IS NOT NULL;
