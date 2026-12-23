-- Una riga per ogni immagine di render pagata al fornitore: la scrive registroCostoRender.ts quando l'immagine arriva.
-- Va applicata PRIMA di pubblicare le funzioni dei render e prima di 20291231110000 (pagina Consumi), che la legge.
-- Senza la tabella i render funzionano lo stesso: il costo non viene registrato e la pagina usa la stima.
-- session_id non ha chiave esterna: le sessioni stanno in dieci tabelle, e il costo resta anche se il render si cancella.
CREATE TABLE IF NOT EXISTS public.render_costi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  fornitore text NOT NULL,
  modello text NOT NULL,
  qualita text NOT NULL,
  costo_usd numeric(12,6) NOT NULL CHECK (costo_usd>=0),
  stimato boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS render_costi_created_at_idx ON public.render_costi(created_at);
CREATE INDEX IF NOT EXISTS render_costi_session_idx ON public.render_costi(session_id);
CREATE INDEX IF NOT EXISTS render_costi_company_idx ON public.render_costi(company_id);
-- Costi nostri: nessuna regola, quindi nessun cliente li legge. Li somma solo la pagina del superadmin.
ALTER TABLE public.render_costi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.render_costi FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.render_costi TO service_role;
COMMENT ON TABLE public.render_costi IS 'Costo di ogni immagine di render pagata al fornitore, comprese quelle scartate o rifatte.';
