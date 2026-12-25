-- Il costo degli ordini d'acquisto di una commessa è un conto interno: lo usano la vista economica,
-- la valutazione del margine e la proiezione dei margini, che girano tutte da proprietario e hanno
-- già il loro controllo. L'app e le edge function non lo chiamano mai da sole.
--
-- Qui si toglie solo il permesso di chiamarlo a chi è collegato. La formula, le viste e le funzioni
-- che la usano restano com'erano, quindi nessun margine cambia. Il servizio lo può ancora chiamare.
--
-- Una correzione futura della formula usa CREATE OR REPLACE, che conserva i permessi. Un DROP con
-- una nuova CREATE li farebbe ripartire dai predefiniti: in quel caso vanno tolti di nuovo.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $chiudi$
declare
  v_ingresso regprocedure := 'public.marginalita_costo_oda(uuid)'::regprocedure;
  v_numero text;
  v_controllo regprocedure;
  v_copia regprocedure;
  v_funzione regprocedure;
begin
  -- Il numero delle copie è diverso in ogni database: si legge dal testo dell'ingresso.
  select substring(p.prosrc from 'commercial_guard_rpc_([0-9]+)') into v_numero
    from pg_catalog.pg_proc p where p.oid = v_ingresso;
  if v_numero is not null then
    v_controllo := format('public.commercial_guard_rpc_%s(uuid)', v_numero)::regprocedure;
    v_copia := format('private.commercial_raw_rpc_%s(uuid)', v_numero)::regprocedure;
  end if;

  foreach v_funzione in array array_remove(array[v_ingresso, v_controllo, v_copia], null) loop
    execute format('revoke all on function %s from public, anon, authenticated', v_funzione);
  end loop;
  foreach v_funzione in array array_remove(array[v_ingresso, v_controllo], null) loop
    execute format('grant execute on function %s to service_role', v_funzione);
  end loop;

  -- Se qualcosa non torna, la migrazione si annulla da sola.
  foreach v_funzione in array array_remove(array[v_ingresso, v_controllo, v_copia], null) loop
    if has_function_privilege('anon', v_funzione, 'execute') or has_function_privilege('authenticated', v_funzione, 'execute') then
      raise exception 'Il permesso su % è ancora aperto.', v_funzione using errcode = '55000';
    end if;
  end loop;
  foreach v_funzione in array array_remove(array[v_ingresso, v_controllo], null) loop
    if not has_function_privilege('service_role', v_funzione, 'execute') then
      raise exception 'Il servizio non può più chiamare %.', v_funzione using errcode = '55000';
    end if;
  end loop;
end
$chiudi$;
