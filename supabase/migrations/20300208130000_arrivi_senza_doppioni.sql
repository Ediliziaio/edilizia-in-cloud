-- Magazzino, ingressi: la stessa consegna entra una volta sola, da qualunque strada arrivi.
--
-- 1. Le ricezioni fatte con lo scanner dell'ordine non hanno request_id: la conferma della bolla
--    non le vedeva e caricava la merce una seconda volta. Ora contano tutte le ricezioni che hanno
--    un movimento di magazzino. request_id resta com'è: costi, fatture e prenotazioni della commessa
--    lo usano per distinguere la «ricezione senza bolla», e qui non cambiano.
-- 2. Carico libero, scanner ordine, ordine senza bolla e bolla si controllano a vicenda con due
--    trigger. Se la stessa merce è entrata da poco per un'altra strada la registrazione si ferma,
--    e passa solo quando la persona dichiara che è un'altra consegna (arrivo_distinto).
-- 3. Il codice del fornitore non diventa più il codice interno dell'articolo creato dalla bolla.
-- 4. Unità e prezzo letti da email e WhatsApp arrivano sulla riga della bolla.
--
-- Non cambia giacenze, movimenti né costi esistenti.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Le conferme hanno due corpi gemelli (commercial_raw_* e commercial_rls_*): si corregge ogni
-- funzione viva che contiene il segno. Se il punto atteso non c'è la migrazione si ferma.
do $migra$
declare
  p record; m record; trovate integer; testo text;
begin
  for m in select * from (values
    ('RICEZIONE_AUTONOMA_QUOTE_V1',
      'AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL',
      'AND (s.request_id IS NOT NULL OR s.movimento_id IS NOT NULL) AND s.ddt_ricezione_id IS NULL'),
    ('RICEZIONE_AUTONOMA_DDT_LEGACY_GUARD',
      'AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL',
      'AND (s.request_id IS NOT NULL OR s.movimento_id IS NOT NULL) AND s.ddt_ricezione_id IS NULL'),
    ('Verifica le ricezioni precedenti e usa la conferma DDT per riga.',
      'AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL',
      'AND (s.request_id IS NOT NULL OR s.movimento_id IS NOT NULL) AND s.ddt_ricezione_id IS NULL'),
    -- Candidati da collegare: il movimento è già richiesto subito dopo.
    ('AND s.ddt_ricezione_id IS NULL AND s.movimento_id IS NOT NULL AND s.warehouse_id IS NOT NULL',
      'AND s.purchase_order_id=po.id AND s.request_id IS NOT NULL',
      'AND s.purchase_order_id=po.id'),
    ('Verifica prima le ricezioni senza documento',
      'and x.request_id is not null and x.ddt_ricezione_id is null',
      'and (x.request_id is not null or x.movimento_id is not null) and x.ddt_ricezione_id is null'),
    -- Anche una ricezione da scanner si collega alla bolla, o si dichiara un'altra consegna.
    ('La ricezione non ha un movimento autonomo verificabile.',
      'rec.warehouse_id IS NULL OR rec.request_id IS NULL',
      'rec.warehouse_id IS NULL'),
    ('Indica perché questa ricezione riguarda una consegna diversa.',
      'company_id=d.company_id AND request_id IS NOT NULL AND ddt_ricezione_id IS NULL FOR UPDATE',
      'company_id=d.company_id AND (request_id IS NOT NULL OR movimento_id IS NOT NULL) AND ddt_ricezione_id IS NULL FOR UPDATE'),
    -- La quantità già ricevuta che la persona ha visto vale anche per lo scanner, quando la manda.
    ('La riga è cambiata: aggiorna la proposta prima di confermare.',
      'IF nullif(current_setting(''app.oda_received_request'',true),'''') IS NOT NULL AND
       (item.quantity IS NULL',
      'IF (nullif(current_setting(''app.oda_received_request'',true),'''') IS NOT NULL OR scan ? ''expected_received'') AND
       (item.quantity IS NULL'),
    -- Articolo creato dalla bolla: prima lo si cerca col codice di QUEL fornitore, poi fra le sue
    -- consegne precedenti nello stesso magazzino.
    ('RICEZIONE_AUTONOMA_QUOTE_V1',
      '    ws:=null;
    if nullif(btrim(r.codice_articolo),'''') is not null then',
      '    ws:=null;
    /* CODICE_FORNITORE_SEPARATO_V1 */
    if nullif(btrim(r.codice_articolo),'''') is not null and d.supplier_id is not null then
     select s.* into ws from public.warehouse_supplier_codes sc join public.warehouse_stock s on s.id=sc.stock_id and s.company_id=sc.company_id
      where sc.company_id=d.company_id and sc.supplier_id=d.supplier_id and sc.attivo and lower(sc.code)=lower(btrim(r.codice_articolo))
        and s.warehouse_id=v_wh and public.ddt_unita(s.unita_misura)=v_unita and coalesce(s.tracking_mode,'''')<>''serialized''
      limit 1 for update of s;
     if ws.id is null and not exists(select 1 from public.warehouse_supplier_codes sc where sc.company_id=d.company_id and sc.supplier_id=d.supplier_id
         and not sc.attivo and lower(sc.code)=lower(btrim(r.codice_articolo))) then
      select s.* into ws from public.warehouse_stock s
       where s.company_id=d.company_id and s.warehouse_id=v_wh and public.ddt_unita(s.unita_misura)=v_unita and coalesce(s.tracking_mode,'''')<>''serialized''
         and exists(select 1 from public.ddt_consegne c0 join public.ddt_righe r0 on r0.id=c0.riga_id join public.ddt_ricezione d0 on d0.id=r0.ddt_ricezione_id
                     where c0.company_id=d.company_id and c0.stock_item_id=s.id and c0.tipo=''ingresso'' and d0.supplier_id=d.supplier_id
                       and lower(btrim(r0.codice_articolo))=lower(btrim(r.codice_articolo)))
       order by s.id limit 1 for update;
     end if;
    end if;
    if ws.id is null and nullif(btrim(r.codice_articolo),'''') is not null then'),
    ('RICEZIONE_AUTONOMA_QUOTE_V1',
      '     if exists(select 1 from warehouse_stock s where s.company_id=d.company_id
               and (s.internal_code=r.codice_articolo or s.barcode=r.codice_articolo)) then
      raise exception ''Il codice % è già di un altro articolo di magazzino (altra unità, altro magazzino o a numeri di serie): scegli l’articolo invece di crearne uno nuovo'', r.codice_articolo using errcode=''P0001'';
     end if;
',
      '     /* CODICE_INTERNO_DELL_AZIENDA_V1 */
'),
    ('RICEZIONE_AUTONOMA_QUOTE_V1',
      'r.prezzo_unitario is null,d.supplier_id,r.codice_articolo,r.unita_misura) returning * into ws;',
      'r.prezzo_unitario is null,d.supplier_id,
      -- Il codice del fornitore sta in warehouse_supplier_codes. Senza fornitore resta sull''articolo, se è libero.
      case when d.supplier_id is null and not exists(select 1 from public.warehouse_stock s where s.company_id=d.company_id
            and (s.internal_code=btrim(r.codice_articolo) or s.barcode=btrim(r.codice_articolo)))
           then nullif(btrim(r.codice_articolo),'''') end,r.unita_misura) returning * into ws;')
  ) v(segno, vecchio, nuovo) loop
    trovate := 0;
    for p in select f.oid, n.nspname || '.' || f.proname as nome
               from pg_proc f join pg_namespace n on n.oid = f.pronamespace
              where n.nspname in ('public', 'private') and f.prokind = 'f' and position(m.segno in f.prosrc) > 0 loop
      trovate := trovate + 1;
      testo := pg_get_functiondef(p.oid);
      if position(m.vecchio in testo) > 0 then
        execute replace(testo, m.vecchio, m.nuovo);
      elsif position(m.nuovo in testo) = 0 then
        raise exception 'Punto atteso non trovato in %: %', p.nome, left(m.vecchio, 80);
      end if;
    end loop;
    if trovate = 0 then raise exception 'Nessuna funzione con il segno «%»', m.segno; end if;
  end loop;
end $migra$;

-- L'unità al momento della ricezione si conserva anche per lo scanner: senza, la ricezione non si
-- potrebbe collegare alla bolla. Qui una unità non verificabile resta vuota, non ferma l'arrivo.
create or replace function private.ricezione_unita_snapshot_guardia()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare unit_oda text; unit_magazzino text; trovata boolean;
begin
 if tg_op='UPDATE' then
  if new.unita_snapshot is distinct from old.unita_snapshot then raise exception 'Unità della ricezione immutabile: verifica separata necessaria.' using errcode='PT409'; end if;
  if old.unita_snapshot is not null and row(new.company_id,new.purchase_order_id,new.purchase_order_item_id,new.warehouse_id,new.request_id) is distinct from row(old.company_id,old.purchase_order_id,old.purchase_order_item_id,old.warehouse_id,old.request_id) then
   raise exception 'Riferimenti della ricezione immutabili: verifica separata necessaria.' using errcode='PT409'; end if;
  return new;
 end if;
 select pi.unit_of_measure,s.unita_misura into unit_oda,unit_magazzino
 from public.purchase_order_items pi join public.warehouse_stock s on s.id=pi.stock_item_id and s.company_id=pi.company_id
 where pi.id=new.purchase_order_item_id and pi.company_id=new.company_id and pi.purchase_order_id=new.purchase_order_id and s.warehouse_id=new.warehouse_id;
 trovata:=found;
 if not trovata or nullif(btrim(unit_oda),'') is null or nullif(btrim(unit_magazzino),'') is null
  or public.unita_confrontabile(unit_oda) is distinct from public.unita_confrontabile(unit_magazzino) then
  if new.request_id is null then new.unita_snapshot:=null; return new; end if;
  raise exception 'Unità della ricezione non verificabile: controlla ordine e magazzino.' using errcode='22023'; end if;
 new.unita_snapshot:=btrim(unit_oda);
 return new;
end $function$;

-- Bolla confermata dopo un carico libero della stessa merce. Le ricezioni d'ordine le ferma già
-- ddt_conferma_consegna, che le fa collegare alla riga della bolla.
create or replace function private.arrivo_doppio_bolla() returns trigger
language plpgsql security definer set search_path = '' as $$
declare forn uuid; giorno date; quando timestamptz; articolo text;
begin
  if new.tipo <> 'ingresso' or new.destinazione <> 'magazzino' or new.stock_item_id is null then return null; end if;
  -- Si controlla solo chi manda la dichiarazione: assente = app non aggiornata o scheda rimasta aperta, che non
  -- avrebbe modo di darla e resterebbe ferma; true = la persona ha detto che è un'altra consegna.
  if not exists (select 1 from public.ddt_operazioni_consegna o, lateral jsonb_array_elements(o.payload) x
                  where o.id = new.operazione_id and x->>'riga_id' = new.riga_id::text
                    and x ? 'arrivo_distinto' and x->>'arrivo_distinto' is distinct from 'true') then
    return null;
  end if;
  select d.supplier_id, coalesce(d.data_ricezione, (now() at time zone 'Europe/Rome')::date) into forn, giorno
    from public.ddt_ricezione d where d.id = new.ddt_id and d.company_id = new.company_id;
  select e.created_at into quando
    from public.warehouse_scan_events e
   where e.company_id = new.company_id and e.resolved_stock_item_id = new.stock_item_id and e.scan_type = 'carico'
     and e.created_at < now()
     and (e.supplier_id is null or forn is null or e.supplier_id = forn)
     and (e.created_at at time zone 'Europe/Rome')::date between giorno - 15 and giorno + 30
   order by e.created_at desc limit 1;
  if quando is null then return null; end if;
  select s.name into articolo from public.warehouse_stock s where s.id = new.stock_item_id;
  raise exception 'Merce già caricata: «%» è entrata il % con un carico senza bolla. Se è la stessa consegna non confermarla, la giacenza è già giusta. Se è un’altra consegna, segnalo sulla riga e conferma di nuovo.',
    articolo, to_char(quando at time zone 'Europe/Rome', 'DD/MM/YYYY') using errcode = 'PT409';
end $$;

-- Carico libero, scanner dell'ordine e ordine senza bolla: tutti scrivono warehouse_scan_events.
create or replace function private.arrivo_doppio_carico() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  richiesta public.warehouse_operation_requests%rowtype;
  riga jsonb; righe_ordine uuid[]; quando timestamptz; strada text; articolo text; numero text;
begin
  if new.scan_type not in ('carico', 'oda_receive') or new.resolved_stock_item_id is null then return null; end if;
  -- La richiesta di questa stessa transazione: created_at è l'ora d'inizio della transazione.
  select w.* into richiesta from public.warehouse_operation_requests w
   where w.company_id = new.company_id and w.actor_id = new.user_id and w.created_at = now()
     and w.operation in ('carico', 'oda-receive', 'oda-receive-autonoma')
   limit 1;
  if richiesta.request_id is null then return null; end if;

  -- Lo scanner con il numero di una bolla già registrata: la merce si conferma da lì.
  numero := nullif(btrim(richiesta.payload->>'ddt_number'), '');
  if new.scan_type = 'oda_receive' and numero is not null and exists (
    select 1 from public.ddt_ricezione d
     where d.company_id = new.company_id and d.supplier_id = new.supplier_id and coalesce(d.stato, '') not in ('annullato', 'annullata')
       and private.bolla_numero_norma(numero) <> ''
       and private.bolla_numero_norma(d.numero_ddt) = private.bolla_numero_norma(numero)
       and extract(year from d.data_ricezione) = extract(year from (now() at time zone 'Europe/Rome'))) then
    raise exception 'La bolla % è già registrata: conferma la merce dalla bolla, così entra una volta sola.', numero using errcode = 'PT409';
  end if;

  select x into riga from jsonb_array_elements(richiesta.payload->'scans') x
   where x->>'stock_item_id' = new.resolved_stock_item_id::text and x ? 'arrivo_distinto'
   order by (x->>'arrivo_distinto' = 'true') limit 1;
  -- Un'app non aggiornata non manda la dichiarazione e non avrebbe modo di darla: resta com'era.
  if riga is null or riga->>'arrivo_distinto' = 'true' then return null; end if;

  select array_agg((x->>'oda_item_id')::uuid) into righe_ordine from jsonb_array_elements(richiesta.payload->'scans') x
   where x->>'stock_item_id' = new.resolved_stock_item_id::text and nullif(x->>'oda_item_id', '') is not null;

  select a.quando, a.strada into quando, strada from (
    select c.created_at, 'con la bolla ' || coalesce(d.numero_ddt, '')
      from public.ddt_consegne c join public.ddt_ricezione d on d.id = c.ddt_id and d.company_id = c.company_id
     where c.company_id = new.company_id and c.tipo = 'ingresso'
       and (c.stock_item_id = new.resolved_stock_item_id or c.purchase_order_item_id = any(righe_ordine))
       and (d.supplier_id is null or new.supplier_id is null or d.supplier_id = new.supplier_id)
    union all
    select m.created_at, 'dall’ordine ' || coalesce(po.oda_number, '')
      from public.warehouse_oda_scan_receipts_v3 s
      join public.warehouse_movements m on m.id = s.movimento_id and m.company_id = s.company_id
      join public.purchase_orders po on po.id = s.purchase_order_id and po.company_id = s.company_id
     where s.company_id = new.company_id and m.stock_item_id = new.resolved_stock_item_id
       and (po.supplier_id is null or new.supplier_id is null or po.supplier_id = new.supplier_id)
       -- Due arrivi sullo stesso ordine per la stessa strada sono consegne parziali: li regola il residuo.
       and (new.scan_type = 'carico' or (s.request_id is null) <> (richiesta.operation = 'oda-receive'))
    union all
    select e.created_at, 'con un carico senza bolla'
      from public.warehouse_scan_events e
     where new.scan_type = 'oda_receive' and e.company_id = new.company_id and e.scan_type = 'carico'
       and e.resolved_stock_item_id = new.resolved_stock_item_id
       and (e.supplier_id is null or new.supplier_id is null or e.supplier_id = new.supplier_id)
  ) a(quando, strada)
  where a.quando < now() and a.quando > now() - interval '15 days'
  order by a.quando desc limit 1;
  if quando is null then return null; end if;
  select s.name into articolo from public.warehouse_stock s where s.id = new.resolved_stock_item_id;
  raise exception 'Merce già caricata: «%» è entrata il % %. Se è la stessa consegna non registrarla di nuovo. Se è un’altra consegna, segnalo e conferma di nuovo.',
    articolo, to_char(quando at time zone 'Europe/Rome', 'DD/MM/YYYY'), btrim(strada) using errcode = 'PT409';
end $$;

-- La lettura di email e WhatsApp sta in ai_originale: unità e prezzo della bolla passano sulla riga.
create or replace function private.ddt_riga_unita_prezzo_letti() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_unita text; v_prezzo numeric;
begin
  if new.origine is distinct from 'ai' or jsonb_typeof(new.ai_originale) is distinct from 'object' or not new.ai_originale ? 'qta_bolla' then return new; end if;
  v_unita := left(nullif(btrim(new.ai_originale->>'unita_misura'), ''), 20);
  -- Vale l'unità scritta sulla bolla: se è diversa dall'ordine, la conferma lo segnala.
  if v_unita is not null and public.ddt_unita(v_unita) is distinct from public.ddt_unita(new.unita_misura) then new.unita_misura := v_unita; end if;
  if new.prezzo_unitario is null and jsonb_typeof(new.ai_originale->'prezzo_unitario') = 'number' then
    v_prezzo := (new.ai_originale->>'prezzo_unitario')::numeric;
    if v_prezzo > 0 and v_prezzo < 1000000000 then new.prezzo_unitario := v_prezzo; end if;
  end if;
  return new;
end $$;

revoke all on function private.arrivo_doppio_bolla(), private.arrivo_doppio_carico(), private.ddt_riga_unita_prezzo_letti()
  from public, anon, authenticated;

drop trigger if exists arrivo_doppio_bolla on public.ddt_consegne;
create trigger arrivo_doppio_bolla after insert on public.ddt_consegne
  for each row execute function private.arrivo_doppio_bolla();
drop trigger if exists arrivo_doppio_carico on public.warehouse_scan_events;
create trigger arrivo_doppio_carico after insert on public.warehouse_scan_events
  for each row execute function private.arrivo_doppio_carico();
-- Prima di trg_ddt_riga_prepara (ordine alfabetico), che controlla la riga già completa.
drop trigger if exists aa_ddt_riga_unita_prezzo_letti on public.ddt_righe;
create trigger aa_ddt_riga_unita_prezzo_letti before insert on public.ddt_righe
  for each row execute function private.ddt_riga_unita_prezzo_letti();
