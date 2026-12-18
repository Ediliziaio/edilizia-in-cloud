-- BOZZA, NON APPLICATA. Vedi LEGGIMI.md.
-- I segnali nuovi iscrivono oggetti che la regola sulle iscrizioni oggi non ammette:
--   'scadenza'           «incasso scaduto»
--   'documento_fiscale'  le fatture native (emessa, incassata, scartata, scaduta)
--   'mezzo'              «mezzo guasto» e «scadenza del mezzo»
-- Il motore li sa già leggere (scadenze, documenti_fiscali, mezzi); finché la regola non li
-- ammette, il database rifiuta l'iscrizione e l'automazione non parte.
-- Stessa tecnica di 20290311150000: la regola esistente viene letta e allargata, mai riscritta
-- a mano, quindi non può togliere niente. Si può rilanciare: aggiunge solo quello che manca.
-- Va applicata PRIMA delle tre bozze degli eventi.

do $$ declare regola text; mancanti text[] := '{}'; t text; begin
  select pg_get_expr(conbin, conrelid) into regola from pg_constraint
   where conrelid = 'public.automation_enrollments'::regclass and conname = 'automation_enrollments_entity_type_check';
  if regola is null then return; end if;
  foreach t in array array['scadenza', 'documento_fiscale', 'mezzo'] loop
    if position(quote_literal(t) in regola) = 0 then mancanti := mancanti || quote_literal(t); end if;
  end loop;
  if array_length(mancanti, 1) is null then return; end if;
  alter table public.automation_enrollments drop constraint automation_enrollments_entity_type_check;
  execute 'alter table public.automation_enrollments add constraint automation_enrollments_entity_type_check check (('
    || regola || ') or entity_type in (' || array_to_string(mancanti, ', ') || '))';
end $$;

-- DA RILEGGERE PRIMA sul database vero:
--  1. la regola di oggi:  select pg_get_expr(conbin, conrelid) from pg_constraint
--       where conname = 'automation_enrollments_entity_type_check';
--     Devono già esserci 'order', 'company', 'invoice', 'ordine_acquisto', 'employee'. Se uno
--     manca (lo stesso vale per 'manutenzione', 'contratto_manutenzione', 'stock_movement',
--     segnalati dal lato operativo) va aggiunto all'elenco qui sopra.
--  2. se anche automation_queue, automation_trigger_events o automation_execution_log hanno una
--     regola sul tipo:  select conrelid::regclass, conname from pg_constraint
--       where pg_get_expr(conbin, conrelid) like '%entity_type%';
--     Se sì, stessa aggiunta per ognuna.
--  3. La bozza degli eventi operativi aggiunge 'mezzo' anche da sola: con questa applicata
--     prima, quel suo passo non trova niente da fare.
