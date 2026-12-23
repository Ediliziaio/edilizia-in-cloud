-- Le funzioni degli altri casi com'erano in produzione il 23/12/2026, prima di 20300117140000_date_oggi_in_italia_altri_casi:
-- testo preso da pg_get_functiondef, non dalle vecchie migrazioni. Serve a pagamentiOggiInItalia.test.ts e non va aggiornato.
-- Il carico di un ordine sta dietro un involucro commerciale: il numero della copia cambia da un database all'altro, qui è 1.

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1(p_oda_id uuid, p_warehouse_id uuid, p_scans jsonb, p_received_date date, p_request_id uuid, p_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE company uuid; replay jsonb; result jsonb;
BEGIN
 IF p_received_date IS NULL OR p_received_date > current_date THEN
  RAISE EXCEPTION 'Indica una data di ricezione valida.' USING ERRCODE='22023';
 END IF;
 IF length(coalesce(p_notes,'')) > 2000 THEN RAISE EXCEPTION 'Note troppo lunghe.' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_scans) IS DISTINCT FROM 'array' OR jsonb_array_length(p_scans)=0 OR jsonb_array_length(p_scans)>500 THEN
  RAISE EXCEPTION 'Indica almeno una riga di ordine valida.' USING ERRCODE='22023';
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_scans) v WHERE nullif(v->>'oda_item_id','') IS NULL OR nullif(v->>'stock_item_id','') IS NULL OR nullif(v->>'expected_received','') IS NULL)
    OR (SELECT count(*) FROM jsonb_array_elements(p_scans)) <> (SELECT count(DISTINCT (v->>'oda_item_id')::uuid) FROM jsonb_array_elements(p_scans) v) THEN
  RAISE EXCEPTION 'Ogni riga deve essere associata una sola volta a un articolo e a un residuo verificato.' USING ERRCODE='22023';
 END IF;
 SELECT company_id INTO company FROM public.purchase_orders WHERE id=p_oda_id;
 PERFORM public.warehouse_access_v2(company,'can_edit_warehouse');
 PERFORM public.warehouse_location_access_v3(company,p_warehouse_id);
 replay:=public.warehouse_claim_v2(company,p_request_id,'oda-receive-autonoma',
   jsonb_build_object('oda',p_oda_id,'warehouse',p_warehouse_id,'scans',p_scans,'date',p_received_date,'notes',p_notes));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 -- RICEZIONE_AUTONOMA_DDT_LOCK_V1
 PERFORM public.ricezione_autonoma_verifica_ddt(p_oda_id);
 PERFORM set_config('app.oda_received_request',p_request_id::text,true);
 PERFORM set_config('app.oda_received_date',p_received_date::text,true);
 PERFORM set_config('app.oda_received_note',coalesce(p_notes,''),true);
 SELECT to_jsonb(r) INTO result FROM public.receive_from_oda_via_scans(p_oda_id,p_warehouse_id,p_scans,NULL,NULL) r;
 PERFORM set_config('app.oda_received_request','',true);
 PERFORM set_config('app.oda_received_date','',true);
 PERFORM set_config('app.oda_received_note','',true);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=company AND request_id=p_request_id;
 RETURN result;
END $function$
;

CREATE OR REPLACE FUNCTION private.magazzino_matricole_documento(p_company uuid, p_azione text, p_dati jsonb, p_request uuid, p_versione text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 attore uuid:=auth.uid();
 b public.ddt_ricezione%rowtype;
 r public.ddt_righe%rowtype;
 o public.purchase_orders%rowtype;
 i public.purchase_order_items%rowtype;
 s public.warehouse_stock%rowtype;
 l public.stock_lotti%rowtype;
 wh uuid;
 stock uuid;
 sn jsonb:=p_dati->'matricole';
 n int;
 disponibili int;
 residuo numeric;
 arrivo date;
 codice text;
 scadenza date;
 chiave uuid:=gen_random_uuid();
 ricezione uuid;
 esito jsonb;
 proposta jsonb;
 versione text;
begin
 if attore is null or p_company is null or public.user_can_access_company(p_company) is not true
  or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is true
  or public.utente_sola_lettura(p_company) is not false
  or public.has_permission_for_company(attore,'can_view_warehouse',p_company) is not true
  or private.commercial_rpc_restricted(p_company,array[p_company]) is not false
  or exists(select from public.staff_permissions where company_id=p_company and user_id=attore and (only_assigned or only_my_warehouse))
 then raise insufficient_privilege; end if;
 perform private.commercial_rpc_assert_legacy(p_company,array[p_company]);
 perform public.warehouse_access_v2(p_company,'can_edit_warehouse');
 if p_azione is null or p_azione not in ('ricevi_ddt','crea_lotto','assegna_lotto')
  or jsonb_typeof(p_dati) is distinct from 'object' or (p_request is null)<>(p_versione is null)
 then raise exception 'Richiesta non valida' using errcode='22023'; end if;
 if p_azione='ricevi_ddt' and (
  public.has_permission_for_company(attore,'can_view_orders',p_company) is not true
  or public.has_permission_for_company(attore,'can_edit_orders',p_company) is not true
  or public.has_permission_for_company(attore,'can_manage_purchasing',p_company) is not true
 ) then raise insufficient_privilege; end if;
 if jsonb_typeof(sn) is distinct from 'array' or jsonb_array_length(sn) not between 1 and 100 then
  raise exception 'Indica da una a cento matricole' using errcode='22023';
 end if;
 n:=jsonb_array_length(sn);
 if (select count(distinct upper(v#>>'{}')) from jsonb_array_elements(sn) t(v)
     where jsonb_typeof(v)='string' and length(v#>>'{}') between 1 and 160 and btrim(v#>>'{}')=v#>>'{}')<>n
 then raise exception 'Controlla le matricole' using errcode='22023'; end if;
 if p_request is not null then
  esito:=public.warehouse_claim_v2(p_company,p_request,'matricole-'||p_azione,jsonb_build_array(p_dati,p_versione));
  if esito is not null then return esito; end if;
 end if;

 if p_azione='ricevi_ddt' then
  select * into b from public.ddt_ricezione where company_id=p_company and id=(p_dati->>'ddt_id')::uuid for update;
  if not found or b.warehouse_id is null or b.supplier_id is null or b.destinazione is distinct from 'magazzino'
   or b.has_damages or b.caricata_a_magazzino_at is not null
   or coalesce(b.stato,'') not in ('atteso','attesa','parziale','ricevuto','registrato')
  then raise exception 'Bolla non disponibile' using errcode='PT409'; end if;
  wh:=b.warehouse_id;
  perform public.warehouse_location_access_v3(p_company,wh);
  select * into o from public.purchase_orders where id=b.purchase_order_id and company_id=p_company for update;
  if not found or o.supplier_id is distinct from b.supplier_id or o.delivery_warehouse_id is distinct from wh
   or coalesce(o.status,'') not in ('inviato','confermato','parziale')
   or (b.order_id is not null and b.order_id is distinct from o.order_id)
  then raise exception 'Ordine non compatibile' using errcode='PT409'; end if;
  select * into r from public.ddt_righe where id=(p_dati->>'riga_id')::uuid and ddt_ricezione_id=b.id and company_id=p_company for update;
  if not found or r.movimento_id is not null or r.arrivo_registrato_il is not null or r.quantita is null
   or exists(select from public.ddt_consegne where company_id=p_company and riga_id=r.id)
  then raise exception 'Verifica i carichi già registrati' using errcode='PT409'; end if;
  select * into i from public.purchase_order_items where company_id=p_company and purchase_order_id=o.id and id=r.purchase_order_item_id for update;
  if not found or i.stock_item_id is null or (r.stock_item_id is not null and r.stock_item_id<>i.stock_item_id)
   or (i.warehouse_id is not null and i.warehouse_id<>wh) or i.ripartito or i.misura_tipo is not null
   or coalesce(to_jsonb(i.destinazioni_previste),'null'::jsonb) not in ('null'::jsonb,'[]'::jsonb)
   or (i.sku<>'' and r.codice_articolo<>'' and i.sku<>r.codice_articolo)
   or coalesce(i.quantity,0)-coalesce(i.quantity_received,0)<n
   or coalesce(public.ddt_unita(r.unita_misura),'')='' or public.ddt_unita(r.unita_misura) is distinct from public.ddt_unita(i.unit_of_measure)
  then raise exception 'Controlla riga ordine, unità e residui' using errcode='PT409'; end if;
  if exists(select from public.warehouse_oda_scan_receipts_v3 x where x.company_id=p_company
   and x.purchase_order_item_id=i.id and x.request_id is not null and x.ddt_ricezione_id is null
   and x.quantity_received>(select coalesce(sum(z.quantita),0) from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ricezione_id=x.id))
  then raise exception 'Verifica prima le ricezioni senza documento' using errcode='PT409'; end if;
  stock:=i.stock_item_id;
  arrivo:=(p_dati->>'data_ricezione')::date;
  select r.quantita-coalesce(sum(z.quantita),0) into residuo from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ddt_riga_id=r.id;
  if arrivo is null or not isfinite(arrivo) or arrivo>current_date or residuo<n then raise exception 'Data o residuo non validi' using errcode='22023'; end if;
  proposta:=jsonb_build_object('ddt_id',b.id,'numero_ddt',b.numero_ddt,'riga_id',r.id,'descrizione_bolla',r.descrizione,
   'ordine_id',o.id,'numero_ordine',o.oda_number,'fornitore_id',o.supplier_id,'riga_ordine_id',i.id,'data_ricezione',arrivo,
   'residuo_ddt_dopo',residuo-n,'residuo_ordine_dopo',i.quantity-coalesce(i.quantity_received,0)-n);
 else
  stock:=(p_dati->>'articolo_id')::uuid;
  select warehouse_id into wh from public.warehouse_stock where company_id=p_company and id=stock;
  if wh is null then raise insufficient_privilege; end if;
  perform public.warehouse_location_access_v3(p_company,wh);
  proposta:='{}'::jsonb;
 end if;
 select * into s from public.warehouse_stock where id=stock and company_id=p_company and warehouse_id=wh for update;
 if not found or s.tracking_mode is distinct from 'serialized'
  or not exists(select from public.warehouses where id=wh and company_id=p_company and is_active)
 then raise exception 'Articolo serializzato non disponibile' using errcode='PT409'; end if;
 proposta:=proposta||jsonb_build_object('articolo_id',s.id,'articolo',s.name,'magazzino_id',wh,'matricole',sn,'quantita',n);
 if p_azione='ricevi_ddt' then
  if public.ddt_unita(s.unita_misura) is distinct from public.ddt_unita(i.unit_of_measure)
   or exists(select from public.stock_units u where u.company_id=p_company and u.serial_number in (select jsonb_array_elements_text(sn)))
  then raise exception 'Unità diverse o matricola già registrata' using errcode='PT409'; end if;
 else
  perform id from public.stock_units u where u.company_id=p_company and u.stock_item_id=stock and u.warehouse_id=wh
   and u.serial_number in (select jsonb_array_elements_text(sn)) order by id for update;
  select count(distinct u.serial_number) into disponibili from public.stock_units u where u.company_id=p_company and u.stock_item_id=stock
   and u.warehouse_id=wh and u.lotto_id is null and u.serial_number in (select jsonb_array_elements_text(sn));
  if disponibili<>n then raise exception 'Matricole assenti o già assegnate' using errcode='PT409'; end if;
  if p_azione='crea_lotto' then
   codice:=btrim(p_dati->>'codice_lotto');
   scadenza:=(p_dati->>'scadenza')::date;
   if coalesce(length(codice),0) not between 1 and 100 or not isfinite(scadenza) then raise exception 'Codice o scadenza non validi' using errcode='22023'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_company::text||upper(codice),0));
   if exists(select from public.stock_lotti where company_id=p_company and upper(btrim(codice_lotto))=upper(codice))
   then raise exception 'Codice lotto esistente' using errcode='PT409'; end if;
   proposta:=proposta||jsonb_build_object('codice_lotto',codice,'scadenza',scadenza);
  else
   select * into l from public.stock_lotti where company_id=p_company and id=(p_dati->>'lotto_id')::uuid for update;
   if not found or l.stock_item_id is distinct from stock or l.warehouse_id is distinct from wh
   then raise exception 'Lotto non compatibile' using errcode='PT409'; end if;
   select count(*) into disponibili from public.stock_units where company_id=p_company and lotto_id=l.id;
   if disponibili+n>l.quantita then raise exception 'Quantità dichiarata del lotto superata' using errcode='PT409'; end if;
   proposta:=proposta||jsonb_build_object('lotto_id',l.id,'codice_lotto',l.codice_lotto,'scadenza',l.data_scadenza,'gia_associate',disponibili,'dichiarate',l.quantita);
  end if;
 end if;

 versione:=md5(jsonb_build_array(p_azione,proposta,r.updated_at,i.updated_at,s.unita_misura)::text);
 if p_request is null then return proposta||jsonb_build_object('versione',versione); end if;
 if versione<>p_versione then raise exception 'Anteprima superata' using errcode='PT409'; end if;
 if p_azione='ricevi_ddt' then
  esito:=public.warehouse_receive_oda_autonoma(o.id,wh,jsonb_build_array(jsonb_build_object(
   'oda_item_id',i.id,'stock_item_id',stock,'quantity',n,'expected_received',coalesce(i.quantity_received,0),'serial_numbers',sn)),arrivo,chiave,null);
  if (esito->>'created_units')::int is distinct from n or (esito->>'shipped_items')::int is distinct from 1 then raise exception 'Carico incompleto'; end if;
  select id into strict ricezione from public.warehouse_oda_scan_receipts_v3 where company_id=p_company and request_id=chiave and purchase_order_item_id=i.id;
  esito:=public.ricezione_autonoma_collega_ddt(b.id,r.id,ricezione,n,residuo,n,gen_random_uuid());
  if esito->>'collegamento_id' is null then raise exception 'Bolla non collegata'; end if;
  -- Il riferimento diretto serve anche al dettaglio della singola unità.
  update public.stock_units set purchase_ddt_ricezione_id=b.id,purchase_date=arrivo
   where company_id=p_company and stock_item_id=stock and warehouse_id=wh
    and purchase_ddt_ricezione_id is null and created_by=attore
    and serial_number in (select jsonb_array_elements_text(sn));
  get diagnostics disponibili=row_count;
  if disponibili<>n then raise exception 'Matricole non collegate alla bolla'; end if;
  esito:=proposta||jsonb_build_object('ricezione_id',ricezione,'collegamento_id',esito->'collegamento_id');
 else
  if p_azione='crea_lotto' then
   insert into public.stock_lotti(company_id,warehouse_id,stock_item_id,codice_lotto,descrizione,quantita,unita_misura,data_scadenza,created_by)
   values(p_company,wh,stock,codice,s.name,n,s.unita_misura,scadenza,attore) returning id into l.id;
  end if;
  update public.stock_units set lotto_id=l.id where company_id=p_company and stock_item_id=stock and warehouse_id=wh
   and lotto_id is null and serial_number in (select jsonb_array_elements_text(sn));
  get diagnostics disponibili=row_count;
  if disponibili<>n then raise exception 'Assegnazione incompleta'; end if;
  esito:=proposta||jsonb_build_object('lotto_id',l.id);
 end if;
 update public.warehouse_operation_requests set response=esito where company_id=p_company and request_id=p_request;
 return esito;
end $function$
;

CREATE OR REPLACE FUNCTION private.registro_subappalto(p_azienda uuid, p_commessa uuid, p_operazione jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  utente uuid := auth.uid();
  ordine public.orders%ROWTYPE;
  archivio private.registro_subappalto_commessa%ROWTYPE;
  tipo text := p_operazione->>'tipo';
  richiesta jsonb;
  offerta jsonb;
  voce jsonb;
  voce_id text;
  ambito text;
  id_richiesta text;
  id_contratto uuid;
  posizione integer;
  ditta public.subappaltatori%ROWTYPE;
BEGIN
  SELECT * INTO ordine FROM public.orders WHERE id = p_commessa AND company_id = p_azienda AND deleted_at IS NULL;
  IF utente IS NULL OR ordine.id IS NULL OR coalesce(public.utente_bloccato(), true)
    OR NOT coalesce(private.office_visible_order(p_commessa), false)
    OR NOT coalesce(public.has_permission_for_company(utente, 'can_view_orders', p_azienda), false)
    OR NOT coalesce(public.has_permission_for_company(utente, 'can_view_costs', p_azienda), false)
    OR NOT coalesce(public.has_permission_for_company(utente, 'can_view_subappaltatori_amministrazione', p_azienda), false)
    OR NOT coalesce(public.can_see_order(ordine.id, ordine.assigned_to, ordine.destination_warehouse_id), false)
  THEN RAISE EXCEPTION 'Archivio di subappalto non disponibile per questa commessa.' USING ERRCODE = '42501'; END IF;

  IF p_operazione IS NULL THEN
    SELECT * INTO archivio FROM private.registro_subappalto_commessa WHERE order_id = p_commessa;
    RETURN jsonb_build_object('versione', coalesce(archivio.versione, 0), 'richieste', coalesce(archivio.richieste, '[]'),
      'interne', coalesce(archivio.interne, '[]'));
  END IF;

  IF coalesce(public.utente_sola_lettura(p_azienda), true)
    OR NOT coalesce(public.has_permission_for_company(utente, 'can_edit_orders', p_azienda), false)
  THEN RAISE EXCEPTION 'Modifica del subappalto non consentita.' USING ERRCODE = '42501'; END IF;
  IF pg_column_size(p_operazione) > 2000000 OR tipo IS NULL OR tipo NOT IN ('crea', 'invia', 'offerta', 'contratto', 'interno')
  THEN RAISE EXCEPTION 'Operazione di subappalto non valida.' USING ERRCODE = '22023'; END IF;

  INSERT INTO private.registro_subappalto_commessa (order_id) VALUES (p_commessa) ON CONFLICT DO NOTHING;
  SELECT * INTO STRICT archivio FROM private.registro_subappalto_commessa WHERE order_id = p_commessa FOR UPDATE;
  IF tipo = 'crea' THEN
    richiesta := p_operazione->'richiesta';
    id_richiesta := (richiesta->>'id')::uuid::text;
    IF id_richiesta IS NULL THEN RAISE EXCEPTION 'Identificativo della richiesta mancante.' USING ERRCODE = '22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(archivio.richieste) AS r WHERE r->>'id' = id_richiesta) THEN
      SELECT * INTO ditta FROM public.subappaltatori WHERE company_id = p_azienda AND id = (richiesta->>'dittaId')::uuid AND is_active IS DISTINCT FROM false;
      IF ditta.id IS NULL OR coalesce(jsonb_typeof(richiesta->'righe'), '') <> 'array'
        OR jsonb_array_length(richiesta->'righe') NOT BETWEEN 1 AND 500
      THEN RAISE EXCEPTION 'Controlla ditta e voci da quotare.' USING ERRCODE = '22023'; END IF;
      IF (SELECT count(DISTINCT r->>'id') FROM jsonb_array_elements(richiesta->'righe') AS r) <> jsonb_array_length(richiesta->'righe')
      THEN RAISE EXCEPTION 'Il computo contiene voci duplicate o senza identificativo.' USING ERRCODE = '22023'; END IF;
      FOR voce IN SELECT value FROM jsonb_array_elements(richiesta->'righe') LOOP
        ambito := voce->>'ambito';
        IF ambito IS NULL OR coalesce(length(trim(voce->>'descrizione')), 0) NOT BETWEEN 1 AND 7000
          OR coalesce(jsonb_typeof(voce->'quantita'), '') <> 'number'
          OR (voce->>'quantita')::numeric <= 0 OR (voce->>'quantita')::numeric > 1000000000
          OR (voce->>'faseId' IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.order_work_phases f WHERE f.id::text = voce->>'faseId' AND f.company_id = p_azienda AND f.order_id = p_commessa))
          OR (voce->>'sottofaseId' IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.order_work_subphases s WHERE s.id::text = voce->>'sottofaseId' AND s.phase_id::text = voce->>'faseId'))
          OR (left(ambito, 2) = 'v:' AND NOT EXISTS (
            SELECT 1 FROM public.order_work_phase_voci v WHERE v.id::text = substr(ambito, 3) AND v.company_id = p_azienda
              AND v.order_id = p_commessa AND v.phase_id::text = voce->>'faseId'))
          OR (left(ambito, 2) <> 'v:' AND ambito <> coalesce('s:' || (voce->>'sottofaseId'), voce->>'faseId', 'altri-lavori'))
        THEN RAISE EXCEPTION 'Una lavorazione non è valida per questa commessa.' USING ERRCODE = '22023'; END IF;
      END LOOP;
      richiesta := (richiesta - 'contrattoId' - 'offerta' - 'inviataIl') || jsonb_build_object(
        'id', id_richiesta, 'dittaId', ditta.id, 'ditta', ditta.ragione_sociale,
        'commessa', ordine.order_code, 'luogo', ordine.work_address, 'creataIl', pg_catalog.clock_timestamp(),
        'destinatario', jsonb_build_object('indirizzo', ditta.indirizzo, 'partitaIva', ditta.piva, 'email', ditta.email));
      archivio.richieste := jsonb_build_array(richiesta) || archivio.richieste;
    END IF;
  ELSIF tipo = 'interno' THEN
    ambito := p_operazione->>'ambito';
    IF ambito IS NULL OR coalesce(jsonb_typeof(p_operazione->'interno'), '') <> 'boolean'
      OR NOT (
        EXISTS (SELECT 1 FROM public.order_work_phases f WHERE f.id::text = ambito AND f.company_id = p_azienda AND f.order_id = p_commessa)
        OR EXISTS (SELECT 1 FROM public.order_work_phase_voci v WHERE 'v:' || v.id::text = ambito AND v.company_id = p_azienda AND v.order_id = p_commessa)
        OR EXISTS (SELECT 1 FROM public.order_work_subphases s JOIN public.order_work_phases f ON f.id = s.phase_id
          WHERE 's:' || s.id::text = ambito AND f.company_id = p_azienda AND f.order_id = p_commessa)
      )
    THEN RAISE EXCEPTION 'Lavorazione non disponibile.' USING ERRCODE = '22023'; END IF;
    archivio.interne := archivio.interne - ambito;
    IF (p_operazione->>'interno')::boolean THEN archivio.interne := archivio.interne || jsonb_build_array(ambito); END IF;
  ELSE
    SELECT r, (i - 1)::integer INTO richiesta, posizione
      FROM jsonb_array_elements(archivio.richieste) WITH ORDINALITY AS dati(r, i)
      WHERE r->>'id' = p_operazione->>'id';
    IF posizione IS NULL THEN RAISE EXCEPTION 'Richiesta non disponibile nella commessa.' USING ERRCODE = 'P0002'; END IF;
    IF tipo = 'invia' THEN
      IF richiesta->>'inviataIl' IS NULL THEN richiesta := richiesta || jsonb_build_object('inviataIl', pg_catalog.clock_timestamp()); END IF;
    ELSIF tipo = 'offerta' THEN
      IF richiesta->>'contrattoId' IS NOT NULL OR richiesta#>>'{offerta,contrattoId}' IS NOT NULL
        OR coalesce(richiesta->'offerta', 'null'::jsonb) IS DISTINCT FROM coalesce(p_operazione->'precedente', 'null'::jsonb)
      THEN RAISE EXCEPTION 'L’offerta è cambiata. Riaprila per vedere la versione aggiornata.' USING ERRCODE = 'PT409'; END IF;
      offerta := p_operazione->'offerta';
      IF coalesce(jsonb_typeof(offerta->'prezzi'), '') <> 'object' OR offerta->'prezzi' = '{}'::jsonb
        OR coalesce(offerta->>'data', '') !~ '^\d{4}-\d{2}-\d{2}$' OR (offerta->>'data')::date > CURRENT_DATE
        OR coalesce(length(offerta->>'riferimento'), 0) > 250
      THEN RAISE EXCEPTION 'Verifica data, riferimento e prezzi dell’offerta.' USING ERRCODE = '22023'; END IF;
      FOR voce_id, voce IN SELECT key, value FROM jsonb_each(offerta->'prezzi') LOOP
        IF jsonb_typeof(voce) <> 'number' OR voce::numeric <= 0 OR voce::numeric > 1000000000
          OR voce::numeric <> round(voce::numeric, 2)
          OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(richiesta->'righe') AS r WHERE r->>'id' = voce_id)
        THEN RAISE EXCEPTION 'Una voce dell’offerta o il suo prezzo non è valido.' USING ERRCODE = '22023'; END IF;
      END LOOP;
      richiesta := richiesta || jsonb_build_object('offerta', offerta - 'contrattoId');
    ELSIF tipo = 'contratto' THEN
      id_contratto := (p_operazione->>'contrattoId')::uuid;
      IF NOT EXISTS (
        SELECT 1 FROM public.contratti_subappalto c LEFT JOIN public.subappaltatori_sicurezza s ON s.id = c.subappaltatore_id
        WHERE c.id = id_contratto AND c.order_id = p_commessa AND c.company_id = p_azienda
          AND coalesce(s.campo_subappaltatore_id, c.subappaltatore_id)::text = richiesta->>'dittaId'
      ) THEN RAISE EXCEPTION 'Il contratto non appartiene alla ditta di questa richiesta.' USING ERRCODE = '22023'; END IF;
      IF coalesce(richiesta->>'contrattoId', richiesta#>>'{offerta,contrattoId}', id_contratto::text) <> id_contratto::text
      THEN RAISE EXCEPTION 'Il computo è già collegato a un altro contratto.' USING ERRCODE = 'PT409'; END IF;
      IF coalesce((p_operazione->>'daOfferta')::boolean, false) THEN
        IF jsonb_typeof(richiesta->'offerta') IS DISTINCT FROM 'object'
        THEN RAISE EXCEPTION 'Offerta non disponibile.' USING ERRCODE = 'PT409'; END IF;
        richiesta := jsonb_set(richiesta, '{offerta,contrattoId}', to_jsonb(id_contratto));
      ELSE richiesta := richiesta || jsonb_build_object('contrattoId', id_contratto);
      END IF;
    END IF;
    archivio.richieste := jsonb_set(archivio.richieste, ARRAY[posizione::text], richiesta);
  END IF;

  UPDATE private.registro_subappalto_commessa
    SET versione = archivio.versione + 1, richieste = archivio.richieste, interne = archivio.interne WHERE order_id = p_commessa
    RETURNING * INTO archivio;
  RETURN jsonb_build_object('versione', archivio.versione, 'richieste', archivio.richieste, 'interne', archivio.interne);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.contabilita_stampa_definitiva(p_company uuid, p_anno integer, p_al date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE e public.contabilita_esercizi; v_dal date; v_n int; v_aperto int;
BEGIN
  IF NOT public.contabilita_puo_scrivere(p_company) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_al IS NULL OR extract(year FROM p_al) <> p_anno OR p_al > current_date THEN
    RAISE EXCEPTION 'Data non valida: dev''essere nell''esercizio e non nel futuro' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO e FROM public.contabilita_esercizi WHERE company_id = p_company AND anno = p_anno FOR UPDATE;
  -- La chiusura dell'anno prima scrive l'apertura al 1° gennaio: in un giornale già stampato non entrerebbe
  -- più, e l'anno prima non si chiuderebbe. Con l'apertura già nel giornale non c'è niente da aspettare.
  SELECT min(s.esercizio) INTO v_aperto FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.esercizio < p_anno
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_esercizi c WHERE c.company_id = p_company AND c.anno = s.esercizio AND c.chiuso_il IS NOT NULL);
  IF v_aperto IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.contabilita_scritture a WHERE a.company_id = p_company AND a.esercizio = p_anno AND a.origine = 'apertura'
          AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = a.id)) THEN
    RAISE EXCEPTION 'Chiudi prima l''esercizio %: la chiusura scrive l''apertura al 01/01/%, che in un giornale già stampato non entrerebbe più', v_aperto, v_aperto + 1 USING ERRCODE = '22023';
  END IF;
  -- Ammortamenti, rimanenze, ratei, TFR e chiusura stanno al 31/12: stampato quel giorno, l'anno non
  -- si chiuderebbe più.
  IF p_al = make_date(p_anno, 12, 31) AND e.chiuso_il IS NULL THEN
    RAISE EXCEPTION 'Il 31/12 si stampa dopo la chiusura dell''esercizio: le scritture di fine anno vanno a quella data. Stampa fino al 30/12, o chiudi prima' USING ERRCODE = '22023';
  END IF;
  IF e.stampato_fino_al IS NOT NULL AND p_al <= e.stampato_fino_al THEN
    RAISE EXCEPTION 'Il giornale è già stampato in definitivo fino al %', to_char(e.stampato_fino_al, 'DD/MM/YYYY') USING ERRCODE = '22023';
  END IF;
  v_dal := coalesce(e.stampato_fino_al + 1, make_date(p_anno, 1, 1));
  SELECT count(*) INTO v_n FROM public.contabilita_scritture
   WHERE company_id = p_company AND esercizio = p_anno AND data_registrazione BETWEEN v_dal AND p_al;
  INSERT INTO public.contabilita_esercizi (company_id, anno, stampato_fino_al, stampe, aggiornato_il)
  VALUES (p_company, p_anno, p_al, jsonb_build_array(jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n, 'il', now(), 'da', auth.uid())), now())
  ON CONFLICT (company_id, anno) DO UPDATE SET stampato_fino_al = p_al, aggiornato_il = now(),
    stampe = public.contabilita_esercizi.stampe || jsonb_build_array(jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n, 'il', now(), 'da', auth.uid()));
  RETURN jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n);
END $function$
;

CREATE OR REPLACE FUNCTION public.hr_sistema_giornate_mese(p_company uuid, p_mese date, p_tipo text, p_voci jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v record; n integer := 0;
begin
  if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true or public.utente_sola_lettura(p_company) then
    raise exception 'Modifica non autorizzata' using errcode = '42501'; end if;
  if p_mese is null or extract(day from p_mese) <> 1 or p_mese < date '2000-01-01' or p_mese > now()::date then raise exception 'Mese non valido'; end if;
  if p_tipo is null or p_tipo not in ('giornata_mancante', 'timbratura_orfana', 'rapportino_da_consolidare')
    or p_voci is null or jsonb_typeof(p_voci) <> 'array' or jsonb_array_length(p_voci) not between 1 and 2000 then raise exception 'Correzione non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-registro:' || p_company::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('hr-month:' || p_company::text || ':' || to_char(p_mese, 'YYYY-MM'), 0));
  if exists (select 1 from public.hr_chiusure_mensili c where c.company_id = p_company and c.mese = p_mese and c.stato = 'chiuso') then
    raise exception 'Mese HR % chiuso: serve una riapertura autorizzata con motivo', to_char(p_mese, 'YYYY-MM'); end if;
  -- Senza Natale in calendario il 25 dicembre risulterebbero tutti presenti.
  if p_tipo = 'giornata_mancante' then perform private.hr_assicura_festivita(p_company, extract(year from p_mese)::integer); end if;

  for v in
    select o.profilo_id, o.data, max(x.ore) ore, private.hr_ore_previste(o.profilo_id, o.data) previste
      from private.hr_ostacoli_mese(p_company, p_mese) o
      join jsonb_to_recordset(p_voci) as x(profilo uuid, data date, ore numeric) on x.profilo = o.profilo_id and (x.data = o.data or (x.data is null and p_tipo <> 'rapportino_da_consolidare'))
      join public.hr_profili h on h.id = o.profilo_id and h.company_id = p_company
     where o.tipo = p_tipo and o.data < (now() at time zone 'Europe/Rome')::date
       -- Chi ha chiesto un'assenza ancora da decidere non si segna presente: prima si risponde alla richiesta.
       and not (p_tipo = 'giornata_mancante' and exists (select 1 from public.hr_richieste q where q.company_id = p_company and q.profilo_id = o.profilo_id
         and q.stato = 'in_attesa' and q.data_inizio <= o.data and q.data_fine >= o.data
         and q.tipo not in ('straordinario', 'cambio_turno', 'rimborso', 'segnalazione', 'rettifica_timbratura', 'altro')))
     group by o.profilo_id, o.data order by o.data, o.profilo_id
  loop
    if p_tipo = 'giornata_mancante' then
      n := n + private.hr_compila_da_orario(p_company, v.data, v.data, v.profilo_id);
    elsif p_tipo = 'timbratura_orfana' then
      perform public.ricalcola_giornata_hr(v.profilo_id, v.data);
      if exists (select 1 from public.hr_giornate g where g.profilo_id = v.profilo_id and g.data = v.data) then n := n + 1; end if;
    else
      if v.ore is null or v.ore <= 0 or v.ore > 24 then raise exception 'Ore di cantiere non valide il %', to_char(v.data, 'DD/MM/YYYY'); end if;
      insert into public.hr_giornate (company_id, profilo_id, data, stato, ore_previste, ore_lavorate, ore_straordinario, bloccata, source, anomalia, updated_at)
      values (p_company, v.profilo_id, v.data, 'presente', v.previste, round(v.ore, 2), coalesce(round(greatest(0, v.ore - v.previste), 2), 0), true, 'manual', false, clock_timestamp())
      on conflict (profilo_id, data) do nothing;
      if found then n := n + 1; end if;
    end if;
  end loop;

  if n > 0 then
    perform public.log_activity(p_company, 'modification', 'hr.days.completed', auth.uid(), 'hr_giornate', p_company::text, to_char(p_mese, 'MM/YYYY'),
      case p_tipo when 'giornata_mancante' then 'Giorni vuoti segnati presenti secondo l''orario: ' when 'timbratura_orfana' then 'Ore ricalcolate dalle timbrature: ' else 'Ore di cantiere riportate nelle presenze: ' end || n,
      null, null, null, 'high', jsonb_build_object('mese', p_mese, 'tipo', p_tipo, 'giornate', n, 'voci', p_voci), 'rpc:hr_sistema_giornate_mese', null);
  end if;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION private.anticipi_compensazioni_al(p_company uuid, p_al date)
 RETURNS SETOF private.compensazioni_anticipi_fornitori
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT a.* FROM private.compensazioni_anticipi_fornitori a
  WHERE a.company_id=$1 AND a.data<=$2 AND NOT EXISTS(
    SELECT 1 FROM public.contabilita_scritture s WHERE s.storno_di=a.scrittura_id AND s.company_id=$1 AND s.data_registrazione<=$2
  )
$function$
;

CREATE OR REPLACE FUNCTION public.anticipi_compensazioni_costo(p_company uuid, p_costo uuid, p_al date)
 RETURNS TABLE(data date, importo numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT a.data,a.importo FROM private.anticipi_compensazioni_al($1,$3) a
   WHERE a.costo_id=$2 AND (public.ai_is_service_role() OR public.puo_vedere_scadenze($1))
$function$
;

CREATE OR REPLACE FUNCTION public.anticipi_compensati_costo(p_company uuid, p_costo uuid, p_al date)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT coalesce(sum(a.importo),0) FROM public.anticipi_compensazioni_costo($1,$2,$3) a
$function$
;

CREATE OR REPLACE FUNCTION public.anticipo_costo_ha_storico(p_company uuid, p_costo uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT (public.ai_is_service_role() OR public.puo_vedere_scadenze($1)) AND EXISTS (
    SELECT 1 FROM private.compensazioni_anticipi_fornitori a WHERE a.company_id=$1 AND a.costo_id=$2
  )
$function$
;

CREATE OR REPLACE FUNCTION public.spesa_pagamento_sincronizza(p_costo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.company_costs; totale numeric; pagato numeric; residuo numeric; quota numeric; s record; ultima date;
begin
 select * into c from public.company_costs where id=p_costo for update;
 perform public.spesa_pagamento_autorizza(c.company_id);
 totale:=public.spesa_pagamento_totale(c.id);
 select coalesce(sum(case when p.direction='uscita' then p.amount else -p.amount end),0),max(p.entry_date)
 into pagato,ultima from public.prima_nota_entries p where p.company_id=c.company_id and
 (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id));
 pagato:=pagato+public.anticipi_compensati_costo(c.company_id,c.id,current_date);
select pagato+q.importo,greatest(ultima,q.ultima_data) into pagato,ultima
        from private.quote_rate_autonome(c.company_id,c.id) q;
 ultima:=greatest(ultima,(select max(a.data) from public.anticipi_compensazioni_costo(c.company_id,c.id,current_date) a));
 if c.is_paid and pagato=0 and not exists(select 1 from public.prima_nota_entries where cost_id=c.id and reversal_of is not null) and not public.anticipo_costo_ha_storico(c.company_id,c.id) then raise exception 'Pagamento storico da riconciliare'; end if;
 if totale is null or totale<=0 or pagato<0 or pagato>totale+0.01 then raise exception 'Importi da riconciliare prima di registrare pagamenti'; end if;
 -- Non cambia il costo imponibile: il pagamento modifica soltanto la cassa.
 update public.company_costs set is_paid=(pagato>=totale),paid_date=case when pagato>=totale then ultima else null end where id=c.id;
 residuo:=pagato;
 for s in select * from public.scadenze where cost_id=c.id and company_id=c.company_id and direction='uscita' and status<>'annullata' order by due_date,id for update loop
  quota:=least(s.amount,greatest(0,residuo)); residuo:=residuo-quota;
  update public.scadenze set paid_amount=quota,status=case when quota>=amount then 'pagata' when quota>0 then 'parziale' else 'da_pagare' end,
   paid_date=case when quota>0 then ultima else null end where id=s.id;
 end loop;
 return jsonb_build_object('totale',totale,'pagato',pagato,'residuo',greatest(0,totale-pagato));
end $function$
;

CREATE OR REPLACE FUNCTION private.contabilita_storno_anticipo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_costo uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM private.anticipi_compensazioni_al(NEW.company_id, current_date) a
    JOIN public.contabilita_righe r ON r.id=a.anticipo_riga_id AND r.company_id=a.company_id
    WHERE r.scrittura_id=NEW.storno_di
  ) THEN RAISE EXCEPTION 'Storna prima le compensazioni dell’anticipo.' USING ERRCODE='23514'; END IF;
  SELECT a.costo_id INTO v_costo FROM private.compensazioni_anticipi_fornitori a
   WHERE a.company_id=NEW.company_id AND a.scrittura_id=NEW.storno_di;
  IF v_costo IS NOT NULL THEN
    IF NEW.data_registrazione<>current_date THEN
      RAISE EXCEPTION 'Per riaprire il debito, registra lo storno della compensazione alla data di oggi.' USING ERRCODE='22023';
    END IF;
    PERFORM public.spesa_pagamento_sincronizza(v_costo);
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION private.stipendio_cedolino_segue_scadenza()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'pagata' and old.status is distinct from 'pagata' then
    update public.hr_cedolini set stato = 'pagato', data_pagamento = coalesce(new.paid_date, current_date)
     where company_id = new.company_id and scadenza_id = new.id and stato <> 'pagato';
  elsif old.status = 'pagata' and new.status in ('da_pagare','parziale') then
    update public.hr_cedolini set stato = 'emesso', data_pagamento = null
     where company_id = new.company_id and scadenza_id = new.id and stato = 'pagato';
  end if;
  return null;
end $function$
;
