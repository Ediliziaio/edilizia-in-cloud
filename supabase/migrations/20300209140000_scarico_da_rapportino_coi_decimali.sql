-- Scarico dal rapportino: anche i decimali, nell'unità dell'articolo
-- ─────────────────────────────────────────────────────────────────
-- Metri, chili e litri non si potevano scaricare: solo pezzi interi. E una quantità scritta in un'altra
-- unità passava senza controllo. Ora i decimali sono ammessi, gli interi restano obbligatori per i pezzi,
-- e l'unità della quantità deve essere quella dell'articolo. Chi non la manda (una pagina rimasta aperta)
-- sta usando quella del rapportino.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- In produzione il corpo vero sta in due copie dietro l'involucro commerciale (commercial_raw_rpc_<oid>
-- e commercial_rls_rpc_<oid>): si correggono tutte e due. Si cambiano solo i pezzi indicati; se uno non
-- c'è esattamente una volta ci si ferma. Il segno, scritto dentro il corpo, permette di rilanciare.
create or replace function pg_temp.correggi(p_api text, p_argomenti text, p_segno text, p_pezzi text[][])
returns void language plpgsql as $correggi$
declare
  pubblica regprocedure := to_regprocedure(p_api || p_argomenti);
  suffisso text; firme regprocedure[]; firma regprocedure;
  vecchio text; nuovo text; lettore text; registrato text; i integer;
begin
  if pubblica is null then raise exception 'Funzione assente: %', p_api; end if;
  select substring(prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into suffisso from pg_proc where oid = pubblica;
  firme := case when suffisso is null then array[pubblica] else array[
    ('private.commercial_raw_rpc_' || suffisso || p_argomenti)::regprocedure,
    ('private.commercial_rls_rpc_' || suffisso || p_argomenti)::regprocedure] end;

  foreach firma in array firme loop
    select prosrc into strict vecchio from pg_proc where oid = firma;
    if position(p_segno in vecchio) > 0 then continue; end if;
    nuovo := vecchio;
    for i in 1 .. array_length(p_pezzi, 1) loop
      if length(nuovo) - length(replace(nuovo, p_pezzi[i][1], '')) <> length(p_pezzi[i][1]) then
        raise exception 'Versione inattesa di %: il punto % non c''è una volta sola', firma, i;
      end if;
      nuovo := replace(nuovo, p_pezzi[i][1], p_pezzi[i][2]);
    end loop;
    if position(p_segno in nuovo) = 0 then raise exception 'Manca il segno % in %', p_segno, firma; end if;
    execute replace(pg_get_functiondef(firma), vecchio, nuovo);
    if (select prosrc from pg_proc where oid = firma) is distinct from nuovo then
      raise exception 'Corpo non aggiornato per %', firma;
    end if;
    -- Chi legge gli importi delle commesse è registrato con l'impronta del corpo: si aggiorna solo
    -- se quella di prima è quella verificata. Qui non si legge nessun importo in più.
    if to_regclass('private.commessa_importi_lettori_verificati') is not null then
      select v.funzione, v.body_md5 into lettore, registrato
        from private.commessa_importi_lettori_verificati v
        join pg_proc p on p.oid = firma
        join pg_namespace n on n.oid = p.pronamespace
       where v.funzione = n.nspname || '.' || p.proname and v.body_md5 is not null;
      if found then
        if registrato <> md5(vecchio) then raise exception 'Il lettore % ha altre modifiche da verificare', lettore; end if;
        update private.commessa_importi_lettori_verificati
           set body_md5 = md5(nuovo), verificato_il = current_date,
               motivo = motivo || ' · ' || p_segno || ': nessuna nuova lettura di importi.'
         where funzione = lettore;
      end if;
    end if;
  end loop;

  -- Il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto.
  if suffisso is not null and to_regclass('private.commercial_rpc_versions') is not null then
    select prosrc into strict nuovo from pg_proc where oid = firme[1];
    update private.commercial_rpc_versions v
       set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12)
           || nuovo || E'$function$\n'
     where v.signature = replace(p_api, 'public.', '') || p_argomenti
       and strpos(v.original_definition, 'AS $function$') > 0;
  end if;
end $correggi$;

select pg_temp.correggi('public.materiali_scarica_magazzino', '(uuid,jsonb)', '/* unita_e_decimali */', array[
  [$a$(e->>'quantita')::numeric as q$a$, $a$(e->>'quantita')::numeric as q, nullif(btrim(e->>'unita'), '') as unita$a$],
  [$a$v_riga.q <= 0 or v_riga.q <> trunc(v_riga.q) then
      raise exception 'Il magazzino conta pezzi interi: controlla la quantità di %', v_mat.nome$a$, $a$v_riga.q <= 0 or v_riga.q::text in ('NaN', 'Infinity') then /* unita_e_decimali */
      raise exception 'Controlla la quantità di %', v_mat.nome$a$],
  [$a$    if ws.id is null then raise exception 'Scegli il prodotto di magazzino per %', v_mat.nome using errcode = '22023'; end if;$a$,
   $a$    if ws.id is null then raise exception 'Scegli il prodotto di magazzino per %', v_mat.nome using errcode = '22023'; end if;
    if coalesce(v_riga.unita, nullif(btrim(v_mat.unita), '')) is not null
       and public.ddt_unita(public.unita_confrontabile(coalesce(v_riga.unita, v_mat.unita))) is distinct from public.ddt_unita(public.unita_confrontabile(ws.unita_misura)) then
      raise exception '% si conta in %: scrivi la quantità in quell''unità, non in %', ws.name, coalesce(nullif(btrim(ws.unita_misura), ''), 'pz'),
        coalesce(v_riga.unita, v_mat.unita) using errcode = '22023';
    end if;
    if public.unita_confrontabile(ws.unita_misura) = 'pz' and v_riga.q <> trunc(v_riga.q) then
      raise exception '% si conta a pezzi interi: controlla la quantità', ws.name using errcode = '22023';
    end if;$a$]]);
