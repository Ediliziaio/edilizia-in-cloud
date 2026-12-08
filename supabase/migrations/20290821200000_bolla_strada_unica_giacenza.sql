-- L6 (07/12/2026) — Una strada sola per la giacenza: la conferma della consegna.
--
-- Prima di oggi la merce di una bolla poteva entrare in giacenza da quattro porte:
--   1. la conferma della consegna (ddt_conferma_consegna), riga per riga;
--   2. la bozza di carico da email/WhatsApp (conferma_carico_ddt), che scriveva i movimenti da sé;
--   3. l'arrivo dall'ordine (oda_registra_arrivo) e le scansioni (receive_from_oda_via_scans,
--      warehouse_register_carico_v2), quando l'utente sceglieva una bolla;
--   4. il «Ricevi» della scheda bolla, che passa dai goods_receipts e dal loro trigger.
-- La 1 conta ciò che è già entrato; le altre no. Su una bolla CON le sue righe, la merce
-- registrata da 2-4 restava «da confermare» e la conferma la caricava una seconda volta.
-- Caso vero in Demo 2: GUIDADEMO-DDT-001, 2 pezzi arrivati dall'ordine e la riga ancora aperta.
--
-- Da qui:
--   A. una bolla che ha righe sue non si carica più da 3 e 4 (guardia comune + trigger);
--      le bolle storiche senza righe restano come prima, leggibili e caricabili;
--   B. la bozza da email/WhatsApp diventa una bolla con le sue righe e NON scrive movimenti:
--      la merce entra quando qualcuno la conferma, come ogni altra bolla;
--   C. le righe già caricate dalla strada vecchia vengono marcate, così la conferma le rifiuta.
-- Il costo dalla bolla (B6) è già chiuso: warehouse_register_carico_v2 rifiuta il costo
-- insieme a una bolla e ddt_ricezione_costo_una_volta_sola lo vieta con l'ordine; 0 usi nuovi.

begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.email_ddt_carico add column if not exists ddt_ricezione_id uuid
  references public.ddt_ricezione(id) on delete set null;
comment on column public.email_ddt_carico.ddt_ricezione_id is
  'L6: la bolla nata dalla conferma della bozza. La merce entra confermando la bolla.';

-- ─── A. La guardia comune delle strade vecchie ──────────────────────────────────
create or replace function private.bolla_ha_righe_sue(p_ddt uuid)
returns boolean language sql stable security definer set search_path to '' as $f$
  select p_ddt is not null and exists (select 1 from public.ddt_righe r where r.ddt_ricezione_id = p_ddt);
$f$;
revoke all on function private.bolla_ha_righe_sue(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ricezione_ddt_legacy_guard(p_ddt uuid, p_oda uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d public.ddt_ricezione;
BEGIN
 IF p_ddt IS NULL THEN RETURN; END IF;
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(d.company_id) OR NOT coalesce(public.user_can_access_company(d.company_id),false) THEN
  RAISE EXCEPTION 'Documento non accessibile.' USING ERRCODE='42501';
 END IF;
 -- La testata viene bloccata prima delle righe di ordine e del magazzino.
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Documento non accessibile.' USING ERRCODE='42501'; END IF;
 -- L6, 07/12/2026: una bolla con le sue righe si carica solo confermandole.
 IF private.bolla_ha_righe_sue(d.id) THEN
  RAISE EXCEPTION 'La bolla % ha le sue righe: la merce si conferma dalla bolla, riga per riga («Conferma consegna»).', d.numero_ddt
   USING ERRCODE='PT409';
 END IF;
 -- Il percorso legacy non identifica affidabilmente le righe OdA. Serializza
 -- tutte le OdA possibili, in ordine stabile, prima di leggere le ricezioni.
 PERFORM p.id FROM public.purchase_orders p WHERE p.company_id=d.company_id
   AND (p.id=p_oda OR d.supplier_id IS NULL OR p.supplier_id IS NULL OR p.supplier_id=d.supplier_id)
   ORDER BY p.id FOR UPDATE;
 -- Senza attributi di riga non è possibile deduplicare il flusso legacy.
 IF EXISTS(SELECT 1 FROM public.ricezione_autonoma_ddt_esclusioni e JOIN public.ddt_righe r ON r.id=e.ddt_riga_id AND r.company_id=e.company_id WHERE e.company_id=d.company_id AND r.ddt_ricezione_id=d.id)
   OR EXISTS(SELECT 1 FROM public.ricezione_autonoma_ddt_quote q JOIN public.ddt_righe r ON r.id=q.ddt_riga_id AND r.company_id=q.company_id WHERE q.company_id=d.company_id AND r.ddt_ricezione_id=d.id)
   OR EXISTS(SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po ON po.id=s.purchase_order_id AND po.company_id=s.company_id
     WHERE s.company_id=d.company_id AND (po.id=p_oda OR d.supplier_id IS NULL OR po.supplier_id IS NULL OR po.supplier_id=d.supplier_id) AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL
       AND s.quantity_received>coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=s.company_id AND q.ricezione_id=s.id),0)) THEN
  RAISE EXCEPTION 'Verifica le ricezioni precedenti e usa la conferma DDT per riga.' USING ERRCODE='PT409';
 END IF;
END $function$;

-- Il «Ricevi» della scheda bolla scrive goods_receipts, il cui trigger carica la giacenza.
-- Il nome comincia per «a_» perché scatti prima degli altri controlli e dica il motivo vero.
create or replace function public.goods_receipt_bolla_con_righe()
returns trigger language plpgsql security definer set search_path to '' as $f$
declare v_numero text;
begin
  if new.ddt_ricezione_id is not null and private.bolla_ha_righe_sue(new.ddt_ricezione_id) then
    select numero_ddt into v_numero from public.ddt_ricezione where id = new.ddt_ricezione_id;
    raise exception 'La bolla % ha le sue righe: la merce si conferma dalla bolla, riga per riga («Conferma consegna»).', v_numero
      using errcode = 'PT409';
  end if;
  return new;
end $f$;
revoke all on function public.goods_receipt_bolla_con_righe() from public, anon, authenticated;
drop trigger if exists a_goods_receipt_bolla_con_righe on public.goods_receipts;
create trigger a_goods_receipt_bolla_con_righe before insert or update of ddt_ricezione_id on public.goods_receipts
  for each row execute function public.goods_receipt_bolla_con_righe();

-- La ricerca della stessa bolla, con la regola dell'antidoppione (bolla_numero_norma, fornitore e
-- anno; senza fornitore, stessa data) e sotto il suo lucchetto. Da proprietario perché le due
-- funzioni dell'antidoppione sono chiuse, e la copia «coi permessi dell'utente» del corpo qui
-- sotto deve poterla chiamare.
create or replace function public.bolla_da_bozza_trova(p_company uuid, p_numero text, p_fornitore uuid, p_data date)
returns uuid language plpgsql volatile security definer set search_path to '' as $f$
declare v_norma text := public.bolla_numero_norma(coalesce(p_numero, '')); v_id uuid;
begin
  if not (public.ai_is_service_role() or coalesce(public.user_can_access_company(p_company), false)) then
    raise exception 'Non autorizzato' using errcode = '42501';
  end if;
  if v_norma = '' then return null; end if;
  perform public.bolla_lucchetto(p_company, v_norma);
  select d.id into v_id from public.ddt_ricezione d
   where d.company_id = p_company
     and public.bolla_numero_norma(d.numero_ddt) = v_norma
     and ((p_fornitore is not null and d.supplier_id = p_fornitore
           and extract(year from d.data_ricezione) = extract(year from p_data))
       or ((p_fornitore is null or d.supplier_id is null) and d.data_ricezione = p_data))
   order by (d.supplier_id is not distinct from p_fornitore) desc, d.created_at
   limit 1;
  return v_id;
end $f$;
revoke all on function public.bolla_da_bozza_trova(uuid, text, uuid, date) from public, anon;
grant execute on function public.bolla_da_bozza_trova(uuid, text, uuid, date) to authenticated, service_role;

-- La merce di questa bolla è già entrata da una strada vecchia (testata caricata, ricevimenti,
-- scansioni)? Da proprietario: le scansioni non sono leggibili dal ruolo dell'utente.
create or replace function public.bolla_merce_gia_arrivata(p_ddt uuid)
returns boolean language sql stable security definer set search_path to '' as $f$
  select exists (select 1 from public.ddt_ricezione d
                  where d.id = p_ddt
                    and (public.ai_is_service_role() or coalesce(public.user_can_access_company(d.company_id), false))
                    and (d.caricata_a_magazzino_at is not null
                      or exists (select 1 from public.goods_receipts g where g.ddt_ricezione_id = d.id)
                      or exists (select 1 from public.warehouse_oda_scan_receipts_v3 s where s.ddt_ricezione_id = d.id)));
$f$;
revoke all on function public.bolla_merce_gia_arrivata(uuid) from public, anon;
grant execute on function public.bolla_merce_gia_arrivata(uuid) to authenticated, service_role;

-- ─── B. La bozza da email/WhatsApp diventa una bolla ────────────────────────────
-- conferma_carico_ddt è un dispatcher (20290801124900): il corpo vive in due copie private,
-- una da proprietario e una coi permessi dell'utente. Si sostituisce il corpo in tutte e due,
-- solo se è ancora quello verificato il 07/12.
do $l6$
declare
  ingresso oid := to_regprocedure('public.conferma_carico_ddt(uuid,uuid)');
  target text; p record; d record;
  nuovo text := $corpo$
declare
  v_c public.email_ddt_carico%rowtype;
  v_utente uuid := coalesce(auth.uid(), p_utente);
  v_ric public.ddt_ricezione%rowtype;
  v_data date; v_wh uuid; v_order uuid;
  v_creata boolean := false; v_gia_arrivata boolean := false;
  v_riga jsonb; v_q numeric; v_poi uuid; v_um text; v_pos integer := 0; v_n integer := 0;
begin
  -- L6, 07/12/2026: la bozza non scrive più la giacenza. Diventa una bolla con le sue righe;
  -- la merce entra quando qualcuno conferma la consegna della bolla (ddt_conferma_consegna).
  if v_utente is null then
    return jsonb_build_object('ok', false, 'errore', 'Serve una persona che confermi il carico.');
  end if;
  select * into v_c from public.email_ddt_carico where id = p_carico_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'Carico non trovato.');
  end if;
  if auth.uid() is not null and not public.user_can_access_company(v_c.company_id) then
    raise exception 'Non autorizzato' using errcode = '42501';
  end if;
  if not coalesce(public.has_permission_for_company(v_utente, 'can_edit_warehouse', v_c.company_id)
                  or public.has_permission_for_company(v_utente, 'can_edit_orders', v_c.company_id)
                  or public.has_permission_for_company(v_utente, 'can_manage_purchasing', v_c.company_id), false) then
    raise exception 'Non autorizzato' using errcode = '42501';
  end if;
  if v_c.stato = 'scartato' then
    return jsonb_build_object('ok', false, 'errore', 'Questo carico e stato scartato.');
  end if;
  if v_c.stato = 'confermato' then
    return jsonb_build_object('ok', true, 'gia_confermato', true, 'ricezione_id', v_c.ddt_ricezione_id,
                              'caricati', '[]'::jsonb, 'da_abbinare', '[]'::jsonb, 'da_confermare', v_c.ddt_ricezione_id is not null);
  end if;

  v_data := coalesce(v_c.ddt_data, current_date);
  if v_c.purchase_order_id is not null then
    select po.order_id into v_order from public.purchase_orders po
     where po.id = v_c.purchase_order_id and po.company_id = v_c.company_id;
    if not found then
      return jsonb_build_object('ok', false, 'errore', 'Ordine non compatibile con il carico. Verifica il fornitore e rigenera la bozza del carico.');
    end if;
  end if;

  -- La stessa bolla può essere già nel sistema (foto dell'operaio, caricamento dell'ufficio).
  select * into v_ric from public.ddt_ricezione
   where id = public.bolla_da_bozza_trova(v_c.company_id, v_c.ddt_numero, v_c.fornitore_match_id, v_data)
   for update;

  if v_ric.id is null then
    select w.id into v_wh from public.warehouses w
     where w.company_id = v_c.company_id and coalesce(w.is_active, true)
     order by coalesce(w.is_default, false) desc, w.created_at
     limit 1;
    insert into public.ddt_ricezione (company_id, purchase_order_id, order_id, supplier_id, numero_ddt, data_ricezione,
                                      stato, source, created_by, note, destinazione, warehouse_id)
    values (v_c.company_id, v_c.purchase_order_id, v_order, v_c.fornitore_match_id, coalesce(nullif(btrim(v_c.ddt_numero), ''), 's.n.'),
            v_data, 'ricevuto', case when v_c.email_id is null then 'whatsapp' else 'manual' end, v_utente,
            case when v_c.email_id is null then 'Dalla foto mandata su WhatsApp' else 'Dalla bolla arrivata per email' end,
            'magazzino', v_wh)
    returning * into v_ric;
    v_creata := true;
  elsif v_ric.purchase_order_id is null and v_c.purchase_order_id is not null then
    update public.ddt_ricezione set purchase_order_id = v_c.purchase_order_id where id = v_ric.id;
  end if;

  -- Righe: solo se la bolla non ne ha già, e se la sua merce non è già entrata dalla strada vecchia
  -- (testata caricata, ricevimenti o scansioni legati alla bolla): rimetterle aperte la raddoppierebbe.
  v_gia_arrivata := public.bolla_merce_gia_arrivata(v_ric.id);
  if not exists (select 1 from public.ddt_righe r where r.ddt_ricezione_id = v_ric.id) and not v_gia_arrivata then
    for v_riga in select value from jsonb_array_elements(coalesce(v_c.righe, '[]'::jsonb)) loop
      v_q := case when (v_riga->>'qta_bolla') ~ '^[0-9]+(\.[0-9]+)?$' then (v_riga->>'qta_bolla')::numeric end;
      continue when v_q is null or v_q <= 0;
      v_poi := null; v_um := null;
      if v_c.purchase_order_id is not null and (v_riga->>'po_item_id') ~ '^[0-9a-f-]{36}$' then
        select i.id, i.unit_of_measure into v_poi, v_um from public.purchase_order_items i
         where i.id = (v_riga->>'po_item_id')::uuid and i.purchase_order_id = v_c.purchase_order_id;
      end if;
      v_pos := v_pos + 1;
      insert into public.ddt_righe (company_id, ddt_ricezione_id, posizione, codice_articolo, descrizione, unita_misura,
                                    quantita, purchase_order_item_id, abbinamento, origine, ai_originale, note)
      values (v_c.company_id, v_ric.id, v_pos, nullif(btrim(coalesce(v_riga->>'codice', '')), ''),
              coalesce(nullif(btrim(coalesce(v_riga->>'descrizione', '')), ''), 'Riga senza descrizione'),
              v_um, v_q, v_poi, case when v_poi is not null then 'auto' end, 'ai', v_riga,
              nullif(btrim(coalesce(v_riga->>'note', '')), ''));
      v_n := v_n + 1;
    end loop;
  end if;

  update public.email_ddt_carico
     set stato = 'confermato', confirmed_by = v_utente, confirmed_at = now(), movimento_created = false,
         ddt_ricezione_id = v_ric.id, da_abbinare = '[]'::jsonb
   where id = p_carico_id;

  return jsonb_build_object('ok', true, 'ricezione_id', v_ric.id, 'numero_ddt', v_ric.numero_ddt,
                            'bolla_creata', v_creata, 'righe_create', v_n, 'gia_arrivata', v_gia_arrivata,
                            'da_confermare', not v_gia_arrivata,
                            'caricati', '[]'::jsonb, 'da_abbinare', '[]'::jsonb, 'registrati_su_ordine', 0);
end;
$corpo$;
begin
  if ingresso is null then raise exception 'conferma_carico_ddt assente' using errcode = '55000'; end if;
  foreach target in array array[format('private.commercial_raw_rpc_%s(uuid,uuid)', ingresso::oid),
                                format('private.commercial_rls_rpc_%s(uuid,uuid)', ingresso::oid)] loop
    select * into p from pg_proc where oid = to_regprocedure(target);
    if p.oid is null then raise exception 'Corpo assente: %', target; end if;
    if p.prosrc = nuovo then continue; end if;
    -- In produzione il corpo era quello verificato (md5). Una base ricostruita dai soli file
    -- (replay offline della CI) ha un corpo vecchio diverso al byte, perché parte della sua
    -- storia viene da migrazioni senza file: lì basta che sia la bozza vecchia (legge
    -- email_ddt_carico, non è già una versione L6). Un corpo sconosciuto resta rifiutato.
    if md5(p.prosrc) <> '0e58d56a8b09bec30601dd75944a0e5c' then
      if position('email_ddt_carico' in p.prosrc) = 0 or position('L6' in p.prosrc) > 0 then
        raise exception 'conferma_carico_ddt diverso dalla versione verificata: %', target using errcode = '55000';
      end if;
      raise notice 'conferma_carico_ddt: corpo vecchio non identico a quello verificato (%), sostituito', target;
    end if;
    execute replace(pg_get_functiondef(p.oid), p.prosrc, nuovo);
    select * into d from pg_proc where oid = p.oid;
    if d.prosrc <> nuovo or row(p.proowner, p.proacl, p.proconfig, p.prosecdef, p.proargtypes, p.prorettype)
       is distinct from row(d.proowner, d.proacl, d.proconfig, d.prosecdef, d.proargtypes, d.prorettype) then
      raise exception 'Contratto di conferma_carico_ddt alterato: %', target;
    end if;
  end loop;
end $l6$;

-- ─── C. Le righe già caricate dalla strada vecchia ───────────────────────────────
-- Una riga di una bolla la cui merce è entrata da ricevimenti, scansioni o movimenti
-- «Arrivo merce … · bolla N» senza passare dalle consegne: si marca come arrivata,
-- così ddt_conferma_consegna la rifiuta («già ricevuta con la procedura precedente»).
update public.ddt_righe r
   set arrivo_registrato_il = coalesce(r.arrivo_registrato_il, now())
  from public.ddt_ricezione d
 where d.id = r.ddt_ricezione_id
   and r.arrivo_registrato_il is null and r.movimento_id is null
   and not exists (select 1 from public.ddt_consegne k where k.riga_id = r.id)
   and (exists (select 1 from public.goods_receipts g where g.ddt_ricezione_id = d.id)
     or exists (select 1 from public.warehouse_oda_scan_receipts_v3 s where s.ddt_ricezione_id = d.id)
     or exists (select 1 from public.warehouse_movements m where m.company_id = d.company_id
                 and m.notes like 'Arrivo merce ordine % · bolla ' || d.numero_ddt));

commit;
