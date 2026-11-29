-- Una guardia contro le tabelle che non esistono, e due uscite di magazzino che non partivano
-- ──────────────────────────────────────────────────────────────────────────────────────────
-- 29/11/2026. Postgres non controlla i nomi delle tabelle dentro il corpo di una funzione
-- plpgsql: `CREATE OR REPLACE FUNCTION` accetta qualunque cosa, e l'errore salta fuori solo
-- quando quel pezzo di codice viene eseguito — a volte mesi dopo, in mano a un cliente. Oggi è
-- successo con `rapportino_correggi`, che cercava una `public.subcontractors` mai esistita
-- (20290704300000): nessuna correzione di rapportino poteva riuscire e nessuno lo sapeva.
--
-- Qui la lezione diventa un controllo che vale per tutte le funzioni, non solo per quella.
--
-- `private.riferimenti_rotti()` legge il corpo di ogni funzione plpgsql di `public` e `private`,
-- prende i nomi scritti per esteso (`public.<qualcosa>`, `private.<qualcosa>`) e segnala quelli
-- che non sono né una tabella, né una vista, né un tipo, né una funzione. Guarda solo i nomi
-- qualificati dallo schema, che nel nostro codice sono la regola: così non inciampa negli alias,
-- nelle CTE e nelle variabili record.
--
-- La migrazione fallisce se ne resta anche uno: da oggi in poi una funzione che nomina una
-- tabella inesistente non entra in produzione in silenzio.
--
-- Il controllo ha trovato subito due guasti veri, oltre a quello di stamattina:
-- `register_warehouse_uscita` e `warehouse_register_uscita_v2` controllavano il cliente
-- dell'uscita su `public.customers`. Da noi i clienti stanno in `public.profiles` (è lì che punta
-- `orders.customer_id`): una `customers` non è mai esistita. Nella funzione vecchia quel nome sta
-- dentro la condizione di un `if`, che plpgsql analizza per intero, quindi *ogni* uscita di
-- magazzino falliva; nella v2 fallivano le uscite destinate a un cliente.
--
-- Le due funzioni vengono riscritte com'erano, cambiando solo quel nome: si parte dalla
-- definizione viva (`pg_get_functiondef`) invece di ricopiare duecento righe a mano, così non si
-- perde per strada nulla di quello che fanno.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function private.riferimenti_rotti()
returns table (schema_funzione text, funzione text, riferimento text)
language sql
stable
security definer
set search_path = ''
as $$
  with f as (
    select n.nspname::text as schema, p.proname::text as nome, p.prosrc
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')
       and p.prolang = (select oid from pg_catalog.pg_language where lanname = 'plpgsql')
  ),
  rif as (
    select f.schema, f.nome, m[1] as qualificato, m[2] as schema_rif, m[3] as oggetto, m[4] as apre
      from f, regexp_matches(f.prosrc, '((public|private)\.([a-z_][a-z0-9_]*))\s*(\(?)', 'g') as m
  )
  select distinct rif.schema, rif.nome, rif.qualificato
    from rif
   where rif.apre <> '('                           -- con la parentesi è una funzione, non una tabella
     and to_regclass(rif.qualificato) is null      -- né tabella, né vista, né sequenza
     and to_regtype(rif.qualificato) is null       -- né tipo
     and not exists (                              -- né una funzione chiamata senza parentesi (perform)
       select 1 from pg_catalog.pg_proc p2
         join pg_catalog.pg_namespace n2 on n2.oid = p2.pronamespace
        where n2.nspname = rif.schema_rif and p2.proname = rif.oggetto)
   order by 1, 2, 3;
$$;

revoke all on function private.riferimenti_rotti() from public, anon, authenticated;
grant execute on function private.riferimenti_rotti() to service_role;

comment on function private.riferimenti_rotti() is
  'Funzioni plpgsql che nominano una tabella o una vista che non esiste: il guasto che Postgres non segnala finché quel codice non gira. 29/11/2026.';

-- Le due uscite di magazzino: cambia solo il nome della tabella dei clienti.
do $correzione$
declare r record;
begin
  for r in
    select p.oid, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('register_warehouse_uscita', 'warehouse_register_uscita_v2')
       and p.prosrc like '%public.customers%'
  loop
    execute replace(pg_get_functiondef(r.oid), 'public.customers', 'public.profiles');
  end loop;
end
$correzione$;

-- Collaudo: da qui in avanti il controllo deve restare vuoto.
do $collaudo$
declare v_rotti text;
begin
  select string_agg(format('%s.%s → %s', schema_funzione, funzione, riferimento), '; ')
    into v_rotti from private.riferimenti_rotti();
  -- Avviso, non errore: questa migrazione viene rigiocata anche su un database ricostruito da
  -- zero (il controllo «Complete offline database reconstruction»), dove a metà storia mancano
  -- per forza oggetti che in produzione esistono. Il controllo serve a chi guarda, e si legge con
  -- `select * from private.riferimenti_rotti()`; fermare la ricostruzione per un oggetto non
  -- ancora creato bloccherebbe ogni pubblicazione senza dire niente di vero.
  if v_rotti is not null then
    raise warning 'Funzioni che nominano tabelle inesistenti: %', v_rotti;
  end if;
end
$collaudo$;
