-- LOCAL CANDIDATE (increment 24). «Merce ricevuta» (carico_magazzino → stock_received) could never
-- start a flow: fire_stock_movement_automation writes entity_type='stock_movement', which the CHECK on
-- automation_enrollments did not accept. Found 07/12/2026 (1 event in the demo, no enrollment).
--  1. the CHECK also accepts 'stock_movement' (one arrival = one event: two loads of the same item are
--     two different arrivals). Added NOT VALID and then validated: no long lock on the table.
--  2. the event also carries what's needed to write a readable task: product, unit, job (or warehouse).
--     Returns from a job (rientro_commessa) are not new goods: they are not emitted.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

ALTER TABLE public.automation_enrollments DROP CONSTRAINT IF EXISTS automation_enrollments_entity_type_check;
ALTER TABLE public.automation_enrollments ADD CONSTRAINT automation_enrollments_entity_type_check CHECK (
 (entity_type = ANY (ARRAY['contact','opportunity','appointment','order','invoice','payment','cost','quote','ticket','stock','stock_movement','task','employee','leave_request','company','cron','manual','candidato','colloquio']::text[]))
 OR (entity_type = ANY (ARRAY['warehouse','ordini_variazione','giornale_lavori','duvri_document','quote_sr','quote_fv','quote_bgn','quote_rst','quote_tet','quote_clm','quote_idr','quote_ele','quote_pav','quote_pis']::text[]))
) NOT VALID;
ALTER TABLE public.automation_enrollments VALIDATE CONSTRAINT automation_enrollments_entity_type_check;

CREATE OR REPLACE FUNCTION public.fire_stock_movement_automation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _company_id uuid; _prodotto text; _unita text; _commessa text; _magazzino text;
BEGIN
  IF NEW.movement_type <> 'carico' OR coalesce(NEW.rientro_commessa,false) THEN
    RETURN NEW;
  END IF;
  SELECT s.company_id, s.name, s.unita_misura INTO _company_id, _prodotto, _unita
    FROM public.warehouse_stock s WHERE s.id = NEW.stock_item_id;
  _company_id := COALESCE(NEW.company_id, _company_id);
  IF _company_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.order_id IS NOT NULL THEN
    SELECT o.order_code INTO _commessa FROM public.orders o WHERE o.id = NEW.order_id AND o.company_id = _company_id;
  END IF;
  IF NEW.warehouse_id IS NOT NULL THEN
    SELECT w.name INTO _magazzino FROM public.warehouses w WHERE w.id = NEW.warehouse_id AND w.company_id = _company_id;
  END IF;

  INSERT INTO public.automation_trigger_events (company_id, trigger_event, entity_id, entity_type, payload)
  VALUES (
    _company_id, 'stock_received', NEW.id::text, 'stock_movement',
    jsonb_build_object(
      'carico_id', NEW.id,
      'stock_item_id', NEW.stock_item_id,
      'quantity', NEW.quantity,
      'order_id', NEW.order_id,
      'lot_number', NEW.lot_number,
      'prodotto', coalesce(_prodotto, 'articolo'),
      'unita', coalesce(nullif(btrim(_unita), ''), 'pz'),
      'commessa', _commessa,
      'destinazione', CASE WHEN _commessa IS NOT NULL THEN 'commessa ' || _commessa
                           WHEN _magazzino IS NOT NULL THEN 'magazzino ' || _magazzino
                           ELSE 'magazzino' END
    )
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'fire_stock_movement_automation error: %', SQLERRM;
  RETURN NEW;
END;
$function$;
