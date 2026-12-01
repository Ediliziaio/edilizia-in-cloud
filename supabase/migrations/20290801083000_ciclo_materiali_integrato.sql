-- Ciclo materiali: integrazione delle proposte verificate sul clone isolato.
-- Ogni patch conserva i propri controlli e interrompe la transazione se la base è diversa.
-- Le quantità storiche prive di unità non vengono modificate automaticamente.
set local lock_timeout = '3s';
set local statement_timeout = '60s';


-- Fase 01: materiali-preferenze-azienda.sql
-- Proposta locale: memorizza una preferenza, NON attiva automatismi o movimenti.
-- L'eventuale automazione richiede un motore server con prova di arrivo autorizzata.
create table if not exists public.materiali_preferenze_azienda (
  company_id uuid primary key references public.companies(id) on delete cascade,
  modalita text not null default 'manuale' check (modalita in ('manuale', 'automatica')),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);
alter table public.materiali_preferenze_azienda enable row level security;
revoke all on public.materiali_preferenze_azienda from public, anon, authenticated;

create or replace function public.materiali_preferenze_leggi(p_company_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_modalita text;
begin
  if auth.uid() is null or coalesce(public.utente_bloccato(), true) or not (
    coalesce(public.has_permission_for_company(auth.uid(), 'can_view_settings_orders', p_company_id), false)
    or coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id), false)
  ) then raise exception 'Non hai il permesso di leggere le impostazioni materiali.' using errcode = '42501'; end if;
  select p.modalita into v_modalita from public.materiali_preferenze_azienda p where p.company_id = p_company_id;
  return coalesce(v_modalita, 'manuale');
end $$;

create or replace function public.materiali_preferenze_salva(p_company_id uuid, p_modalita text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(public.utente_bloccato(), true) or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id), false)
  then raise exception 'Non hai il permesso di modificare le impostazioni materiali.' using errcode = '42501'; end if;
  if p_modalita is null or p_modalita not in ('manuale', 'automatica') then
    raise exception 'Modalità non valida.' using errcode = '22023';
  end if;
  insert into public.materiali_preferenze_azienda (company_id, modalita, updated_by, updated_at)
  values (p_company_id, p_modalita, auth.uid(), now())
  on conflict (company_id) do update set modalita = excluded.modalita, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $$;
revoke all on function public.materiali_preferenze_leggi(uuid), public.materiali_preferenze_salva(uuid,text) from public, anon;
grant execute on function public.materiali_preferenze_leggi(uuid), public.materiali_preferenze_salva(uuid,text) to authenticated;

-- Fase 02: oda-arrivo-permessi-decimali.sql
-- Proposta locale: non applicata al database remoto.
-- Conserva il contratto dell'RPC esistente, ma verifica i permessi prima di
-- qualunque effetto e non arrotonda le quantità nei movimenti di magazzino.
DO $patch$
DECLARE
  firma regprocedure := to_regprocedure('public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)');
  sorgente text;
  ancora text := $a$IF v_company_id IS NULL THEN RAISE EXCEPTION 'Nessuna azienda attiva'; END IF;$a$;
  guardia text := $g$
  -- ODA_ARRIVO_PERMESSI_V1
  IF NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_manage_purchasing', v_company_id), false)
     AND NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company_id), false)
     AND NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_company_id), false)
     AND NOT coalesce(public.e_super_admin_dentro(v_company_id), false) THEN
    RAISE EXCEPTION 'Non hai il permesso di registrare questa ricezione.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_righe) = 'array'
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_righe) r WHERE nullif(r->>'stock_item_id', '') IS NOT NULL)
     AND NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_company_id), false)
     AND NOT coalesce(public.e_super_admin_dentro(v_company_id), false) THEN
    RAISE EXCEPTION 'Non hai il permesso di caricare il magazzino.' USING ERRCODE = '42501';
  END IF;
  $g$;
BEGIN
  IF firma IS NULL THEN RAISE EXCEPTION 'RPC arrivo OdA non trovata'; END IF;
  SELECT pg_get_functiondef(firma) INTO sorgente;
  IF position('ODA_ARRIVO_PERMESSI_V1' IN sorgente) = 0 THEN
    IF position(ancora IN sorgente) = 0 THEN RAISE EXCEPTION 'RPC arrivo OdA diversa dalla versione attesa'; END IF;
    sorgente := replace(sorgente, ancora, ancora || guardia);
  END IF;
  sorgente := replace(sorgente, 'v_qty::integer', 'v_qty');
  EXECUTE sorgente;
END
$patch$;

-- Fase 03: ricezione-oda-autonoma.sql
-- Proposta locale: da verificare su schema isolato, non applicata in remoto.
-- Riusa gli stessi movimenti e il registro richieste del magazzino esistente.
ALTER TABLE public.warehouse_oda_scan_receipts_v3 ALTER COLUMN order_item_id DROP NOT NULL;
ALTER TABLE public.warehouse_oda_scan_receipts_v3
  ADD COLUMN IF NOT EXISTS warehouse_id uuid REFERENCES public.warehouses(id),
  ADD COLUMN IF NOT EXISTS confirmed_by uuid,
  ADD COLUMN IF NOT EXISTS request_id uuid,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS movimento_id uuid REFERENCES public.warehouse_movements(id),
  ADD COLUMN IF NOT EXISTS ddt_ricezione_id uuid REFERENCES public.ddt_ricezione(id);

DO $patch$
DECLARE
  definizione text;
  prima text := $old$     IF item.order_item_id IS NOT NULL THEN
       INSERT INTO public.warehouse_oda_scan_receipts_v3(company_id,purchase_order_id,purchase_order_item_id,order_item_id,quantity_received) VALUES(c,p_oda_id,item.id,item.order_item_id,qty);

     END IF;$old$;
  dopo text := $new$     INSERT INTO public.warehouse_oda_scan_receipts_v3(company_id,purchase_order_id,purchase_order_item_id,order_item_id,quantity_received,receipt_date,warehouse_id,confirmed_by,request_id,notes,ddt_ricezione_id)
     VALUES(c,p_oda_id,item.id,item.order_item_id,qty,coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date),p_warehouse_id,auth.uid(),nullif(current_setting('app.oda_received_request',true),'')::uuid,nullif(current_setting('app.oda_received_note',true),''),p_ddt_ricezione_id) RETURNING id INTO v_ricezione;$new$;
  controllo_residuo text := $old$     IF qty>item.quantity-item.quantity_received THEN RAISE EXCEPTION 'La quantità supera il residuo della riga ODA.' USING ERRCODE='PT409'; END IF;$old$;
  aggiorna_commessa text := $old$   IF linked IS NOT NULL AND item.order_item_id IS NOT NULL THEN
     UPDATE public.order_items SET warehouse_reserved_quantity=least(coalesce(quantity,0),public.warehouse_effective_reserve_v2(fulfillment_status,quantity,warehouse_reserved_quantity)+qty),quantity_received=coalesce(quantity_received,0)+qty,fulfillment_status='received',last_goods_receipt_date=now() WHERE id=item.order_item_id;
   END IF;$old$;
  movimento text := $old$   VALUES(s.id,'carico',qty,'Carico da ODA '||po.oda_number||coalesce(' · DDT '||nullif(btrim(p_ddt_number),''),''),auth.uid(),c,p_warehouse_id,CASE WHEN linked IS NOT NULL THEN item.unit_price*(1-item.discount_percent/100) ELSE s.unit_cost END);$old$;
BEGIN
  SELECT pg_get_functiondef('public.receive_from_oda_via_scans(uuid,uuid,jsonb,text,uuid)'::regprocedure) INTO definizione;
  IF position('app.oda_received_request' IN definizione)=0 THEN
    IF position(prima IN definizione)=0 THEN RAISE EXCEPTION 'Ricezione scansioni diversa dalla versione attesa'; END IF;
    definizione := replace(definizione,prima,dopo);
    IF position(controllo_residuo IN definizione)=0 OR position(aggiorna_commessa IN definizione)=0 OR position(movimento IN definizione)=0 OR position('scan jsonb; qty numeric;' IN definizione)=0 OR position('FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP' IN definizione)=0 THEN
      RAISE EXCEPTION 'Controlli ricezione scansioni diversi dalla versione attesa';
    END IF;
    definizione := replace(definizione, controllo_residuo,
      $new$     IF nullif(current_setting('app.oda_received_request',true),'') IS NOT NULL AND
       (item.quantity IS NULL OR item.quantity < 0 OR nullif(scan->>'expected_received','') IS NULL OR (scan->>'expected_received')::numeric IS DISTINCT FROM coalesce(item.quantity_received,0)) THEN
       RAISE EXCEPTION 'La riga è cambiata: aggiorna la proposta prima di confermare.' USING ERRCODE='PT409'; END IF;
$new$ || replace(controllo_residuo, 'item.quantity-item.quantity_received', 'item.quantity-coalesce(item.quantity_received,0)'));
    definizione := replace(definizione, 'SET quantity_received=quantity_received+qty,received_date=current_date',
      'SET quantity_received=coalesce(quantity_received,0)+qty,received_date=coalesce(nullif(current_setting(''app.oda_received_date'',true),'''')::date,current_date)');
    definizione := replace(definizione, 'last_delivery_date=current_date,updated_at=now()',
      'last_delivery_date=greatest(last_delivery_date,coalesce(nullif(current_setting(''app.oda_received_date'',true),'''')::date,current_date)),updated_at=now()');
    definizione := replace(definizione, 'THEN current_date ELSE actual_delivery_date END',
      'THEN coalesce(nullif(current_setting(''app.oda_received_date'',true),'''')::date,current_date) ELSE actual_delivery_date END');
    -- Un carico nel deposito non dimostra né un trasferimento né un consumo
    -- della commessa che ha generato il fabbisogno.
    definizione := replace(definizione, aggiorna_commessa,
      replace(aggiorna_commessa,'IF linked IS NOT NULL AND item.order_item_id IS NOT NULL THEN',
        $new$IF linked IS NOT NULL AND item.order_item_id IS NOT NULL AND nullif(current_setting('app.oda_received_request',true),'') IS NULL THEN$new$));
    definizione := replace(definizione,'scan jsonb; qty numeric;','scan jsonb; qty numeric; v_ricezione uuid; v_movimento uuid;');
    definizione := replace(definizione,'FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP',E'FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP\n   v_ricezione:=NULL; v_movimento:=NULL;');
    definizione := replace(definizione,movimento,
      rtrim(movimento,';') || E' RETURNING id INTO v_movimento;\n   IF v_ricezione IS NOT NULL THEN UPDATE public.warehouse_oda_scan_receipts_v3 SET movimento_id=v_movimento WHERE id=v_ricezione AND company_id=c; END IF;');
    EXECUTE definizione;
  END IF;
  SELECT pg_get_functiondef('public.warehouse_receipt_totals_v4(uuid)'::regprocedure) INTO definizione;
  IF position('i.order_item_id IS NOT NULL AND NOT public.riga_e_su_misura(i.order_item_id)' IN definizione)>0 THEN
    EXECUTE replace(definizione,'i.order_item_id IS NOT NULL AND NOT public.riga_e_su_misura(i.order_item_id)','NOT public.riga_e_su_misura(i.order_item_id)');
  ELSIF position('NOT public.riga_e_su_misura(i.order_item_id)' IN definizione)=0 THEN
    RAISE EXCEPTION 'Totali ricezioni diversi dalla versione attesa';
  END IF;
  SELECT pg_get_functiondef('public.crea_costo_da_ricezione_oda()'::regprocedure) INTO definizione;
  IF position('ODA_AUTONOMA_SENZA_COSTO_COMMESSA' IN definizione)=0 THEN
    IF position('begin' IN lower(definizione))=0 THEN RAISE EXCEPTION 'Trigger costo OdA diverso dalla versione attesa'; END IF;
    definizione := regexp_replace(definizione, E'\\mbegin\\M',
      E'begin\n  -- ODA_AUTONOMA_SENZA_COSTO_COMMESSA\n  if nullif(current_setting(''app.oda_received_request'',true),'''') is not null then return new; end if;', 'i');
    EXECUTE definizione;
  END IF;
END
$patch$;

CREATE OR REPLACE FUNCTION public.warehouse_receive_oda_autonoma(
 p_oda_id uuid, p_warehouse_id uuid, p_scans jsonb, p_received_date date, p_request_id uuid, p_notes text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
 PERFORM set_config('app.oda_received_request',p_request_id::text,true);
 PERFORM set_config('app.oda_received_date',p_received_date::text,true);
 PERFORM set_config('app.oda_received_note',coalesce(p_notes,''),true);
 SELECT to_jsonb(r) INTO result FROM public.receive_from_oda_via_scans(p_oda_id,p_warehouse_id,p_scans,NULL,NULL) r;
 PERFORM set_config('app.oda_received_request','',true);
 PERFORM set_config('app.oda_received_date','',true);
 PERFORM set_config('app.oda_received_note','',true);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=company AND request_id=p_request_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text) TO authenticated;

-- Fase 04: ddt_consegna_residuo_atteso.sql
-- PROPOSTA LOCALE: non applicare finché non revisionata e integrata.
-- Base: 20290313200000; mantiene la firma ma richiede il residuo visto dal chiamante.
-- I client precedenti devono essere aggiornati: rifiuta la scrittura se manca.
CREATE OR REPLACE FUNCTION public.ddt_conferma_consegna(p_id uuid, p_ddt uuid, p_righe jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d public.ddt_ricezione%rowtype; r public.ddt_righe%rowtype; op public.ddt_operazioni_consegna%rowtype;
 c public.ddt_consegne%rowtype; precedente public.ddt_consegne%rowtype;
 pi public.purchase_order_items%rowtype; po public.purchase_orders%rowtype; oi public.order_items%rowtype; ws public.warehouse_stock%rowtype;
 x jsonb; q numeric; gia numeric; gia_precedente numeric; v_tipo text; v_dest text; v_order uuid; v_wh uuid; v_oi uuid; v_stock uuid; v_mov uuid; v_unita text; v_id uuid; segno integer; n integer:=0;
begin
 select * into d from ddt_ricezione where id=p_ddt for update;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(d.company_id) or not coalesce(public.user_can_access_company(d.company_id),false)
 or not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',d.company_id) or public.has_permission_for_company(auth.uid(),'can_manage_purchasing',d.company_id) or public.has_permission_for_company(auth.uid(),'can_edit_warehouse',d.company_id) or public.e_super_admin_dentro(d.company_id),false) then raise exception 'Non puoi confermare questa consegna' using errcode='42501'; end if;
 if p_id is null or jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe) not between 1 and 500 then raise exception 'Scegli almeno una riga della consegna'; end if;
 select * into op from ddt_operazioni_consegna where id=p_id;
 if found then
  if op.company_id<>d.company_id or op.ddt_id<>d.id or op.payload<>p_righe then raise exception 'Identità dell’operazione già usata' using errcode='42501'; end if;
  return jsonb_build_object('gia_registrata',true,'righe',(select count(*) from ddt_consegne where operazione_id=p_id));
 end if;
 insert into ddt_operazioni_consegna(id,company_id,ddt_id,payload,created_by) values(p_id,d.company_id,d.id,p_righe,auth.uid());
 -- Ordine stabile fra più OdA: due DDT non si bloccano in ordine inverso.
 perform p.id from purchase_orders p where p.company_id=d.company_id and (p.id in (
  select i.purchase_order_id from purchase_order_items i where i.id in (
   select coalesce(nullif(t->>'purchase_order_item_id','')::uuid,rr.purchase_order_item_id) from jsonb_array_elements(p_righe) t
    join ddt_righe rr on rr.id=nullif(t->>'riga_id','')::uuid and rr.ddt_ricezione_id=d.id
   union select cc.purchase_order_item_id from jsonb_array_elements(p_righe) t
    join ddt_consegne cc on cc.id=nullif(t->>'consegna_origine_id','')::uuid and cc.company_id=d.company_id
  )
 ) OR (EXISTS (select 1 from jsonb_array_elements(p_righe) t join ddt_righe rr on rr.id=nullif(t->>'riga_id','')::uuid and rr.ddt_ricezione_id=d.id
      where (case when t ? 'purchase_order_item_id' then nullif(t->>'purchase_order_item_id','')::uuid else rr.purchase_order_item_id end) is null)
    AND (d.supplier_id IS NULL OR p.supplier_id IS NULL OR p.supplier_id=d.supplier_id))) order by p.id for update;

 for x in select * from jsonb_array_elements(p_righe) loop
  select * into r from ddt_righe where id=nullif(x->>'riga_id','')::uuid and ddt_ricezione_id=d.id for update;
  if not found then raise exception 'Una riga non appartiene alla bolla' using errcode='42501'; end if;
  -- Un'unica riga del DDT può essere ripartita su più ordini in conferme parziali.
  -- La bolla originale resta immutata; ciascuna consegna conserva la propria riga OdA.
  if x ? 'purchase_order_item_id' then
   r.purchase_order_item_id:=nullif(x->>'purchase_order_item_id','')::uuid;
   r.order_item_id:=null;
   r.abbinamento:='manuale';
  end if;
  if (r.arrivo_registrato_il is not null or r.movimento_id is not null) and not exists(select 1 from ddt_consegne where riga_id=r.id) then raise exception 'Questa riga è già stata ricevuta con la procedura precedente'; end if;
  q:=nullif(x->>'quantita','')::numeric;v_unita:=public.ddt_unita(r.unita_misura);
  if q is null or q<=0 or q>1000000000 or q::text in ('NaN','Infinity','-Infinity') or r.quantita is null or r.quantita<=0 or v_unita='' then raise exception 'Controlla quantità e unità sulla bolla prima di confermare'; end if;
  select coalesce(sum(quantita),0) into gia from ddt_consegne where riga_id=r.id;
  -- Confronto della proposta osservata, sotto il lock già preso sulla bolla e sulla riga.
  if not (x ? 'residuo_atteso') then
   raise exception 'Aggiorna l’app e verifica le quantità prima di confermare' using errcode='22023';
  end if;
  if x ? 'residuo_atteso' then
   -- Le righe di questa stessa operazione non rendono obsoleto il suo
   -- riepilogo: una quota può andare in magazzino e una in cantiere.
   select coalesce(sum(quantita),0) into gia_precedente from ddt_consegne where riga_id=r.id and operazione_id <> p_id;
   if jsonb_typeof(x->'residuo_atteso') is distinct from 'number'
      or (x->>'residuo_atteso')::numeric < 0
      or abs((x->>'residuo_atteso')::numeric - greatest(0, r.quantita - gia_precedente)) > 0.000001 then
    raise exception 'La consegna è cambiata: aggiorna le quantità e verifica prima di confermare' using errcode='40001';
   end if;
  end if;
  if gia+q>r.quantita then raise exception 'La quantità supera quella ancora da confermare sulla bolla'; end if;
  v_tipo:=coalesce(x->>'tipo','ingresso');v_dest:=coalesce(x->>'destinazione',d.destinazione);v_mov:=null;v_oi:=null;v_stock:=null;
  if v_tipo not in ('ingresso','reso','servizio') or v_dest not in ('cantiere','magazzino') then raise exception 'Tipo o destinazione non validi'; end if;
  v_order:=coalesce(nullif(x->>'order_id','')::uuid,d.order_id);v_wh:=case when v_dest='magazzino' then coalesce(nullif(x->>'warehouse_id','')::uuid,d.warehouse_id) else null end;
  if v_dest='cantiere' and not exists(select 1 from orders where id=v_order and company_id=d.company_id and deleted_at is null) then raise exception 'Scegli una commessa attiva di questa azienda'; end if;
  if v_dest='magazzino' and (not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_warehouse',d.company_id) or public.e_super_admin_dentro(d.company_id),false) or not exists(select 1 from warehouses where id=v_wh and company_id=d.company_id)) then raise exception 'Magazzino non disponibile o permesso mancante' using errcode='42501'; end if;
  pi:=null;po:=null;precedente:=null;segno:=case when v_tipo='reso' then -1 else 1 end;
  if v_tipo='reso' then
   select * into precedente from ddt_consegne where id=nullif(x->>'consegna_origine_id','')::uuid and company_id=d.company_id and tipo='ingresso' for update;
   if not found or precedente.destinazione<>v_dest or precedente.order_id is distinct from v_order or precedente.warehouse_id is distinct from v_wh or precedente.unita_misura<>v_unita
    or not exists(select 1 from ddt_ricezione a where a.id=precedente.ddt_id and a.supplier_id is not distinct from d.supplier_id) then raise exception 'Scegli la consegna originale dello stesso fornitore e destinazione'; end if;
   if q+(select coalesce(sum(quantita),0) from ddt_consegne where consegna_origine_id=precedente.id)>precedente.quantita then raise exception 'Il reso supera la quantità della consegna originale'; end if;
   v_oi:=precedente.order_item_id;v_stock:=precedente.stock_item_id;
  end if;
  if v_tipo<>'servizio' and coalesce(precedente.purchase_order_item_id,r.purchase_order_item_id) is not null then
   select * into pi from purchase_order_items where id=coalesce(precedente.purchase_order_item_id,r.purchase_order_item_id) and company_id=d.company_id for update;
   if not found then raise exception 'Riga OdA non disponibile'; end if;
   select * into po from purchase_orders where id=pi.purchase_order_id and company_id=d.company_id for update;
   if not found or po.status not in ('inviato','confermato','parziale','ricevuto') or po.supplier_id is distinct from d.supplier_id or (po.order_id is not null and po.order_id is distinct from v_order) then raise exception 'L’OdA deve essere emesso e coerente con fornitore e commessa'; end if;
   if public.ddt_unita(pi.unit_of_measure)<>v_unita then
    if pi.unit_of_measure is not null or not coalesce((x->>'conferma_unita')::boolean,false) then raise exception 'L’unità della bolla non coincide con quella dell’OdA: correggi l’abbinamento'; end if;
    update purchase_order_items set unit_of_measure=r.unita_misura where id=pi.id;
   end if;
   if segno=1 and coalesce(pi.quantity_received,0)+q>pi.quantity and not coalesce((x->>'accetta_eccedenza')::boolean,false) then raise exception 'Quantità superiore all’OdA: serve accettare esplicitamente l’eccedenza'; end if;
   if coalesce(pi.quantity_received,0)+segno*q<0 then raise exception 'Il reso supera la quantità ricevuta sull’OdA'; end if;
   v_oi:=coalesce(v_oi,pi.order_item_id);
  elsif v_tipo='ingresso' and d.purchase_order_id is not null and r.abbinamento is distinct from 'manuale' then
   raise exception 'Abbina la riga all’OdA o conferma che è un articolo fuori ordine';
  end if;
  if v_tipo<>'servizio' and v_dest='cantiere' then
   v_oi:=coalesce(v_oi,nullif(x->>'order_item_id','')::uuid,r.order_item_id);
   if v_oi is not null then
    select i.* into oi from order_items i join orders o on o.id=i.order_id where i.id=v_oi and i.order_id=v_order and o.company_id=d.company_id for update of i;
    if not found then raise exception 'Articolo della commessa non valido'; end if;
    if public.ddt_unita(oi.unita_misura)<>v_unita then
     if oi.unita_misura is not null or (pi.id is null and not coalesce((x->>'conferma_unita')::boolean,false)) then raise exception 'Conferma l’unità dell’articolo della commessa prima di sommare le quantità'; end if;
     update order_items set unita_misura=r.unita_misura where id=v_oi;
    end if;
   else
    if not coalesce((x->>'crea_articolo')::boolean,false) or v_tipo='reso' then raise exception 'Scegli un articolo della commessa oppure conferma la creazione di un nuovo articolo'; end if;
    insert into order_items(order_id,name,description,quantity,quantity_received,purchase_price,prezzo_da_definire,stock_item_id,supplier_id,product_code,unita_misura,status,origine_materiale,natura_riga,ddt_riga_origine_id,origini)
    values(v_order,r.descrizione,r.descrizione,0,0,r.prezzo_unitario,r.prezzo_unitario is null,null,d.supplier_id,r.codice_articolo,r.unita_misura,'in_cantiere','manuale','materiale',r.id,jsonb_build_array(jsonb_build_object('tipo','ddt','ddt_id',d.id)))
    on conflict(order_id,ddt_riga_origine_id) where ddt_riga_origine_id is not null do update set updated_at=now() returning * into oi;
    v_oi:=oi.id;
   end if;
   if coalesce(oi.quantity_received,0)+segno*q<0 then raise exception 'Il reso supera i materiali ricevuti in cantiere'; end if;
   update order_items set quantity=case when ddt_riga_origine_id=r.id then greatest(coalesce(quantity,0),coalesce(quantity_received,0)+segno*q) else quantity end,
    quantity_received=coalesce(quantity_received,0)+segno*q,last_goods_receipt_date=now(),fulfillment_status=case when coalesce(quantity_received,0)+segno*q>=coalesce(quantity,0) then 'received' else 'not_started' end,updated_at=now() where id=v_oi;
   -- stock_item_id dell'articolo preesistente non viene usato per carichi/scarichi: consegna diretta.
  elsif v_tipo<>'servizio' and v_dest='magazzino' then
   v_stock:=coalesce(v_stock,nullif(x->>'stock_item_id','')::uuid,pi.stock_item_id);
   if v_stock is not null then
    select * into ws from warehouse_stock where id=v_stock and company_id=d.company_id and warehouse_id=v_wh for update;
    if not found or ws.tracking_mode='serialized' then raise exception 'Articolo di magazzino non valido o con numeri di serie da registrare'; end if;
    if public.ddt_unita(ws.unita_misura)<>v_unita then
     if ws.unita_misura is not null or not coalesce((x->>'conferma_unita')::boolean,false) then raise exception 'Conferma l’unità dell’articolo di magazzino prima di sommare le quantità'; end if;
     update warehouse_stock set unita_misura=r.unita_misura where id=v_stock;
    end if;
   else
    if not coalesce((x->>'crea_articolo')::boolean,false) or v_tipo='reso' then raise exception 'Scegli l’articolo di magazzino o conferma la creazione'; end if;
    insert into warehouse_stock(company_id,warehouse_id,name,quantity,unit_cost,prezzo_da_definire,supplier_id,internal_code,unita_misura)
    values(d.company_id,v_wh,r.descrizione,0,coalesce(r.prezzo_unitario,0),r.prezzo_unitario is null,d.supplier_id,r.codice_articolo,r.unita_misura) returning * into ws;
    v_stock:=ws.id;
   end if;
   if ws.quantity+segno*q<0 then raise exception 'Giacenza insufficiente per il reso'; end if;
   insert into warehouse_movements(company_id,warehouse_id,stock_item_id,quantity,movement_type,performed_by,order_id,order_item_id,unit_cost,notes)
   values(d.company_id,v_wh,v_stock,q,case when segno=1 then 'carico' else 'scarico' end,auth.uid(),null,null,r.prezzo_unitario,'DDT '||d.numero_ddt||' · consegna '||p_id::text) returning id into v_mov;
   update warehouse_stock set quantity=quantity+segno*q,last_delivery_date=d.data_ricezione,updated_at=now() where id=v_stock;
  end if;
  if pi.id is not null then
   update purchase_order_items set quantity_received=coalesce(quantity_received,0)+segno*q,received_date=d.data_ricezione,stock_item_id=case when v_dest='magazzino' then v_stock else null end where id=pi.id;
   update purchase_orders set status=case when not exists(select 1 from purchase_order_items where purchase_order_id=po.id and coalesce(quantity_received,0)<quantity) then 'ricevuto' else 'parziale' end,updated_at=now() where id=po.id;
  end if;
  insert into ddt_consegne(company_id,operazione_id,ddt_id,riga_id,tipo,consegna_origine_id,quantita,unita_misura,destinazione,order_id,warehouse_id,order_item_id,stock_item_id,purchase_order_item_id,movimento_id,created_by)
  values(d.company_id,p_id,d.id,r.id,v_tipo,precedente.id,q,v_unita,v_dest,v_order,v_wh,v_oi,v_stock,pi.id,v_mov,auth.uid()) returning id into v_id;
  -- Questa marca esclude anche le vecchie procedure di ricezione: non possono contare la riga di nuovo.
  update ddt_righe set arrivo_registrato_il=now() where id=r.id;
  n:=n+1;
 end loop;
 -- 12/11/2026: la bolla dice «caricata in magazzino» anche quando il carico
 -- passa dalle consegne. Prima lo scriveva solo bolla_carica_magazzino, che
 -- nessuno chiamava più, e la scheda Collegamenti diceva «Carico non ancora
 -- confermato» a merce già in giacenza. La data si mette quando c'è almeno un
 -- ingresso in magazzino, la bolla è per il magazzino (il vincolo
 -- ddt_ricezione_cantiere_non_carica_magazzino lo vieta alle bolle per il cantiere:
 -- per quelle lo stato si legge da ddt_consegne) e non resta nessuna riga da
 -- confermare (stessa regola delle «righe aperte» della scheda).
 update ddt_ricezione d2 set caricata_a_magazzino_at=now()
  where d2.id=d.id and d2.caricata_a_magazzino_at is null
  and exists(select 1 from ddt_consegne k where k.ddt_id=d.id and k.company_id=d.company_id and k.destinazione='magazzino' and k.tipo='ingresso')
  and d.destinazione='magazzino' and (not exists(
   select 1 from ddt_righe x where x.ddt_ricezione_id=d.id and x.movimento_id is null
   and not (x.arrivo_registrato_il is not null and not exists(select 1 from ddt_consegne k2 where k2.riga_id=x.id))
   and coalesce(x.quantita,0)>(select coalesce(sum(k3.quantita),0) from ddt_consegne k3 where k3.riga_id=x.id)));
 return jsonb_build_object('gia_registrata',false,'righe',n);
end $function$;

-- Fase 05: collega-ricezione-autonoma-ddt.sql
-- PROPOSTA LOCALE. Dipende da ricezione-oda-autonoma.sql e va applicata
-- DOPO l'eventuale sostituzione di ddt_conferma_consegna.
-- Una quota collega documenti a un evento fisico già avvenuto: non crea
-- carichi, non cambia l'OdA e non modifica il conto economico.
CREATE TABLE IF NOT EXISTS public.ricezione_autonoma_ddt_quote (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id),
 ricezione_id uuid NOT NULL REFERENCES public.warehouse_oda_scan_receipts_v3(id),
 ddt_riga_id uuid NOT NULL REFERENCES public.ddt_righe(id),
 quantita numeric NOT NULL CHECK (quantita > 0 AND quantita <= 1000000000),
 request_id uuid NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, request_id)
);
CREATE INDEX IF NOT EXISTS ricezione_autonoma_ddt_quote_riga_idx ON public.ricezione_autonoma_ddt_quote(company_id,ddt_riga_id);
CREATE INDEX IF NOT EXISTS ricezione_autonoma_ddt_quote_ricezione_idx ON public.ricezione_autonoma_ddt_quote(company_id,ricezione_id);
ALTER TABLE public.ricezione_autonoma_ddt_quote ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ricezione_autonoma_ddt_quote FROM PUBLIC,anon,authenticated;

-- Una verifica esplicita vale esclusivamente per una ricezione e una riga:
-- non modifica la ricezione e non vale per altre bolle o altre righe.
CREATE TABLE IF NOT EXISTS public.ricezione_autonoma_ddt_esclusioni (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(id),
 ricezione_id uuid NOT NULL REFERENCES public.warehouse_oda_scan_receipts_v3(id),
 ddt_riga_id uuid NOT NULL REFERENCES public.ddt_righe(id), motivazione text NOT NULL CHECK (length(btrim(motivazione)) BETWEEN 10 AND 1000),
 request_id uuid NOT NULL, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz, revoked_by uuid, revoked_reason text, revoke_request_id uuid,
 CHECK ((revoked_at IS NULL AND revoked_by IS NULL AND revoked_reason IS NULL AND revoke_request_id IS NULL)
     OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revoked_reason IS NOT NULL AND length(btrim(revoked_reason)) BETWEEN 10 AND 1000 AND revoke_request_id IS NOT NULL)),
 UNIQUE(company_id,request_id), UNIQUE(company_id,revoke_request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ricezione_autonoma_ddt_esclusione_attiva ON public.ricezione_autonoma_ddt_esclusioni(company_id,ricezione_id,ddt_riga_id) WHERE revoked_at IS NULL;
ALTER TABLE public.ricezione_autonoma_ddt_esclusioni ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ricezione_autonoma_ddt_esclusioni FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.ricezione_autonoma_collega_ddt(
 p_ddt uuid, p_ddt_riga uuid, p_ricezione uuid, p_quantita numeric,
 p_residuo_ddt numeric, p_residuo_ricezione numeric, p_request_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d public.ddt_ricezione; r public.ddt_righe; rec public.warehouse_oda_scan_receipts_v3;
 po public.purchase_orders; pi public.purchase_order_items; m public.warehouse_movements;
 residuo_ddt numeric; residuo_rec numeric; replay jsonb; result jsonb; nuova uuid;
BEGIN
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(d.company_id) OR NOT coalesce(public.user_can_access_company(d.company_id),false) THEN
  RAISE EXCEPTION 'Non puoi collegare questa ricezione.' USING ERRCODE='42501';
 END IF;
 PERFORM public.warehouse_access_v2(d.company_id,'can_edit_warehouse');
 IF p_quantita IS NULL OR p_quantita::text IN ('NaN','Infinity','-Infinity') OR p_quantita<=0 OR p_quantita>1000000000
   OR p_residuo_ddt IS NULL OR p_residuo_ricezione IS NULL THEN
  RAISE EXCEPTION 'Controlla quantità e residui.' USING ERRCODE='22023';
 END IF;
 replay:=public.warehouse_claim_v2(d.company_id,p_request_id,'collega-ricezione-ddt',
   jsonb_build_object('ddt',p_ddt,'riga',p_ddt_riga,'ricezione',p_ricezione,'quantita',p_quantita,'residuo_ddt',p_residuo_ddt,'residuo_ricezione',p_residuo_ricezione));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 -- Stesso ordine dei lock del flusso DDT: documento, ordine, riga, ricezione.
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND OR d.stato IN ('annullato','annullata') THEN RAISE EXCEPTION 'Bolla non disponibile.' USING ERRCODE='PT409'; END IF;
 SELECT * INTO rec FROM public.warehouse_oda_scan_receipts_v3 WHERE id=p_ricezione AND company_id=d.company_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ricezione non disponibile.' USING ERRCODE='42501'; END IF;
 SELECT * INTO po FROM public.purchase_orders WHERE id=rec.purchase_order_id AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND OR po.supplier_id IS NULL OR d.supplier_id IS NULL OR po.supplier_id IS DISTINCT FROM d.supplier_id THEN
  RAISE EXCEPTION 'Verifica il fornitore della bolla e dell’ordine.' USING ERRCODE='22023';
 END IF;
 SELECT * INTO pi FROM public.purchase_order_items WHERE id=rec.purchase_order_item_id AND purchase_order_id=po.id AND company_id=d.company_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Riga d’ordine non disponibile.' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM public.ddt_righe WHERE id=p_ddt_riga AND ddt_ricezione_id=d.id AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND OR r.purchase_order_item_id IS DISTINCT FROM pi.id THEN
  RAISE EXCEPTION 'Abbina prima la riga della bolla alla stessa riga d’ordine.' USING ERRCODE='22023';
 END IF;
 IF EXISTS (SELECT 1 FROM public.ricezione_autonoma_ddt_esclusioni e WHERE e.company_id=d.company_id AND e.ddt_riga_id=r.id AND e.ricezione_id=rec.id AND e.revoked_at IS NULL) THEN
  RAISE EXCEPTION 'Questa ricezione è stata dichiarata estranea alla riga: verifica la decisione prima di collegarla.' USING ERRCODE='PT409';
 END IF;
 SELECT * INTO rec FROM public.warehouse_oda_scan_receipts_v3 WHERE id=p_ricezione AND company_id=d.company_id AND purchase_order_id=po.id AND purchase_order_item_id=pi.id FOR UPDATE;
 IF NOT FOUND OR rec.movimento_id IS NULL OR rec.warehouse_id IS NULL OR rec.request_id IS NULL
   OR (rec.ddt_ricezione_id IS NOT NULL AND rec.ddt_ricezione_id<>d.id) THEN
  RAISE EXCEPTION 'La ricezione non ha un movimento autonomo verificabile.' USING ERRCODE='22023';
 END IF;
 PERFORM public.warehouse_location_access_v3(d.company_id,rec.warehouse_id);
 SELECT * INTO m FROM public.warehouse_movements WHERE id=rec.movimento_id AND company_id=d.company_id;
 IF NOT FOUND OR m.movement_type <> 'carico' OR m.warehouse_id IS DISTINCT FROM rec.warehouse_id OR m.stock_item_id IS DISTINCT FROM pi.stock_item_id OR m.quantity IS DISTINCT FROM rec.quantity_received THEN
  RAISE EXCEPTION 'Il movimento originale non coincide con la ricezione.' USING ERRCODE='PT409';
 END IF;
 IF public.ddt_unita(r.unita_misura)='' OR public.ddt_unita(r.unita_misura) IS DISTINCT FROM public.ddt_unita(pi.unit_of_measure)
   OR r.quantita IS NULL OR r.quantita<=0 THEN RAISE EXCEPTION 'Verifica unità e quantità della bolla.' USING ERRCODE='22023'; END IF;
 SELECT r.quantita - coalesce((SELECT sum(c.quantita) FROM public.ddt_consegne c WHERE c.riga_id=r.id),0)
   - coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=d.company_id AND q.ddt_riga_id=r.id),0) INTO residuo_ddt;
 SELECT rec.quantity_received - coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=d.company_id AND q.ricezione_id=rec.id),0) INTO residuo_rec;
 IF p_residuo_ddt::text IN ('NaN','Infinity','-Infinity') OR p_residuo_ricezione::text IN ('NaN','Infinity','-Infinity')
   OR p_residuo_ddt IS DISTINCT FROM residuo_ddt OR p_residuo_ricezione IS DISTINCT FROM residuo_rec THEN
  RAISE EXCEPTION 'Le quantità sono cambiate: ricarica e verifica la proposta.' USING ERRCODE='PT409';
 END IF;
 IF p_quantita>residuo_ddt OR p_quantita>residuo_rec THEN RAISE EXCEPTION 'La quantità supera il residuo disponibile.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.ricezione_autonoma_ddt_quote(company_id,ricezione_id,ddt_riga_id,quantita,request_id,created_by)
 VALUES(d.company_id,rec.id,r.id,p_quantita,p_request_id,auth.uid()) RETURNING id INTO nuova;
 result:=jsonb_build_object('collegamento_id',nuova,'movimento_id',rec.movimento_id,'quantita',p_quantita);
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=d.company_id AND request_id=p_request_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.ricezione_autonoma_collega_ddt(uuid,uuid,uuid,numeric,numeric,numeric,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ricezione_autonoma_collega_ddt(uuid,uuid,uuid,numeric,numeric,numeric,uuid) TO authenticated;

-- Elenco circoscritto all'ordine: la disponibilità è soltanto una proposta,
-- i residui vengono verificati nuovamente sotto lock al collegamento.
DROP FUNCTION IF EXISTS public.ricezione_autonoma_candidati_ddt(uuid);
CREATE OR REPLACE FUNCTION public.ricezione_autonoma_candidati_ddt(p_oda uuid,p_dopo_ricezione uuid DEFAULT NULL,p_dopo_riga uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE po public.purchase_orders; x record; risultato jsonb := '[]'::jsonb; n integer := 0; altra boolean := false; ultima_ricezione uuid; ultima_riga uuid;
BEGIN
 IF (p_dopo_ricezione IS NULL) <> (p_dopo_riga IS NULL) THEN RAISE EXCEPTION 'Cursore non valido.' USING ERRCODE='22023'; END IF;
 SELECT * INTO po FROM public.purchase_orders WHERE id=p_oda;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(po.company_id) OR NOT coalesce(public.user_can_access_company(po.company_id),false) THEN
  RAISE EXCEPTION 'Non puoi consultare queste ricezioni.' USING ERRCODE='42501';
 END IF;
 PERFORM public.warehouse_access_v2(po.company_id,'can_edit_warehouse');
 FOR x IN
  WITH pagina AS MATERIALIZED (
   SELECT s.id ricezione_id,r.id riga_id
   FROM public.warehouse_oda_scan_receipts_v3 s
   JOIN public.purchase_order_items pi ON pi.id=s.purchase_order_item_id AND pi.company_id=po.company_id AND pi.purchase_order_id=po.id
   JOIN public.ddt_righe r ON (r.purchase_order_item_id=pi.id OR r.purchase_order_item_id IS NULL) AND r.company_id=po.company_id
   JOIN public.ddt_ricezione d ON d.id=r.ddt_ricezione_id AND d.company_id=po.company_id AND (r.purchase_order_item_id=pi.id OR d.supplier_id=po.supplier_id OR d.supplier_id IS NULL OR po.supplier_id IS NULL)
   WHERE s.company_id=po.company_id AND s.purchase_order_id=po.id AND s.request_id IS NOT NULL
     AND s.ddt_ricezione_id IS NULL AND s.movimento_id IS NOT NULL AND s.warehouse_id IS NOT NULL
     AND coalesce(public.warehouse_location_allowed_v3(po.company_id,s.warehouse_id),false)
     AND coalesce(d.stato,'') NOT IN ('annullato','annullata')
     AND (p_dopo_ricezione IS NULL OR (s.id,r.id) > (p_dopo_ricezione,p_dopo_riga))
   ORDER BY s.id,r.id LIMIT 26
  )
  SELECT s.id ricezione_id,s.warehouse_id,s.receipt_date,s.quantity_received,
    pi.description,pi.unit_of_measure,d.id ddt_id,d.numero_ddt,d.data_ricezione,r.id riga_id,
    r.descrizione descrizione_bolla,r.unita_misura unita_bolla,
    (r.purchase_order_item_id=pi.id AND d.supplier_id=po.supplier_id AND public.ddt_unita(r.unita_misura)<>'' AND public.ddt_unita(r.unita_misura)=public.ddt_unita(pi.unit_of_measure)) compatibile,
    EXISTS(SELECT 1 FROM public.ricezione_autonoma_ddt_esclusioni e WHERE e.company_id=po.company_id AND e.ricezione_id=s.id AND e.ddt_riga_id=r.id AND e.revoked_at IS NULL) esclusa,
    (SELECT e.id FROM public.ricezione_autonoma_ddt_esclusioni e WHERE e.company_id=po.company_id AND e.ricezione_id=s.id AND e.ddt_riga_id=r.id AND e.revoked_at IS NULL) esclusione_id,
    r.quantita - coalesce((SELECT sum(c.quantita) FROM public.ddt_consegne c WHERE c.riga_id=r.id),0)
      - coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=po.company_id AND q.ddt_riga_id=r.id),0) residuo_ddt,
    s.quantity_received - coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=po.company_id AND q.ricezione_id=s.id),0) residuo_ricezione,
    coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=po.company_id AND q.ricezione_id=s.id AND q.ddt_riga_id=r.id),0) collegata
  FROM pagina pg
  JOIN public.warehouse_oda_scan_receipts_v3 s ON s.id=pg.ricezione_id
  JOIN public.purchase_order_items pi ON pi.id=s.purchase_order_item_id AND pi.company_id=po.company_id AND pi.purchase_order_id=po.id
  JOIN public.ddt_righe r ON r.id=pg.riga_id
  JOIN public.ddt_ricezione d ON d.id=r.ddt_ricezione_id
  ORDER BY s.id,r.id
 LOOP
  PERFORM public.warehouse_location_access_v3(po.company_id,x.warehouse_id);
  IF n=25 THEN altra:=true; EXIT; END IF;
  risultato := risultato || jsonb_build_array(to_jsonb(x));
  n:=n+1; ultima_ricezione:=x.ricezione_id; ultima_riga:=x.riga_id;
 END LOOP;
 RETURN jsonb_build_object('candidati',risultato,'altra_pagina',altra,'dopo_ricezione',ultima_ricezione,'dopo_riga',ultima_riga);
END $$;
REVOKE ALL ON FUNCTION public.ricezione_autonoma_candidati_ddt(uuid,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ricezione_autonoma_candidati_ddt(uuid,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.ricezione_autonoma_escludi_ddt(
 p_ddt uuid,p_riga uuid,p_ricezione uuid,p_motivazione text,p_request_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d public.ddt_ricezione; r public.ddt_righe; rec public.warehouse_oda_scan_receipts_v3;
 po public.purchase_orders; replay jsonb; risultato jsonb; nuovo uuid;
BEGIN
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(d.company_id) OR NOT coalesce(public.user_can_access_company(d.company_id),false) THEN
  RAISE EXCEPTION 'Non puoi verificare questa ricezione.' USING ERRCODE='42501';
 END IF;
 PERFORM public.warehouse_access_v2(d.company_id,'can_edit_warehouse');
 IF p_motivazione IS NULL OR length(btrim(p_motivazione)) NOT BETWEEN 10 AND 1000 THEN
  RAISE EXCEPTION 'Indica perché questa ricezione riguarda una consegna diversa.' USING ERRCODE='22023';
 END IF;
 replay:=public.warehouse_claim_v2(d.company_id,p_request_id,'escludi-ricezione-ddt',
  jsonb_build_object('ddt',p_ddt,'riga',p_riga,'ricezione',p_ricezione,'motivazione',btrim(p_motivazione)));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt AND company_id=d.company_id FOR UPDATE;
 SELECT * INTO r FROM public.ddt_righe WHERE id=p_riga AND ddt_ricezione_id=d.id AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND OR coalesce(d.stato,'') IN ('annullato','annullata') THEN RAISE EXCEPTION 'Riga non disponibile.' USING ERRCODE='PT409'; END IF;
 SELECT * INTO rec FROM public.warehouse_oda_scan_receipts_v3 WHERE id=p_ricezione AND company_id=d.company_id AND request_id IS NOT NULL AND ddt_ricezione_id IS NULL FOR UPDATE;
 IF NOT FOUND OR rec.movimento_id IS NULL OR rec.warehouse_id IS NULL THEN RAISE EXCEPTION 'Ricezione non disponibile.' USING ERRCODE='42501'; END IF;
 PERFORM public.warehouse_location_access_v3(d.company_id,rec.warehouse_id);
 SELECT * INTO po FROM public.purchase_orders WHERE id=rec.purchase_order_id AND company_id=d.company_id;
 IF NOT FOUND OR (r.purchase_order_item_id IS DISTINCT FROM rec.purchase_order_item_id AND NOT (r.purchase_order_item_id IS NULL AND (d.supplier_id IS NULL OR po.supplier_id IS NULL OR d.supplier_id=po.supplier_id))) THEN
  RAISE EXCEPTION 'La ricezione non richiede questa verifica.' USING ERRCODE='22023';
 END IF;
 IF EXISTS (SELECT 1 FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=d.company_id AND q.ddt_riga_id=r.id AND q.ricezione_id=rec.id) THEN
  RAISE EXCEPTION 'La ricezione è già collegata alla riga.' USING ERRCODE='PT409';
 END IF;
 IF EXISTS (SELECT 1 FROM public.ddt_consegne c WHERE c.riga_id=r.id) THEN
  RAISE EXCEPTION 'La riga ha già consegne registrate: verifica manualmente.' USING ERRCODE='PT409';
 END IF;
 INSERT INTO public.ricezione_autonoma_ddt_esclusioni(company_id,ricezione_id,ddt_riga_id,motivazione,request_id,created_by)
 VALUES(d.company_id,rec.id,r.id,btrim(p_motivazione),p_request_id,auth.uid()) RETURNING id INTO nuovo;
 risultato:=jsonb_build_object('verifica_id',nuovo);
 UPDATE public.warehouse_operation_requests SET response=risultato WHERE company_id=d.company_id AND request_id=p_request_id;
 RETURN risultato;
END $$;
REVOKE ALL ON FUNCTION public.ricezione_autonoma_escludi_ddt(uuid,uuid,uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ricezione_autonoma_escludi_ddt(uuid,uuid,uuid,text,uuid) TO authenticated;

-- PROPOSTA: non promuovere finché tutti i percorsi legacy che scrivono su un
-- DDT non usano lo stesso lock sulla testata. I controlli sotto coprono i
-- registri noti, non garantiscono da soli la serializzazione con tali flussi.
CREATE OR REPLACE FUNCTION public.ricezione_autonoma_revoca_esclusione(
 p_ddt uuid,p_esclusione uuid,p_motivazione text,p_request_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d public.ddt_ricezione; e public.ricezione_autonoma_ddt_esclusioni; rec public.warehouse_oda_scan_receipts_v3; replay jsonb; risultato jsonb;
BEGIN
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(d.company_id) OR NOT coalesce(public.user_can_access_company(d.company_id),false) THEN
  RAISE EXCEPTION 'Non puoi revocare questa verifica.' USING ERRCODE='42501';
 END IF;
 PERFORM public.warehouse_access_v2(d.company_id,'can_edit_warehouse');
 IF p_motivazione IS NULL OR length(btrim(p_motivazione)) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Indica il motivo della revoca.' USING ERRCODE='22023'; END IF;
 SELECT * INTO e FROM public.ricezione_autonoma_ddt_esclusioni WHERE id=p_esclusione AND company_id=d.company_id;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.ddt_righe WHERE id=e.ddt_riga_id AND company_id=d.company_id AND ddt_ricezione_id=d.id) THEN RAISE EXCEPTION 'Verifica non disponibile.' USING ERRCODE='42501'; END IF;
 SELECT * INTO rec FROM public.warehouse_oda_scan_receipts_v3 WHERE id=e.ricezione_id AND company_id=d.company_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ricezione non disponibile.' USING ERRCODE='42501'; END IF;
 PERFORM public.warehouse_location_access_v3(d.company_id,rec.warehouse_id);
 replay:=public.warehouse_claim_v2(d.company_id,p_request_id,'revoca-esclusione-ddt',jsonb_build_object('ddt',p_ddt,'esclusione',p_esclusione,'motivazione',btrim(p_motivazione)));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt AND company_id=d.company_id FOR UPDATE;
 PERFORM 1 FROM public.ddt_righe WHERE id=e.ddt_riga_id AND company_id=d.company_id AND ddt_ricezione_id=d.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Riga non disponibile.' USING ERRCODE='PT409'; END IF;
 PERFORM 1 FROM public.warehouse_oda_scan_receipts_v3 WHERE id=e.ricezione_id AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ricezione non disponibile.' USING ERRCODE='PT409'; END IF;
 SELECT * INTO e FROM public.ricezione_autonoma_ddt_esclusioni WHERE id=p_esclusione AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND OR e.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Verifica già revocata: aggiorna la pagina.' USING ERRCODE='PT409'; END IF;
 IF EXISTS(SELECT 1 FROM public.ddt_consegne WHERE ddt_id=d.id AND company_id=d.company_id)
   OR EXISTS(SELECT 1 FROM public.goods_receipts WHERE ddt_ricezione_id=d.id AND company_id=d.company_id)
   OR EXISTS(SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 WHERE ddt_ricezione_id=d.id AND company_id=d.company_id)
   OR EXISTS(SELECT 1 FROM public.warehouse_operation_requests WHERE company_id=d.company_id AND operation IN ('carico','oda-receive','goods-receive') AND payload->>'ddt'=d.id::text AND response IS NOT NULL) THEN
  RAISE EXCEPTION 'Il DDT ha già registrazioni di merce: serve una verifica manuale.' USING ERRCODE='PT409';
 END IF;
 UPDATE public.ricezione_autonoma_ddt_esclusioni SET revoked_at=now(),revoked_by=auth.uid(),revoked_reason=btrim(p_motivazione),revoke_request_id=p_request_id WHERE id=e.id;
 risultato:=jsonb_build_object('verifica_id',e.id,'revocata',true);
 UPDATE public.warehouse_operation_requests SET response=risultato WHERE company_id=d.company_id AND request_id=p_request_id;
 RETURN risultato;
END $$;
REVOKE ALL ON FUNCTION public.ricezione_autonoma_revoca_esclusione(uuid,uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ricezione_autonoma_revoca_esclusione(uuid,uuid,text,uuid) TO authenticated;

-- La conferma ordinaria deve sottrarre anche le quote già ricevute e collegate.
-- Le due ancore sono obbligatorie: se il corpo cambia, fallire e riesaminare.
DO $patch$
DECLARE def text; a text := 'select coalesce(sum(quantita),0) into gia from ddt_consegne where riga_id=r.id;';
 b text := 'select coalesce(sum(quantita),0) into gia_precedente from ddt_consegne where riga_id=r.id and operazione_id <> p_id;';
BEGIN
 SELECT pg_get_functiondef('public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure) INTO def;
 IF position('RICEZIONE_AUTONOMA_QUOTE_V1' IN def)=0 THEN
  IF position(a IN def)=0 OR position(b IN def)=0 THEN RAISE EXCEPTION 'Applicare prima la versione DDT con residuo atteso'; END IF;
  def:=replace(def,a,E'  -- RICEZIONE_AUTONOMA_QUOTE_V1\n  IF EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po_guardia ON po_guardia.id=s.purchase_order_id AND po_guardia.company_id=s.company_id WHERE s.company_id=d.company_id AND (s.purchase_order_item_id=r.purchase_order_item_id OR (r.purchase_order_item_id IS NULL AND (d.supplier_id IS NULL OR po_guardia.supplier_id IS NULL OR po_guardia.supplier_id=d.supplier_id))) AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL AND s.quantity_received > coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=s.company_id AND q.ricezione_id=s.id),0) AND NOT EXISTS (SELECT 1 FROM public.ricezione_autonoma_ddt_esclusioni e WHERE e.company_id=s.company_id AND e.ricezione_id=s.id AND e.ddt_riga_id=r.id AND e.revoked_at IS NULL)) THEN RAISE EXCEPTION ''Esistono ricezioni precedenti da collegare o verificare prima di confermare la bolla.'' USING ERRCODE=''PT409''; END IF;\n  ' || a || E'\n  select gia+coalesce(sum(quantita),0) into gia from public.ricezione_autonoma_ddt_quote where company_id=d.company_id and ddt_riga_id=r.id;');
  def:=replace(def,b,b || E'\n   select gia_precedente+coalesce(sum(quantita),0) into gia_precedente from public.ricezione_autonoma_ddt_quote where company_id=d.company_id and ddt_riga_id=r.id;');
  EXECUTE def;
 END IF;
 SELECT pg_get_functiondef('public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)'::regprocedure) INTO def;
 IF position('RICEZIONE_AUTONOMA_DDT_LEGACY_GUARD' IN def)=0 THEN
  a:=$a$IF v_company_id IS NULL THEN RAISE EXCEPTION 'Nessuna azienda attiva'; END IF;$a$;
  IF position(a IN def)=0 THEN RAISE EXCEPTION 'RPC arrivo legacy diversa dalla versione attesa'; END IF;
  def:=replace(def,a,a || E'\n  -- RICEZIONE_AUTONOMA_DDT_LEGACY_GUARD\n  IF (p_ddt_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.ricezione_autonoma_ddt_quote q JOIN public.ddt_righe r ON r.id=q.ddt_riga_id WHERE r.ddt_ricezione_id=p_ddt_id AND q.company_id=v_company_id)) OR EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s WHERE s.company_id=v_company_id AND s.purchase_order_id=p_oda_id AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL AND s.quantity_received > coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=s.company_id AND q.ricezione_id=s.id),0)) THEN RAISE EXCEPTION ''Bolla collegata a ricezioni già registrate o da verificare: usa la conferma per riga.'' USING ERRCODE=''PT409''; END IF;');
  EXECUTE def;
 END IF;
END
$patch$;

-- Fase 06: ricezione-ddt-contatori.sql
-- PROPOSTA LOCALE. Non applicare in produzione senza revisione dello storico,
-- dei writer e del piano di riconciliazione. Le quote ricezione-DDT sono solo
-- documentali e NON vengono sommate come consegne fisiche.
CREATE SCHEMA IF NOT EXISTS private;
CREATE OR REPLACE FUNCTION private.warehouse_ddt_quantita_sicura(p_company uuid,p_item uuid,p_order_item uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE totale numeric;
BEGIN
 IF EXISTS(SELECT 1 FROM public.ddt_consegne c
    LEFT JOIN public.ddt_consegne origine ON origine.id=c.consegna_origine_id AND origine.company_id=c.company_id
    LEFT JOIN public.ddt_ricezione d ON d.id=c.ddt_id AND d.company_id=c.company_id
    LEFT JOIN public.ddt_ricezione od ON od.id=origine.ddt_id AND od.company_id=origine.company_id
    WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo='reso'
      AND (origine.id IS NULL OR origine.tipo IS DISTINCT FROM 'ingresso'
        OR origine.purchase_order_item_id IS DISTINCT FROM c.purchase_order_item_id
        OR origine.order_item_id IS DISTINCT FROM c.order_item_id
        OR origine.destinazione IS DISTINCT FROM c.destinazione OR origine.warehouse_id IS DISTINCT FROM c.warehouse_id
        OR origine.order_id IS DISTINCT FROM c.order_id OR origine.stock_item_id IS DISTINCT FROM c.stock_item_id
        OR origine.unita_misura IS DISTINCT FROM c.unita_misura OR d.id IS NULL OR od.id IS NULL
        OR d.supplier_id IS DISTINCT FROM od.supplier_id
        OR (SELECT coalesce(sum(z.quantita),0) FROM public.ddt_consegne z WHERE z.company_id=c.company_id AND z.tipo='reso' AND z.consegna_origine_id=origine.id)>origine.quantita)) THEN
  RAISE EXCEPTION 'Reso DDT non coerente con la consegna originale: verifica prima la riconciliazione.' USING ERRCODE='PT409';
 END IF;
 -- Senza prova di identità non si può dedurre se una ricezione legacy e una
 -- consegna DDT rappresentino o meno lo stesso evento fisico.
 IF EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.goods_receipts g
    ON g.company_id=c.company_id AND g.order_item_id=p_order_item
      AND (g.ddt_ricezione_id=c.ddt_id OR g.ddt_ricezione_id IS NULL)
    WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo IN ('ingresso','reso'))
 OR EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.warehouse_oda_scan_receipts_v3 s
    ON s.company_id=c.company_id AND s.purchase_order_item_id=c.purchase_order_item_id AND s.ddt_ricezione_id=c.ddt_id
    WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo IN ('ingresso','reso'))
 OR EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.warehouse_receipt_opening_balances_v4 b
    ON b.company_id=c.company_id AND b.purchase_order_item_id=c.purchase_order_item_id AND c.created_at<=b.created_at
    WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo IN ('ingresso','reso')) THEN
  RAISE EXCEPTION 'Consegne DDT e ricezioni o saldi storici potenzialmente sovrapposti: verifica prima la riconciliazione.' USING ERRCODE='PT409';
 END IF;
 SELECT coalesce(sum(CASE c.tipo WHEN 'reso' THEN -c.quantita ELSE c.quantita END),0) INTO totale
 FROM public.ddt_consegne c WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo IN ('ingresso','reso');
 IF totale<0 THEN RAISE EXCEPTION 'Quantità netta DDT negativa: verifica prima la riconciliazione.' USING ERRCODE='PT409'; END IF;
 RETURN totale;
END $$;
REVOKE ALL ON FUNCTION private.warehouse_ddt_quantita_sicura(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE definizione text; prima text; ancora text := $a$),0),
 coalesce((SELECT sum(s.quantity_received)$a$;
BEGIN
 SELECT pg_get_functiondef('public.warehouse_receipt_totals_v4(uuid)'::regprocedure) INTO definizione;
 IF position('RICEZIONE_DDT_CONTATORI_V1' IN definizione)=0 THEN
  IF position(ancora IN definizione)=0 THEN RAISE EXCEPTION 'Totali ricezioni diversi dalla versione verificata'; END IF;
  prima:=definizione;
  definizione:=replace(definizione,ancora,E'),0) + private.warehouse_ddt_quantita_sicura(i.company_id,i.id,i.order_item_id) /* RICEZIONE_DDT_CONTATORI_V1 */,\n coalesce((SELECT sum(s.quantity_received)');
  IF definizione=prima THEN RAISE EXCEPTION 'Totali ricezioni non aggiornati'; END IF;
  EXECUTE definizione;
 END IF;
 -- Il fingerprint storico deve cambiare anche se cambiano provenienza o
 -- documento di una consegna lasciando invariata la sua quantità complessiva.
 SELECT pg_get_functiondef('public.warehouse_receipt_reconciliation_preview_v4(uuid)'::regprocedure) INTO definizione;
 IF position('RICEZIONE_DDT_FINGERPRINT_V3' IN definizione)>0 THEN
  NULL;
 ELSIF position('RICEZIONE_DDT_FINGERPRINT_V2' IN definizione)=0 AND position('RICEZIONE_DDT_FINGERPRINT_V1' IN definizione)>0 THEN
  ancora:='jsonb_build_array(c.id,c.ddt_id,c.riga_id,c.purchase_order_item_id,c.order_item_id,c.quantita,c.tipo,c.created_at)';
  IF position(ancora IN definizione)=0 THEN RAISE EXCEPTION 'Fingerprint DDT precedente diverso dalla versione verificata'; END IF;
  definizione:=replace(definizione,ancora,'jsonb_build_array(c.id,c.ddt_id,c.riga_id,c.purchase_order_item_id,c.order_item_id,c.quantita,c.tipo,c.consegna_origine_id,c.destinazione,c.movimento_id,c.stock_item_id,c.warehouse_id,c.order_id,c.unita_misura,c.created_at)');
  definizione:=replace(definizione,'RICEZIONE_DDT_FINGERPRINT_V1','RICEZIONE_DDT_FINGERPRINT_V2');
  EXECUTE definizione;
 ELSIF position('RICEZIONE_DDT_FINGERPRINT_V2' IN definizione)=0 THEN
  ancora:=$a$'items',(SELECT$a$;
  IF position(ancora IN definizione)=0 THEN RAISE EXCEPTION 'Anteprima riconciliazione diversa dalla versione verificata'; END IF;
  definizione:=replace(definizione,ancora,$a$/* RICEZIONE_DDT_FINGERPRINT_V2 */ 'ddt_consegne',(SELECT coalesce(jsonb_agg(jsonb_build_array(c.id,c.ddt_id,c.riga_id,c.purchase_order_item_id,c.order_item_id,c.quantita,c.tipo,c.consegna_origine_id,c.destinazione,c.movimento_id,c.stock_item_id,c.warehouse_id,c.order_id,c.unita_misura,c.created_at) ORDER BY c.id),'[]') FROM public.ddt_consegne c WHERE c.company_id=p_company_id),
  'items',(SELECT$a$);
  EXECUTE definizione;
 END IF;
 -- Il totale aggregato non identifica le singole scansioni e i saldi: un
 -- cambio compensato o di provenienza deve invalidare la stessa anteprima.
 SELECT pg_get_functiondef('public.warehouse_receipt_reconciliation_preview_v4(uuid)'::regprocedure) INTO definizione;
 IF position('RICEZIONE_DDT_FINGERPRINT_V3' IN definizione)=0 THEN
  ancora:=$a$/* RICEZIONE_DDT_FINGERPRINT_V2 */ 'ddt_consegne'$a$;
  IF position(ancora IN definizione)=0 THEN RAISE EXCEPTION 'Fingerprint DDT V2 non trovato'; END IF;
  definizione:=replace(definizione,ancora,$a$/* RICEZIONE_DDT_FINGERPRINT_V3 */
  'scansioni',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id),'[]') FROM public.warehouse_oda_scan_receipts_v3 s WHERE s.company_id=p_company_id),
  'saldi_iniziali',(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.id),'[]') FROM public.warehouse_receipt_opening_balances_v4 b WHERE b.company_id=p_company_id),
  'ddt_consegne'$a$);
  EXECUTE definizione;
 END IF;
END $patch$;

-- Fase 07: guardia-ddt-arrivi-legacy.sql
-- PROPOSTA LOCALE: applicare solo dopo revisione dello schema completo e delle
-- funzioni effettivamente installate. Nessun aggiornamento remoto automatico.
-- I percorsi senza UUID DDT e le scritture dirette non sono identificabili da
-- questa guardia e richiedono un censimento ulteriore prima della promozione.
CREATE OR REPLACE FUNCTION public.ricezione_ddt_legacy_guard(p_ddt uuid,p_oda uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.ricezione_ddt_legacy_guard(uuid,uuid) FROM PUBLIC,anon,authenticated;

-- Sul lato autonomo si acquisisce la stessa riga OdA; dopo il lock si
-- controllano le consegne non attribuite e i carichi legacy già confermati.
CREATE OR REPLACE FUNCTION public.ricezione_autonoma_verifica_ddt(p_oda uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE po public.purchase_orders;
BEGIN
 SELECT * INTO po FROM public.purchase_orders WHERE id=p_oda FOR UPDATE;
 IF NOT FOUND OR auth.uid() IS NULL OR NOT coalesce(public.user_can_access_company(po.company_id),false) THEN
  RAISE EXCEPTION 'Ordine non accessibile.' USING ERRCODE='42501';
 END IF;
 IF EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.ddt_ricezione d ON d.id=c.ddt_id AND d.company_id=c.company_id
   WHERE c.company_id=po.company_id AND c.purchase_order_item_id IS NULL
     AND (d.supplier_id IS NULL OR po.supplier_id IS NULL OR d.supplier_id=po.supplier_id))
 OR EXISTS(SELECT 1 FROM public.warehouse_operation_requests w JOIN public.ddt_ricezione d ON d.id::text=w.payload->>'ddt' AND d.company_id=w.company_id
   WHERE w.company_id=po.company_id AND w.operation IN ('carico','oda-receive','goods-receive') AND w.response IS NOT NULL
     AND (d.supplier_id IS NULL OR po.supplier_id IS NULL OR d.supplier_id=po.supplier_id)) THEN
  RAISE EXCEPTION 'Esistono consegne DDT non riconciliate: verifica prima le ricezioni.' USING ERRCODE='PT409';
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.ricezione_autonoma_verifica_ddt(uuid) FROM PUBLIC,anon,authenticated;

-- Le ancore sono obbligatorie: arrestare l'installazione se uno dei corpi
-- effettivi non è quello previsto. La chiamata avviene prima dei lock OdA.
DO $patch$
DECLARE nome text; reg regprocedure; def text; prima text; parametro text; oda text;
BEGIN
 FOR nome IN SELECT unnest(ARRAY[
  'public.receive_from_oda_via_scans(uuid,uuid,jsonb,text,uuid)',
  'public.insert_goods_receipt_atomic(uuid,uuid,numeric,text,uuid,text,text,uuid,text,text)',
  'public.warehouse_register_carico_v2(uuid,uuid,jsonb,uuid,uuid,text)',
  'public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)'
 ]) LOOP
  reg:=to_regprocedure(nome);
  IF reg IS NULL THEN RAISE EXCEPTION 'Manca il percorso legacy %',nome; END IF;
  SELECT pg_get_functiondef(reg) INTO def;
  IF position('RICEZIONE_DDT_LEGACY_LOCK_V1' IN def)=0 THEN
   parametro:=CASE WHEN nome LIKE 'public.oda_registra_arrivo(%' THEN 'p_ddt_id' ELSE 'p_ddt_ricezione_id' END;
   oda:=CASE WHEN nome LIKE 'public.oda_registra_arrivo(%' OR nome LIKE 'public.receive_from_oda_via_scans(%' THEN 'p_oda_id' ELSE 'NULL::uuid' END;
   IF position(parametro IN def)=0 THEN RAISE EXCEPTION 'Parametro DDT mancante in %',nome; END IF;
   prima:=def;
   def:=regexp_replace(def,E'\n[ \t]*begin[ \t]*\r?\n',E'\nbegin\n  -- RICEZIONE_DDT_LEGACY_LOCK_V1\n  PERFORM public.ricezione_ddt_legacy_guard(' || parametro || ',' || oda || E');\n', 'i');
   IF def=prima THEN RAISE EXCEPTION 'Corpo funzione non riconosciuto: %',nome; END IF;
   EXECUTE def;
  END IF;
 END LOOP;
END $patch$;

DO $patch$
DECLARE def text; ancora text := $a$ PERFORM set_config('app.oda_received_request',p_request_id::text,true);$a$;
BEGIN
 SELECT pg_get_functiondef('public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text)'::regprocedure) INTO def;
 IF position('RICEZIONE_AUTONOMA_DDT_LOCK_V1' IN def)=0 THEN
  IF position(ancora IN def)=0 THEN RAISE EXCEPTION 'Funzione ricezione autonoma diversa dalla versione attesa'; END IF;
  def:=replace(def,ancora,E' -- RICEZIONE_AUTONOMA_DDT_LOCK_V1\n PERFORM public.ricezione_autonoma_verifica_ddt(p_oda_id);\n' || ancora);
  EXECUTE def;
 END IF;
END $patch$;

-- Fase 08: fattura-ricezione-autonoma-senza-ddt.sql
-- Proposta locale: associazione esplicita, senza DDT, da completare con UI.
-- Non creare movimenti fisici; i prezzi sono desunti dalle righe della fattura.
create table if not exists public.fattura_ricezione_autonoma_quote (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 fattura_id uuid not null references public.fatture_ricevute(id), fattura_riga text not null,
 ricezione_id uuid not null references public.warehouse_oda_scan_receipts_v3(id),
 quantita numeric not null check(quantita>0 and quantita<=1000000000),
 prezzo_unitario numeric not null check(prezzo_unitario>=0 and prezzo_unitario<=1000000000),
 request_id uuid not null, created_by uuid not null, created_at timestamptz not null default now(),
 identita_confermata boolean not null check(identita_confermata),
 unique(company_id,request_id), unique(company_id,fattura_id,fattura_riga,ricezione_id)
);
create index if not exists fattura_ricezione_autonoma_fattura_idx on public.fattura_ricezione_autonoma_quote(company_id,fattura_id,fattura_riga);
create index if not exists fattura_ricezione_autonoma_ricezione_idx on public.fattura_ricezione_autonoma_quote(company_id,ricezione_id);
alter table public.fattura_ricezione_autonoma_quote enable row level security;
revoke all on public.fattura_ricezione_autonoma_quote from public,anon,authenticated;

-- La ricezione è già bloccata quando si entra qui: non attendere uno stock
-- bloccato da chi potrebbe attendere la stessa ricezione o movimento.
create or replace function private.fattura_ricezione_blocca_stock(p_company uuid,p_stock uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 begin
  perform 1 from public.warehouse_stock where id=p_stock and company_id=p_company for update nowait;
  if not found then raise exception 'Articolo di magazzino non disponibile.' using errcode='PT409'; end if;
 exception when lock_not_available then
  raise exception 'Magazzino in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
 end;
end $$;
revoke all on function private.fattura_ricezione_blocca_stock(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.fattura_collega_ricezione_autonoma(p_fattura uuid,p_riga text,p_ricezione uuid,p_quantita numeric,p_request_id uuid,p_conferma_identita boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.fatture_ricevute%rowtype; rec public.warehouse_oda_scan_receipts_v3%rowtype;
 po public.purchase_orders%rowtype; pi public.purchase_order_items%rowtype; m public.warehouse_movements%rowtype;
 r jsonb; massimo numeric; imponibile numeric; prezzo numeric; q_ricevuta numeric; q_fattura numeric; n int; result jsonb; replay jsonb; nuova uuid;
begin
 select * into f from public.fatture_ricevute where id=p_fattura;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(f.company_id)
  or not coalesce(public.user_can_access_company(f.company_id),false)
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',f.company_id) or public.e_super_admin_dentro(f.company_id),false) then
  raise exception 'Non puoi collegare questa fattura.' using errcode='42501'; end if;
 if p_conferma_identita is distinct from true then raise exception 'Conferma esplicitamente che la riga fattura e il materiale ricevuto sono lo stesso articolo.' using errcode='22023'; end if;
 if p_riga is null or length(p_riga)>100 or p_quantita is null or p_quantita<=0 or p_quantita>1000000000 or p_quantita::text in ('NaN','Infinity','-Infinity') then
  raise exception 'Controlla riga e quantità.' using errcode='22023'; end if;
 replay:=public.warehouse_claim_v2(f.company_id,p_request_id,'fattura-ricezione-autonoma',jsonb_build_object('fattura',p_fattura,'riga',p_riga,'ricezione',p_ricezione,'quantita',p_quantita,'identita_confermata',p_conferma_identita));
 if replay is not null then return replay; end if;
 select * into f from public.fatture_ricevute where id=p_fattura and company_id=f.company_id for update;
 if not found or public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento)
  or f.stato in ('rifiutata','scartata','annullata','eliminata') or f.fornitore_id is null or jsonb_typeof(f.righe) is distinct from 'array' then
  raise exception 'Fattura non disponibile: note di credito e righe mancanti richiedono verifica.' using errcode='22023'; end if;
 select count(*),min(z::text)::jsonb into n,r from jsonb_array_elements(f.righe) with ordinality t(z,i) where coalesce(z->>'numero_linea',i::text)=p_riga;
 if n<>1 then raise exception 'La riga della fattura manca o non è univoca.' using errcode='22023'; end if;
 massimo:=public.fattura_numero(r->>'quantita'); imponibile:=public.fattura_numero(r->>'imponibile');
 if massimo is null or massimo<=0 or massimo>1000000000 or imponibile is null or imponibile<0 or imponibile>=1000000000000 or imponibile/massimo>1000000000 then
  raise exception 'Quantità o imponibile della riga non verificabili.' using errcode='22023'; end if;
 prezzo:=imponibile/massimo;
 select * into rec from public.warehouse_oda_scan_receipts_v3 where id=p_ricezione and company_id=f.company_id for update;
 if not found or rec.request_id is null or rec.ddt_ricezione_id is not null or rec.movimento_id is null then raise exception 'Ricezione autonoma non disponibile.' using errcode='42501'; end if;
 perform public.warehouse_access_v2(f.company_id,'can_edit_warehouse');
 perform public.warehouse_location_access_v3(f.company_id,rec.warehouse_id);
 begin
  select * into po from public.purchase_orders where id=rec.purchase_order_id and company_id=f.company_id for update nowait;
  select * into pi from public.purchase_order_items where id=rec.purchase_order_item_id and purchase_order_id=po.id and company_id=f.company_id for update nowait;
 exception when lock_not_available then
  raise exception 'Ordine in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
 end;
 if pi.id is null then raise exception 'Riga di ordine non disponibile.' using errcode='42501'; end if;
 perform private.fattura_ricezione_blocca_stock(f.company_id,pi.stock_item_id);
 begin
  select * into m from public.warehouse_movements where id=rec.movimento_id and company_id=f.company_id for update nowait;
 exception when lock_not_available then
  raise exception 'Movimento in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
 end;
 if po.supplier_id is null or po.supplier_id is distinct from f.fornitore_id or pi.id is null or m.id is null or m.movement_type<>'carico'
  or m.stock_item_id is distinct from pi.stock_item_id or m.warehouse_id is distinct from rec.warehouse_id or m.quantity is distinct from rec.quantity_received then
  raise exception 'Fornitore, ordine o movimento non coincidono con la ricezione.' using errcode='22023'; end if;
 if public.fattura_unita(coalesce(r->>'unita_misura',r->>'unita',r->>'um'))='' or public.fattura_unita(coalesce(r->>'unita_misura',r->>'unita',r->>'um')) is distinct from public.fattura_unita(pi.unit_of_measure) then
  raise exception 'Le unità devono coincidere: conversioni da verificare separatamente.' using errcode='22023'; end if;
 if exists(select 1 from public.ricezione_autonoma_ddt_quote q where q.company_id=f.company_id and q.ricezione_id=rec.id)
  or exists(select 1 from public.fattura_ddt x where x.company_id=f.company_id and x.fattura_ricevuta_id=f.id)
  or exists(select 1 from public.fattura_ddt_quantita x where x.company_id=f.company_id and x.fattura_id=f.id)
  or exists(select 1 from public.ddt_valorizzazioni x where x.company_id=f.company_id and x.fattura_id=f.id) then
  raise exception 'Documenti già collegati a DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;
 select coalesce(sum(quantita),0) into q_ricevuta from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and ricezione_id=rec.id;
 select coalesce(sum(quantita),0) into q_fattura from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and fattura_id=f.id and fattura_riga=p_riga;
 if q_ricevuta+p_quantita>rec.quantity_received+0.000001 or q_fattura+p_quantita>massimo+0.000001 then
  raise exception 'La quantità supera il residuo della fattura o della ricezione.' using errcode='PT409'; end if;
 if exists(select 1 from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and fattura_id=f.id and fattura_riga=p_riga and ricezione_id=rec.id) then
  raise exception 'Questa riga è già associata alla ricezione.' using errcode='PT409'; end if;
 insert into public.fattura_ricezione_autonoma_quote(company_id,fattura_id,fattura_riga,ricezione_id,quantita,prezzo_unitario,request_id,created_by,identita_confermata)
 values(f.company_id,f.id,p_riga,rec.id,p_quantita,prezzo,p_request_id,auth.uid(),true) returning id into nuova;
 result:=jsonb_build_object('collegamento_id',nuova,'movimento_id',m.id,'quantita',p_quantita,'prezzo_unitario',prezzo);
 update public.warehouse_operation_requests set response=result where company_id=f.company_id and request_id=p_request_id;
 return result;
end $$;
revoke all on function public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean) from public,anon;
grant execute on function public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean) to authenticated;

-- Impedisce che flussi DDT successivi riutilizzino la stessa fattura o
-- ricezione. Il lock serializza le verifiche con l'associazione esplicita.
create or replace function private.fattura_ricezione_autonoma_guardia() returns trigger
language plpgsql security definer set search_path='' as $$
declare d jsonb:=to_jsonb(new); fid uuid; rid uuid; company uuid;
begin
 company:=(d->>'company_id')::uuid;
 if tg_table_name='ricezione_autonoma_ddt_quote' then
  rid:=(d->>'ricezione_id')::uuid;
  perform 1 from public.warehouse_oda_scan_receipts_v3 where id=rid and company_id=company for update;
  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.ricezione_id=rid) then
   raise exception 'Ricezione già collegata a una fattura senza DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;
 else
  fid:=coalesce(d->>'fattura_id',d->>'fattura_ricevuta_id')::uuid;
  perform 1 from public.fatture_ricevute where id=fid and company_id=company for update;
  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.fattura_id=fid) then
   raise exception 'Fattura già collegata a ricezione senza DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;
 end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_autonoma_guardia() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_no_ddt on public.ricezione_autonoma_ddt_quote;
create trigger fattura_ricezione_no_ddt before insert or update on public.ricezione_autonoma_ddt_quote for each row execute function private.fattura_ricezione_autonoma_guardia();
drop trigger if exists fattura_ricezione_no_ddt on public.fattura_ddt;
create trigger fattura_ricezione_no_ddt before insert or update on public.fattura_ddt for each row execute function private.fattura_ricezione_autonoma_guardia();
drop trigger if exists fattura_ricezione_no_ddt on public.fattura_ddt_quantita;
create trigger fattura_ricezione_no_ddt before insert or update on public.fattura_ddt_quantita for each row execute function private.fattura_ricezione_autonoma_guardia();
drop trigger if exists fattura_ricezione_no_ddt on public.ddt_valorizzazioni;
create trigger fattura_ricezione_no_ddt before insert or update on public.ddt_valorizzazioni for each row execute function private.fattura_ricezione_autonoma_guardia();

create or replace function private.fattura_ricezione_autonoma_immutabile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (new.righe is distinct from old.righe or new.fornitore_id is distinct from old.fornitore_id or new.company_id is distinct from old.company_id or new.tipo_documento is distinct from old.tipo_documento or (coalesce(new.stato in ('rifiutata','scartata','annullata','eliminata'),false) is distinct from coalesce(old.stato in ('rifiutata','scartata','annullata','eliminata'),false)))
 and exists(select 1 from public.fattura_ricezione_autonoma_quote where company_id=old.company_id and fattura_id=old.id) then
  raise exception 'La fattura ha quote già collegate: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_autonoma_immutabile() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_immutabile on public.fatture_ricevute;
create trigger fattura_ricezione_immutabile before update on public.fatture_ricevute for each row execute function private.fattura_ricezione_autonoma_immutabile();

-- I dati fisici su cui poggia l'associazione non si possono riscrivere.
-- La rivalutazione può aggiornare costo e flag, mai quantità o destinazione.
create or replace function private.fattura_ricezione_fisica_immutabile() returns trigger
language plpgsql security definer set search_path='' as $$
declare collegata boolean:=false;
begin
 if tg_table_name='warehouse_oda_scan_receipts_v3' then
  collegata:=exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=old.company_id and q.ricezione_id=old.id);
  if collegata and (tg_op='DELETE' or row(new.company_id,new.purchase_order_id,new.purchase_order_item_id,new.warehouse_id,new.movimento_id,new.request_id,new.ddt_ricezione_id,new.quantity_received,new.receipt_date) is distinct from row(old.company_id,old.purchase_order_id,old.purchase_order_item_id,old.warehouse_id,old.movimento_id,old.request_id,old.ddt_ricezione_id,old.quantity_received,old.receipt_date)) then
   raise exception 'La ricezione è collegata a fatture: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 else
  begin
   perform 1 from public.warehouse_oda_scan_receipts_v3 rec where rec.company_id=old.company_id and rec.movimento_id=old.id for update nowait;
  exception when lock_not_available then
   raise exception 'Ricezione in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
  end;
  collegata:=exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.fattura_ricezione_autonoma_quote q on q.company_id=rec.company_id and q.ricezione_id=rec.id where rec.company_id=old.company_id and rec.movimento_id=old.id);
  if collegata and (tg_op='DELETE' or row(new.company_id,new.stock_item_id,new.warehouse_id,new.movement_type,new.quantity,new.created_at) is distinct from row(old.company_id,old.stock_item_id,old.warehouse_id,old.movement_type,old.quantity,old.created_at)) then
   raise exception 'Il movimento è collegato a fatture: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.fattura_ricezione_fisica_immutabile() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_fisica_immutabile on public.warehouse_oda_scan_receipts_v3;
create trigger fattura_ricezione_fisica_immutabile before update or delete on public.warehouse_oda_scan_receipts_v3 for each row execute function private.fattura_ricezione_fisica_immutabile();
drop trigger if exists fattura_ricezione_fisica_immutabile on public.warehouse_movements;
create trigger fattura_ricezione_fisica_immutabile before update of company_id,stock_item_id,warehouse_id,movement_type,quantity,created_at or delete on public.warehouse_movements for each row execute function private.fattura_ricezione_fisica_immutabile();

-- I riferimenti dell'ordine usati per il confronto restano stabili dopo un
-- collegamento; usare riconciliazione se devono essere corretti.
create or replace function private.fattura_ricezione_ordine_immutabile() returns trigger
language plpgsql security definer set search_path='' as $$
declare collegata boolean; cambiata boolean;
begin
 if tg_table_name='purchase_orders' then
  cambiata:=tg_op='DELETE' or row(new.company_id,new.supplier_id) is distinct from row(old.company_id,old.supplier_id);
  if not cambiata then return new; end if;
  begin
   perform 1 from public.warehouse_oda_scan_receipts_v3 rec where rec.company_id=old.company_id and rec.purchase_order_id=old.id order by rec.id for update nowait;
  exception when lock_not_available then raise exception 'Ricezione in aggiornamento: riprova la stessa operazione.' using errcode='PT409'; end;
  collegata:=exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.fattura_ricezione_autonoma_quote q on q.company_id=rec.company_id and q.ricezione_id=rec.id where rec.company_id=old.company_id and rec.purchase_order_id=old.id);
 else
  cambiata:=tg_op='DELETE' or row(new.company_id,new.purchase_order_id,new.stock_item_id,new.unit_of_measure,new.description,new.sku) is distinct from row(old.company_id,old.purchase_order_id,old.stock_item_id,old.unit_of_measure,old.description,old.sku);
  if not cambiata then return new; end if;
  begin
   perform 1 from public.warehouse_oda_scan_receipts_v3 rec where rec.company_id=old.company_id and rec.purchase_order_item_id=old.id order by rec.id for update nowait;
  exception when lock_not_available then raise exception 'Ricezione in aggiornamento: riprova la stessa operazione.' using errcode='PT409'; end;
  collegata:=exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.fattura_ricezione_autonoma_quote q on q.company_id=rec.company_id and q.ricezione_id=rec.id where rec.company_id=old.company_id and rec.purchase_order_item_id=old.id);
 end if;
 if collegata then raise exception 'Ordine collegato a fatture: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.fattura_ricezione_ordine_immutabile() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_ordine_immutabile on public.purchase_orders;
create trigger fattura_ricezione_ordine_immutabile before update of company_id,supplier_id or delete on public.purchase_orders for each row execute function private.fattura_ricezione_ordine_immutabile();
drop trigger if exists fattura_ricezione_ordine_immutabile on public.purchase_order_items;
create trigger fattura_ricezione_ordine_immutabile before update of company_id,purchase_order_id,stock_item_id,unit_of_measure,description,sku or delete on public.purchase_order_items for each row execute function private.fattura_ricezione_ordine_immutabile();

-- Fase 09: fattura-ricezione-autonoma-rettifica.sql
-- Proposta locale: rettifiche append-only, senza riscrivere la quota originaria.
-- Note di credito solo con quantità e prezzo netto unitario coincidenti;
-- variazioni di solo prezzo e associazioni miste DDT restano da gestire a parte.
create table if not exists public.fattura_ricezione_autonoma_rettifiche (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 quota_id uuid not null references public.fattura_ricezione_autonoma_quote(id),
 quantita numeric not null check(quantita>0 and quantita<=1000000000),
 nota_credito_id uuid references public.fatture_ricevute(id), nota_credito_riga text,
 motivo text not null check(length(btrim(motivo)) between 3 and 1000),
 request_id uuid not null, created_by uuid not null, created_at timestamptz not null default now(),
 identita_confermata boolean not null default false,
 check ((nota_credito_id is null)=(nota_credito_riga is null)), check (nota_credito_id is null or identita_confermata), unique(company_id,request_id)
);
create index if not exists fra_rettifiche_quota_idx on public.fattura_ricezione_autonoma_rettifiche(company_id,quota_id);
create index if not exists fra_rettifiche_nota_idx on public.fattura_ricezione_autonoma_rettifiche(company_id,nota_credito_id,nota_credito_riga);
alter table public.fattura_ricezione_autonoma_rettifiche enable row level security;
revoke all on public.fattura_ricezione_autonoma_rettifiche from public,anon,authenticated;

-- L'unicità della coppia è garantita dalla RPC sotto lock sui residui attivi.
do $unique$
declare n text;
begin
 select conname into n from pg_constraint where conrelid='public.fattura_ricezione_autonoma_quote'::regclass and contype='u'
 and pg_get_constraintdef(oid)='UNIQUE (company_id, fattura_id, fattura_riga, ricezione_id)';
 if n is not null then execute format('alter table public.fattura_ricezione_autonoma_quote drop constraint %I',n); end if;
end $unique$;

do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)'::regprocedure) into def;
 if position('FATTURA_RICEZIONE_RETTIFICHE_V1' in def)>0 then return; end if;
 a:='select coalesce(sum(quantita),0) into q_ricevuta from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and ricezione_id=rec.id;';
 b:='-- FATTURA_RICEZIONE_RETTIFICHE_V1
 select coalesce(sum(q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0)),0) into q_ricevuta from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.ricezione_id=rec.id;';
 if position(a in def)=0 then raise exception 'Residuo ricezione diverso dalla versione attesa'; end if; def:=replace(def,a,b);
 a:='select coalesce(sum(quantita),0) into q_fattura from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and fattura_id=f.id and fattura_riga=p_riga;';
 b:='select coalesce(sum(q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id and z.nota_credito_id is null),0)),0) into q_fattura from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.fattura_id=f.id and q.fattura_riga=p_riga;';
 if position(a in def)=0 then raise exception 'Residuo fattura diverso dalla versione attesa'; end if; def:=replace(def,a,b);
 a:='exists(select 1 from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and fattura_id=f.id and fattura_riga=p_riga and ricezione_id=rec.id)';
 b:='exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.fattura_id=f.id and q.fattura_riga=p_riga and q.ricezione_id=rec.id and q.quantita>coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0))';
 if position(a in def)=0 then raise exception 'Controllo duplicati diverso dalla versione attesa'; end if; def:=replace(def,a,b);
 execute def;
end $patch$;

create or replace function public.fattura_rettifica_ricezione_autonoma(p_quota uuid,p_quantita numeric,p_motivo text,p_nota uuid,p_nota_riga text,p_request_id uuid,p_conferma_identita boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.fattura_ricezione_autonoma_quote%rowtype; rec public.warehouse_oda_scan_receipts_v3%rowtype;
 f public.fatture_ricevute%rowtype; nota public.fatture_ricevute%rowtype; pi public.purchase_order_items%rowtype;
 voce jsonb; massimo numeric; imponibile numeric; gia numeric; n int; replay jsonb; result jsonb; nuova uuid;
begin
 select * into q from public.fattura_ricezione_autonoma_quote where id=p_quota;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(q.company_id)
  or not coalesce(public.user_can_access_company(q.company_id),false)
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',q.company_id) or public.e_super_admin_dentro(q.company_id),false) then
  raise exception 'Non puoi rettificare questa quota.' using errcode='42501'; end if;
 if p_nota is not null and p_conferma_identita is distinct from true then raise exception 'Conferma esplicitamente che la nota riguarda lo stesso articolo.' using errcode='22023'; end if;
 if p_quantita is null or p_quantita<=0 or p_quantita>1000000000 or p_quantita::text in ('NaN','Infinity','-Infinity')
   or length(btrim(coalesce(p_motivo,''))) not between 3 and 1000 or ((p_nota is null)<>(p_nota_riga is null)) then
  raise exception 'Controlla quantità, motivo e nota di credito.' using errcode='22023'; end if;
 replay:=public.warehouse_claim_v2(q.company_id,p_request_id,'rettifica-fattura-ricezione',jsonb_build_object('quota',p_quota,'quantita',p_quantita,'motivo',p_motivo,'nota',p_nota,'riga',p_nota_riga,'identita_confermata',p_conferma_identita));
 if replay is not null then return replay; end if;
 -- Ordine stabile fra documenti, poi ricezione e quota: la RPC di associazione
 -- usa anch'essa il lock fattura prima della ricezione.
 perform 1 from public.fatture_ricevute where company_id=q.company_id and id in(q.fattura_id,p_nota) order by id for update;
 select * into f from public.fatture_ricevute where id=q.fattura_id and company_id=q.company_id;
 select * into rec from public.warehouse_oda_scan_receipts_v3 where id=q.ricezione_id and company_id=q.company_id for update;
 if not found then raise exception 'Ricezione non disponibile.' using errcode='42501'; end if;
 perform public.warehouse_access_v2(q.company_id,'can_edit_warehouse'); perform public.warehouse_location_access_v3(q.company_id,rec.warehouse_id);
 begin
  perform 1 from public.purchase_orders where id=rec.purchase_order_id and company_id=q.company_id for update nowait;
  select * into pi from public.purchase_order_items where id=rec.purchase_order_item_id and company_id=q.company_id and purchase_order_id=rec.purchase_order_id for update nowait;
 exception when lock_not_available then
  raise exception 'Ordine in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
 end;
 if pi.id is null then raise exception 'Riga di ordine non disponibile.' using errcode='42501'; end if;
 perform private.fattura_ricezione_blocca_stock(q.company_id,pi.stock_item_id);
 select * into q from public.fattura_ricezione_autonoma_quote where id=p_quota and company_id=q.company_id for update;
 select coalesce(sum(quantita),0) into gia from public.fattura_ricezione_autonoma_rettifiche where company_id=q.company_id and quota_id=q.id;
 if gia+p_quantita>q.quantita+0.000001 then raise exception 'La rettifica supera la quota residua.' using errcode='PT409'; end if;
 if p_nota is not null then
  select * into nota from public.fatture_ricevute where id=p_nota and company_id=q.company_id;
  if not found or not public.e_nota_credito_ricevuta(nota.tipo_documento) or nota.fornitore_id is distinct from f.fornitore_id
   or nota.stato in ('rifiutata','scartata','annullata','eliminata') or jsonb_typeof(nota.righe) is distinct from 'array' then
   raise exception 'Nota di credito non valida per questo fornitore.' using errcode='22023'; end if;
  if exists(select 1 from public.fattura_ddt x where x.company_id=q.company_id and x.fattura_ricevuta_id=nota.id)
    or exists(select 1 from public.fattura_ddt_quantita x where x.company_id=q.company_id and x.fattura_id=nota.id)
    or exists(select 1 from public.ddt_valorizzazioni x where x.company_id=q.company_id and x.fattura_id=nota.id) then
   raise exception 'Nota già collegata a DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;
  select count(*),min(z::text)::jsonb into n,voce from jsonb_array_elements(nota.righe) with ordinality t(z,i) where coalesce(z->>'numero_linea',i::text)=p_nota_riga;
  if n<>1 then raise exception 'Riga nota di credito non univoca.' using errcode='22023'; end if;
  massimo:=abs(public.fattura_numero(voce->>'quantita')); imponibile:=abs(public.fattura_numero(voce->>'imponibile'));
  select * into pi from public.purchase_order_items where id=rec.purchase_order_item_id and company_id=q.company_id;
  if massimo is null or massimo<=0 or imponibile is null or abs(imponibile/massimo-q.prezzo_unitario)>0.0001
    or public.fattura_unita(coalesce(voce->>'unita_misura',voce->>'unita',voce->>'um'))='' or public.fattura_unita(coalesce(voce->>'unita_misura',voce->>'unita',voce->>'um')) is distinct from public.fattura_unita(pi.unit_of_measure) then
   raise exception 'Quantità, unità o prezzo della nota di credito non coincidono con la quota.' using errcode='22023'; end if;
  select coalesce(sum(quantita),0) into gia from public.fattura_ricezione_autonoma_rettifiche where company_id=q.company_id and nota_credito_id=nota.id and nota_credito_riga=p_nota_riga;
  if gia+p_quantita>massimo+0.000001 then raise exception 'La nota di credito supera il residuo.' using errcode='PT409'; end if;
 end if;
 insert into public.fattura_ricezione_autonoma_rettifiche(company_id,quota_id,quantita,nota_credito_id,nota_credito_riga,motivo,request_id,created_by,identita_confermata)
 values(q.company_id,q.id,p_quantita,p_nota,p_nota_riga,btrim(p_motivo),p_request_id,auth.uid(),coalesce(p_conferma_identita,false)) returning id into nuova;
 result:=jsonb_build_object('rettifica_id',nuova,'quota_id',q.id,'quantita',p_quantita,'ricezione_id',q.ricezione_id);
 update public.warehouse_operation_requests set response=result where company_id=q.company_id and request_id=p_request_id;
 return result;
end $$;
revoke all on function public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean) from public,anon;
grant execute on function public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean) to authenticated;

-- Una nota già utilizzata qui non può essere ripartita anche tramite DDT.
do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('private.fattura_ricezione_autonoma_guardia()'::regprocedure) into def;
 if position('FATTURA_RICEZIONE_NOTA_V1' in def)>0 then return; end if;
 a:='if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.fattura_id=fid) then';
 b:='-- FATTURA_RICEZIONE_NOTA_V1
  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.fattura_id=fid) or exists(select 1 from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=company and z.nota_credito_id=fid) then';
 if position(a in def)=0 then raise exception 'Guardia DDT diversa dalla versione attesa'; end if; execute replace(def,a,b);
end $patch$;
create or replace function private.fattura_ricezione_nota_immutabile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (new.righe is distinct from old.righe or new.fornitore_id is distinct from old.fornitore_id or new.company_id is distinct from old.company_id or new.tipo_documento is distinct from old.tipo_documento or (coalesce(new.stato in ('rifiutata','scartata','annullata','eliminata'),false) is distinct from coalesce(old.stato in ('rifiutata','scartata','annullata','eliminata'),false)))
 and exists(select 1 from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=old.company_id and z.nota_credito_id=old.id) then
  raise exception 'La nota ha quote già collegate: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_nota_immutabile() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_nota_immutabile on public.fatture_ricevute;
create trigger fattura_ricezione_nota_immutabile before update on public.fatture_ricevute for each row execute function private.fattura_ricezione_nota_immutabile();

-- Fase 10: fattura-ricezione-autonoma-lettura.sql
-- Proposta locale: ricerca limitata alle ricezioni di questa azienda, dello
-- stesso fornitore e dei soli depositi accessibili, massimo 25 per pagina.
create or replace function public.fattura_ricezioni_autonome_candidati(p_fattura uuid,p_riga text,p_dopo uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare f public.fatture_ricevute%rowtype; voce jsonb; n int; maxq numeric; imponibile numeric; residuo numeric; u text; candidato record;
 lista jsonb:='[]'::jsonb; ultima uuid; altra boolean:=false; conta int:=0;
begin
 select * into f from public.fatture_ricevute where id=p_fattura;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(f.company_id)
  or not coalesce(public.user_can_access_company(f.company_id),false)
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',f.company_id) or public.e_super_admin_dentro(f.company_id),false) then
  raise exception 'Non puoi consultare queste ricezioni.' using errcode='42501'; end if;
 perform public.warehouse_access_v2(f.company_id,'can_edit_warehouse');
 -- Non offrire una scrittura se manca la catena economica verificabile.
 if to_regprocedure('public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)') is null
  or to_regprocedure('public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)') is null
  or to_regprocedure('private.ricezione_autonoma_costo_diretto(uuid,uuid)') is null
  or to_regprocedure('private.ricezione_autonoma_costo_certo(uuid,uuid)') is null
  or not exists(select 1 from pg_catalog.pg_trigger where tgrelid=to_regclass('public.warehouse_oda_scan_receipts_v3') and tgname='ricezione_unita_snapshot_guardia' and tgenabled in ('O','A'))
  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)')))>0,false)
  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)')))>0,false)
  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_ricezione_note_candidati(uuid,uuid,integer)')))>0,false)
  or not coalesce(position('s.unita_snapshot as unit_of_measure' in pg_get_functiondef(to_regprocedure('public.fattura_ricezioni_autonome_candidati(uuid,text,uuid)')))>0,false)
  or to_regprocedure('private.ricezione_autonoma_scarico_incerto(uuid,uuid,timestamptz)') is null
  or not coalesce(position('RICEZIONE_DIRETTA_COSTO_V1' in pg_get_functiondef(to_regprocedure('private.ricezione_autonoma_costo_certo(uuid,uuid)')))>0,false)
  or not coalesce(position('RICEZIONE_AUTONOMA_COSTO_V1' in pg_get_functiondef(to_regprocedure('public.ddt_prezzo_stock(uuid,uuid)')))>0,false)
  or not coalesce(position('ricezione_autonoma_scarico_incerto' in pg_get_viewdef(to_regclass('private.office_order_economics_base'),true))>0,false)
  or not exists(select 1 from pg_catalog.pg_trigger where tgrelid=to_regclass('public.fattura_ricezione_autonoma_quote') and tgname='fattura_ricezione_costo' and tgenabled in ('O','A'))
  or not exists(select 1 from pg_catalog.pg_trigger where tgrelid=to_regclass('public.fattura_ricezione_autonoma_rettifiche') and tgname='fattura_ricezione_rettifica_costo' and tgenabled in ('O','A')) then
  return jsonb_build_object('servizio_pronto',false,'candidati','[]'::jsonb); end if;
 if public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento) or f.stato in ('rifiutata','scartata','annullata','eliminata')
  or f.fornitore_id is null or jsonb_typeof(f.righe) is distinct from 'array'
  or exists(select 1 from public.fattura_ddt x where x.company_id=f.company_id and x.fattura_ricevuta_id=f.id)
  or exists(select 1 from public.fattura_ddt_quantita x where x.company_id=f.company_id and x.fattura_id=f.id)
  or exists(select 1 from public.ddt_valorizzazioni x where x.company_id=f.company_id and x.fattura_id=f.id) then
  return jsonb_build_object('servizio_pronto',true,'documento_compatibile',false,'candidati','[]'::jsonb); end if;
 select count(*),min(z::text)::jsonb into n,voce from jsonb_array_elements(f.righe) with ordinality t(z,i) where coalesce(z->>'numero_linea',i::text)=p_riga;
 if n<>1 then raise exception 'Riga fattura non disponibile.' using errcode='22023'; end if;
 maxq:=public.fattura_numero(voce->>'quantita'); imponibile:=public.fattura_numero(voce->>'imponibile'); u:=public.fattura_unita(coalesce(voce->>'unita_misura',voce->>'unita',voce->>'um'));
 if maxq is null or maxq<=0 or maxq>1000000000 or imponibile is null or imponibile<0 or imponibile>=1000000000000 or imponibile/maxq>1000000000 or u='' then
  return jsonb_build_object('servizio_pronto',true,'documento_compatibile',false,'candidati','[]'::jsonb); end if;
 select maxq-coalesce(sum(q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id and z.nota_credito_id is null),0)),0)
 into residuo from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.fattura_id=f.id and q.fattura_riga=p_riga;
 for candidato in
  select s.id ricezione_id,s.receipt_date,pi.description,pi.sku,pi.unit_of_measure,po.oda_number,
    s.quantity_received-coalesce((select sum(q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0))
      from public.fattura_ricezione_autonoma_quote q where q.company_id=s.company_id and q.ricezione_id=s.id),0) residuo_ricezione,
    (public.fattura_unita(pi.unit_of_measure)=u) compatibile,
    not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=f.company_id and z.ricezione_id=s.id) puo_collegare,
    coalesce((select jsonb_agg(jsonb_build_object('quota_id',q.id,'quantita',q.quantita,'residuo',q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0),'prezzo_unitario',q.prezzo_unitario,'created_at',q.created_at,
       'rettifiche',coalesce((select jsonb_agg(jsonb_build_object('quantita',z.quantita,'motivo',z.motivo,'created_at',z.created_at,'nota_credito_id',z.nota_credito_id,'nota_credito_riga',z.nota_credito_riga,'nota_numero',(select fr.numero_fattura from public.fatture_ricevute fr where fr.id=z.nota_credito_id and fr.company_id=q.company_id)) order by z.created_at,z.id) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),'[]'::jsonb)) order by q.created_at,q.id)
      from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.fattura_id=f.id and q.fattura_riga=p_riga and q.ricezione_id=s.id),'[]'::jsonb) quote
  from public.warehouse_oda_scan_receipts_v3 s
  join public.purchase_orders po on po.id=s.purchase_order_id and po.company_id=f.company_id and po.supplier_id=f.fornitore_id
  join public.purchase_order_items pi on pi.id=s.purchase_order_item_id and pi.company_id=f.company_id and pi.purchase_order_id=po.id
  join public.warehouse_movements m on m.id=s.movimento_id and m.company_id=f.company_id and m.movement_type='carico' and m.stock_item_id=pi.stock_item_id and m.warehouse_id=s.warehouse_id and m.quantity=s.quantity_received
  where s.company_id=f.company_id and s.request_id is not null and s.ddt_ricezione_id is null and s.warehouse_id is not null
    and coalesce(public.warehouse_location_allowed_v3(f.company_id,s.warehouse_id),false)
    and (not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=f.company_id and z.ricezione_id=s.id)
      or exists(select 1 from public.fattura_ricezione_autonoma_quote fq where fq.company_id=f.company_id and fq.fattura_id=f.id and fq.fattura_riga=p_riga and fq.ricezione_id=s.id))
    and (p_dopo is null or s.id>p_dopo)
  order by s.id limit 26
 loop
  if conta=25 then altra:=true; exit; end if;
  lista:=lista||jsonb_build_array(to_jsonb(candidato)); conta:=conta+1; ultima:=candidato.ricezione_id;
 end loop;
 return jsonb_build_object('servizio_pronto',true,'documento_compatibile',true,'riga',jsonb_build_object('numero',p_riga,'descrizione',voce->>'descrizione','codice',voce->>'codice_articolo','unita',u,'quantita',maxq,'residuo',greatest(residuo,0),'prezzo_unitario',imponibile/maxq),
  'candidati',lista,'altra_pagina',altra,'dopo',ultima);
end $$;
revoke all on function public.fattura_ricezioni_autonome_candidati(uuid,text,uuid) from public,anon;
grant execute on function public.fattura_ricezioni_autonome_candidati(uuid,text,uuid) to authenticated;

-- Fase 11: fattura-ricezione-autonoma-note-lettura.sql
-- Proposta locale: righe di note di credito compatibili con una quota, lette
-- soltanto nell'azienda e nel deposito autorizzati, 25 risultati per pagina.
create or replace function public.fattura_ricezione_note_candidati(p_quota uuid,p_dopo_nota uuid default null,p_dopo_posizione integer default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare q public.fattura_ricezione_autonoma_quote%rowtype; f public.fatture_ricevute%rowtype;
 rec public.warehouse_oda_scan_receipts_v3%rowtype; pi public.purchase_order_items%rowtype;
 r record; lista jsonb:='[]'::jsonb; n integer:=0; ultima uuid; ultima_posizione integer; altra boolean:=false;
begin
 if (p_dopo_nota is null)<>(p_dopo_posizione is null) or (p_dopo_posizione is not null and p_dopo_posizione<=0) then
  raise exception 'Cursore non valido.' using errcode='22023'; end if;
 select * into q from public.fattura_ricezione_autonoma_quote where id=p_quota;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(q.company_id)
  or not coalesce(public.user_can_access_company(q.company_id),false)
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',q.company_id) or public.e_super_admin_dentro(q.company_id),false) then
  raise exception 'Non puoi consultare queste note.' using errcode='42501'; end if;
 select * into rec from public.warehouse_oda_scan_receipts_v3 where id=q.ricezione_id and company_id=q.company_id;
 if not found then raise exception 'Ricezione non disponibile.' using errcode='42501'; end if;
 perform public.warehouse_access_v2(q.company_id,'can_edit_warehouse');
 perform public.warehouse_location_access_v3(q.company_id,rec.warehouse_id);
 select * into f from public.fatture_ricevute where id=q.fattura_id and company_id=q.company_id;
 select * into pi from public.purchase_order_items where id=rec.purchase_order_item_id and company_id=q.company_id and purchase_order_id=rec.purchase_order_id;
 if f.id is null or f.fornitore_id is null or pi.id is null then raise exception 'Dati della quota non disponibili.' using errcode='42501'; end if;
 for r in
  with voci as (
   select nota.id nota_id,nota.numero_fattura,nota.data_fattura,t.i::integer posizione,coalesce(t.z->>'numero_linea',t.i::text) riga,
     t.z->>'descrizione' descrizione,t.z->>'codice_articolo' codice,
     abs(public.fattura_numero(t.z->>'quantita')) quantita,abs(public.fattura_numero(t.z->>'imponibile')) imponibile,
     public.fattura_unita(coalesce(t.z->>'unita_misura',t.z->>'unita',t.z->>'um')) unita,
     count(*) over(partition by nota.id,coalesce(t.z->>'numero_linea',t.i::text)) volte
   from public.fatture_ricevute nota
   cross join lateral jsonb_array_elements(case when jsonb_typeof(nota.righe)='array' then nota.righe else '[]'::jsonb end) with ordinality t(z,i)
   where nota.company_id=q.company_id and nota.fornitore_id=f.fornitore_id and public.e_nota_credito_ricevuta(nota.tipo_documento)
    and coalesce(nota.stato not in ('rifiutata','scartata','annullata','eliminata'),true)
    and not exists(select 1 from public.fattura_ddt x where x.company_id=q.company_id and x.fattura_ricevuta_id=nota.id)
    and not exists(select 1 from public.fattura_ddt_quantita x where x.company_id=q.company_id and x.fattura_id=nota.id)
    and not exists(select 1 from public.ddt_valorizzazioni x where x.company_id=q.company_id and x.fattura_id=nota.id)
  ), disponibili as (
   select v.*,v.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.nota_credito_id=v.nota_id and z.nota_credito_riga=v.riga),0) residuo
   from voci v where v.volte=1 and v.quantita>0 and v.imponibile is not null
    and abs(v.imponibile/nullif(v.quantita,0)-q.prezzo_unitario)<=0.0001 and v.unita<>'' and v.unita=public.fattura_unita(pi.unit_of_measure)
  )
  select nota_id,numero_fattura,data_fattura,posizione,riga,descrizione,codice,unita,residuo
  from disponibili where residuo>0 and (p_dopo_nota is null or (nota_id,posizione)>(p_dopo_nota,p_dopo_posizione))
  order by nota_id,posizione limit 26
 loop
  if n=25 then altra:=true;exit; end if;
  lista:=lista||jsonb_build_array(to_jsonb(r)); n:=n+1; ultima:=r.nota_id; ultima_posizione:=r.posizione;
 end loop;
 return jsonb_build_object('candidati',lista,'altra_pagina',altra,'dopo_nota',ultima,'dopo_posizione',ultima_posizione);
end $$;
revoke all on function public.fattura_ricezione_note_candidati(uuid,uuid,integer) from public,anon;
grant execute on function public.fattura_ricezione_note_candidati(uuid,uuid,integer) to authenticated;

-- Fase 12: ddt-prezzo-stock-cronologico.sql
-- Proposta locale: la valorizzazione degli scarichi usa il medio disponibile
-- al momento dello scarico, non il medio finale dell'articolo.
-- Non applicare in produzione senza revisione, migrazione e collaudo integrato.
-- Le correzioni in un esercizio chiuso restano da gestire tramite rettifica.
create or replace function public.ddt_prezzo_stock(p_company uuid, p_stock uuid)
returns void language plpgsql security definer set search_path=public,pg_temp set lock_timeout='3s' as $$
declare
 s public.warehouse_stock%rowtype;
 m record;
 saldo numeric := 0; medio numeric := 0; prezzo numeric;
 incerto boolean := false; ha_carico_ddt boolean := false; n integer := 0; da_rivalutare integer := 0;
 motivo text; precedente_at timestamptz; precedente_tipo text; precedente_valorizza boolean;
 ids_carichi uuid[] := '{}'; prezzi_carichi numeric[] := '{}';
 ids_scarichi uuid[] := '{}'; prezzi_scarichi numeric[] := '{}';
begin
 select * into s from public.warehouse_stock where id=p_stock and company_id=p_company for update;
 if not found then return; end if;

 if exists(select 1 from public.warehouse_movements w where w.stock_item_id=p_stock and w.company_id is distinct from p_company) then
  motivo:='un movimento dell’articolo ha azienda incoerente';
 elsif exists(select 1 from public.ddt_consegne c where c.stock_item_id=p_stock and c.company_id=p_company
   and c.tipo='ingresso' and c.movimento_id is not null group by c.movimento_id having count(*)>1) then
  motivo:='più consegne indicano lo stesso movimento: verificare lo storico';
 end if;
 if motivo is not null then
  update public.warehouse_stock set prezzo_da_definire=true,costo_ricalcolo_sospeso=motivo,
   costo_ricalcolo_sospeso_at=case when costo_ricalcolo_sospeso is distinct from motivo then now() else costo_ricalcolo_sospeso_at end
   where id=p_stock and company_id=p_company;
  return;
 end if;

 -- Le righe esistenti sono bloccate mentre si ricostruisce la storia.
 -- I servizi che inseriscono movimenti devono bloccare la stessa riga stock.
 for m in
  select w.*,c.id as consegna_ddt,r.prezzo_unitario as prezzo_ddt,d.data_ricezione as data_ricezione_ddt,
   coalesce((select sum(v.quantita) from public.fattura_ddt_consumi(p_company,array[d.id],null) v
     where v.riga_id=r.id),0) >= r.quantita and not exists (
       select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita originale
         on originale.id=storno.rettifica_di and originale.company_id=storno.company_id
       where storno.company_id=p_company and originale.ddt_riga=r.id
     ) as ddt_fatturato_interamente,
   exists (select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita originale
     on originale.id=storno.rettifica_di and originale.company_id=storno.company_id
     where storno.company_id=p_company and originale.ddt_riga=r.id) as ddt_con_storno
  from public.warehouse_movements w
  left join public.ddt_consegne c on c.movimento_id=w.id and c.company_id=p_company and c.stock_item_id=p_stock and c.tipo='ingresso'
  left join public.ddt_righe r on r.id=c.riga_id and r.company_id=p_company
  left join public.ddt_ricezione d on d.id=c.ddt_id and d.company_id=p_company
  where w.stock_item_id=p_stock and w.company_id=p_company
  order by w.created_at,w.id limit 10001 for update of w
 loop
  n:=n+1;
  if n>10000 then motivo:='oltre 10.000 movimenti: il medio non si ricostruisce da qui'; exit; end if;
  if m.created_at is null then motivo:='un movimento non ha una data registrata'; exit; end if;
  if m.consegna_ddt is not null and (m.data_ricezione_ddt is null or m.data_ricezione_ddt::date<>(m.created_at at time zone 'Europe/Rome')::date) then
   motivo:='la data effettiva di ricezione non coincide con la registrazione: verificare la sequenza'; exit;
  end if;
  -- Un timestamp identico non prova l'ordine tra carico e scarico: l'UUID
  -- non è un numero progressivo e non deve inventare una sequenza fisica.
  if precedente_at=m.created_at and (precedente_tipo is distinct from m.movement_type
     or (m.movement_type='carico' and (not coalesce(m.valorizza_medio,true) or not coalesce(precedente_valorizza,true)))) then
   motivo:='movimenti con lo stesso orario: verificare la sequenza'; exit;
  end if;
  precedente_at:=m.created_at; precedente_tipo:=m.movement_type; precedente_valorizza:=m.valorizza_medio;
  if m.quantity is null or m.quantity<=0 then motivo:='un movimento ha quantità vuota o non positiva'; exit; end if;
  if m.movement_type='carico' then
   if m.consegna_ddt is not null then ha_carico_ddt:=true; end if;
   prezzo:=case when m.consegna_ddt is not null then m.prezzo_ddt else m.unit_cost end;
   if prezzo is null or prezzo<0 or m.ddt_con_storno or (m.costo_provvisorio and not coalesce(m.ddt_fatturato_interamente,false)) or (m.consegna_ddt is null and prezzo=0) then
    incerto:=true;
   elsif coalesce(m.valorizza_medio,true) then
    medio:=case when saldo<=0 then prezzo else (saldo*medio+m.quantity*prezzo)/(saldo+m.quantity) end;
   elsif saldo<=0 then
    motivo:='carico iniziale escluso dal costo medio: verificare la valorizzazione'; exit;
   end if;
   if m.consegna_ddt is not null and prezzo is not null and (m.unit_cost is distinct from prezzo or (m.costo_provvisorio and coalesce(m.ddt_fatturato_interamente,false))) then
    if exists(select 1 from public.contabilita_esercizi e where e.company_id=p_company
      and e.anno=extract(year from m.created_at at time zone 'Europe/Rome')::integer
      and (e.chiuso_il is not null or (e.stampato_fino_al is not null and (m.created_at at time zone 'Europe/Rome')::date<=e.stampato_fino_al)))
      or exists(select 1 from public.fiscalita_periodi f where f.company_id=p_company
       and f.mese=date_trunc('month',m.created_at at time zone 'Europe/Rome')::date and f.stato='chiuso') then
     motivo:='un carico da rivalutare appartiene a un periodo chiuso o stampato'; exit;
    end if;
    ids_carichi:=array_append(ids_carichi,m.id); prezzi_carichi:=array_append(prezzi_carichi,prezzo);
   end if;
   saldo:=saldo+m.quantity;
  elsif m.movement_type='scarico' then
   if saldo<m.quantity then motivo:='gli scarichi superano i carichi: manca un carico nello storico'; exit; end if;
   if m.costo_provvisorio and ha_carico_ddt then
    if incerto or saldo<=0 then motivo:='il costo al momento di uno scarico è ancora da verificare'; exit; end if;
    if exists(select 1 from public.contabilita_esercizi e where e.company_id=p_company
      and e.anno=extract(year from m.created_at at time zone 'Europe/Rome')::integer
      and (e.chiuso_il is not null or (e.stampato_fino_al is not null and (m.created_at at time zone 'Europe/Rome')::date<=e.stampato_fino_al)))
      or exists(select 1 from public.fiscalita_periodi f where f.company_id=p_company
       and f.mese=date_trunc('month',m.created_at at time zone 'Europe/Rome')::date and f.stato='chiuso') then
     motivo:='uno scarico da rivalutare appartiene a un periodo chiuso o stampato'; exit;
    end if;
    da_rivalutare:=da_rivalutare+1;
    if da_rivalutare>5000 then motivo:='più di 5000 scarichi provvisori: rivalutazione sospesa'; exit; end if;
    ids_scarichi:=array_append(ids_scarichi,m.id); prezzi_scarichi:=array_append(prezzi_scarichi,round(medio,4));
   end if;
   saldo:=saldo-m.quantity;
   if saldo=0 then incerto:=false; medio:=0; end if;
  else
   motivo:='movimento di tipo sconosciuto: '||coalesce(m.movement_type,'vuoto'); exit;
  end if;
 end loop;

 if motivo is null and n=0 then motivo:='nessun movimento registrato'; end if;
 if motivo is null and abs(saldo-s.quantity)>0.000001 then
  motivo:=format('la somma dei movimenti (%s) non coincide con la giacenza (%s)',trim_scale(saldo),trim_scale(s.quantity::numeric));
 end if;
 if motivo is null and incerto then motivo:='uno o più carichi non hanno un costo attendibile'; end if;
 if motivo is not null then
  update public.warehouse_stock set prezzo_da_definire=true,costo_ricalcolo_sospeso=motivo,
   costo_ricalcolo_sospeso_at=case when costo_ricalcolo_sospeso is distinct from motivo then now() else costo_ricalcolo_sospeso_at end
   where id=p_stock and company_id=p_company;
  return;
 end if;

 if cardinality(ids_carichi)>0 then
  update public.warehouse_movements w set unit_cost=x.prezzo,
   costo_provvisorio=case when exists (
     select 1 from public.ddt_consegne c join public.ddt_righe r on r.id=c.riga_id and r.company_id=p_company
     where c.movimento_id=w.id and c.company_id=p_company and r.quantita <=
       (select coalesce(sum(v.quantita),0) from public.fattura_ddt_consumi(p_company,array[c.ddt_id],null) v where v.riga_id=r.id)
       and not exists (select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita originale
         on originale.id=storno.rettifica_di and originale.company_id=storno.company_id
         where storno.company_id=p_company and originale.ddt_riga=r.id)
   ) then false else w.costo_provvisorio end
   from unnest(ids_carichi,prezzi_carichi) as x(id,prezzo)
   where w.id=x.id and w.company_id=p_company and w.stock_item_id=p_stock;
 end if;
 if cardinality(ids_scarichi)>0 then
  update public.warehouse_movements w set unit_cost=x.prezzo,costo_provvisorio=false
   from unnest(ids_scarichi,prezzi_scarichi) as x(id,prezzo)
   where w.id=x.id and w.company_id=p_company and w.stock_item_id=p_stock and w.costo_provvisorio;
 end if;
 update public.warehouse_stock set unit_cost=round(medio,4),prezzo_da_definire=false,
  costo_ricalcolo_sospeso=null,costo_ricalcolo_sospeso_at=null,updated_at=now()
  where id=p_stock and company_id=p_company;
end $$;
revoke all on function public.ddt_prezzo_stock(uuid,uuid) from public,anon,authenticated;

-- Fase 13: ricezione-autonoma-fattura-costo.sql
-- Proposta locale: prezzo della ricezione autonoma solo se ogni quota DDT è
-- completamente valorizzata. Non scrive movimenti, giacenze o fatture.
-- Da integrare nel ricalcolo cronologico, dopo le quote e prima del collaudo.
create schema if not exists private;
create or replace function private.ricezione_autonoma_costo_certo(p_company uuid,p_ricezione uuid)
returns numeric language sql stable security definer set search_path='' as $$
 with rec as (
  select r.* from public.warehouse_oda_scan_receipts_v3 r
  where r.company_id=p_company and r.id=p_ricezione and r.movimento_id is not null
 ), righe as (
  select q.quantita quota, d.id ddt_id, d.quantita quantita_ddt,
   (select coalesce(sum(c.quantita),0) from public.fattura_ddt_consumi(p_company,array[d.ddt_ricezione_id],null) c where c.riga_id=d.id) fatturata,
   (select coalesce(sum(c.quantita),0) from public.fattura_ddt_consumi(p_company,array[d.ddt_ricezione_id],null) c
    join public.ddt_valorizzazioni v on v.company_id=p_company and v.riga_id=c.riga_id and v.fattura_id=c.fattura_id
    where c.riga_id=d.id and v.prezzo_unitario is not null and v.prezzo_unitario>=0) valorizzata,
   (select sum(c.quantita*v.prezzo_unitario)/nullif(sum(c.quantita),0) from public.fattura_ddt_consumi(p_company,array[d.ddt_ricezione_id],null) c
    join public.ddt_valorizzazioni v on v.company_id=p_company and v.riga_id=c.riga_id and v.fattura_id=c.fattura_id
    where c.riga_id=d.id and v.prezzo_unitario is not null and v.prezzo_unitario>=0) prezzo,
   exists(select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita orig on orig.id=storno.rettifica_di and orig.company_id=storno.company_id
    where storno.company_id=p_company and orig.ddt_riga=d.id) ha_storno
  from public.ricezione_autonoma_ddt_quote q
  join public.ddt_righe d on d.id=q.ddt_riga_id and d.company_id=q.company_id
  where q.company_id=p_company and q.ricezione_id=p_ricezione
 )
 select case when count(*)>0 and max(rec.quantity_received)>0
   and abs(sum(righe.quota)-max(rec.quantity_received))<=0.000001
   and bool_and(righe.quantita_ddt>0 and abs(righe.fatturata-righe.quantita_ddt)<=0.000001
     and abs(righe.valorizzata-righe.quantita_ddt)<=0.000001 and righe.prezzo is not null and not righe.ha_storno)
  then sum(righe.quota*righe.prezzo)/sum(righe.quota) else null::numeric end
 from rec cross join righe
$$;
revoke all on function private.ricezione_autonoma_costo_certo(uuid,uuid) from public,anon,authenticated,service_role;

-- Fase 14: ricezione-autonoma-fattura-cronologia.sql
-- Proposta locale; richiede ddt-prezzo-stock-cronologico.sql e
-- ricezione-autonoma-fattura-costo.sql. Non crea movimenti o fatture.
do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('public.ddt_prezzo_stock(uuid,uuid)'::regprocedure) into def;
 if position('RICEZIONE_AUTONOMA_COSTO_V1' in def)>0 then return; end if;
 a:='select w.*,c.id as consegna_ddt,r.prezzo_unitario as prezzo_ddt,d.data_ricezione as data_ricezione_ddt,';
 b:='select w.*,coalesce(c.id,rec.id) as consegna_ddt,case when rec.id is not null then private.ricezione_autonoma_costo_certo(p_company,rec.id) else r.prezzo_unitario end as prezzo_ddt,case when rec.id is not null then rec.receipt_date else d.data_ricezione end as data_ricezione_ddt,';
 if position(a in def)=0 then raise exception 'Ricalcolo cronologico diverso dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:=$old$coalesce((select sum(v.quantita) from public.fattura_ddt_consumi(p_company,array[d.id],null) v
     where v.riga_id=r.id),0) >= r.quantita and not exists (
       select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita originale
         on originale.id=storno.rettifica_di and originale.company_id=storno.company_id
       where storno.company_id=p_company and originale.ddt_riga=r.id
     ) as ddt_fatturato_interamente$old$;
 b:='case when rec.id is not null then private.ricezione_autonoma_costo_certo(p_company,rec.id) is not null else ('||replace(a,' as ddt_fatturato_interamente','')||') end as ddt_fatturato_interamente';
 if position(a in def)=0 then raise exception 'Ricalcolo fatture diverso dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:='from public.warehouse_movements w
  left join public.ddt_consegne c';
 b:='from public.warehouse_movements w
  -- RICEZIONE_AUTONOMA_COSTO_V1
  left join public.warehouse_oda_scan_receipts_v3 rec on rec.movimento_id=w.id and rec.company_id=p_company and rec.request_id is not null and rec.ddt_ricezione_id is null
  left join public.ddt_consegne c';
 if position(a in def)=0 then raise exception 'Movimenti diversi dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:='elsif exists(select 1 from public.ddt_consegne c where c.stock_item_id=p_stock and c.company_id=p_company';
 b:='elsif exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.warehouse_movements w on w.id=rec.movimento_id and w.company_id=rec.company_id where w.stock_item_id=p_stock and rec.company_id=p_company and rec.request_id is not null and (w.movement_type<>''carico'' or w.quantity is distinct from rec.quantity_received or exists(select 1 from public.ddt_consegne cd where cd.company_id=p_company and cd.movimento_id=w.id))) then
  motivo:=''ricezione e movimento non coincidono: verificare lo storico'';
 elsif exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.warehouse_movements w on w.id=rec.movimento_id and w.company_id=rec.company_id where w.stock_item_id=p_stock and rec.company_id=p_company and rec.request_id is not null group by rec.movimento_id having count(*)>1) then
  motivo:=''più ricezioni indicano lo stesso movimento: verificare lo storico'';
 elsif exists(select 1 from public.ddt_consegne c where c.stock_item_id=p_stock and c.company_id=p_company';
 if position(a in def)=0 then raise exception 'Guardia movimenti diversa dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:='costo_provvisorio=case when exists (';
 b:='costo_provvisorio=case when exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec where rec.movimento_id=w.id and rec.company_id=p_company and rec.request_id is not null and private.ricezione_autonoma_costo_certo(p_company,rec.id) is not null) or exists (';
 if position(a in def)=0 then raise exception 'Aggiornamento costi diverso dalla versione attesa'; end if;
 def:=replace(def,a,b);
 execute def;
end
$patch$;

-- Una nuova ricezione autonoma non ancora fatturata non deve rendere definitivo
-- il prezzo medio preesistente. L'operazione non registra un secondo carico.
create or replace function private.ricezione_autonoma_segna_costo() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.request_id is not null and new.ddt_ricezione_id is null and new.movimento_id is not null
    and old.movimento_id is distinct from new.movimento_id then
  update public.warehouse_movements set costo_provvisorio=true
   where id=new.movimento_id and company_id=new.company_id and movement_type='carico';
  update public.warehouse_stock s set prezzo_da_definire=true
   from public.warehouse_movements w where w.id=new.movimento_id and w.company_id=new.company_id
    and s.id=w.stock_item_id and s.company_id=new.company_id;
 end if;
 return new;
end $$;
revoke all on function private.ricezione_autonoma_segna_costo() from public,anon,authenticated,service_role;
drop trigger if exists ricezione_autonoma_costo on public.warehouse_oda_scan_receipts_v3;
create trigger ricezione_autonoma_costo after update of movimento_id on public.warehouse_oda_scan_receipts_v3
 for each row execute function private.ricezione_autonoma_segna_costo();

-- Una quota o fattura modificata riapre il controllo sullo stesso articolo.
create or replace function private.ricezione_autonoma_ricalcola() returns trigger
language plpgsql security definer set search_path='' as $$
declare company uuid; riga uuid; stock record;
begin
 company:=case when tg_op='DELETE' then old.company_id else new.company_id end;
 riga:=case when tg_op='DELETE' then old.ddt_riga_id else new.ddt_riga_id end;
 for stock in select distinct m.stock_item_id from public.ricezione_autonoma_ddt_quote q
  join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
  join public.warehouse_movements m on m.id=rec.movimento_id and m.company_id=q.company_id
  where q.company_id=company and q.ddt_riga_id=riga and m.stock_item_id is not null
 loop perform public.ddt_prezzo_stock(company,stock.stock_item_id); end loop;
 return null;
end $$;
revoke all on function private.ricezione_autonoma_ricalcola() from public,anon,authenticated,service_role;
drop trigger if exists ricezione_autonoma_quota_costo on public.ricezione_autonoma_ddt_quote;
create trigger ricezione_autonoma_quota_costo after insert or update on public.ricezione_autonoma_ddt_quote
 for each row execute function private.ricezione_autonoma_ricalcola();

create or replace function private.ricezione_autonoma_fattura_ricalcola() returns trigger
language plpgsql security definer set search_path='' as $$
declare company uuid; riga uuid; stock record; dati jsonb;
begin
 dati:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 company:=(dati->>'company_id')::uuid;
 riga:=coalesce(dati->>'riga_id',dati->>'ddt_riga')::uuid;
 for stock in select distinct m.stock_item_id from public.ricezione_autonoma_ddt_quote q
  join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
  join public.warehouse_movements m on m.id=rec.movimento_id and m.company_id=q.company_id
  where q.company_id=company and q.ddt_riga_id=riga and m.stock_item_id is not null
 loop perform public.ddt_prezzo_stock(company,stock.stock_item_id); end loop;
 return null;
end $$;
revoke all on function private.ricezione_autonoma_fattura_ricalcola() from public,anon,authenticated,service_role;
drop trigger if exists ricezione_autonoma_valorizzazione_costo on public.ddt_valorizzazioni;
create trigger ricezione_autonoma_valorizzazione_costo after insert or update or delete on public.ddt_valorizzazioni
 for each row execute function private.ricezione_autonoma_fattura_ricalcola();
drop trigger if exists ricezione_autonoma_ripartizione_costo on public.fattura_ddt_quantita;
create trigger ricezione_autonoma_ripartizione_costo after insert or update or delete on public.fattura_ddt_quantita
 for each row execute function private.ricezione_autonoma_fattura_ricalcola();

-- Fase 15: fattura-ricezione-autonoma-senza-ddt-costo.sql
-- Proposta locale: collega le quote dirette al ricalcolo cronologico esistente.
-- La copertura parziale non rende certo il prezzo dell'intera ricezione.
create or replace function private.ricezione_autonoma_costo_diretto(p_company uuid,p_ricezione uuid)
returns numeric language sql stable security definer set search_path='' as $$
 select case when count(*)>0 and max(rec.quantity_received)>0
   and abs(sum(q.quantita)-max(rec.quantity_received))<=0.000001
   and not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ricezione_id=p_ricezione)
  then sum(q.quantita*q.prezzo_unitario)/sum(q.quantita) else null::numeric end
 from public.warehouse_oda_scan_receipts_v3 rec join public.fattura_ricezione_autonoma_quote q
  on q.company_id=rec.company_id and q.ricezione_id=rec.id
 where rec.company_id=p_company and rec.id=p_ricezione and rec.movimento_id is not null
$$;
revoke all on function private.ricezione_autonoma_costo_diretto(uuid,uuid) from public,anon,authenticated,service_role;
do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('private.ricezione_autonoma_costo_certo(uuid,uuid)'::regprocedure) into def;
 if position('RICEZIONE_DIRETTA_COSTO_V1' in def)>0 then return; end if;
 a:='select case when count(*)>0 and max(rec.quantity_received)>0';
 b:='select coalesce(private.ricezione_autonoma_costo_diretto(p_company,p_ricezione), case when count(*)>0 and max(rec.quantity_received)>0';
 if position(a in def)=0 then raise exception 'Costo ricezione diverso dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:='then sum(righe.quota*righe.prezzo)/sum(righe.quota) else null::numeric end';
 b:='then sum(righe.quota*righe.prezzo)/sum(righe.quota) else null::numeric end) -- RICEZIONE_DIRETTA_COSTO_V1';
 if position(a in def)=0 then raise exception 'Valorizzazione ricezione diversa dalla versione attesa'; end if;
 def:=replace(def,a,b);
 execute def;
end
$patch$;

create or replace function private.fattura_ricezione_autonoma_ricalcola() returns trigger
language plpgsql security definer set search_path='' as $$
declare s uuid;
begin
 select m.stock_item_id into s from public.warehouse_oda_scan_receipts_v3 rec
 join public.warehouse_movements m on m.id=rec.movimento_id and m.company_id=rec.company_id
 where rec.id=new.ricezione_id and rec.company_id=new.company_id;
 if s is not null then perform public.ddt_prezzo_stock(new.company_id,s); end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_autonoma_ricalcola() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_costo on public.fattura_ricezione_autonoma_quote;
create trigger fattura_ricezione_costo after insert on public.fattura_ricezione_autonoma_quote for each row execute function private.fattura_ricezione_autonoma_ricalcola();

-- Fase 16: fattura-ricezione-autonoma-rettifica-costo.sql
-- Proposta locale: la rettifica libera solo la quantità documentata e riapre
-- il controllo del costo, senza cambiare la scrittura originaria.
create or replace function private.ricezione_autonoma_costo_diretto(p_company uuid,p_ricezione uuid)
returns numeric language sql stable security definer set search_path='' as $$
 with quote as (
  select q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0) residuo,q.prezzo_unitario
  from public.fattura_ricezione_autonoma_quote q where q.company_id=p_company and q.ricezione_id=p_ricezione
 )
 select case when count(*)>0 and max(rec.quantity_received)>0
   and abs(sum(q.residuo)-max(rec.quantity_received))<=0.000001 and bool_and(q.residuo>=0)
   and not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ricezione_id=p_ricezione)
  then sum(q.residuo*q.prezzo_unitario)/nullif(sum(q.residuo),0) else null::numeric end
 from public.warehouse_oda_scan_receipts_v3 rec cross join quote q
 where rec.company_id=p_company and rec.id=p_ricezione and rec.movimento_id is not null
$$;
revoke all on function private.ricezione_autonoma_costo_diretto(uuid,uuid) from public,anon,authenticated,service_role;
create or replace function private.fattura_ricezione_rettifica_ricalcola() returns trigger
language plpgsql security definer set search_path='' as $$
declare s uuid;
begin
 select m.stock_item_id into s from public.fattura_ricezione_autonoma_quote q
 join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
 join public.warehouse_movements m on m.id=rec.movimento_id and m.company_id=q.company_id
 where q.id=new.quota_id and q.company_id=new.company_id;
 if s is not null then perform public.ddt_prezzo_stock(new.company_id,s); end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_rettifica_ricalcola() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_rettifica_costo on public.fattura_ricezione_autonoma_rettifiche;
create trigger fattura_ricezione_rettifica_costo after insert on public.fattura_ricezione_autonoma_rettifiche for each row execute function private.fattura_ricezione_rettifica_ricalcola();

-- Fase 17: fattura-ricezione-ddt-successivo.sql
-- Proposta locale: la bolla tardiva può descrivere una ricezione già fatturata
-- senza generare un altro carico. Non consente una seconda imputazione economica
-- della stessa riga tramite DDT: le eccezioni restano in verifica manuale.
do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('private.fattura_ricezione_autonoma_guardia()'::regprocedure) into def;
 if position('FATTURA_DDT_SUCCESSIVO_V1' in def)>0 then return; end if;
 a:=$old$  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.ricezione_id=rid) then
   raise exception 'Ricezione già collegata a una fattura senza DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;$old$;
 b:=$new$  -- FATTURA_DDT_SUCCESSIVO_V1
  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.ricezione_id=rid)
    and (exists(select 1 from public.ddt_valorizzazioni v where v.company_id=company and v.riga_id=(d->>'ddt_riga_id')::uuid)
      or exists(select 1 from public.fattura_ddt_quantita z where z.company_id=company and z.ddt_riga=(d->>'ddt_riga_id')::uuid)
      or exists(select 1 from public.ddt_righe r join public.fattura_ddt z on z.company_id=r.company_id and z.ddt_ricezione_id=r.ddt_ricezione_id where r.company_id=company and r.id=(d->>'ddt_riga_id')::uuid)) then
   raise exception 'Il DDT ha già fatture o valorizzazioni: controlla la possibile duplicazione.' using errcode='PT409'; end if;$new$;
 if position(a in def)=0 then raise exception 'Guardia ricezione DDT diversa dalla versione attesa'; end if; def:=replace(def,a,b);
 -- Serializza la verifica con le scritture economiche concorrenti del DDT.
 -- NOWAIT evita inversioni con gli altri flussi che già bloccano documento e ricezione.
 a:=$old$  perform 1 from public.warehouse_oda_scan_receipts_v3 where id=rid and company_id=company for update;$old$;
 b:=$new$  begin
   perform 1 from public.ddt_ricezione doc join public.ddt_righe r on r.ddt_ricezione_id=doc.id and r.company_id=doc.company_id
    where r.id=(d->>'ddt_riga_id')::uuid and r.company_id=company for update of doc nowait;
   perform 1 from public.warehouse_oda_scan_receipts_v3 where id=rid and company_id=company for update nowait;
  exception when lock_not_available then raise exception 'Documento o ricezione in aggiornamento: riprova.' using errcode='PT409'; end;$new$;
 if position(a in def)=0 then raise exception 'Lock ricezione DDT diverso dalla versione attesa'; end if; def:=replace(def,a,b);

 a:=$old$  fid:=coalesce(d->>'fattura_id',d->>'fattura_ricevuta_id')::uuid;$old$;
 b:=$new$  begin
   perform 1 from public.ddt_ricezione doc where doc.company_id=company and (doc.id=(d->>'ddt_ricezione_id')::uuid or doc.id=(select r.ddt_ricezione_id from public.ddt_righe r where r.company_id=company and r.id=coalesce(d->>'riga_id',d->>'ddt_riga')::uuid)) for update nowait;
  exception when lock_not_available then raise exception 'Documento DDT in aggiornamento: riprova.' using errcode='PT409'; end;
  if exists(select 1 from public.ricezione_autonoma_ddt_quote link
    join public.fattura_ricezione_autonoma_quote fq on fq.company_id=link.company_id and fq.ricezione_id=link.ricezione_id
    join public.ddt_righe r on r.id=link.ddt_riga_id and r.company_id=link.company_id
    where link.company_id=company and (link.ddt_riga_id=coalesce(d->>'riga_id',d->>'ddt_riga')::uuid or r.ddt_ricezione_id=(d->>'ddt_ricezione_id')::uuid)) then
   raise exception 'La merce del DDT è già associata a una fattura: evita una seconda imputazione.' using errcode='PT409'; end if;
  fid:=coalesce(d->>'fattura_id',d->>'fattura_ricevuta_id')::uuid;$new$;
 if position(a in def)=0 then raise exception 'Guardia valorizzazione DDT diversa dalla versione attesa'; end if; def:=replace(def,a,b);
 execute def;
 select pg_get_functiondef('private.ricezione_autonoma_costo_diretto(uuid,uuid)'::regprocedure) into def;
 a:=$old$   and not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ricezione_id=p_ricezione)$old$;
 if position(a in def)=0 then raise exception 'Costo diretto diverso dalla versione attesa'; end if;
 execute replace(def,a,'   -- FATTURA_DDT_SUCCESSIVO_V1: la quota DDT è solo documentale');
end $patch$;

-- Fase 18: margine-costi-magazzino-provvisori.sql
-- Proposta locale: la colonna storica include anche gli scarichi a costo provvisorio.
-- Mantiene invariati firma, privilegi e protezioni della proiezione economica.
do $migration$
declare
  definizione text;
  aggiornata text;
  espressione constant text := 'COALESCE\((wm\.)?unit_cost,\s*\(?0\)?::numeric\)\s*<=\s*\(?0\)?::numeric';
  corrispondenze integer;
  gia_aggiornata integer;
begin
  if to_regclass('private.office_order_economics_base') is null then
    raise exception 'Vista economica privata assente: aggiornamento non applicato';
  end if;
  definizione := pg_get_viewdef('private.office_order_economics_base'::regclass, true);
  select count(*) into corrispondenze from regexp_matches(definizione, espressione, 'gi');
  if corrispondenze <> 1 then
    raise exception 'Conteggio costi magazzino inatteso (%): aggiornamento non applicato', corrispondenze;
  end if;
  select count(*) into gia_aggiornata from regexp_matches(definizione, espressione || '\s+OR\s+COALESCE\((wm\.)?costo_provvisorio,\s*false\)', 'gi');
  if gia_aggiornata = 1 then return; end if;
  aggiornata := regexp_replace(definizione, espressione,
    '(\& OR COALESCE(wm.costo_provvisorio, false))', 'i');
  execute 'create or replace view private.office_order_economics_base as ' || aggiornata;
end
$migration$;

-- Fase 19: margine-ricezione-autonoma-incerta.sql
-- Proposta locale: uno storno può rendere incerto uno scarico già valorizzato.
-- Non modifica né importi né scritture di periodi chiusi; il contatore segnala
-- prudenzialmente anche scarichi successivi a una possibile giacenza azzerata.
create or replace function private.ricezione_autonoma_scarico_incerto(p_company uuid,p_stock uuid,p_data timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.warehouse_movements carico
  join public.warehouse_oda_scan_receipts_v3 rec on rec.movimento_id=carico.id and rec.company_id=carico.company_id
  where carico.company_id=p_company and carico.stock_item_id=p_stock and carico.movement_type='carico'
    and carico.created_at<=p_data and rec.request_id is not null and rec.ddt_ricezione_id is null
    and private.ricezione_autonoma_costo_certo(p_company,rec.id) is null
 )
$$;
revoke all on function private.ricezione_autonoma_scarico_incerto(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;

do $patch$
declare def text; n int; marker text:='private.ricezione_autonoma_scarico_incerto(';
 pattern constant text := 'COALESCE\((wm\.)?costo_provvisorio,\s*false\)';
begin
 if to_regclass('private.office_order_economics_base') is null then raise exception 'Vista economica privata assente'; end if;
 def:=pg_get_viewdef('private.office_order_economics_base'::regclass,true);
 if position(marker in def)>0 then return; end if;
 select count(*) into n from regexp_matches(def,pattern,'gi');
 if n<>1 then raise exception 'Guardia costi provvisori non trovata: applicare prima la proposta margine (%).',n; end if;
 def:=regexp_replace(def,pattern,'(\& OR private.ricezione_autonoma_scarico_incerto(wm.company_id,wm.stock_item_id,wm.created_at))','i');
 execute 'create or replace view private.office_order_economics_base as '||def;
end
$patch$;

-- Fase 20: margine-ddt-ordinario-storno.sql
-- Proposta locale: uno storno può rendere incerto uno scarico già valorizzato
-- anche quando la merce è stata ricevuta con una consegna DDT ordinaria.
-- Non modifica scritture, costi, giacenze o periodi chiusi. Per prudenza la
-- segnalazione non termina automaticamente al possibile azzeramento delle scorte.
create or replace function private.ddt_ordinario_scarico_con_storno(p_company uuid,p_stock uuid,p_data timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
 select case when not exists (select 1 from public.fattura_ddt_quantita storno where storno.company_id=p_company and storno.rettifica_di is not null) then false else exists (
  select 1 from public.warehouse_movements carico
  join public.ddt_consegne consegna on consegna.movimento_id=carico.id and consegna.company_id=carico.company_id
   and consegna.stock_item_id=carico.stock_item_id and consegna.tipo='ingresso'
  join public.fattura_ddt_quantita originale on originale.company_id=consegna.company_id
   and originale.ddt_riga=consegna.riga_id and originale.rettifica_di is null
  join public.fattura_ddt_quantita storno on storno.company_id=originale.company_id and storno.rettifica_di=originale.id
  where carico.company_id=p_company and carico.stock_item_id=p_stock and carico.movement_type='carico'
    and carico.created_at<=p_data
 ) end
$$;
revoke all on function private.ddt_ordinario_scarico_con_storno(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;

do $patch$
declare def text; n int; marker text:='private.ddt_ordinario_scarico_con_storno(';
 pattern constant text := 'COALESCE\((wm\.)?costo_provvisorio,\s*false\)';
begin
 if to_regclass('private.office_order_economics_base') is null then raise exception 'Vista economica privata assente'; end if;
 def:=pg_get_viewdef('private.office_order_economics_base'::regclass,true);
 if position(marker in def)>0 then return; end if;
 select count(*) into n from regexp_matches(def,pattern,'gi');
 if n<>1 then raise exception 'Guardia costi provvisori non trovata: applicare prima la proposta margine (%).',n; end if;
 def:=regexp_replace(def,pattern,'(\& OR private.ddt_ordinario_scarico_con_storno(wm.company_id,wm.stock_item_id,wm.created_at))','i');
 execute 'create or replace view private.office_order_economics_base as '||def;
end
$patch$;

-- Fase 21: ricezione-autonoma-unita-snapshot.sql
-- Proposta locale: acquisisce l'unità solo alla ricezione fisica, dopo il
-- controllo dell'unità ODA/magazzino. Nessun backfill: i dati storici senza
-- snapshot richiedono verifica e non possono essere usati per nuovi abbinamenti.
alter table public.warehouse_oda_scan_receipts_v3 add column if not exists unita_snapshot text;
create or replace function private.ricezione_unita_snapshot_guardia() returns trigger
language plpgsql security definer set search_path='' as $$
declare unit_oda text; unit_magazzino text;
begin
 if tg_op='UPDATE' then
  if new.unita_snapshot is distinct from old.unita_snapshot then raise exception 'Unità della ricezione immutabile: verifica separata necessaria.' using errcode='PT409'; end if;
  if old.unita_snapshot is not null and row(new.company_id,new.purchase_order_id,new.purchase_order_item_id,new.warehouse_id,new.request_id) is distinct from row(old.company_id,old.purchase_order_id,old.purchase_order_item_id,old.warehouse_id,old.request_id) then
   raise exception 'Riferimenti della ricezione immutabili: verifica separata necessaria.' using errcode='PT409'; end if;
  return new;
 end if;
 if new.request_id is null then new.unita_snapshot:=null; return new; end if;
 select pi.unit_of_measure,s.unita_misura into unit_oda,unit_magazzino
 from public.purchase_order_items pi join public.warehouse_stock s on s.id=pi.stock_item_id and s.company_id=pi.company_id
 where pi.id=new.purchase_order_item_id and pi.company_id=new.company_id and pi.purchase_order_id=new.purchase_order_id and s.warehouse_id=new.warehouse_id;
 if not found or nullif(btrim(unit_oda),'') is null or nullif(btrim(unit_magazzino),'') is null
  or public.unita_confrontabile(unit_oda) is distinct from public.unita_confrontabile(unit_magazzino) then
  raise exception 'Unità della ricezione non verificabile: controlla ordine e magazzino.' using errcode='22023'; end if;
 new.unita_snapshot:=btrim(unit_oda);
 return new;
end $$;
revoke all on function private.ricezione_unita_snapshot_guardia() from public,anon,authenticated,service_role;
drop trigger if exists ricezione_unita_snapshot_guardia on public.warehouse_oda_scan_receipts_v3;
create trigger ricezione_unita_snapshot_guardia before insert or update on public.warehouse_oda_scan_receipts_v3 for each row execute function private.ricezione_unita_snapshot_guardia();

do $patch$
declare firma text; def text; vecchia text; nuova text;
begin
 -- La patch è applicabile anche alle sole componenti presenti in una fixture;
 -- ogni funzione presente deve corrispondere esattamente all'ancora prevista.
 foreach firma in array array['public.ricezione_autonoma_collega_ddt(uuid,uuid,uuid,numeric,numeric,numeric,uuid)',
  'public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)',
  'public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)',
  'public.fattura_ricezione_note_candidati(uuid,uuid,integer)'] loop
  if to_regprocedure(firma) is null then continue; end if;
  select pg_get_functiondef(to_regprocedure(firma)) into def;
  if position('UNITA_RICEZIONE_SNAPSHOT_V1' in def)>0 then continue; end if;
  if firma like 'public.ricezione_autonoma_collega_ddt%' then
   vecchia:='public.ddt_unita(pi.unit_of_measure)';nuova:='public.ddt_unita(rec.unita_snapshot)';
   if position(vecchia in def)=0 then raise exception 'Confronto unità DDT diverso dalla versione attesa'; end if;
   def:=replace(def,vecchia,nuova);
   vecchia:='IF public.ddt_unita(r.unita_misura)='''' OR';
   nuova:='-- UNITA_RICEZIONE_SNAPSHOT_V1
 IF rec.unita_snapshot IS NULL THEN RAISE EXCEPTION ''Unità storica non verificata: serve una verifica separata.'' USING ERRCODE=''PT409''; END IF;
 IF public.ddt_unita(r.unita_misura)='''' OR';
  elsif firma like 'public.fattura_collega_ricezione_autonoma%' then
   vecchia:='public.fattura_unita(pi.unit_of_measure)';nuova:='public.fattura_unita(rec.unita_snapshot)';
   if position(vecchia in def)=0 then raise exception 'Confronto unità fattura diverso dalla versione attesa'; end if;def:=replace(def,vecchia,nuova);
   vecchia:=' if public.fattura_unita(coalesce(r->>''unita_misura'',r->>''unita'',r->>''um''))='''' or';
   nuova:=' -- UNITA_RICEZIONE_SNAPSHOT_V1
 if rec.unita_snapshot is null then raise exception ''Unità storica non verificata: serve una verifica separata.'' using errcode=''PT409''; end if;
 if public.fattura_unita(coalesce(r->>''unita_misura'',r->>''unita'',r->>''um''))='''' or';
  elsif firma like 'public.fattura_rettifica_ricezione_autonoma%' then
   vecchia:='public.fattura_unita(pi.unit_of_measure)';nuova:='public.fattura_unita(rec.unita_snapshot)';
   if position(vecchia in def)=0 then raise exception 'Confronto unità rettifica diverso dalla versione attesa'; end if;def:=replace(def,vecchia,nuova);
   vecchia:=' if p_nota is not null then';
   nuova:=' -- UNITA_RICEZIONE_SNAPSHOT_V1
 if p_nota is not null and rec.unita_snapshot is null then raise exception ''Unità storica non verificata: serve una verifica separata.'' using errcode=''PT409''; end if;
 if p_nota is not null then';
  else
   vecchia:='public.fattura_unita(pi.unit_of_measure)';nuova:='public.fattura_unita(rec.unita_snapshot)';
   if position(vecchia in def)=0 then raise exception 'Confronto unità note diverso dalla versione attesa'; end if;def:=replace(def,vecchia,nuova);
   vecchia:=' for r in';
   nuova:=' -- UNITA_RICEZIONE_SNAPSHOT_V1
 if rec.unita_snapshot is null then return jsonb_build_object(''unita_da_verificare'',true,''candidati'',''[]''::jsonb); end if;
 for r in';
  end if;
  if position(vecchia in def)=0 then raise exception 'Funzione % diversa dalla versione attesa',firma; end if;
  def:=replace(def,vecchia,nuova);
  if firma like 'public.fattura_ricezione_note_candidati%' then
   vecchia:='return jsonb_build_object(''candidati'',lista,';
   nuova:='return jsonb_build_object(''unita_da_verificare'',false,''candidati'',lista,';
   if position(vecchia in def)=0 then raise exception 'Risposta note diversa dalla versione attesa'; end if;
   def:=replace(def,vecchia,nuova);
  end if;
  execute def;
 end loop;
end $patch$;

do $read$
declare firma text; def text; a text; b text;
begin
 foreach firma in array array['public.ricezione_autonoma_candidati_ddt(uuid,uuid,uuid)','public.fattura_ricezioni_autonome_candidati(uuid,text,uuid)'] loop
  if to_regprocedure(firma) is null then continue; end if;
  select pg_get_functiondef(to_regprocedure(firma)) into def;
  if (firma like 'public.ricezione_autonoma_candidati_ddt%' and position('pi.description,s.unita_snapshot as unit_of_measure' in def)>0)
   or (firma like 'public.fattura_ricezioni_autonome_candidati%' and position('pi.description,pi.sku,s.unita_snapshot as unit_of_measure' in def)>0) then continue; end if;
  if firma like 'public.ricezione_autonoma_candidati_ddt%' then
   a:='pi.description,pi.unit_of_measure,d.id ddt_id';
   b:='pi.description,s.unita_snapshot as unit_of_measure,(s.unita_snapshot is null) as unita_da_verificare,d.id ddt_id';
   if position(a in def)=0 then raise exception 'Lettura unità DDT diversa dalla versione attesa'; end if;def:=replace(def,a,b);
   a:='public.ddt_unita(pi.unit_of_measure)';b:='public.ddt_unita(s.unita_snapshot)';
  else
   a:='pi.description,pi.sku,pi.unit_of_measure,po.oda_number';
   b:='pi.description,pi.sku,s.unita_snapshot as unit_of_measure,(s.unita_snapshot is null) as unita_da_verificare,po.oda_number';
   if position(a in def)=0 then raise exception 'Lettura unità fattura diversa dalla versione attesa'; end if;def:=replace(def,a,b);
   a:='public.fattura_unita(pi.unit_of_measure)';b:='public.fattura_unita(s.unita_snapshot)';
  end if;
  if position(a in def)=0 then raise exception 'Confronto unità lettura % diverso dalla versione attesa',firma; end if;
  def:=replace(def,a,b);
  execute def;
 end loop;
end $read$;

do $verify$
begin
  if to_regprocedure('public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text)') is null
    or to_regprocedure('public.ricezione_autonoma_collega_ddt(uuid,uuid,uuid,numeric,numeric,numeric,uuid)') is null
    or to_regprocedure('public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)') is null
    or to_regprocedure('public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)') is null then
    raise exception 'Installazione incompleta: firme del ciclo materiali mancanti';
  end if;
end $verify$;
