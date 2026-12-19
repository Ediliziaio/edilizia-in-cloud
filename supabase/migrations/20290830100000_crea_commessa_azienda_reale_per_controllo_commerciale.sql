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
-- sempre (corpo da proprietario, via commercial_guard_rpc_20739). Per l'unica
-- azienda che le ha configurate, il controllo resta quello voluto: serve un
-- utente autenticato vero.
--
-- Idempotente (CREATE OR REPLACE sulla stessa firma: stesso oid, GRANT invariati).

do $fix$
declare n oid := 'public.create_order_atomic(jsonb,jsonb,jsonb,uuid,jsonb)'::regprocedure::oid;
begin
  -- l'oid cambia da un database all'altro: si calcola, non si scrive a mano
  execute format($f$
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
BEGIN
  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN
    RETURN public.commercial_guard_rpc_%1$s($1,$2,$3,$4,$5);
  END IF;
  IF private.commercial_rpc_restricted(
       nullif($1->>'company_id','')::uuid,
       ARRAY[]::uuid[]||ARRAY[$4]::uuid[]
     ) THEN
    IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';
    END IF;
    RETURN private.commercial_rls_rpc_%1$s($1,$2,$3,$4,$5);
  ELSE
    RETURN public.commercial_guard_rpc_%1$s($1,$2,$3,$4,$5);
  END IF;
END
$wrapper$
$f$, n);
end
$fix$;
