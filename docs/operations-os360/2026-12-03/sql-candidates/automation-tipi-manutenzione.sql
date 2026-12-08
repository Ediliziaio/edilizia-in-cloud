-- LOCAL CANDIDATE (increment 24b). Same defect as «merce ricevuta»: check-scheduled-triggers emits
-- «manutenzione in scadenza» with entity_type='manutenzione' and «contratto di manutenzione in
-- scadenza» with 'contratto_manutenzione', but the CHECK on automation_enrollments accepts neither:
-- the templates «Manutenzione in scadenza (-30gg)» and «Rinnovo contratto manutenzione» never start.
-- The types are added to the CURRENT list (production may have more), NOT VALID + VALIDATE.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
DO $vincolo$
DECLARE definizione text; nuova text; tipo text;
BEGIN
 SELECT pg_get_constraintdef(oid) INTO definizione FROM pg_constraint
  WHERE conrelid='public.automation_enrollments'::regclass AND conname='automation_enrollments_entity_type_check';
 IF definizione IS NULL OR position('''stock''::text' IN definizione)=0 THEN RAISE EXCEPTION 'Vincolo dei tipi diverso da quello atteso' USING ERRCODE='55000';END IF;
 nuova:=definizione;
 FOREACH tipo IN ARRAY ARRAY['manutenzione','contratto_manutenzione'] LOOP
  IF position(''''||tipo||'''' IN nuova)=0 THEN nuova:=replace(nuova,'''stock''::text','''stock''::text, '''||tipo||'''::text');END IF;
 END LOOP;
 IF nuova=definizione THEN RETURN;END IF;
 ALTER TABLE public.automation_enrollments DROP CONSTRAINT automation_enrollments_entity_type_check;
 EXECUTE format('ALTER TABLE public.automation_enrollments ADD CONSTRAINT automation_enrollments_entity_type_check %s NOT VALID',nuova);
END $vincolo$;
ALTER TABLE public.automation_enrollments VALIDATE CONSTRAINT automation_enrollments_entity_type_check;
