-- Aggiunge il bucket di origine a computo_uploads: di default 'computi' (comportamento
-- identico a oggi), ma permette anche 'progetti-media' quando l'AI legge una foto già
-- caricata nella galleria del progetto (StepMedia), senza doverla ricaricare.
ALTER TABLE public.computo_uploads
  ADD COLUMN IF NOT EXISTS source_bucket text NOT NULL DEFAULT 'computi';
