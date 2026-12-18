-- BOZZA, NON APPLICATA. Vedi LEGGIMI.md.
-- L'importazione scrive il proprio registro sulla riga che crea; l'evento nasce già marcato.
-- Da fare insieme: in src/lib/marketing/importaContatti.ts e importaOpportunita.ts aggiungere
-- `importazione_id: registro` alle righe inserite (il registro si apre PRIMA degli inserimenti).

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

-- DA VERIFICARE PRIMA: che la riga del contatto sia visibile alla funzione nel momento in cui
-- l'evento viene scritto (l'evento nasce da un trigger AFTER INSERT sulla stessa riga: sì, ma
-- va provato con un inserimento vero in transazione annullata, come chiede CLAUDE.md).
-- GRANT per colonna: marketing_contacts non li usa; controllare marketing_opportunities.
