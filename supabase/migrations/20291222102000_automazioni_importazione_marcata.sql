-- Automazioni: i contatti e le opportunità importati nascono già marcati (19/12/2026).
-- L'importazione scrive il proprio registro sulla riga che crea; l'evento nasce già marcato.
-- Il browser scrive `importazione_id` sulle righe che crea (importaContatti, importaOpportunita);
-- le importazioni programmate scrivono il registro nella stessa transazione e non ne hanno bisogno.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

ALTER TABLE public.marketing_contacts      ADD COLUMN IF NOT EXISTS importazione_id uuid;
ALTER TABLE public.marketing_opportunities ADD COLUMN IF NOT EXISTS importazione_id uuid;
-- Niente chiave esterna: il registro si cancella con l'azienda, la riga deve poter restare.

-- L'evento viene marcato quando nasce, qualunque funzione lo emetta: non si toccano
-- fire_marketing_automation e le altre (lunghe, riscritte più volte).
CREATE OR REPLACE FUNCTION private.automazioni_marca_importazione() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE importata boolean := false;
BEGIN
  IF NEW.trigger_event = 'contact_created' THEN
    SELECT c.importazione_id IS NOT NULL INTO importata
      FROM public.marketing_contacts c
     WHERE c.id::text = NEW.entity_id AND c.company_id = NEW.company_id;
  ELSIF NEW.trigger_event = 'opportunity_created' AND NEW.payload ? 'opportunity_id' THEN
    SELECT o.importazione_id IS NOT NULL INTO importata
      FROM public.marketing_opportunities o
     WHERE o.id::text = NEW.payload->>'opportunity_id' AND o.company_id = NEW.company_id;
  END IF;
  IF coalesce(importata, false) THEN
    NEW.payload := coalesce(NEW.payload, '{}'::jsonb) || jsonb_build_object('_origine', 'importazione');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.automazioni_marca_importazione() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS automazioni_marca_importazione ON public.automation_trigger_events;
CREATE TRIGGER automazioni_marca_importazione BEFORE INSERT ON public.automation_trigger_events
  FOR EACH ROW WHEN (NEW.trigger_event IN ('contact_created', 'opportunity_created'))
  EXECUTE FUNCTION private.automazioni_marca_importazione();
