-- commessa_salva: «Sede operativa» si poteva scegliere solo alla creazione
-- (CreateOrder, v8.6.42) e in Modifica Commessa non era né mostrata né
-- scrivibile: sede_id non è nella whitelist di commessa_salva (c_ammesse) né
-- nell'UPDATE, quindi anche forzando il campo da console sarebbe stato un
-- no-op silenzioso (09/12/2026). La funzione vera oggi vive, obfuscata dalla
-- riscrittura RLS, in private.commercial_rls_rpc_603538 (percorso
-- authenticated) e private.commercial_raw_rpc_603538 (percorso legacy/anon
-- guard): si patcha il testo vivo di entrambe, idempotente.
set local lock_timeout = '3s';

do $patch$
declare
  v_def text;
  v_ancora_lista constant text := $$'materials_location','work_lat','work_lng','tetto_importo','riferimento_committente'$$;
  v_nuova_lista  constant text := $$'materials_location','work_lat','work_lng','tetto_importo','riferimento_committente','sede_id'$$;
  v_ancora_set constant text := 'tetto_importo = n.tetto_importo, riferimento_committente = n.riferimento_committente,';
  v_nuovo_set  constant text := 'tetto_importo = n.tetto_importo, riferimento_committente = n.riferimento_committente, sede_id = n.sede_id,';
  v_funzioni text[] := array[
    'private.commercial_rls_rpc_603538(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)',
    'private.commercial_raw_rpc_603538(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)'
  ];
  v_fn text;
begin
  foreach v_fn in array v_funzioni loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if position(v_ancora_lista in v_def) = 0 then
      if position('''sede_id''' in v_def) > 0 then
        continue; -- già patchata in un run precedente
      end if;
      raise exception 'commessa_salva (%): ancora lista campi non trovata, patch non applicata', v_fn;
    end if;
    if position(v_ancora_set in v_def) = 0 then
      raise exception 'commessa_salva (%): ancora UPDATE SET non trovata, patch non applicata', v_fn;
    end if;
    v_def := replace(v_def, v_ancora_lista, v_nuova_lista);
    v_def := replace(v_def, v_ancora_set, v_nuovo_set);
    execute v_def;
  end loop;
end
$patch$;
