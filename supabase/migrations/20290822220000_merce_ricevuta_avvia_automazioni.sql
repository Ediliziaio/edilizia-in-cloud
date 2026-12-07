-- 07/12/2026 — «Nuovo carico in magazzino» (carico_magazzino → stock_received) could never start
-- an automation. Two defects:
--  1. fire_stock_movement_automation writes entity_type='stock_movement', which the CHECK on
--     automation_enrollments does not accept: the enrollment failed and the event was retried
--     until exhausted.
--  2. the engine read the source record from warehouse_stock_movements, a table that doesn't exist
--     (fixed in _shared/automationContext.ts, same PR).
-- Same defect also for «manutenzione in scadenza» and «contratto di manutenzione in scadenza»:
-- check-scheduled-triggers emits 'manutenzione' and 'contratto_manutenzione', refused just the same.
-- Here:
--  - 'stock_movement' is added to the CURRENT list of the CHECK (not rewritten by hand: production
--    may have more types than the files). NOT VALID and then VALIDATE: no long lock.
--  - the event also carries product, unit, job and destination (for readable tasks) and skips
--    returns from site (rientro_commessa), which are not new goods. The function is replaced only
--    if it still has the known shape: otherwise the migration stops without touching anything.
-- Idempotent.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $vincolo$
declare definizione text; nuova text; tipo text;
begin
  select pg_get_constraintdef(oid) into definizione from pg_constraint
   where conrelid = 'public.automation_enrollments'::regclass and conname = 'automation_enrollments_entity_type_check';
  if definizione is null then raise exception 'Vincolo automation_enrollments_entity_type_check assente' using errcode = '55000'; end if;
  if position('''stock''::text' in definizione) = 0 then raise exception 'Vincolo dei tipi diverso da quello atteso' using errcode = '55000'; end if;
  -- Also the two maintenance events (check-scheduled-triggers): same defect, same fix.
  nuova := definizione;
  foreach tipo in array array['stock_movement','manutenzione','contratto_manutenzione'] loop
    if position(''''||tipo||'''' in nuova) = 0 then nuova := replace(nuova, '''stock''::text', '''stock''::text, '''||tipo||'''::text'); end if;
  end loop;
  if nuova = definizione then return; end if;
  alter table public.automation_enrollments drop constraint automation_enrollments_entity_type_check;
  execute format('alter table public.automation_enrollments add constraint automation_enrollments_entity_type_check %s not valid', nuova);
end $vincolo$;
alter table public.automation_enrollments validate constraint automation_enrollments_entity_type_check;

do $emettitore$
declare corpo text;
begin
  select prosrc into corpo from pg_proc where oid = 'public.fire_stock_movement_automation()'::regprocedure;
  if position('20290822220000' in corpo) > 0 then return; end if;
  if position('''stock_received''' in corpo) = 0 or position('''stock_movement''' in corpo) = 0 or position('''carico''' in corpo) = 0 then
    raise exception 'fire_stock_movement_automation diversa dalla versione attesa' using errcode = '55000';
  end if;
  execute $f$
CREATE OR REPLACE FUNCTION public.fire_stock_movement_automation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $body$
DECLARE
  _company_id uuid; _prodotto text; _unita text; _commessa text; _magazzino text;
BEGIN
  -- 20290822220000: product/unit/destination in the event, returns from site excluded.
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
      'carico_id', NEW.id, 'stock_item_id', NEW.stock_item_id, 'quantity', NEW.quantity,
      'order_id', NEW.order_id, 'lot_number', NEW.lot_number,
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
$body$;$f$;
end $emettitore$;
commit;
