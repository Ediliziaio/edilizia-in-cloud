-- Uscite di magazzino e bolle: il costo non diventa mai il prezzo del cliente
-- ────────────────────────────────────────────────────────────────────────────
-- Il difetto. L'uscita scriveva nelle proprie righe il costo d'acquisto come `prezzo_unitario`; la bolla
-- le copiava tali e quali e la fattura nata dalla bolla lo proponeva come prezzo al cliente.
--
-- La regola. Il costo sta solo sul movimento (`warehouse_movements.unit_cost`). Le righe dell'uscita e
-- della bolla nascono senza importi, col prezzo da definire: la fattura non si emette finché manca.
--   1. Le due registrazioni (v2 e la vecchia) non scrivono più il costo nelle righe.
--   2. La bolla azzera gli importi anche per le uscite registrate prima.
--   3. Anche la bolla dei prelievi dal cantiere, che aveva già prezzo zero, lo segna da definire:
--      uno zero vero passerebbe in fattura.
-- Le uscite e le bolle già scritte non si toccano.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.righe_senza_prezzo(p_righe jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(r.value || '{"prezzo_unitario":0,"imponibile":0,"imposta":0,"totale_riga":0,"prezzo_da_definire":true}'::jsonb order by r.ordinality), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_righe, '[]'::jsonb)) with ordinality r
$$;
revoke all on function private.righe_senza_prezzo(jsonb) from public, anon;
grant execute on function private.righe_senza_prezzo(jsonb) to authenticated, service_role;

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

select pg_temp.correggi('public.warehouse_register_uscita_v2', '(uuid,jsonb,jsonb,uuid,jsonb,text)', '/* uscita_senza_costo */', array[[
  $a$'prezzo_unitario',item.unit_cost,'imponibile',qty*item.unit_cost,'aliquota_iva',coalesce(item.vat_rate,22)::text,'imposta',0,'totale_riga',qty*item.unit_cost$a$,
  $a$/* uscita_senza_costo */ 'prezzo_unitario',0,'imponibile',0,'aliquota_iva',coalesce(item.vat_rate,22)::text,'imposta',0,'totale_riga',0,'prezzo_da_definire',true$a$]]);

select pg_temp.correggi('public.register_warehouse_uscita', '(uuid,jsonb,jsonb,jsonb,text)', '/* uscita_senza_costo */', array[
  [$a$'prezzo_unitario', COALESCE(v_unit_cost, 0),$a$, $a$/* uscita_senza_costo */ 'prezzo_unitario', 0, 'prezzo_da_definire', true,$a$],
  [$a$'imponibile', COALESCE(v_unit_cost, 0) * v_qty,$a$, $a$'imponibile', 0,$a$],
  [$a$'totale_riga', COALESCE(v_unit_cost, 0) * v_qty$a$, $a$'totale_riga', 0$a$]]);

select pg_temp.correggi('public.create_ddt_from_uscita', '(uuid,jsonb)', '/* bolla_senza_costo */', array[[
  'v_snapshot, v_u.righe,', 'v_snapshot, /* bolla_senza_costo */ private.righe_senza_prezzo(v_u.righe),']]);

select pg_temp.correggi('public.prelievo_campo_genera_ddt', '(uuid)', '/* bolla_senza_costo */', array[[
  $a$'prezzo_unitario', 0, 'imponibile', 0,$a$, $a$/* bolla_senza_costo */ 'prezzo_da_definire', true, 'prezzo_unitario', 0, 'imponibile', 0,$a$]]);
