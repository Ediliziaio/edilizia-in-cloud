-- Il codice del progetto Bagni creato da WhatsApp, corto (07/12/2026).
--
-- whatsapp_prepare_bathroom_quote scriveva code = 'BGN-WA-' || uuid intero: nella copertina
-- del PDF del modello il «Riferimento» (44 caratteri) finiva sopra la data. Ora
-- 'BGN-WA-' + le prime 8 cifre dell'id in maiuscolo, come gli altri codici brevi. Cambia solo
-- quell'espressione: se il testo atteso non c'è più, la migrazione si ferma.
DO $migr$
DECLARE
  def text;
  nuovo text;
BEGIN
  def := pg_get_functiondef('public.whatsapp_prepare_bathroom_quote(uuid,uuid,uuid,text,text,timestamp with time zone)'::regprocedure);
  nuovo := replace(def, '''BGN-WA-''||v_project::text', '''BGN-WA-''||upper(left(v_project::text,8))');
  IF nuovo = def AND position('upper(left(v_project::text,8))' IN def) = 0 THEN
    RAISE EXCEPTION 'whatsapp_prepare_bathroom_quote: codice del progetto non trovato';
  END IF;
  EXECUTE nuovo;
END
$migr$;
