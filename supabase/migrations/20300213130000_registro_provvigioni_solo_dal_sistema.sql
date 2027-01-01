-- Il registro delle provvigioni (order_commission_ledger) lo scrive solo il sistema: il trigger
-- log_order_salesperson_commission_changes, che gira coi diritti del proprietario e chiama la funzione interna.
-- Nessuna schermata scrive nel registro. La funzione era nata per il solo service role; l'involucro commerciale
-- l'aveva poi aperta agli utenti collegati, senza controllo di azienda e di permesso. Qui torna com'era.
-- Le tre copie portano nel nome il numero della funzione, che cambia da database a database: si cercano da lì.
do $registro_provvigioni$
declare
  v_api oid := to_regprocedure('public.add_order_commission_ledger_entry(uuid,text,numeric,text,text,jsonb,date)');
  v_trigger record;
  v_funzione record;
begin
  if v_api is null then
    raise exception 'registro provvigioni: funzione non trovata';
  end if;

  -- Se il trigger non girasse da proprietario, la chiusura fermerebbe ogni modifica alle provvigioni.
  select p.prosecdef, p.proowner into v_trigger
    from pg_proc p where p.oid = to_regprocedure('public.log_order_salesperson_commission_changes()');
  if v_trigger.prosecdef is distinct from true then
    raise exception 'registro provvigioni: il trigger non gira coi diritti del proprietario';
  end if;

  for v_funzione in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as argomenti
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.oid = v_api
        or (n.nspname in ('public', 'private') and p.proname in (
              'commercial_raw_rpc_' || v_api, 'commercial_rls_rpc_' || v_api, 'commercial_guard_rpc_' || v_api))
  loop
    execute format('revoke all on function %I.%I(%s) from public, anon, authenticated',
                   v_funzione.nspname, v_funzione.proname, v_funzione.argomenti);
  end loop;
end
$registro_provvigioni$;

-- Seconda serratura: gli utenti il registro lo leggono e basta.
revoke insert, update, delete, truncate on table public.order_commission_ledger from anon, authenticated;
