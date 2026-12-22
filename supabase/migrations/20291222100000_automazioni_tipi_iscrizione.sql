-- Automazioni: tipi nuovi ammessi nelle iscrizioni (19/12/2026).
-- I segnali nuovi iscrivono oggetti che la regola sulle iscrizioni oggi non ammette:
--   'scadenza'           «incasso scaduto»
--   'documento_fiscale'  le fatture native (emessa, incassata, scartata, scaduta)
--   'mezzo'              «mezzo guasto» e «scadenza del mezzo»
--   'ordine_acquisto'    «ordine senza conferma» e «consegna in ritardo»
-- Il motore li sa già leggere (scadenze, documenti_fiscali, mezzi, purchase_orders); finché la regola non li
-- ammette, il database rifiuta l'iscrizione e l'automazione non parte.
-- Stessa tecnica di 20290311150000: la regola esistente viene letta e allargata, mai riscritta
-- a mano, quindi non può togliere niente. Si può rilanciare: aggiunge solo quello che manca.
-- Va prima delle tre migrazioni degli eventi.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $$ declare regola text; mancanti text[] := '{}'; t text; begin
  select pg_get_expr(conbin, conrelid) into regola from pg_constraint
   where conrelid = 'public.automation_enrollments'::regclass and conname = 'automation_enrollments_entity_type_check';
  if regola is null then return; end if;
  foreach t in array array['scadenza', 'documento_fiscale', 'mezzo', 'ordine_acquisto'] loop
    if position(quote_literal(t) in regola) = 0 then mancanti := mancanti || quote_literal(t); end if;
  end loop;
  if array_length(mancanti, 1) is null then return; end if;
  alter table public.automation_enrollments drop constraint automation_enrollments_entity_type_check;
  execute 'alter table public.automation_enrollments add constraint automation_enrollments_entity_type_check check (('
    || regola || ') or entity_type in (' || array_to_string(mancanti, ', ') || '))';
end $$;
