-- La guardia guarda anche i nomi chiamati, e butta via una funzione scritta per uno schema morto
-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- 29/11/2026, subito dopo `20290704400000`. Due aggiustamenti al controllo:
--
-- 1. Il confine della parola. La prima versione leggeva `survey_private.office_allowed(...)` come
--    se fosse `private.office_allowed`, e segnalava quattordici guasti che non esistevano. Ora il
--    nome deve cominciare davvero lì.
-- 2. Niente distinzione fra tabella e funzione. La parentesi non dice che cosa sia un nome:
--    `INSERT INTO public.documenti(` ha la parentesi ed è una tabella. La regola diventa una
--    sola — il nome deve essere qualcosa: una tabella, una vista, un tipo o una funzione — e
--    copre così anche le funzioni rinominate che qualcuno continua a chiamare col nome vecchio.
--
-- Con la regola nuova resta un solo guasto, ed è reale: `create_shipment_atomic` inserisce in
-- `public.documenti`, una tabella che non esiste; la nostra si chiama `documenti_fiscali` e ha
-- altre colonne (di dieci nomi che la funzione scrive, ne riconosce tre). Non è una svista di
-- nome: la funzione è scritta per uno schema che non c'è più. Nessuno la chiama — non il
-- frontend, non le edge function, nessun trigger, nessun'altra funzione — quindi non si corregge
-- a indovinare: si toglie. Se un giorno servirà una spedizione atomica, si riscriverà sulle
-- tabelle di oggi.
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
    -- Il gruppo 1 è il carattere prima del nome: serve solo a non leggere la coda di un altro
    -- schema (survey_private.x non è private.x).
    select f.schema, f.nome, m[2] as qualificato, m[3] as schema_rif, m[4] as oggetto
      from f, regexp_matches(f.prosrc, '(^|[^a-z0-9_.])((public|private)\.([a-z_][a-z0-9_]*))', 'g') as m
  )
  select distinct rif.schema, rif.nome, rif.qualificato
    from rif
   where to_regclass(rif.qualificato) is null      -- né tabella, né vista, né sequenza
     and to_regtype(rif.qualificato) is null       -- né tipo
     and not exists (                              -- né funzione
       select 1 from pg_catalog.pg_proc p2
         join pg_catalog.pg_namespace n2 on n2.oid = p2.pronamespace
        where n2.nspname = rif.schema_rif and p2.proname = rif.oggetto)
   order by 1, 2, 3;
$$;

revoke all on function private.riferimenti_rotti() from public, anon, authenticated;
grant execute on function private.riferimenti_rotti() to service_role;

comment on function private.riferimenti_rotti() is
  'Funzioni plpgsql che nominano una tabella, una vista o una funzione che non esiste: il guasto che Postgres non segnala finché quel codice non gira. 29/11/2026.';

drop function if exists public.create_shipment_atomic(uuid, uuid, jsonb, jsonb, text, jsonb);
do $pulizia$
declare r record;
begin
  for r in select p.oid::regprocedure as firma
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'create_shipment_atomic'
  loop
    execute format('drop function %s', r.firma);
  end loop;
end
$pulizia$;

-- Collaudo: il controllo resta vuoto.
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
    raise warning 'Funzioni che nominano cose inesistenti: %', v_rotti;
  end if;
end
$collaudo$;
