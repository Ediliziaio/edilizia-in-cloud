-- La merce prenotata per una commessa si preleva per quella commessa
-- ─────────────────────────────────────────────────────────────────
-- Il difetto. Prelievo dal cantiere e rendiconto guardavano solo il disponibile, che è al netto di ogni
-- prenotazione: la merce messa da parte per il cantiere era proprio quella che il cantiere non poteva
-- prendere. Lo scarico dal rapportino, al contrario, non guardava le prenotazioni e portava via anche
-- quella delle altre commesse.
--
-- La regola, la stessa dell'uscita dal magazzino: per una commessa è disponibile il libero più il proprio
-- prenotato, e chi preleva consuma prima la propria prenotazione. I lock seguono lo stesso ordine:
-- righe di commessa, poi articoli.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.magazzino_disponibile_per(p_stock uuid, p_order uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select greatest(0, coalesce(s.quantity, 0) - coalesce(s.quantity_reserved, 0) + case when p_order is null then 0 else coalesce((
      select sum(public.warehouse_effective_reserve_v2(r.fulfillment_status, r.quantity, r.warehouse_reserved_quantity))
        from public.order_items r where r.order_id = p_order and r.stock_item_id = s.id), 0) end)
    from public.warehouse_stock s where s.id = p_stock
$$;
revoke all on function private.magazzino_disponibile_per(uuid, uuid) from public, anon;
grant execute on function private.magazzino_disponibile_per(uuid, uuid) to authenticated, service_role;

-- Prima la riga indicata, poi le altre della commessa. Il trigger delle prenotazioni libera il delta.
create or replace function private.magazzino_consuma_prenotazione(p_order uuid, p_stock uuid, p_quantita numeric, p_riga uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.order_items; v_resta numeric := p_quantita; v_trattenuto numeric; v_prendi numeric;
begin
  if p_order is null then return; end if;
  for r in select * from public.order_items where order_id = p_order and stock_item_id = p_stock
            order by (id is not distinct from p_riga) desc, id for update loop
    exit when v_resta <= 0;
    v_trattenuto := public.warehouse_effective_reserve_v2(r.fulfillment_status, r.quantity, r.warehouse_reserved_quantity);
    v_prendi := least(v_resta, v_trattenuto);
    if v_prendi > 0 then
      update public.order_items set warehouse_reserved_quantity = v_trattenuto - v_prendi where id = r.id;
      v_resta := v_resta - v_prendi;
    end if;
  end loop;
end $$;
revoke all on function private.magazzino_consuma_prenotazione(uuid, uuid, numeric, uuid) from public, anon, authenticated;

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

select pg_temp.correggi('public._prelievo_campo_scarica', '(uuid,uuid,uuid,jsonb,uuid,text)', '/* prenotato_proprio */', array[
  [$a$  set local lock_timeout = '3s';$a$, $a$  set local lock_timeout = '3s';
  perform 1 from public.order_items i where i.order_id = p_order and i.stock_item_id in
    (select (e->>'stock_item_id')::uuid from jsonb_array_elements(p_righe) e) order by i.id for update; /* prenotato_proprio */$a$],
  [$a$    if coalesce(v_stock.quantity_available, v_stock.quantity, 0) < v_qta then$a$, $a$    if private.magazzino_disponibile_per(v_stock.id, p_order) < v_qta then$a$],
  [$a$        v_stock.name, coalesce(v_stock.quantity_available, v_stock.quantity, 0), v_qta;$a$, $a$        v_stock.name, private.magazzino_disponibile_per(v_stock.id, p_order), v_qta;$a$],
  [$a$    update public.warehouse_stock set quantity = quantity - v_qta$a$, $a$    perform private.magazzino_consuma_prenotazione(p_order, v_stock.id, v_qta);
    update public.warehouse_stock set quantity = quantity - v_qta$a$]]);

select pg_temp.correggi('private.campo_magazzino_preleva', '(uuid,uuid,uuid,jsonb,text,uuid)', '/* prenotato_proprio */', array[[
  $a$r.qta <= coalesce(s.quantity_available, s.quantity, 0);$a$, $a$r.qta <= private.magazzino_disponibile_per(s.id, p_cantiere); /* prenotato_proprio */$a$]]);

select pg_temp.correggi('private.sincronizza_prelievi_rendiconto', '(uuid)', '/* prenotato_proprio */', array[
  [$a$  for s in select * from public.warehouse_stock where company_id=azienda and id in ($a$, $a$  perform 1 from public.order_items i where i.order_id=g.order_id and i.stock_item_id in ( /* prenotato_proprio */
    select prelievo_stock_id from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=doc) order by i.id for update;
  for s in select * from public.warehouse_stock where company_id=azienda and id in ($a$],
  [$a$    if x.delta>0 and s.quantity-coalesce(s.quantity_reserved,0)<x.delta then$a$, $a$    if x.delta>0 and private.magazzino_disponibile_per(s.id,g.order_id)<x.delta then$a$],
  [$a$    insert into public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,order_id,$a$, $a$    if x.delta>0 then perform private.magazzino_consuma_prenotazione(g.order_id,s.id,x.delta); end if;
    insert into public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,order_id,$a$]]);

select pg_temp.correggi('public.materiali_scarica_magazzino', '(uuid,jsonb)', '/* prenotato_proprio */', array[
  [$a$  for v_riga in select (e->>'rapportino_id')::uuid as rid,$a$, $a$  perform 1 from public.order_items i where i.order_id = p_order_id and i.stock_item_id in /* prenotato_proprio */
    (select nullif(e->>'stock_item_id', '')::uuid from jsonb_array_elements(p_righe) e) order by i.id for update;
  for v_riga in select (e->>'rapportino_id')::uuid as rid,$a$],
  [$a$    if coalesce(ws.quantity, 0) < v_riga.q then$a$, $a$    if private.magazzino_disponibile_per(ws.id, p_order_id) < v_riga.q then$a$],
  [$a$ws.name, coalesce(ws.quantity, 0), v_riga.q using$a$, $a$ws.name, private.magazzino_disponibile_per(ws.id, p_order_id), v_riga.q using$a$],
  [$a$    update public.warehouse_stock set quantity = quantity - v_riga.q$a$, $a$    perform private.magazzino_consuma_prenotazione(p_order_id, ws.id, v_riga.q, v_riga.riga_computo);
    update public.warehouse_stock set quantity = quantity - v_riga.q$a$]]);

-- Dal telefono: ciò che è messo da parte per il cantiere scelto. L'elenco normale mostra solo il libero.
create or replace function private.campo_magazzino_prenotati(p_azienda uuid, p_cantiere uuid)
returns table(id uuid, name text, description text, internal_code text, unita_misura text, disponibile numeric, warehouse_id uuid, magazzino text, ubicazione text, prenotato numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.campo_magazzino_livello(p_azienda) <> 'prelievi' or not exists (select 1 from public.orders o
      where o.id = p_cantiere and o.company_id = p_azienda and o.deleted_at is null and public.campo_lavoro_su_commessa(o.id)) then
    raise exception 'Prelievi non autorizzati' using errcode = '42501';
  end if;
  return query
    select s.id, s.name, s.description, s.internal_code, s.unita_misura, private.magazzino_disponibile_per(s.id, p_cantiere),
           s.warehouse_id, w.name, nullif(btrim(z.name), ''), least(r.q, s.quantity)
      from (select i.stock_item_id, sum(public.warehouse_effective_reserve_v2(i.fulfillment_status, i.quantity, i.warehouse_reserved_quantity)) q
              from public.order_items i where i.order_id = p_cantiere and i.stock_item_id is not null group by i.stock_item_id) r
      join public.warehouse_stock s on s.id = r.stock_item_id and s.company_id = p_azienda
      left join public.warehouses w on w.id = s.warehouse_id
      left join public.warehouse_sections z on z.id = s.section_id and z.company_id = p_azienda
     where r.q > 0 and s.tracking_mode is distinct from 'serialized' and private.campo_magazzino_ubicazione(p_azienda, s.warehouse_id)
     order by s.name, s.id;
end $$;
revoke all on function private.campo_magazzino_prenotati(uuid, uuid) from public, anon;
grant execute on function private.campo_magazzino_prenotati(uuid, uuid) to authenticated;
create or replace function public.campo_magazzino_prenotati(p_azienda uuid, p_cantiere uuid)
returns table(id uuid, name text, description text, internal_code text, unita_misura text, disponibile numeric, warehouse_id uuid, magazzino text, ubicazione text, prenotato numeric)
language sql stable set search_path = '' as $$ select * from private.campo_magazzino_prenotati(p_azienda, p_cantiere) $$;
revoke all on function public.campo_magazzino_prenotati(uuid, uuid) from public, anon;
grant execute on function public.campo_magazzino_prenotati(uuid, uuid) to authenticated;
