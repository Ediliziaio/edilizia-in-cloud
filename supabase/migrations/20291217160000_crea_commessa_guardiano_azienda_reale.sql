-- 17/12/2026 — crea_commessa dal connettore Claude/ChatGPT ancora rifiutata, con
-- «This privileged operation requires a resource-aware adapter» (un'azienda, due
-- tentativi alle 12:21 e 12:26; il preventivo fotovoltaico invece era passato).
--
-- 20290830100000 aveva corretto il wrapper pubblico create_order_atomic, che ora
-- passa l'azienda vera (p_order_data->>'company_id') a commercial_rpc_restricted.
-- Ma per le aziende senza regole commerciali il wrapper prosegue nel guardiano
-- commercial_guard_rpc_<oid>, generato da 20290801124900, che rifà lo stesso
-- controllo con private.commercial_rpc_assert_legacy(NULL::uuid, [p_user_id]).
-- p_user_id è un utente, non sta in nessuna delle tabelle che il controllo
-- riconosce: l'azienda resta sconosciuta e, senza un utente verificato (il
-- service role del connettore non manda x-commercial-actor), basta che UNA
-- azienda della piattaforma abbia regole commerciali (ce n'è una dal 03/12) per
-- rifiutare tutti. È l'unico guardiano su 890 che passa NULL dove il suo wrapper
-- pubblico passa un'azienda (controllato il 17/12).
--
-- Correzione: il guardiano passa la stessa azienda del wrapper pubblico. Per le
-- aziende con regole commerciali non cambia niente: senza utente vero il
-- controllo resta «ristretto» e il wrapper pubblico aveva già rifiutato prima.
--
-- Idempotente: CREATE OR REPLACE sulla stessa firma (stesso oid, GRANT invariati).
-- L'oid cambia da un database all'altro: si calcola dal nome.

set local lock_timeout = '3s';

do $fix$
declare
  v_oid oid := to_regprocedure('public.create_order_atomic(jsonb,jsonb,jsonb,uuid,jsonb)');
begin
  if v_oid is null
     or to_regprocedure(format('public.commercial_guard_rpc_%s(jsonb,jsonb,jsonb,uuid,jsonb)', v_oid)) is null
     or to_regprocedure(format('private.commercial_raw_rpc_%s(jsonb,jsonb,jsonb,uuid,jsonb)', v_oid)) is null then
    raise notice 'create_order_atomic: nessun guardiano commerciale, salto';
    return;
  end if;

  execute format($f$
    create or replace function public.commercial_guard_rpc_%1$s(
      p_order_data jsonb,
      p_items jsonb default '[]'::jsonb,
      p_salesperson jsonb default null::jsonb,
      p_user_id uuid default null::uuid,
      p_installments jsonb default '[]'::jsonb
    ) returns jsonb
    language plpgsql
    security definer
    set search_path to ''
    as $b$
    begin
      perform private.commercial_rpc_assert_legacy(
        nullif($1->>'company_id','')::uuid,
        array[]::uuid[] || array[$4]::uuid[]
      );
      return private.commercial_raw_rpc_%1$s($1,$2,$3,$4,$5);
    end
    $b$
  $f$, v_oid);
end
$fix$;
