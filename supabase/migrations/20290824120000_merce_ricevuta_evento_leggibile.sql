-- OS360 tappa 3 (docs/operations-os360/PIANO_SQL_IN_PRODUZIONE.md): «Merce ricevuta» con prodotto, unità e destinazione.
-- Da sql-candidates/automation-carico-magazzino.sql, SOLO la funzione: il vincolo entity_type in produzione
-- accetta già stock_movement (e anche manutenzione/contratto_manutenzione, che la bozza avrebbe tolto).
-- I rientri da commessa non sono merce nuova: non generano l'evento.
SET LOCAL lock_timeout='3s';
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
