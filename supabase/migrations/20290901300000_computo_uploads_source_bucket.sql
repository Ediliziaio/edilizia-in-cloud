ALTER TABLE public.computo_uploads
  ADD COLUMN IF NOT EXISTS source_bucket text NOT NULL DEFAULT 'computi';