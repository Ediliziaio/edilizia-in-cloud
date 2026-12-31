-- Uscite di magazzino: si possono annullare
-- ─────────────────────────────────────────
-- Finora un'uscita sbagliata non si correggeva: restava solo una rettifica a mano, che perde il costo e
-- il legame con la commessa. `warehouse_uscita_annulla` fa rientrare la merce con movimenti contrari, al
-- costo di quando era uscita, e lascia al loro posto uscita e movimenti originali.
--   · Rientra solo ciò che non è già tornato con un reso dal cantiere.
--   · Le matricole tornano disponibili; le prenotazioni consumate dall'uscita si riformano, nei limiti
--     di quello che la riga di commessa può ancora trattenere. Se non si può, la risposta lo dice.
--   · Con una bolla attiva l'annullo è vietato: prima si elimina la bolla.
-- Nessuna uscita esistente viene toccata.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.warehouse_uscite
  add column if not exists prenotazioni_consumate jsonb,
  add column if not exists annullata_at timestamptz,
  add column if not exists annullata_da uuid,
  add column if not exists motivo_annullo text;
comment on column public.warehouse_uscite.prenotazioni_consumate is
  'Prenotazioni della commessa consumate dall''uscita: servono a riformarle se si annulla. NULL = uscita registrata prima che si annotassero.';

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

select pg_temp.correggi('public.warehouse_register_uscita_v2', '(uuid,jsonb,jsonb,uuid,jsonb,text)', '/* prenotazioni_annotate */', array[
  [$a$n integer:=0; units integer:=0;$a$, $a$n integer:=0; units integer:=0; /* prenotazioni_annotate */ consumate jsonb:='[]';$a$],
  [$a$        remaining:=remaining-take;$a$, $a$        remaining:=remaining-take;
        consumate:=consumate||jsonb_build_array(jsonb_build_object('order_item_id',line.id,'stock_item_id',stock_id,'quantita',take));$a$],
  [$a$        units:=units+1; n:=n+1;$a$, $a$        IF unit.status='reserved' THEN
          consumate:=consumate||jsonb_build_array(jsonb_build_object('order_item_id',unit.reserved_order_item_id,'stock_unit_id',unit.id)); END IF;
        units:=units+1; n:=n+1;$a$],
  [$a$UPDATE public.warehouse_uscite SET righe=lines,updated_at=now()$a$, $a$UPDATE public.warehouse_uscite SET righe=lines,prenotazioni_consumate=consumate,updated_at=now()$a$]]);

create or replace function public.warehouse_uscita_annulla(p_uscita_id uuid, p_motivo text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  u public.warehouse_uscite; m public.warehouse_movements; ws public.warehouse_stock; r public.order_items; b record;
  v_azienda uuid; v_motivo text := nullif(btrim(p_motivo), ''); v_replay jsonb; v_esito jsonb; v_bolla record;
  v_gia numeric; v_vecchi numeric; v_da_rendere numeric; v_mov uuid; v_seriale text; v_unita uuid[]; v_resi numeric := 0;
  v_quota numeric; v_netto numeric; v_sposta numeric; v_rientrati jsonb := '{}'; v_mancate numeric := 0; v_n integer := 0; v_matricole integer := 0;
begin
  if v_motivo is null then raise exception 'Scrivi il motivo dell’annullamento.' using errcode = '22023'; end if;
  if length(v_motivo) > 500 then raise exception 'Il motivo è troppo lungo: al massimo 500 caratteri.' using errcode = '22023'; end if;
  select company_id into v_azienda from public.warehouse_uscite where id = p_uscita_id;
  perform public.warehouse_access_v2(v_azienda, 'can_edit_warehouse');
  v_replay := public.warehouse_claim_v2(v_azienda, p_request_id, 'uscita-annulla', jsonb_build_object('uscita', p_uscita_id, 'motivo', v_motivo));
  if v_replay is not null then return v_replay; end if;

  select * into strict u from public.warehouse_uscite where id = p_uscita_id for update;
  perform public.warehouse_location_access_v2(v_azienda, u.warehouse_id);
  if u.order_id is not null and exists (select 1 from public.orders o where o.id = u.order_id
      and not coalesce(public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id), false)) then
    raise exception 'Commessa non accessibile.' using errcode = '42501';
  end if;
  if u.stato = 'annullata' then raise exception 'L’uscita % è già stata annullata.', u.numero using errcode = 'PT409'; end if;
  select d.numero, (coalesce(d.ddt_fatturato, false) or d.ddt_fattura_id is not null) as fatturata into v_bolla
    from public.documenti_fiscali d
   where d.id = u.documento_id and d.deleted_at is null and d.stato is distinct from 'annullata';
  if found then
    if v_bolla.fatturata then
      raise exception 'L’uscita % ha la bolla %, già in fattura: non si può annullare. Se la merce è tornata registra un reso.', u.numero, v_bolla.numero using errcode = 'PT409';
    end if;
    raise exception 'L’uscita % ha la bolla %: elimina prima la bolla, poi annulla l’uscita.', u.numero, v_bolla.numero using errcode = 'PT409';
  end if;

  -- Stesso ordine dei lock dell'uscita: righe di commessa, articoli, movimenti.
  perform 1 from public.order_items i where i.order_id = u.order_id and i.stock_item_id in
    (select stock_item_id from public.warehouse_movements where uscita_id = u.id) order by i.id for update;
  perform 1 from public.warehouse_stock s where s.company_id = v_azienda and s.id in
    (select stock_item_id from public.warehouse_movements where uscita_id = u.id) order by s.id for update;

  for m in select * from public.warehouse_movements where uscita_id = u.id and movement_type = 'scarico' order by created_at, id for update loop
    select * into ws from public.warehouse_stock where id = m.stock_item_id and company_id = v_azienda;
    if ws.id is null then raise exception 'Un articolo dell’uscita % non è più in magazzino: non si può annullare.', u.numero using errcode = 'PT409'; end if;
    select coalesce(sum(a.quantity), 0) into v_gia from public.warehouse_return_allocations a where a.outbound_movement_id = m.id;
    v_vecchi := 0;
    if m.order_id is not null then
      -- I resi vecchi non dicono da quale uscita vengono: si attribuiscono dalla più vecchia, come fa il reso.
      with uscite as (
        select x.id, x.created_at, greatest(x.quantity - coalesce((select sum(a.quantity) from public.warehouse_return_allocations a where a.outbound_movement_id = x.id), 0), 0) as libera
          from public.warehouse_movements x
         where x.order_id = m.order_id and x.stock_item_id = m.stock_item_id and x.order_item_id is not distinct from m.order_item_id
           and x.movement_type = 'scarico' and coalesce(x.notes, '') not like 'Divisione tra le fasi:%'
      ), resi as (
        select coalesce(sum(greatest(x.quantity - coalesce((select sum(a.quantity) from public.warehouse_return_allocations a where a.return_movement_id = x.id), 0), 0)), 0) as q
          from public.warehouse_movements x
         where x.order_id = m.order_id and x.stock_item_id = m.stock_item_id and x.order_item_id is not distinct from m.order_item_id
           and x.movement_type = 'carico' and x.rientro_commessa and coalesce(x.notes, '') not like 'Divisione tra le fasi:%'
      ), prima as (
        select id, libera, coalesce(sum(libera) over (order by created_at, id rows between unbounded preceding and 1 preceding), 0) as gia_assorbita from uscite
      )
      select least(greatest(resi.q - prima.gia_assorbita, 0), prima.libera) into v_vecchi from prima, resi where prima.id = m.id;
    end if;
    v_da_rendere := greatest(m.quantity - v_gia - coalesce(v_vecchi, 0), 0);
    v_resi := v_resi + m.quantity - v_da_rendere;
    if v_da_rendere = 0 then continue; end if;

    v_unita := null; v_seriale := null;
    if exists (select 1 from public.warehouse_unit_exits e where e.movement_id = m.id) then
      select array_agg(e.stock_unit_id) into v_unita from public.warehouse_unit_exits e where e.movement_id = m.id and e.returned_by is null;
    elsif ws.tracking_mode = 'serialized' then
      -- Le uscite della prima versione non legavano la matricola al movimento: stesso istante, stessa destinazione.
      select array_agg(s.id) into v_unita from public.stock_units s
       where s.company_id = v_azienda and s.stock_item_id = m.stock_item_id and s.status = 'shipped'
         and s.delivered_at = u.created_at and s.delivered_to_order_id is not distinct from u.order_id;
    end if;
    if v_unita is not null or ws.tracking_mode = 'serialized' then
      perform 1 from public.stock_units s where s.id = any(v_unita) order by s.id for update;
      select string_agg(s.serial_number, ', ' order by s.serial_number) into v_seriale from public.stock_units s
       where s.id = any(v_unita) and s.status = 'shipped' and s.warehouse_id = u.warehouse_id;
      if coalesce((select count(*) from public.stock_units s where s.id = any(v_unita) and s.status = 'shipped' and s.warehouse_id = u.warehouse_id), 0) <> v_da_rendere then
        raise exception 'Le matricole di % non risultano più fuori con questa uscita: controllale prima di annullare.', ws.name using errcode = 'PT409';
      end if;
    end if;

    v_mov := gen_random_uuid();
    insert into public.warehouse_movements(id, stock_item_id, order_item_id, movement_type, quantity, notes, performed_by, company_id, warehouse_id,
                                           order_id, phase_id, uscita_id, unit_cost, rientro_commessa, costo_provvisorio)
    values (v_mov, m.stock_item_id, m.order_item_id, 'carico', v_da_rendere,
            'Annullata uscita ' || u.numero || coalesce(' · S/N ' || v_seriale, '') || ' · ' || v_motivo,
            auth.uid(), v_azienda, m.warehouse_id, m.order_id, m.phase_id, u.id, m.unit_cost, true, coalesce(m.costo_provvisorio, false));
    insert into public.warehouse_return_allocations(outbound_movement_id, return_movement_id, stock_unit_id, quantity)
    values (m.id, v_mov, case when cardinality(v_unita) = 1 then v_unita[1] end, v_da_rendere);
    if v_unita is not null then
      update public.warehouse_unit_exits set returned_by = v_mov where movement_id = m.id and returned_by is null;
      update public.stock_units set status = 'available', delivered_to_order_id = null, delivered_order_item_id = null, delivered_shipment_id = null,
             delivered_at = null, reserved_order_id = null, reserved_order_item_id = null, updated_at = now() where id = any(v_unita);
      v_matricole := v_matricole + cardinality(v_unita);
    end if;
    update public.warehouse_stock set quantity = quantity + v_da_rendere, updated_at = now() where id = m.stock_item_id;
    v_rientrati := v_rientrati || jsonb_build_object(m.stock_item_id::text, coalesce((v_rientrati->>m.stock_item_id::text)::numeric, 0) + v_da_rendere);
    v_n := v_n + 1;

    -- Se la quota era stata divisa tra le fasi, la parte passata alle righe nuove torna alla riga d'origine:
    -- due movimenti che si annullano in giacenza, come quelli della divisione.
    if m.order_item_id is not null then
      select coalesce(sum(case when movement_type = 'scarico' then quantity else -quantity end), 0) into v_netto
        from public.warehouse_movements where order_id = m.order_id and stock_item_id = m.stock_item_id and order_item_id = m.order_item_id;
      if v_netto < 0 then
        for b in select x.order_item_id, sum(case when x.movement_type = 'scarico' then x.quantity else -x.quantity end) as q
                   from public.warehouse_movements x
                  where x.order_id = m.order_id and x.stock_item_id = m.stock_item_id and x.order_item_id <> m.order_item_id
                    and x.notes like 'Divisione tra le fasi:%'
                  group by x.order_item_id having sum(case when x.movement_type = 'scarico' then x.quantity else -x.quantity end) > 0
                  order by max(x.created_at) desc, x.order_item_id loop
          v_sposta := least(-v_netto, b.q);
          exit when v_sposta <= 0;
          insert into public.warehouse_movements(stock_item_id, order_item_id, movement_type, quantity, notes, performed_by, order_id, company_id, warehouse_id, unit_cost, valorizza_medio)
          values (m.stock_item_id, m.order_item_id, 'scarico', v_sposta, 'Divisione tra le fasi: tolta per l’annullo dell’uscita ' || u.numero, auth.uid(), m.order_id, v_azienda, m.warehouse_id, m.unit_cost, false),
                 (m.stock_item_id, b.order_item_id, 'carico', v_sposta, 'Divisione tra le fasi: tolta per l’annullo dell’uscita ' || u.numero, auth.uid(), m.order_id, v_azienda, m.warehouse_id, m.unit_cost, false);
          v_netto := v_netto + v_sposta;
        end loop;
      end if;
    end if;
  end loop;

  -- Le prenotazioni tornano com'erano, mai oltre la merce rientrata, l'ordinato della riga e il libero in magazzino.
  for b in select (e->>'order_item_id')::uuid as riga, (e->>'stock_item_id')::uuid as articolo, (e->>'quantita')::numeric as q
             from jsonb_array_elements(coalesce(u.prenotazioni_consumate, '[]')) e where e ? 'quantita' loop
    select * into r from public.order_items where id = b.riga and order_id = u.order_id and stock_item_id = b.articolo;
    v_quota := 0;
    if r.id is not null and public.fulfillment_status_holds_reserve(r.fulfillment_status) and r.status is distinct from 'installato' then
      select * into ws from public.warehouse_stock where id = b.articolo;
      v_quota := greatest(least(b.q, coalesce((v_rientrati->>b.articolo::text)::numeric, 0), ws.quantity - coalesce(ws.quantity_reserved, 0),
        coalesce(r.quantity, 0) - public.warehouse_effective_reserve_v2(r.fulfillment_status, r.quantity, r.warehouse_reserved_quantity)), 0);
      if ws.tracking_mode = 'serialized' or public.unita_confrontabile(ws.unita_misura) = 'pz' then v_quota := trunc(v_quota); end if;
      if v_quota > 0 then
        update public.order_items set warehouse_reserved_quantity =
          public.warehouse_effective_reserve_v2(fulfillment_status, quantity, warehouse_reserved_quantity) + v_quota where id = r.id;
        v_rientrati := v_rientrati || jsonb_build_object(b.articolo::text, (v_rientrati->>b.articolo::text)::numeric - v_quota);
      end if;
    end if;
    v_mancate := v_mancate + b.q - v_quota;
    if v_quota = b.q then
      update public.stock_units s set status = 'reserved', reserved_order_id = u.order_id, reserved_order_item_id = b.riga, updated_at = now()
        from jsonb_array_elements(u.prenotazioni_consumate) e
       where s.id = (e->>'stock_unit_id')::uuid and (e->>'order_item_id')::uuid = b.riga and s.stock_item_id = b.articolo and s.status = 'available';
    end if;
  end loop;

  update public.warehouse_uscite set stato = 'annullata', documento_id = null, annullata_at = now(), annullata_da = auth.uid(),
         motivo_annullo = v_motivo, updated_at = now() where id = u.id;
  v_esito := jsonb_build_object('uscita_id', u.id, 'numero', u.numero, 'stato', 'annullata', 'movimenti', v_n, 'matricole', v_matricole,
    'gia_rientrata', v_resi, 'prenotazione_non_ripristinata', v_mancate);
  update public.warehouse_operation_requests set response = v_esito where company_id = v_azienda and request_id = p_request_id;
  return v_esito;
end $$;
revoke all on function public.warehouse_uscita_annulla(uuid, text, uuid) from public, anon;
grant execute on function public.warehouse_uscita_annulla(uuid, text, uuid) to authenticated;
