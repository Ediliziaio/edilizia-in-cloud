-- Fattura ↔ ordine d'acquisto: leggere i riferimenti VERI, non dedurre dall'importo (30/11/2026).
--
-- Cosa c'era. Dal 15/11 (lotto 11, migrazione 20290404300000) il solo importo uguale è una proposta, e il
-- numero d'ordine citato nei `DatiOrdineAcquisto` serve a CONFERMARE un candidato già trovato per importo
-- (`acquisti_oda_da_importo`). Chi parte dall'importo, però, trova solo gli ordini fatturati per intero e
-- una volta sola: se la fattura cita «ODA-2026-0056» ma l'importo è diverso, nessuno la aggancia.
--
-- Misura del 30/11/2026 sui dati veri (19.280 fatture ricevute, 14 aziende):
--   997 riferimenti d'ordine leggibili in 429 fatture (il resto: numeri del fornitore, «NO.ORD.», «.», nomi);
--   9 di questi sono un NOSTRO ordine (stesso fornitore, anno compatibile), 0 conflitti di fornitore;
--   di quei 9, **6 hanno un importo diverso** dall'ordine: la regola per importo non li può trovare, e
--   infatti 7 su 9 li ha agganciati una persona a mano.
--   ODA-2026-0060 è citato da DUE fatture (109,80 € e 58,56 € su un ordine da 122,00 €): fatturazione
--   parziale, che la regola per importo esclude per definizione («ordine non ancora fatturato»).
-- Quindi: pochi documenti, ma sono esattamente quelli che oggi costano lavoro a mano.
--
-- La regola nuova (`oda_numero_citato`), che NON guarda l'importo:
--   numero normalizzato uguale + stesso fornitore + anno compatibile + serie compatibile → collegamento;
--   lo stesso numero su un ordine di un ALTRO fornitore è un **conflitto**, non un abbinamento: i nostri
--   numeri d'ordine sono unici per azienda, quindi se combacia col fornitore sbagliato qualcuno ha
--   sbagliato a scrivere, e indovinare sarebbe peggio che fermarsi. Il conflitto non si collega e non si
--   scrive nella traccia (come tutti i conflitti: resta a una persona), ma si CONTA, perché un conflitto
--   silenzioso è un conflitto che nessuno sistema: lo riporta `acquisti_ordini_citati_conflitti`.
--   Più ordini nostri con lo stesso numero (non dovrebbe succedere) → scelta, nessun collegamento.
--
-- L'interruttore non lo legge nessuno qui: lo applica `acquisti_collegamento_registra`, che a interruttore
-- spento scrive la riga come `proposto`/`proposta`. Così è impossibile dimenticarlo.
--
-- Il percorso finisce nella traccia come per gli altri collegamenti: «riga 3 → ordine ODA-2026-0056».
set local lock_timeout = '3s';
set local statement_timeout = '120s';

-- ─── I riferimenti d'ordine, con NumItem e le righe che li citano ────────────────────────────────────────
-- `acquisti_ordini_citati` (20290404309000) resta com'è: la usano l'aggancio per importo e i suoi test.
-- Questa aggiunge `NumItem` (la riga DELL'ORDINE) e `RiferimentoNumeroLinea` (le righe DELLA FATTURA che
-- appartengono a quell'ordine): è il gemello SQL di `leggiRiferimentiFattura(...).ordini` del TypeScript.
-- Righe vuote = il riferimento vale per tutta la fattura.
create or replace function public.acquisti_ordini_citati_righe(p_xml text)
returns table (testo text, chiave text, anno integer, serie text, num_item text, righe integer[])
language sql immutable set search_path = public as $$
  select btrim(id[1]),
         (public.acquisti_numero_documento(btrim(id[1]))).chiave,
         coalesce((public.acquisti_numero_documento(btrim(id[1]))).anno, substring(dt[1] from 1 for 4)::integer),
         (public.acquisti_numero_documento(btrim(id[1]))).serie,
         nullif(btrim(coalesce(ni[1], '')), ''),
         coalesce(rl.righe, '{}'::integer[])
    from regexp_matches(coalesce(p_xml, ''), '<(?:[\w.-]+:)??DatiOrdineAcquisto>(.*?)</(?:[\w.-]+:)?DatiOrdineAcquisto>', 'g') b(blocco),
         lateral regexp_match(b.blocco[1], '<(?:[\w.-]+:)??IdDocumento>([^<]*)</') id,
         lateral (select regexp_match(b.blocco[1], '<(?:[\w.-]+:)??Data>\s*(\d{4})-\d\d-\d\d\s*</') dt) d,
         lateral (select regexp_match(b.blocco[1], '<(?:[\w.-]+:)??NumItem>([^<]*)</') ni) nn,
         lateral (select array_agg(y.x::integer order by y.x::integer) righe
                    from regexp_matches(b.blocco[1], '<(?:[\w.-]+:)??RiferimentoNumeroLinea>\s*(\d+)\s*</', 'g') m(v),
                         lateral (select m.v[1] x) y
                   where y.x ~ '^\d+$' and y.x::integer > 0) rl
   where id is not null and btrim(id[1]) <> ''
$$;
revoke all on function public.acquisti_ordini_citati_righe(text) from public, anon;
grant execute on function public.acquisti_ordini_citati_righe(text) to authenticated, service_role;

-- ─── Dal riferimento al nostro ordine ───────────────────────────────────────────────────────────────────
-- Un esito per ogni riferimento leggibile: `collegamento` (uno solo, stesso fornitore), `conflitto`
-- (combacia con l'ordine di un altro fornitore), `scelta` (più ordini nostri), `nessuno` (non è un nostro
-- ordine: è il caso normale, sono i numeri del fornitore).
create or replace function public.acquisti_ordini_dal_numero(p_fattura uuid)
returns table (riferimento text, esito text, oda_id uuid, oda_numero text, righe integer[], num_item text, motivo text)
language plpgsql stable security definer set search_path = public as $$
declare f record; r record; v_anno integer; n_nostri integer; n_altri integer; v_altro text;
begin
  select id, company_id, fornitore_id, data_fattura, tipo_documento, xml_raw
    into f from public.fatture_ricevute where id = p_fattura;
  if not found or f.xml_raw is null then return; end if;
  -- Una nota di credito non "consuma" un ordine: non la si aggancia da sola.
  if left(coalesce(f.tipo_documento, ''), 4) in ('TD04', 'TD05') then return; end if;
  if f.fornitore_id is null then return; end if; -- senza fornitore il numero non vale niente (regola 5 del motore)

  for r in select * from public.acquisti_ordini_citati_righe(f.xml_raw) loop
    if r.chiave is null then continue; end if; -- «NO.ORD.», «.», un nome: non identifica niente
    v_anno := coalesce(r.anno, extract(year from f.data_fattura)::integer);
    riferimento := r.testo; righe := r.righe; num_item := r.num_item;
    oda_id := null; oda_numero := null; motivo := null;

    select count(*) filter (where po.supplier_id = f.fornitore_id),
           count(*) filter (where po.supplier_id is distinct from f.fornitore_id),
           max(s.name) filter (where po.supplier_id is distinct from f.fornitore_id)
      into n_nostri, n_altri, v_altro
      from public.purchase_orders po
      left join public.suppliers s on s.id = po.supplier_id
     where po.company_id = f.company_id and po.oda_number is not null
       and coalesce(po.status, '') <> 'annullato'
       and (public.acquisti_numero_documento(po.oda_number)).chiave = r.chiave
       and (v_anno is null
            or coalesce((public.acquisti_numero_documento(po.oda_number)).anno,
                        extract(year from po.issue_date)::integer) is null
            or coalesce((public.acquisti_numero_documento(po.oda_number)).anno,
                        extract(year from po.issue_date)::integer) = v_anno)
       and (r.serie is null or (public.acquisti_numero_documento(po.oda_number)).serie is null
            or (public.acquisti_numero_documento(po.oda_number)).serie = r.serie);

    if n_nostri = 1 and n_altri = 0 then
      select po.id, po.oda_number into oda_id, oda_numero
        from public.purchase_orders po
       where po.company_id = f.company_id and po.supplier_id = f.fornitore_id and po.oda_number is not null
         and coalesce(po.status, '') <> 'annullato'
         and (public.acquisti_numero_documento(po.oda_number)).chiave = r.chiave
       limit 1;
      esito := 'collegamento';
    elsif n_altri > 0 then
      -- I nostri numeri d'ordine sono unici: se combacia col fornitore sbagliato, qualcuno ha sbagliato.
      esito := 'conflitto';
      motivo := format('l''ordine %s è di un altro fornitore (%s): il numero non basta', r.testo, coalesce(v_altro, 'sconosciuto'));
    elsif n_nostri > 1 then
      esito := 'scelta';
      motivo := format('più ordini nostri col numero %s', r.testo);
    else
      esito := 'nessuno';
      motivo := 'non è un nostro numero d''ordine';
    end if;
    return next;
  end loop;
end $$;
revoke all on function public.acquisti_ordini_dal_numero(uuid) from public, anon;
grant execute on function public.acquisti_ordini_dal_numero(uuid) to authenticated, service_role;

-- ─── La scrittura nella traccia ─────────────────────────────────────────────────────────────────────────
-- Scrive un collegamento per ogni riferimento che identifica un nostro ordine, col percorso. Non tocca
-- `fatture_ricevute.purchase_order_id`: il costo si sposta solo quando una persona conferma (o
-- l'interruttore acceso fa nascere la riga già `collegato`), e lo sposta `collega_fattura_a_ordini` dal
-- popup «Verifica collegamenti», come per l'aggancio per importo. Idempotente: la chiave è nella regola.
create or replace function public.acquisti_ordine_dal_numero_registra(p_fattura uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare f record; r record; v_prove jsonb; v_percorso jsonb; n integer := 0;
begin
  select id, company_id into f from public.fatture_ricevute where id = p_fattura;
  if not found then return 0; end if;
  for r in select * from public.acquisti_ordini_dal_numero(p_fattura) where esito = 'collegamento' loop
    -- Una persona che ha rifiutato o annullato questo collegamento ha deciso: non lo si rifà.
    if exists (select 1 from public.acquisti_collegamenti k
                where k.company_id = f.company_id and k.da_tipo = 'fattura_ricevuta' and k.da_id = p_fattura
                  and k.a_tipo = 'ordine' and k.a_id = r.oda_id and k.stato in ('rifiutato', 'annullato')) then
      continue;
    end if;
    v_prove := jsonb_build_array(
      jsonb_build_object('campo', 'numero_ordine', 'ruolo', 'identifica', 'esito', 'uguale',
                         'atteso', r.riferimento, 'trovato', r.oda_numero,
                         'testo', format('la fattura cita l''ordine %s nei DatiOrdineAcquisto', r.oda_numero)),
      jsonb_build_object('campo', 'fornitore', 'ruolo', 'conferma', 'esito', 'uguale', 'essenziale', true,
                         'testo', 'stesso fornitore'),
      jsonb_build_object('campo', 'anno', 'ruolo', 'conferma', 'esito', 'uguale',
                         'testo', 'anno dell''ordine compatibile'));
    v_percorso := jsonb_build_object(
      'fonte', 'ordine',
      'passi', case when coalesce(array_length(r.righe, 1), 0) > 0
                    then jsonb_build_array(format('righe %s', array_to_string(r.righe, ', ')), format('ordine %s', r.oda_numero))
                    else jsonb_build_array(format('ordine %s', r.oda_numero)) end,
      'documenti', jsonb_build_array(jsonb_build_object('tipo', 'ordine', 'id', r.oda_id)));
    if r.num_item is not null then
      v_percorso := jsonb_set(v_percorso, '{passi}', (v_percorso->'passi') || to_jsonb(format('riga %s dell''ordine', r.num_item)));
    end if;
    perform public.acquisti_collegamento_registra(
      f.company_id, 'fattura_ricevuta', p_fattura,
      case when coalesce(array_length(r.righe, 1), 0) > 0 then array_to_string(r.righe, ',') end,
      'ordine', r.oda_id, r.num_item,
      'oda_numero_citato', 'automatico', v_prove, v_percorso, null, null, null, 1, false, null);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.acquisti_ordine_dal_numero_registra(uuid) from public, anon, authenticated;

-- All'arrivo della fattura, dopo il salvataggio. Mai un errore che fermi l'ingresso di una fattura: una
-- fattura che non entra è peggio di un collegamento che manca.
create or replace function public.acquisti_traccia_ordine_dal_numero()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.xml_raw is null or position('DatiOrdineAcquisto' in new.xml_raw) = 0 then return null; end if;
  if new.fornitore_id is null then return null; end if;
  begin
    perform public.acquisti_ordine_dal_numero_registra(new.id);
  exception when others then
    raise log 'acquisti_traccia_ordine_dal_numero %: %', new.id, sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.acquisti_traccia_ordine_dal_numero() from public, anon, authenticated;

drop trigger if exists trg_fatture_ricevute_ordine_dal_numero on public.fatture_ricevute;
-- Anche su UPDATE di `fornitore_id`: il fornitore arriva spesso DOPO la fattura (trigger del cedente, o
-- il fornitore creato dalle fatture), e prima di allora il numero d'ordine non si può usare.
create trigger trg_fatture_ricevute_ordine_dal_numero
  after insert or update of xml_raw, fornitore_id on public.fatture_ricevute
  for each row execute function public.acquisti_traccia_ordine_dal_numero();

-- ─── I conflitti, perché un conflitto silenzioso non si sistema ─────────────────────────────────────────
create or replace function public.acquisti_ordini_citati_conflitti(p_company uuid)
returns table (fattura_id uuid, numero_fattura text, data_fattura date, riferimento text, motivo text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.ai_is_service_role() or public.puo_vedere_costi(p_company)) then return; end if;
  return query
    select f.id, f.numero_fattura, f.data_fattura, o.riferimento, o.motivo
      from public.fatture_ricevute f
     cross join lateral public.acquisti_ordini_dal_numero(f.id) o
     where f.company_id = p_company and f.fornitore_id is not null
       and f.xml_raw is not null and position('DatiOrdineAcquisto' in f.xml_raw) > 0
       and o.esito in ('conflitto', 'scelta')
     order by f.data_fattura desc nulls last
     limit 200;
end $$;
revoke all on function public.acquisti_ordini_citati_conflitti(uuid) from public, anon;
grant execute on function public.acquisti_ordini_citati_conflitti(uuid) to authenticated, service_role;

-- ─── Lo storico: anteprima e lotto ──────────────────────────────────────────────────────────────────────
-- L'anteprima NON scrive: dice quante fatture già arrivate si collegherebbero al loro ordine citato.
create or replace function public.acquisti_ordine_dal_numero_anteprima(p_company uuid)
returns table (fattura_id uuid, numero_fattura text, data_fattura date, riferimento text, oda_numero text,
               importo_coincide boolean, gia_agganciata boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.ai_is_service_role() or public.puo_vedere_costi(p_company)) then return; end if;
  return query
    select f.id, f.numero_fattura, f.data_fattura, o.riferimento, o.oda_numero,
           (abs(coalesce(po.total, 0) - coalesce(f.totale_documento, 0)) <= 0.01
            or abs(coalesce(po.subtotal, 0) - coalesce(f.imponibile_totale, 0)) <= 0.01),
           f.purchase_order_id = o.oda_id
      from public.fatture_ricevute f
     cross join lateral public.acquisti_ordini_dal_numero(f.id) o
      join public.purchase_orders po on po.id = o.oda_id
     where f.company_id = p_company and f.fornitore_id is not null
       and f.xml_raw is not null and position('DatiOrdineAcquisto' in f.xml_raw) > 0
       and o.esito = 'collegamento'
       and not exists (select 1 from public.acquisti_collegamenti k
                        where k.company_id = f.company_id and k.da_tipo = 'fattura_ricevuta' and k.da_id = f.id
                          and k.a_tipo = 'ordine' and k.a_id = o.oda_id and k.regola = 'oda_numero_citato')
     order by f.data_fattura desc nulls last
     limit 500;
end $$;
revoke all on function public.acquisti_ordine_dal_numero_anteprima(uuid) from public, anon;
grant execute on function public.acquisti_ordine_dal_numero_anteprima(uuid) to authenticated, service_role;

-- Lo storico a lotti, dal solo servizio: l'anteprima si guarda prima.
create or replace function public.acquisti_ordine_dal_numero_lotto(p_company uuid, p_limite integer default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0; v integer := 0;
begin
  if not public.ai_is_service_role() then raise exception 'Solo il servizio.' using errcode = '42501'; end if;
  set local lock_timeout = '3s';
  for r in select f.id from public.fatture_ricevute f
            where f.company_id = p_company and f.fornitore_id is not null
              and f.xml_raw is not null and position('DatiOrdineAcquisto' in f.xml_raw) > 0
            order by f.data_fattura desc nulls last
            limit greatest(coalesce(p_limite, 200), 1)
  loop
    v := public.acquisti_ordine_dal_numero_registra(r.id);
    n := n + v;
  end loop;
  return jsonb_build_object('collegamenti_scritti', n);
end $$;
revoke all on function public.acquisti_ordine_dal_numero_lotto(uuid, integer) from public, anon, authenticated;

-- ─── L'anteprima del declassamento dell'aggancio per importo ────────────────────────────────────────────
-- Richiesta del titolare: prima di lasciare che il solo importo diventi una proposta, sapere azienda per
-- azienda quali fatture smetterebbero di collegarsi da sole, perché da quell'aggancio discende il costo
-- sull'ordine (`fattura_ricevuta_porta_costo_su_ordine`).
-- Misura del 30/11/2026: **3 coppie fattura/ordine in 1 azienda** (Impresa Vulcano, interruttore acceso),
-- nessuna delle quali cita un numero d'ordine; più 147 fatture già agganciate prima del 15/11 che restano
-- agganciate (144 Demo Azienda 2, 3 Demo Azienda). Il declassamento costa 3 clic in tutto.
create or replace function public.acquisti_ordine_importo_anteprima(p_company uuid default null)
returns table (company_id uuid, azienda text, interruttore boolean, fatture_solo_importo integer,
               fatture_numero_e_importo integer, storico_agganciato_senza_scelta integer)
language plpgsql stable security definer set search_path = public as $$
begin
  return query
    with aziende as (
      select c.id, c.name from public.companies c
       where (p_company is null or c.id = p_company)
         and (public.ai_is_service_role() or public.puo_vedere_costi(c.id))
    ), candidati as (
      -- Dal lato ordini: sono pochi, e così non si rilegge una fattura per volta.
      select a.id company_id, f.id fattura_id, c.identifica
        from aziende a
        join public.purchase_orders po on po.company_id = a.id
         and po.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
         and coalesce(po.total, po.subtotal, 0) > 0
        join public.fatture_ricevute f on f.company_id = a.id
         and f.purchase_order_id is null and not coalesce(f.aggancio_oda_manuale, false)
       cross join lateral public.acquisti_oda_da_importo(a.id, f.id, f.cedente_piva, f.cedente_cf,
                                                         f.totale_documento, f.imponibile_totale,
                                                         f.tipo_documento, f.xml_raw) c
       where c.oda_id = po.id
    )
    select a.id, a.name, coalesce(g.collegamento_automatico, false),
           count(distinct d.fattura_id) filter (where not d.identifica)::integer,
           count(distinct d.fattura_id) filter (where d.identifica)::integer,
           (select count(*)::integer from public.acquisti_collegamenti k
             where k.company_id = a.id and k.regola = 'oda_importo_fornitore_storico')
      from aziende a
      left join public.company_governance_settings g on g.company_id = a.id
      left join candidati d on d.company_id = a.id
     group by a.id, a.name, g.collegamento_automatico
     order by a.name;
end $$;
revoke all on function public.acquisti_ordine_importo_anteprima(uuid) from public, anon;
grant execute on function public.acquisti_ordine_importo_anteprima(uuid) to authenticated, service_role;
