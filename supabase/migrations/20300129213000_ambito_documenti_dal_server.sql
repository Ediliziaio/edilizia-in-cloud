-- Documenti di commessa registrati dal server: dicono chi li può leggere (24/12/2026).
--
-- order_attachments.access_scope vale 'riservato' se non lo si indica, e 'riservato' lo leggono solo gli
-- amministratori. Due funzioni non lo indicavano: gli allegati della bozza di Silvio (commessa_bozza_allega) e i
-- documenti della variante (variation_workflow_commit). Da qui:
--   · le varianti hanno gli importi: 'vendita';
--   · gli allegati della bozza arrivano con l'ambito deciso dal nome e dal tipo del documento (campo «ambito»), limitato
--     ai diritti di chi scrive. Senza il campo, o da un'app vecchia: 'vendita'.
-- I documenti già salvati non si toccano. Idempotente. Scrive due funzioni e una riga di registro: nessuna riga di dati.
--
-- RITORNO INDIETRO: rimettere in raw, rls e variation_workflow_commit il testo «vecchio» al posto del «nuovo», lo stesso
-- in commercial_rpc_versions, e poi drop function private.ambito_documento_consentito(uuid,text). L'app nuova funziona
-- anche col database di prima: il campo «ambito» viene ignorato.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── 1. L'ambito che chi scrive può dare ─────────────────────────────────────────────────────────────────────────
-- La stessa regola di ambitoConsentito (src/lib/commesse/ambitoDocumento.ts): l'ambito voluto e, se chi scrive non lo
-- vede, il primo più largo che vede. 'riservato' si allarga al massimo a 'costi': oltre si rifiuta.
create or replace function private.ambito_documento_consentito(p_order uuid, p_voluto text)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := coalesce(nullif(btrim(p_voluto), ''), 'vendita');
begin
  if v not in ('operativo', 'vendita', 'costi', 'riservato') then
    raise exception 'Ambito del documento non valido.' using errcode = '22023';
  end if;
  if v = 'operativo' or coalesce(private.office_attachment_allowed(p_order, v), false) then return v; end if;
  if v = 'riservato' then
    if coalesce(private.office_attachment_allowed(p_order, 'costi'), false) then return 'costi'; end if;
    raise exception 'Questo documento contiene i conti dell''azienda: lo può aggiungere solo chi vede i costi, o un amministratore.' using errcode = '42501';
  end if;
  if v = 'costi' and coalesce(private.office_attachment_allowed(p_order, 'vendita'), false) then return 'vendita'; end if;
  return 'operativo';
end
$function$;
revoke all on function private.ambito_documento_consentito(uuid, text) from public, anon;
grant execute on function private.ambito_documento_consentito(uuid, text) to authenticated, service_role;

-- ── 2. Gli allegati della bozza di Silvio ───────────────────────────────────────────────────────────────────────
do $bozza$
declare
  argomenti constant text := '(uuid,jsonb)';
  vecchie_colonne constant text := 'file_size, uploaded_by, visible_to_customer)';
  nuove_colonne constant text := 'file_size, uploaded_by, visible_to_customer, access_scope)';
  vecchi_valori constant text := 'auth.uid(), false);';
  nuovi_valori constant text := 'auth.uid(), false, private.ambito_documento_consentito(b.order_id, a->>''ambito''));';
  ingresso constant regprocedure := ('public.commessa_bozza_allega' || argomenti)::regprocedure;
  numero text;
  copie regprocedure[];
  copia regprocedure;
  prima record;
  dopo record;
  corpo text;
  corpo_ufficiale text;
begin
  -- Dietro il controllo commerciale il corpo sta in due copie, con un numero diverso in ogni database: lo dice l'ingresso.
  select substring(p.prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into numero
    from pg_catalog.pg_proc p where p.oid = ingresso;
  if numero is null then
    copie := array[ingresso];
  else
    -- La copia ufficiale è la prima: è quella da cui si riscrive il registro.
    copie := array[('private.commercial_raw_rpc_' || numero || argomenti)::regprocedure];
    if to_regprocedure('private.commercial_rls_rpc_' || numero || argomenti) is not null then
      copie := copie || to_regprocedure('private.commercial_rls_rpc_' || numero || argomenti);
    end if;
  end if;

  foreach copia in array copie loop
    select * into strict prima from pg_catalog.pg_proc where oid = copia;
    corpo := prima.prosrc;
    if position(nuovi_valori in corpo) = 0 then
      if cardinality(string_to_array(corpo, vecchie_colonne)) <> 2 or cardinality(string_to_array(corpo, vecchi_valori)) <> 2 then
        raise exception 'Versione inattesa di %: il punto da correggere non c''è una volta sola.', copia using errcode = '55000';
      end if;
      corpo := replace(replace(corpo, vecchie_colonne, nuove_colonne), vecchi_valori, nuovi_valori);
      execute replace(pg_get_functiondef(copia), prima.prosrc, corpo);
      select * into strict dopo from pg_catalog.pg_proc where oid = copia;
      if dopo.prosrc is distinct from corpo
         or row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
            is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
      then raise exception 'Contratto di % alterato.', copia using errcode = '55000'; end if;
    end if;
    corpo_ufficiale := coalesce(corpo_ufficiale, corpo);
  end loop;

  -- Il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto.
  if numero is not null and to_regclass('private.commercial_rpc_versions') is not null then
    update private.commercial_rpc_versions v
       set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12)
           || corpo_ufficiale || E'$function$\n'
     where v.signature = 'commessa_bozza_allega' || argomenti
       and strpos(v.original_definition, 'AS $function$') > 0 and strpos(v.original_definition, corpo_ufficiale) = 0;
  end if;
end
$bozza$;

-- ── 3. I documenti della variante: il PDF, gli allegati del modello e la copia caricata ─────────────────────────
do $variante$
declare
  vecchie_colonne constant text := 'file_size,uploaded_by,visible_to_customer)';
  nuove_colonne constant text := 'file_size,uploaded_by,visible_to_customer,access_scope)';
  vecchi_valori constant text := ',p_actor,false)';
  nuovi_valori constant text := ',p_actor,false,''vendita'')';
  funzione constant regprocedure := 'public.variation_workflow_commit(text,uuid,uuid,uuid,integer,jsonb)'::regprocedure;
  prima record;
  dopo record;
  corpo text;
begin
  select * into strict prima from pg_catalog.pg_proc where oid = funzione;
  corpo := prima.prosrc;
  if position(nuovi_valori in corpo) = 0 then
    if cardinality(string_to_array(corpo, vecchie_colonne)) <> 4 or cardinality(string_to_array(corpo, vecchi_valori)) <> 4 then
      raise exception 'Versione inattesa di %: gli inserimenti da correggere non sono tre.', funzione using errcode = '55000';
    end if;
    corpo := replace(replace(corpo, vecchie_colonne, nuove_colonne), vecchi_valori, nuovi_valori);
    execute replace(pg_get_functiondef(funzione), prima.prosrc, corpo);
    select * into strict dopo from pg_catalog.pg_proc where oid = funzione;
    if dopo.prosrc is distinct from corpo
       or row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
          is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
    then raise exception 'Contratto di % alterato.', funzione using errcode = '55000'; end if;
  end if;
end
$variante$;
