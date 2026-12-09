-- 09/12/2026 — crea_commessa (connettore Claude/ChatGPT) e Silvio «crea una
-- commessa» fallivano SEMPRE con «Authenticated resource-aware reader
-- required», per qualunque azienda, da quando la migrazione generata
-- 20290801124900_commercial_privileged_rpc_boundary ha riscritto
-- create_order_atomic in un wrapper automatico.
--
-- Il generatore ricava l'azienda dai parametri scalari uuid della funzione
-- (p_company_id, company_id, ...). create_order_atomic non ne ha: l'azienda
-- sta dentro il jsonb p_order_data->>'company_id'. Il wrapper passava quindi
-- sempre NULL::uuid come azienda a private.commercial_rpc_restricted, che con
-- un chiamante senza JWT verificato (service role: platform-mcp e Silvio
-- chiamano sempre così, passando p_user_id come il vero autore) e ALMENO UNA
-- azienda nel sistema con regole di ambito commerciale configurate, risponde
-- "ristretto" per qualunque azienda — anche quelle senza nessuna regola.
--
-- Correzione: passare l'azienda vera, letta dal payload. Per le aziende senza
-- regole di ambito configurate (la quasi totalità) il percorso torna quello di
-- sempre (corpo da proprietario, via commercial_guard_rpc_<oid>). Per l'unica
-- azienda che le ha configurate, il controllo resta quello voluto: serve un
-- utente autenticato vero.
--
-- Corretto il 09/12/2026: il nome commercial_guard_rpc_20739/commercial_rls_rpc_20739
-- è `'commercial_*_rpc_'||f.oid` (20290801124900, riga 109) — l'oid che
-- create_order_atomic aveva in produzione quando il generatore è passato di lì.
-- Un oid è locale al database che lo assegna: hardcoded così, questa correzione
-- funzionava solo in produzione e falliva ovunque l'oid fosse diverso (la
-- ricostruzione da zero del controllo "Complete offline database reconstruction",
-- e allo stesso modo una qualunque azienda/ambiente nuovo). CREATE OR REPLACE
-- non cambia l'oid della funzione che sostituisce: il nome giusto si calcola da
-- solo, a ogni chiamata, leggendo l'oid vero di create_order_atomic in quel
-- database — non serve più scriverlo a mano.
--
-- Idempotente (CREATE OR REPLACE sulla stessa firma: stesso oid, GRANT invariati).

create or replace function public.create_order_atomic(
  p_order_data jsonb,
  p_items jsonb default '[]'::jsonb,
  p_salesperson jsonb default null::jsonb,
  p_user_id uuid default null::uuid,
  p_installments jsonb default '[]'::jsonb
) returns jsonb
language plpgsql
set search_path to ''
as $wrapper$
declare
  self_oid oid;
  result jsonb;
begin
  select p.oid into self_oid
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'create_order_atomic';

  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN
    EXECUTE pg_catalog.format('SELECT public.%I($1,$2,$3,$4,$5)', 'commercial_guard_rpc_'||self_oid)
      INTO result USING p_order_data,p_items,p_salesperson,p_user_id,p_installments;
    RETURN result;
  END IF;
  IF private.commercial_rpc_restricted(
       nullif(p_order_data->>'company_id','')::uuid,
       ARRAY[]::uuid[]||ARRAY[p_user_id]::uuid[]
     ) THEN
    IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';
    END IF;
    EXECUTE pg_catalog.format('SELECT private.%I($1,$2,$3,$4,$5)', 'commercial_rls_rpc_'||self_oid)
      INTO result USING p_order_data,p_items,p_salesperson,p_user_id,p_installments;
    RETURN result;
  ELSE
    EXECUTE pg_catalog.format('SELECT public.%I($1,$2,$3,$4,$5)', 'commercial_guard_rpc_'||self_oid)
      INTO result USING p_order_data,p_items,p_salesperson,p_user_id,p_installments;
    RETURN result;
  END IF;
END
$wrapper$;
