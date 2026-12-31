-- Articoli a matricola: dal cantiere e dal rapportino non escono senza dire quale
-- ───────────────────────────────────────────────────────────────────────────────
-- Prelievo dal cantiere e scarico dal rapportino scalavano la giacenza di un articolo a matricola senza
-- chiederla: le unità restavano tutte «disponibili» e i conti non tornavano più. Lì la matricola non si
-- può scegliere: ci si ferma e si rimanda all'uscita dal Magazzino.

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

select pg_temp.correggi('public._prelievo_campo_scarica', '(uuid,uuid,uuid,jsonb,uuid,text)', '/* matricola_obbligatoria */', array[[
  $a$    if not found then raise exception 'Articolo non trovato in magazzino'; end if;$a$,
  $a$    if not found then raise exception 'Articolo non trovato in magazzino'; end if;
    if v_stock.tracking_mode = 'serialized' then /* matricola_obbligatoria */
      raise exception '% ha le matricole: l''ufficio registra l''uscita dal Magazzino, dove si scelgono', v_stock.name using errcode = '22023';
    end if;$a$]]);

select pg_temp.correggi('private.campo_magazzino_preleva', '(uuid,uuid,uuid,jsonb,text,uuid)', '/* matricola_obbligatoria */', array[
  [$a$  v_configurato boolean;$a$, $a$  v_configurato boolean;
  v_matricola text; /* matricola_obbligatoria */$a$],
  [$a$  if v_numero <> jsonb_array_length(p_righe) then$a$, $a$  select s.name into v_matricola from jsonb_array_elements(v_righe) r
    join public.warehouse_stock s on s.id = (r->>'stock_item_id')::uuid where s.tracking_mode = 'serialized' limit 1;
  if found then
    raise exception '% ha le matricole: l''ufficio registra l''uscita dal Magazzino, dove si scelgono', v_matricola using errcode = '22023';
  end if;
  if v_numero <> jsonb_array_length(p_righe) then$a$]]);

select pg_temp.correggi('public.materiali_scarica_magazzino', '(uuid,jsonb)', '/* matricola_obbligatoria */', array[[
  $a$    if private.magazzino_disponibile_per(ws.id, p_order_id) < v_riga.q then$a$,
  $a$    if ws.tracking_mode = 'serialized' then /* matricola_obbligatoria */
      raise exception '% ha le matricole: registra l''uscita dal Magazzino, dove si scelgono', ws.name using errcode = '22023';
    end if;
    if private.magazzino_disponibile_per(ws.id, p_order_id) < v_riga.q then$a$]]);

-- Il telefono deve saperlo prima: senza questo elenco l'articolo si aggiunge e il prelievo torna indietro.
create or replace function private.campo_magazzino_a_matricola(p_azienda uuid)
returns table(id uuid) language sql stable security definer set search_path = '' as $$
  select s.id from public.warehouse_stock s
   where s.company_id = p_azienda and s.tracking_mode = 'serialized'
     and private.campo_magazzino_livello(p_azienda) <> 'nessuno' and private.campo_magazzino_ubicazione(p_azienda, s.warehouse_id)
   order by s.id
$$;
revoke all on function private.campo_magazzino_a_matricola(uuid) from public, anon;
grant execute on function private.campo_magazzino_a_matricola(uuid) to authenticated;
create or replace function public.campo_magazzino_a_matricola(p_azienda uuid)
returns table(id uuid) language sql stable set search_path = '' as $$ select * from private.campo_magazzino_a_matricola(p_azienda) $$;
revoke all on function public.campo_magazzino_a_matricola(uuid) from public, anon;
grant execute on function public.campo_magazzino_a_matricola(uuid) to authenticated;
