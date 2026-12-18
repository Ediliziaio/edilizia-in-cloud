-- BOZZA, NON APPLICATA. Vedi LEGGIMI.md.
-- Il segnale «incasso scaduto» iscrive una SCADENZA (entity_type = 'scadenza'). Il motore la sa
-- leggere (tabella scadenze) e ricontrolla il residuo prima di ogni passo, ma finché il vincolo
-- sulle iscrizioni non ammette il tipo, l'iscrizione viene rifiutata dal database.
-- Stessa tecnica di 20290311150000: si allarga il vincolo esistente senza riscriverlo a mano.
-- Va applicata PRIMA della bozza dei segnali economici (ramo automazioni-audit-economia).

do $$ declare regola text; begin
  select pg_get_expr(conbin, conrelid) into regola from pg_constraint
   where conrelid = 'public.automation_enrollments'::regclass and conname = 'automation_enrollments_entity_type_check';
  if regola is not null and position('''scadenza''' in regola) = 0 then
    alter table public.automation_enrollments drop constraint automation_enrollments_entity_type_check;
    execute 'alter table public.automation_enrollments add constraint automation_enrollments_entity_type_check check (('
      || regola || ') or entity_type in (''scadenza''))';
  end if;
end $$;

-- DA VERIFICARE PRIMA: se anche automation_queue, automation_trigger_events o
-- automation_execution_log hanno un vincolo sul tipo (select conname from pg_constraint where
-- pg_get_expr(conbin, conrelid) like '%entity_type%'). Se sì, stessa aggiunta per ognuno.
-- La seconda parte dei segnali economici chiede anche 'documento_fiscale' (ordine_acquisto e
-- invoice il motore li conosce già): non incluso qui, il motore non ha ancora il lettore.
