-- commessa_salva: «Sede operativa» si poteva scegliere solo alla creazione
-- (CreateOrder, v8.6.42) e in Modifica Commessa non era né mostrata né
-- scrivibile: sede_id non è nella whitelist di commessa_salva (c_ammesse) né
-- nell'UPDATE, quindi anche forzando il campo da console sarebbe stato un
-- no-op silenzioso (09/12/2026). La funzione vera oggi vive, offuscata dalla
-- riscrittura RLS, dietro due nomi con un suffisso numerico (es.
-- private.commercial_rls_rpc_603538, private.commercial_raw_rpc_603538):
-- quel suffisso NON è stabile fra un ambiente e l'altro (un ricalcolo da zero
-- delle migrazioni ne sceglie uno diverso — provato: il controllo CI
-- «Complete offline database reconstruction», che rigioca tutte le
-- migrazioni in un database vuoto, falliva con «function ... does not
-- exist» perché il nome letterale letto in produzione non esiste nel
-- database ricostruito). Si trovano quindi per schema+prefisso+firma+un
-- frammento del corpo (il messaggio «commessa_salva:»), mai per nome fisso.
set local lock_timeout = '3s';

do $patch$
declare
  v_ancora_lista constant text := $$'materials_location','work_lat','work_lng','tetto_importo','riferimento_committente'$$;
  v_nuova_lista  constant text := $$'materials_location','work_lat','work_lng','tetto_importo','riferimento_committente','sede_id'$$;
  v_ancora_set constant text := 'tetto_importo = n.tetto_importo, riferimento_committente = n.riferimento_committente,';
  v_nuovo_set  constant text := 'tetto_importo = n.tetto_importo, riferimento_committente = n.riferimento_committente, sede_id = n.sede_id,';
  r record;
  v_def text;
  v_trovate integer := 0;
begin
  for r in
    select p.oid, n.nspname, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where p.proname ~ '^commercial_(rls|raw)_rpc_[0-9]+$'
       and p.prosrc ilike '%commessa_salva:%'
  loop
    v_trovate := v_trovate + 1;
    v_def := pg_get_functiondef(r.oid);
    if position('''sede_id''' in v_def) > 0 then
      continue; -- già patchata in un run precedente
    end if;
    if position(v_ancora_lista in v_def) = 0 then
      raise exception 'commessa_salva (%.%): ancora lista campi non trovata, patch non applicata', r.nspname, r.proname;
    end if;
    if position(v_ancora_set in v_def) = 0 then
      raise exception 'commessa_salva (%.%): ancora UPDATE SET non trovata, patch non applicata', r.nspname, r.proname;
    end if;
    v_def := replace(v_def, v_ancora_lista, v_nuova_lista);
    v_def := replace(v_def, v_ancora_set, v_nuovo_set);
    execute v_def;
  end loop;
  if v_trovate <> 2 then
    raise exception 'commessa_salva: attese 2 funzioni (rls/raw), trovate %', v_trovate;
  end if;
end
$patch$;
