-- The engine emits 'stock_movement', 'manutenzione' and 'contratto_manutenzione', but later
-- redefinitions of automation_enrollments_entity_type_check dropped them from the files, so a
-- database rebuilt from migrations refused those enrollments. Production already accepts all
-- three, so this is a no-op there. The event function itself is in 20290824120000.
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
  nuova := definizione;
  foreach tipo in array array['stock_movement','manutenzione','contratto_manutenzione'] loop
    if position(''''||tipo||'''' in nuova) = 0 then nuova := replace(nuova, '''stock''::text', '''stock''::text, '''||tipo||'''::text'); end if;
  end loop;
  if nuova = definizione then return; end if;
  alter table public.automation_enrollments drop constraint automation_enrollments_entity_type_check;
  execute format('alter table public.automation_enrollments add constraint automation_enrollments_entity_type_check %s not valid', nuova);
end $vincolo$;
alter table public.automation_enrollments validate constraint automation_enrollments_entity_type_check;
commit;
