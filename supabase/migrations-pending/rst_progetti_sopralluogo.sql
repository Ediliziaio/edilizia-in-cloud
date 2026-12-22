-- NON APPLICATA. Il preventivo Ristrutturazione ricorda il sopralluogo da cui nasce, come bgn_progetti (20291220203100).
-- Solo una colonna facoltativa: nessuna riga scritta, nessuna regola cambiata. Il collegamento non dà accesso al
-- sopralluogo, che si legge sempre con le sue regole. Senza, il collegamento resta nel browser di chi ha creato il
-- preventivo (src/lib/ristrutturazione/collegamentoSopralluogo.ts).
-- Per applicarla: apply_migration, riallineare la versione nel registro, poi spostare il file in supabase/migrations.

ALTER TABLE public.rst_progetti
  ADD COLUMN IF NOT EXISTS survey_id uuid REFERENCES public.surveys(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.rst_progetti.survey_id IS 'Il sopralluogo da cui nasce il preventivo (facoltativo).';

CREATE INDEX IF NOT EXISTS rst_progetti_survey_idx ON public.rst_progetti (survey_id) WHERE survey_id IS NOT NULL;
