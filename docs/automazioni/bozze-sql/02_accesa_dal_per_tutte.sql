-- BOZZA, NON APPLICATA. Vedi LEGGIMI.md.
-- Oggi `operations_attivo_dal` viene timbrato solo sulle automazioni del catalogo Operations
-- (private.operations_catalog_activation_stamp, 20290824140000). L'editor timbra `attivo_dal`
-- quando pubblichi da lì (useAutomationBuilder.togglePublish), ma la galleria dei modelli e la
-- pianificazione in blocco pubblicano con un UPDATE diretto. Qui lo fa il database, per tutte.

CREATE OR REPLACE FUNCTION private.automazioni_timbra_accensione() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'published') THEN
    NEW.config_json := jsonb_set(coalesce(NEW.config_json, '{}'::jsonb), '{attivo_dal}', to_jsonb(clock_timestamp()));
  ELSIF TG_OP = 'UPDATE' AND NEW.config_json->'attivo_dal' IS DISTINCT FROM OLD.config_json->'attivo_dal' THEN
    -- Non è una pubblicazione: la data resta quella registrata (il browser non la può spostare).
    NEW.config_json := CASE WHEN OLD.config_json ? 'attivo_dal'
      THEN jsonb_set(coalesce(NEW.config_json, '{}'::jsonb), '{attivo_dal}', OLD.config_json->'attivo_dal')
      ELSE NEW.config_json - 'attivo_dal' END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.automazioni_timbra_accensione() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS automazioni_timbra_accensione ON public.automation_flows;
CREATE TRIGGER automazioni_timbra_accensione BEFORE INSERT OR UPDATE ON public.automation_flows
  FOR EACH ROW EXECUTE FUNCTION private.automazioni_timbra_accensione();

-- ATTENZIONE, di proposito NON c'è un UPDATE che timbra le automazioni già pubblicate:
-- per loro «come oggi» vuol dire continuare a guardare anche all'indietro. Timbrarle adesso
-- farebbe saltare situazioni che oggi stanno per scattare.
-- ATTENZIONE 2: con questo trigger il ramo ELSIF annulla il timbro scritto dall'editor quando
-- la pubblicazione e la data arrivano in due UPDATE diversi. Oggi arrivano nello stesso UPDATE
-- (status + config_json): provarlo prima di applicare.
