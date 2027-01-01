-- Ritorno di 20300214080100_automazioni_elenco_tabelle_veloce: solo l'elenco torna a passare dal giudizio tabella per
-- tabella, come in 20290801124100. commercial_database_table dà le stesse risposte di prima: può restare.
set local lock_timeout = '3s';
do $ritorno$
declare d text := pg_get_functiondef('public.commercial_automation_database_mode(uuid,uuid)'::regprocedure); i int; f int;
begin
  i := strpos(d, 'FROM pg_catalog.pg_class c WHERE c.relnamespace'); f := strpos(substr(d, i), ';');
  if i = 0 then raise exception 'Definizione non riconosciuta'; end if;
  execute replace(substr(d, 1, i - 1), 'jsonb_agg(c.relname)', 'jsonb_agg(t.table_name)')
    || 'FROM information_schema.tables t WHERE t.table_schema=''public'' AND t.table_type=''BASE TABLE'' AND private.commercial_database_table(t.table_name)'
    || substr(d, i + f - 1);
end $ritorno$;
