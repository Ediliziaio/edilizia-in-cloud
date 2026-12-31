-- Definizioni degli ingressi di magazzino com'erano in produzione il 31/12/2026, PRIMA di
-- 20300208100000_arrivi_senza_doppioni. Solo codice, nessun dato. Le usa arriviSenzaDoppioniSql.test.ts:
-- la migrazione corregge questi corpi per ancore, e deve trovarli come sono davvero.

CREATE OR REPLACE FUNCTION public.unita_confrontabile(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case k
    when '' then 'pz' when 'pz.' then 'pz' when 'pezzi' then 'pz' when 'pezzo' then 'pz' when 'cad' then 'pz' when 'cad.' then 'pz' when 'n' then 'pz' when 'nr' then 'pz'
    when 'sacchi' then 'sacco' when 'confezioni' then 'confezione' when 'conf.' then 'confezione' when 'conf' then 'confezione' when 'rotoli' then 'rotolo' when 'secchi' then 'secchio'
    when 'bancali' then 'bancale' when 'm²' then 'mq' when 'm2' then 'mq' when 'm³' then 'mc' when 'm3' then 'mc'
    when 'litri' then 'l' when 'litro' then 'l' when 'corpo' then 'a corpo' when 'ac' then 'a corpo' when 'a.c.' then 'a corpo'
    else k end
  from (select lower(btrim(coalesce(p, ''))) k) x
$function$;

CREATE OR REPLACE FUNCTION public.ddt_unita(v text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
 select case lower(btrim(coalesce(v,''))) when 'm²' then 'mq' when 'm2' then 'mq' when 'm³' then 'mc' when 'm3' then 'mc' when 'm' then 'ml' when 'n' then 'pz' when 'nr' then 'pz' when 'n.' then 'pz' when 'pcs' then 'pz' when 'pezzi' then 'pz' else lower(btrim(coalesce(v,''))) end
$function$;

CREATE OR REPLACE FUNCTION public.bolla_numero_norma(p_numero text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case
    when p_numero is null or btrim(p_numero) ~* '^s[ ./]*n([ ./]|$)' then ''
    else coalesce(nullif(ltrim(n.v, '0'), ''), n.v)
  end
  from (select upper(regexp_replace(
      regexp_replace(btrim(coalesce(p_numero, '')), '^(d[. ]*d[. ]*t[. ]*|bolla[ ]*|doc[. ]*)?(n[.°º ]+(?=[0-9a-z])|nr[. ]*|num[. ]*)?', '', 'i'),
      '[^[:alnum:]]', '', 'g')) as v) n;
$function$;

CREATE OR REPLACE FUNCTION private.bolla_numero_norma(p_numero text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select public.bolla_numero_norma($1) $function$;

CREATE OR REPLACE FUNCTION private.bolla_ha_righe_sue(p_ddt uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_ddt is not null and exists (select 1 from public.ddt_righe r where r.ddt_ricezione_id = p_ddt);
$function$;

CREATE OR REPLACE FUNCTION public.ddt_impedisci_duplicato_normalizzato()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare numero text;
begin
  numero := public.bolla_numero_norma(new.numero_ddt);
  if numero = '' or new.data_ricezione is null then return new; end if;

  if tg_op = 'UPDATE' and new.company_id is not distinct from old.company_id
     and new.supplier_id is not distinct from old.supplier_id
     and public.bolla_numero_norma(old.numero_ddt) = numero
     and (case when new.supplier_id is null
               then old.data_ricezione is not distinct from new.data_ricezione
               else extract(year from old.data_ricezione) = extract(year from new.data_ricezione) end)
  then return new; end if;

  perform public.bolla_lucchetto(new.company_id, numero);

  if new.supplier_id is null then
    if exists (select 1 from public.ddt_ricezione d where d.company_id = new.company_id
        and d.supplier_id is null and d.id is distinct from new.id
        and d.data_ricezione = new.data_ricezione
        and public.bolla_numero_norma(d.numero_ddt) = numero) then
      raise exception using errcode = '23505',
        message = 'DDT già registrato con questo numero e questa data, senza fornitore: indica il fornitore o apri quella già caricata.';
    end if;
    return new;
  end if;

  if exists (select 1 from public.ddt_ricezione d where d.company_id = new.company_id
      and d.supplier_id = new.supplier_id and d.id is distinct from new.id
      and extract(year from d.data_ricezione) = extract(year from new.data_ricezione)
      and public.bolla_numero_norma(d.numero_ddt) = numero) then
    raise exception using errcode = '23505', message = 'DDT già registrato per questo fornitore e anno.';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION private.warehouse_ddt_quantita_sicura(p_company uuid, p_item uuid, p_order_item uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION public.warehouse_receipt_totals_v4(p_po_id uuid)
 RETURNS TABLE(item_id uuid, documented numeric, scanned numeric, opening numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT i.id,
 coalesce((SELECT sum(g.quantity_received) FROM public.goods_receipts g LEFT JOIN public.ddt_ricezione d ON d.id=g.ddt_ricezione_id AND d.company_id=g.company_id
  WHERE g.company_id=i.company_id AND g.order_item_id=i.order_item_id AND
   ((g.ddt_ricezione_id IS NOT NULL AND d.purchase_order_id=i.purchase_order_id)
    OR (g.ddt_ricezione_id IS NULL AND (SELECT count(*) FROM public.purchase_order_items z WHERE z.company_id=i.company_id AND z.order_item_id=i.order_item_id)=1))),0) + private.warehouse_ddt_quantita_sicura(i.company_id,i.id,i.order_item_id) /* RICEZIONE_DDT_CONTATORI_V1 */,
 coalesce((SELECT sum(s.quantity_received) FROM public.warehouse_oda_scan_receipts_v3 s WHERE s.company_id=i.company_id AND s.purchase_order_id=i.purchase_order_id AND s.purchase_order_item_id=i.id),0),
 coalesce((SELECT sum(b.quantity) FROM public.warehouse_receipt_opening_balances_v4 b WHERE b.company_id=i.company_id AND b.purchase_order_item_id=i.id),0)
 FROM public.purchase_order_items i WHERE i.purchase_order_id=p_po_id AND NOT public.riga_e_su_misura(i.order_item_id)
$function$;

CREATE OR REPLACE FUNCTION public.warehouse_receipt_assert_v4(p_po_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF EXISTS(SELECT 1 FROM public.purchase_order_items i CROSS JOIN LATERAL public.warehouse_receipt_totals_v4(p_po_id) t WHERE i.id=t.item_id AND i.quantity_received<>t.documented+t.scanned+t.opening) THEN
  RAISE EXCEPTION 'Ricezioni pregresse da riconciliare prima di registrare nuova merce.' USING ERRCODE='PT409'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.warehouse_receipt_reconciliations_v4 r JOIN public.purchase_orders p ON p.company_id=r.company_id WHERE p.id=p_po_id AND (NOT(r.result ? 'purchase_order_id') OR r.result->>'purchase_order_id'=p_po_id::text)) THEN
  INSERT INTO public.warehouse_receipt_reconciliations_v4(id,company_id,source_hash,result) SELECT gen_random_uuid(),p.company_id,'runtime-verified',jsonb_build_object('purchase_order_id',p_po_id,'kind','runtime_verified') FROM public.purchase_orders p WHERE p.id=p_po_id;
 END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.warehouse_claim_v2(p_company uuid, p_request uuid, p_operation text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.warehouse_operation_requests;
BEGIN
  IF p_request IS NULL THEN RAISE EXCEPTION 'Manca la chiave della richiesta.' USING ERRCODE='22023'; END IF;
  INSERT INTO public.warehouse_operation_requests(company_id,request_id,actor_id,operation,payload)
    VALUES(p_company,p_request,auth.uid(),p_operation,p_payload) ON CONFLICT DO NOTHING;
  SELECT * INTO r FROM public.warehouse_operation_requests WHERE company_id=p_company AND request_id=p_request FOR UPDATE;
  IF r.actor_id IS DISTINCT FROM auth.uid() OR r.operation IS DISTINCT FROM p_operation OR r.payload IS DISTINCT FROM p_payload THEN
    RAISE EXCEPTION 'Chiave già usata per un’altra operazione o dati diversi.' USING ERRCODE='PT409';
  END IF;
  RETURN r.response;
END $function$;

CREATE OR REPLACE FUNCTION public.ricezione_autonoma_verifica_ddt(p_oda uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE po public.purchase_orders;
BEGIN
 SELECT * INTO po FROM public.purchase_orders WHERE id=p_oda FOR UPDATE;
 IF NOT FOUND OR auth.uid() IS NULL OR NOT coalesce(public.user_can_access_company(po.company_id),false) THEN
  RAISE EXCEPTION 'Ordine non accessibile.' USING ERRCODE='42501';
 END IF;
 IF EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.ddt_ricezione d ON d.id=c.ddt_id AND d.company_id=c.company_id
   WHERE c.company_id=po.company_id AND c.purchase_order_item_id IS NULL
     -- DDT_STOCK_DISTINTI_V1
     AND (
       d.supplier_id IS NULL AND po.supplier_id IS NOT NULL
       AND d.purchase_order_id IS NULL AND d.order_id IS NULL
       AND c.order_id IS NULL AND c.order_item_id IS NULL
       AND c.tipo='ingresso' AND c.destinazione='magazzino'
       AND c.created_at < po.created_at
       AND EXISTS (
         SELECT 1 FROM public.warehouse_stock s
         JOIN public.warehouse_movements m ON m.company_id=s.company_id AND m.stock_item_id=s.id
          AND m.id=c.movimento_id AND m.movement_type='carico' AND m.warehouse_id=s.warehouse_id
         WHERE s.company_id=c.company_id AND s.id=c.stock_item_id AND s.warehouse_id=c.warehouse_id
           AND s.tracking_mode='fungible' AND nullif(btrim(s.name),'') IS NOT NULL
           AND (SELECT bool_and((
             a.id IS NOT NULL AND a.id<>s.id AND a.warehouse_id=s.warehouse_id
             AND a.tracking_mode='fungible' AND nullif(btrim(a.name),'') IS NOT NULL
             AND lower(btrim(a.name))<>lower(btrim(s.name))
             AND (a.article_family_id IS NULL OR a.article_family_id IS DISTINCT FROM s.article_family_id)
             AND (nullif(btrim(a.barcode),'') IS NULL OR btrim(a.barcode) IS DISTINCT FROM btrim(s.barcode))
             AND (nullif(btrim(a.internal_code),'') IS NULL OR lower(btrim(a.internal_code)) IS DISTINCT FROM lower(btrim(s.internal_code)))
             ) IS TRUE
           ) FROM public.purchase_order_items i
           LEFT JOIN public.warehouse_stock a ON a.company_id=i.company_id AND a.id=i.stock_item_id
           WHERE i.company_id=po.company_id AND i.purchase_order_id=po.id) IS TRUE
       )
     ) IS NOT TRUE

     AND (d.supplier_id IS NULL OR po.supplier_id IS NULL OR d.supplier_id=po.supplier_id))
 OR EXISTS(SELECT 1 FROM public.warehouse_operation_requests w JOIN public.ddt_ricezione d ON d.id::text=w.payload->>'ddt' AND d.company_id=w.company_id
   WHERE w.company_id=po.company_id AND w.operation IN ('carico','oda-receive','goods-receive') AND w.response IS NOT NULL
     AND (d.supplier_id IS NULL OR po.supplier_id IS NULL OR d.supplier_id=po.supplier_id)) THEN
  RAISE EXCEPTION 'Esistono consegne DDT non riconciliate: verifica prima le ricezioni.' USING ERRCODE='PT409';
 END IF;
END $function$;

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

CREATE OR REPLACE FUNCTION private.ricezione_unita_snapshot_guardia()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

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
 perform private.commercial_rpc_entita_visibili(p_company,array[p_company],'edit');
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
  if arrivo is null or not isfinite(arrivo) or arrivo>(now() at time zone 'Europe/Rome')::date or residuo<n then raise exception 'Data o residuo non validi' using errcode='22023'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1162442(p_id uuid, p_ddt uuid, p_righe jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d public.ddt_ricezione%rowtype; r public.ddt_righe%rowtype; op public.ddt_operazioni_consegna%rowtype;
 c public.ddt_consegne%rowtype; precedente public.ddt_consegne%rowtype;
 pi public.purchase_order_items%rowtype; po public.purchase_orders%rowtype; oi public.order_items%rowtype; ws public.warehouse_stock%rowtype;
 x jsonb; q numeric; gia numeric; gia_precedente numeric; v_tipo text; v_dest text; v_order uuid; v_wh uuid; v_oi uuid; v_stock uuid; v_mov uuid; v_unita text; v_matr text; /* CONSEGNA_MATRICOLE_V1 */ v_id uuid; segno integer; n integer:=0;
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
    -- RICEZIONE_AUTONOMA_QUOTE_V1
  IF NOT (coalesce(x->>'tipo','') = 'servizio' AND r.purchase_order_item_id IS NULL) /* RICEZIONE_AUTONOMA_SERVIZIO_V1 */ AND EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po_guardia ON po_guardia.id=s.purchase_order_id AND po_guardia.company_id=s.company_id WHERE s.company_id=d.company_id AND (s.purchase_order_item_id=r.purchase_order_item_id OR (r.purchase_order_item_id IS NULL AND (d.supplier_id IS NULL OR po_guardia.supplier_id IS NULL OR po_guardia.supplier_id=d.supplier_id))) AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL AND s.quantity_received > coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=s.company_id AND q.ricezione_id=s.id),0) AND NOT EXISTS (SELECT 1 FROM public.ricezione_autonoma_ddt_esclusioni e WHERE e.company_id=s.company_id AND e.ricezione_id=s.id AND e.ddt_riga_id=r.id AND e.revoked_at IS NULL)) THEN RAISE EXCEPTION 'Esistono ricezioni precedenti da collegare o verificare prima di confermare la bolla.' USING ERRCODE='PT409'; END IF;
  select coalesce(sum(quantita),0) into gia from ddt_consegne z where z.riga_id=r.id and not (z.tipo='reso' and exists(select 1 from ddt_consegne o where o.id=z.consegna_origine_id and o.riga_id=z.riga_id));
  select gia+coalesce(sum(quantita),0) into gia from public.ricezione_autonoma_ddt_quote where company_id=d.company_id and ddt_riga_id=r.id;
  -- Confronto della proposta osservata, sotto il lock già preso sulla bolla e sulla riga.
  if not (x ? 'residuo_atteso') then
   raise exception 'Aggiorna l’app e verifica le quantità prima di confermare' using errcode='22023';
  end if;
  if x ? 'residuo_atteso' then
   -- Le righe di questa stessa operazione non rendono obsoleto il suo
   -- riepilogo: una quota può andare in magazzino e una in cantiere.
   select coalesce(sum(quantita),0) into gia_precedente from ddt_consegne z where z.riga_id=r.id and z.operazione_id <> p_id and not (z.tipo='reso' and exists(select 1 from ddt_consegne o where o.id=z.consegna_origine_id and o.riga_id=z.riga_id));
   select gia_precedente+coalesce(sum(quantita),0) into gia_precedente from public.ricezione_autonoma_ddt_quote where company_id=d.company_id and ddt_riga_id=r.id;
   if jsonb_typeof(x->'residuo_atteso') is distinct from 'number'
      or (x->>'residuo_atteso')::numeric < 0
      or abs((x->>'residuo_atteso')::numeric - greatest(0, r.quantita - gia_precedente)) > 0.000001 then
    raise exception 'La consegna è cambiata: aggiorna le quantità e verifica prima di confermare' using errcode='PT409';
   end if;
  end if;
  if gia+q>r.quantita and not (coalesce(x->>'tipo','')='reso' and exists(select 1 from ddt_consegne o where o.id=nullif(x->>'consegna_origine_id','')::uuid and o.riga_id=r.id)) then raise exception 'La quantità supera quella ancora da confermare sulla bolla'; end if;
  v_tipo:=coalesce(x->>'tipo','ingresso');v_dest:=coalesce(x->>'destinazione',d.destinazione);v_mov:=null;v_oi:=null;v_stock:=null;
  if v_tipo not in ('ingresso','reso','servizio') or v_dest not in ('cantiere','magazzino') then raise exception 'Tipo o destinazione non validi'; end if;
  v_order:=coalesce(nullif(x->>'order_id','')::uuid,d.order_id);v_wh:=case when v_dest='magazzino' then coalesce(nullif(x->>'warehouse_id','')::uuid,d.warehouse_id) else null end;
  if v_dest='cantiere' and not exists(select 1 from orders where id=v_order and company_id=d.company_id and deleted_at is null) then raise exception 'Scegli una commessa attiva di questa azienda'; end if;
  if v_dest='magazzino' and v_tipo='ingresso' and v_order is not null and not exists(select 1 from orders where id=v_order and company_id=d.company_id and deleted_at is null) then v_order:=null; end if;
  if v_dest='magazzino' and (not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_warehouse',d.company_id) or public.e_super_admin_dentro(d.company_id),false) or not exists(select 1 from warehouses where id=v_wh and company_id=d.company_id)) then raise exception 'Magazzino non disponibile o permesso mancante' using errcode='42501'; end if;
  pi:=null;po:=null;precedente:=null;segno:=case when v_tipo='reso' then -1 else 1 end;
  if v_tipo='reso' then
   select * into precedente from ddt_consegne where id=nullif(x->>'consegna_origine_id','')::uuid and company_id=d.company_id and tipo='ingresso' for update;
   if not found or precedente.destinazione<>v_dest or (v_dest='cantiere' and precedente.order_id is distinct from v_order) or precedente.warehouse_id is distinct from v_wh or precedente.unita_misura<>v_unita
    or not exists(select 1 from ddt_ricezione a where a.id=precedente.ddt_id and a.supplier_id is not distinct from d.supplier_id) then raise exception 'Scegli la consegna originale dello stesso fornitore e destinazione'; end if;
   if q+(select coalesce(sum(quantita),0) from ddt_consegne where consegna_origine_id=precedente.id)>precedente.quantita then raise exception 'Il reso supera la quantità della consegna originale'; end if;
   v_oi:=precedente.order_item_id;v_stock:=precedente.stock_item_id;if v_dest='magazzino' then v_order:=precedente.order_id; end if;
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
    -- 07/12/2026: il materiale uguale arrivato con un'altra bolla è quello (20290820210000).
    perform pg_advisory_xact_lock(hashtextextended('ddt_crea_materiale|'||v_order::text,0));
    oi:=null;
    select i.* into oi from order_items i where i.order_id=v_order and i.ddt_riga_origine_id=r.id for update;
    if oi.id is null then
     select i.* into oi from order_items i
      where i.order_id=v_order and i.ddt_riga_origine_id is not null
        and public.ddt_unita(i.unita_misura)=v_unita
        and ((nullif(btrim(r.codice_articolo),'') is not null
              and upper(btrim(coalesce(i.product_code,'')))=upper(btrim(r.codice_articolo)))
          or (lower(btrim(i.name))=lower(btrim(r.descrizione))
              and (nullif(btrim(r.codice_articolo),'') is null
                   or upper(btrim(coalesce(i.product_code,'')))=upper(btrim(r.codice_articolo)))))
      order by i.created_at, i.id limit 1 for update;
    end if;
    if oi.id is null then
    insert into order_items(order_id,name,description,quantity,quantity_received,purchase_price,prezzo_da_definire,stock_item_id,supplier_id,product_code,unita_misura,status,origine_materiale,natura_riga,ddt_riga_origine_id,origini)
    values(v_order,r.descrizione,r.descrizione,0,0,r.prezzo_unitario,r.prezzo_unitario is null,null,d.supplier_id,r.codice_articolo,r.unita_misura,'in_cantiere','manuale','materiale',r.id,jsonb_build_array(jsonb_build_object('tipo','ddt','ddt_id',d.id)))
    on conflict(order_id,ddt_riga_origine_id) where ddt_riga_origine_id is not null do update set updated_at=now() returning * into oi;
    end if;
    v_oi:=oi.id;
   end if;
   if coalesce(oi.quantity_received,0)+segno*q<0 then raise exception 'Il reso supera i materiali ricevuti in cantiere'; end if;
   update order_items set quantity=case when ddt_riga_origine_id is not null then greatest(coalesce(quantity,0),coalesce(quantity_received,0)+segno*q) else quantity end,
    quantity_received=coalesce(quantity_received,0)+segno*q,last_goods_receipt_date=now(),
    warehouse_reserved_quantity=case when stock_item_id is null then warehouse_reserved_quantity
      when public.fulfillment_status_holds_reserve(fulfillment_status) then coalesce(warehouse_reserved_quantity,quantity,0)
      else 0 end,
    fulfillment_status=case
      when stock_item_id is not null and public.fulfillment_status_holds_reserve(fulfillment_status)
        and coalesce(warehouse_reserved_quantity,quantity,0)>0 then fulfillment_status
      when coalesce(quantity_received,0)+segno*q>=coalesce(quantity,0) then 'received' else 'not_started' end,
    updated_at=now() where id=v_oi;
   -- stock_item_id dell'articolo preesistente non viene usato per carichi/scarichi: consegna diretta.
  elsif v_tipo<>'servizio' and v_dest='magazzino' then
   v_stock:=coalesce(v_stock,nullif(x->>'stock_item_id','')::uuid,pi.stock_item_id);
   if v_stock is not null then
    select * into ws from warehouse_stock where id=v_stock and company_id=d.company_id and warehouse_id=v_wh for update;
    if not found then raise exception 'Articolo di magazzino non valido'; end if;
    if public.ddt_unita(ws.unita_misura)<>v_unita then
     if ws.unita_misura is not null or not coalesce((x->>'conferma_unita')::boolean,false) then raise exception 'Conferma l’unità dell’articolo di magazzino prima di sommare le quantità'; end if;
     update warehouse_stock set unita_misura=r.unita_misura where id=v_stock;
    end if;
   else
    if not coalesce((x->>'crea_articolo')::boolean,false) or v_tipo='reso' then raise exception 'Scegli l’articolo di magazzino o conferma la creazione'; end if;
    -- 07/12/2026: se l'articolo c'è già, si usa quello (20290820200000).
    perform pg_advisory_xact_lock(hashtextextended('ddt_crea_articolo|'||d.company_id::text,0));
    ws:=null;
    if nullif(btrim(r.codice_articolo),'') is not null then
     select s.* into ws from warehouse_stock s
      where s.company_id=d.company_id and s.warehouse_id=v_wh
        and (upper(btrim(coalesce(s.internal_code,'')))=upper(btrim(r.codice_articolo))
             or upper(btrim(coalesce(s.barcode,'')))=upper(btrim(r.codice_articolo)))
        and public.ddt_unita(s.unita_misura)=v_unita and coalesce(s.tracking_mode,'')<>'serialized'
      order by s.created_at, s.id limit 1 for update;
    end if;
    if ws.id is null then
     select s.* into ws from warehouse_stock s
      where s.company_id=d.company_id and s.warehouse_id=v_wh
        and lower(btrim(s.name))=lower(btrim(r.descrizione))
        and public.ddt_unita(s.unita_misura)=v_unita and coalesce(s.tracking_mode,'')<>'serialized'
        and (nullif(btrim(r.codice_articolo),'') is null
             or upper(btrim(coalesce(s.internal_code,'')))=upper(btrim(r.codice_articolo))
             or upper(btrim(coalesce(s.barcode,'')))=upper(btrim(r.codice_articolo)))
      order by s.created_at, s.id limit 1 for update;
    end if;
    if ws.id is null then
     if exists(select 1 from warehouse_stock s where s.company_id=d.company_id
               and (s.internal_code=r.codice_articolo or s.barcode=r.codice_articolo)) then
      raise exception 'Il codice % è già di un altro articolo di magazzino (altra unità, altro magazzino o a numeri di serie): scegli l’articolo invece di crearne uno nuovo', r.codice_articolo using errcode='P0001';
     end if;
    insert into warehouse_stock(company_id,warehouse_id,name,quantity,unit_cost,prezzo_da_definire,supplier_id,internal_code,unita_misura)
    values(d.company_id,v_wh,r.descrizione,0,coalesce(r.prezzo_unitario,0),r.prezzo_unitario is null,d.supplier_id,r.codice_articolo,r.unita_misura) returning * into ws;
    end if;
    v_stock:=ws.id;
   end if;
   if ws.quantity+segno*q<0 then raise exception 'Giacenza insufficiente per il reso'; end if;
   if segno=-1 and ws.quantity-coalesce(ws.quantity_reserved,0)<q then
    raise exception 'Giacenza prenotata: di questo articolo puoi rendere al massimo %', trim_scale(greatest(0,ws.quantity-coalesce(ws.quantity_reserved,0))) using errcode='P0001';
   end if;
   if ws.tracking_mode='serialized' then
    if q<>trunc(q) then raise exception 'Per questo articolo servono unità intere.' using errcode='22023'; end if;
    if jsonb_typeof(x->'serial_numbers') is distinct from 'array' then raise exception 'Scrivi una matricola diversa per ogni pezzo.' using errcode='22023'; end if;
    if jsonb_array_length(x->'serial_numbers')<>q or (select count(distinct btrim(s.value)) from jsonb_array_elements_text(x->'serial_numbers') s(value) where btrim(s.value)<>'')<>q then raise exception 'Scrivi una matricola diversa per ogni pezzo.' using errcode='22023'; end if;
   elsif jsonb_typeof(x->'serial_numbers')='array' and x->'serial_numbers'<>'[]'::jsonb then
    raise exception 'Articolo senza matricole: rimuovi i seriali.' using errcode='22023';
   end if;
   insert into warehouse_movements(company_id,warehouse_id,stock_item_id,quantity,movement_type,performed_by,order_id,order_item_id,unit_cost,notes)
   values(d.company_id,v_wh,v_stock,q,case when segno=1 then 'carico' else 'scarico' end,auth.uid(),case when segno=1 and pi.id is not null then (select o.id from public.orders o where o.id=po.order_id and o.company_id=d.company_id and o.deleted_at is null) end,null,coalesce(r.prezzo_unitario,case when segno=1 and pi.id is not null and not coalesce(pi.price_pending,false) and pi.quantity>0 and pi.line_total>0 then round(pi.line_total/pi.quantity,4) end),'DDT '||d.numero_ddt) returning id into v_mov;
   update warehouse_stock set quantity=quantity+segno*q,last_delivery_date=d.data_ricezione,updated_at=now() where id=v_stock;
   if ws.tracking_mode='serialized' then
    for v_matr in select btrim(s.value) from jsonb_array_elements_text(x->'serial_numbers') s(value) loop
     if segno=1 then
      if exists(select 1 from stock_units u where u.company_id=d.company_id and u.serial_number=v_matr) then
       raise exception 'Matricola % già registrata.', v_matr using errcode='P0001';
      end if;
      insert into stock_units(company_id,stock_item_id,serial_number,status,warehouse_id,supplier_id,purchase_price,purchase_ddt_ricezione_id,purchase_date,created_by)
      values(d.company_id,v_stock,v_matr,'available',v_wh,d.supplier_id,r.prezzo_unitario,d.id,coalesce(d.data_ricezione,(now() at time zone 'Europe/Rome')::date),auth.uid());
     else
      update stock_units set status='returned' where company_id=d.company_id and stock_item_id=v_stock and serial_number=v_matr
       and status='available' and warehouse_id=v_wh and purchase_ddt_ricezione_id=precedente.ddt_id;
      if not found then raise exception 'La matricola % non è disponibile fra quelle di questa bolla.', v_matr using errcode='P0001'; end if;
     end if;
    end loop;
   end if;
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

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1162442(p_id uuid, p_ddt uuid, p_righe jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare d public.ddt_ricezione%rowtype; r public.ddt_righe%rowtype; op public.ddt_operazioni_consegna%rowtype;
 c public.ddt_consegne%rowtype; precedente public.ddt_consegne%rowtype;
 pi public.purchase_order_items%rowtype; po public.purchase_orders%rowtype; oi public.order_items%rowtype; ws public.warehouse_stock%rowtype;
 x jsonb; q numeric; gia numeric; gia_precedente numeric; v_tipo text; v_dest text; v_order uuid; v_wh uuid; v_oi uuid; v_stock uuid; v_mov uuid; v_unita text; v_matr text; /* CONSEGNA_MATRICOLE_V1 */ v_id uuid; segno integer; n integer:=0;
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
    -- RICEZIONE_AUTONOMA_QUOTE_V1
  IF EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po_guardia ON po_guardia.id=s.purchase_order_id AND po_guardia.company_id=s.company_id WHERE s.company_id=d.company_id AND (s.purchase_order_item_id=r.purchase_order_item_id OR (r.purchase_order_item_id IS NULL AND (d.supplier_id IS NULL OR po_guardia.supplier_id IS NULL OR po_guardia.supplier_id=d.supplier_id))) AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL AND s.quantity_received > coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=s.company_id AND q.ricezione_id=s.id),0) AND NOT EXISTS (SELECT 1 FROM public.ricezione_autonoma_ddt_esclusioni e WHERE e.company_id=s.company_id AND e.ricezione_id=s.id AND e.ddt_riga_id=r.id AND e.revoked_at IS NULL)) THEN RAISE EXCEPTION 'Esistono ricezioni precedenti da collegare o verificare prima di confermare la bolla.' USING ERRCODE='PT409'; END IF;
  select coalesce(sum(quantita),0) into gia from ddt_consegne z where z.riga_id=r.id and not (z.tipo='reso' and exists(select 1 from ddt_consegne o where o.id=z.consegna_origine_id and o.riga_id=z.riga_id));
  select gia+coalesce(sum(quantita),0) into gia from public.ricezione_autonoma_ddt_quote where company_id=d.company_id and ddt_riga_id=r.id;
  -- Confronto della proposta osservata, sotto il lock già preso sulla bolla e sulla riga.
  if not (x ? 'residuo_atteso') then
   raise exception 'Aggiorna l’app e verifica le quantità prima di confermare' using errcode='22023';
  end if;
  if x ? 'residuo_atteso' then
   -- Le righe di questa stessa operazione non rendono obsoleto il suo
   -- riepilogo: una quota può andare in magazzino e una in cantiere.
   select coalesce(sum(quantita),0) into gia_precedente from ddt_consegne z where z.riga_id=r.id and z.operazione_id <> p_id and not (z.tipo='reso' and exists(select 1 from ddt_consegne o where o.id=z.consegna_origine_id and o.riga_id=z.riga_id));
   select gia_precedente+coalesce(sum(quantita),0) into gia_precedente from public.ricezione_autonoma_ddt_quote where company_id=d.company_id and ddt_riga_id=r.id;
   if jsonb_typeof(x->'residuo_atteso') is distinct from 'number'
      or (x->>'residuo_atteso')::numeric < 0
      or abs((x->>'residuo_atteso')::numeric - greatest(0, r.quantita - gia_precedente)) > 0.000001 then
    raise exception 'La consegna è cambiata: aggiorna le quantità e verifica prima di confermare' using errcode='PT409';
   end if;
  end if;
  if gia+q>r.quantita and not (coalesce(x->>'tipo','')='reso' and exists(select 1 from ddt_consegne o where o.id=nullif(x->>'consegna_origine_id','')::uuid and o.riga_id=r.id)) then raise exception 'La quantità supera quella ancora da confermare sulla bolla'; end if;
  v_tipo:=coalesce(x->>'tipo','ingresso');v_dest:=coalesce(x->>'destinazione',d.destinazione);v_mov:=null;v_oi:=null;v_stock:=null;
  if v_tipo not in ('ingresso','reso','servizio') or v_dest not in ('cantiere','magazzino') then raise exception 'Tipo o destinazione non validi'; end if;
  v_order:=coalesce(nullif(x->>'order_id','')::uuid,d.order_id);v_wh:=case when v_dest='magazzino' then coalesce(nullif(x->>'warehouse_id','')::uuid,d.warehouse_id) else null end;
  if v_dest='cantiere' and not exists(select 1 from orders where id=v_order and company_id=d.company_id and deleted_at is null) then raise exception 'Scegli una commessa attiva di questa azienda'; end if;
  if v_dest='magazzino' and v_tipo='ingresso' and v_order is not null and not exists(select 1 from orders where id=v_order and company_id=d.company_id and deleted_at is null) then v_order:=null; end if;
  if v_dest='magazzino' and (not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_warehouse',d.company_id) or public.e_super_admin_dentro(d.company_id),false) or not exists(select 1 from warehouses where id=v_wh and company_id=d.company_id)) then raise exception 'Magazzino non disponibile o permesso mancante' using errcode='42501'; end if;
  pi:=null;po:=null;precedente:=null;segno:=case when v_tipo='reso' then -1 else 1 end;
  if v_tipo='reso' then
   select * into precedente from ddt_consegne where id=nullif(x->>'consegna_origine_id','')::uuid and company_id=d.company_id and tipo='ingresso' for update;
   if not found or precedente.destinazione<>v_dest or (v_dest='cantiere' and precedente.order_id is distinct from v_order) or precedente.warehouse_id is distinct from v_wh or precedente.unita_misura<>v_unita
    or not exists(select 1 from ddt_ricezione a where a.id=precedente.ddt_id and a.supplier_id is not distinct from d.supplier_id) then raise exception 'Scegli la consegna originale dello stesso fornitore e destinazione'; end if;
   if q+(select coalesce(sum(quantita),0) from ddt_consegne where consegna_origine_id=precedente.id)>precedente.quantita then raise exception 'Il reso supera la quantità della consegna originale'; end if;
   v_oi:=precedente.order_item_id;v_stock:=precedente.stock_item_id;if v_dest='magazzino' then v_order:=precedente.order_id; end if;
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
    -- 07/12/2026: il materiale uguale arrivato con un'altra bolla è quello (20290820210000).
    perform pg_advisory_xact_lock(hashtextextended('ddt_crea_materiale|'||v_order::text,0));
    oi:=null;
    select i.* into oi from order_items i where i.order_id=v_order and i.ddt_riga_origine_id=r.id for update;
    if oi.id is null then
     select i.* into oi from order_items i
      where i.order_id=v_order and i.ddt_riga_origine_id is not null
        and public.ddt_unita(i.unita_misura)=v_unita
        and ((nullif(btrim(r.codice_articolo),'') is not null
              and upper(btrim(coalesce(i.product_code,'')))=upper(btrim(r.codice_articolo)))
          or (lower(btrim(i.name))=lower(btrim(r.descrizione))
              and (nullif(btrim(r.codice_articolo),'') is null
                   or upper(btrim(coalesce(i.product_code,'')))=upper(btrim(r.codice_articolo)))))
      order by i.created_at, i.id limit 1 for update;
    end if;
    if oi.id is null then
    insert into order_items(order_id,name,description,quantity,quantity_received,purchase_price,prezzo_da_definire,stock_item_id,supplier_id,product_code,unita_misura,status,origine_materiale,natura_riga,ddt_riga_origine_id,origini)
    values(v_order,r.descrizione,r.descrizione,0,0,r.prezzo_unitario,r.prezzo_unitario is null,null,d.supplier_id,r.codice_articolo,r.unita_misura,'in_cantiere','manuale','materiale',r.id,jsonb_build_array(jsonb_build_object('tipo','ddt','ddt_id',d.id)))
    on conflict(order_id,ddt_riga_origine_id) where ddt_riga_origine_id is not null do update set updated_at=now() returning * into oi;
    end if;
    v_oi:=oi.id;
   end if;
   if coalesce(oi.quantity_received,0)+segno*q<0 then raise exception 'Il reso supera i materiali ricevuti in cantiere'; end if;
   update order_items set quantity=case when ddt_riga_origine_id is not null then greatest(coalesce(quantity,0),coalesce(quantity_received,0)+segno*q) else quantity end,
    quantity_received=coalesce(quantity_received,0)+segno*q,last_goods_receipt_date=now(),
    warehouse_reserved_quantity=case when stock_item_id is null then warehouse_reserved_quantity
      when public.fulfillment_status_holds_reserve(fulfillment_status) then coalesce(warehouse_reserved_quantity,quantity,0)
      else 0 end,
    fulfillment_status=case
      when stock_item_id is not null and public.fulfillment_status_holds_reserve(fulfillment_status)
        and coalesce(warehouse_reserved_quantity,quantity,0)>0 then fulfillment_status
      when coalesce(quantity_received,0)+segno*q>=coalesce(quantity,0) then 'received' else 'not_started' end,
    updated_at=now() where id=v_oi;
   -- stock_item_id dell'articolo preesistente non viene usato per carichi/scarichi: consegna diretta.
  elsif v_tipo<>'servizio' and v_dest='magazzino' then
   v_stock:=coalesce(v_stock,nullif(x->>'stock_item_id','')::uuid,pi.stock_item_id);
   if v_stock is not null then
    select * into ws from warehouse_stock where id=v_stock and company_id=d.company_id and warehouse_id=v_wh for update;
    if not found then raise exception 'Articolo di magazzino non valido'; end if;
    if public.ddt_unita(ws.unita_misura)<>v_unita then
     if ws.unita_misura is not null or not coalesce((x->>'conferma_unita')::boolean,false) then raise exception 'Conferma l’unità dell’articolo di magazzino prima di sommare le quantità'; end if;
     update warehouse_stock set unita_misura=r.unita_misura where id=v_stock;
    end if;
   else
    if not coalesce((x->>'crea_articolo')::boolean,false) or v_tipo='reso' then raise exception 'Scegli l’articolo di magazzino o conferma la creazione'; end if;
    -- 07/12/2026: se l'articolo c'è già, si usa quello (20290820200000).
    perform pg_advisory_xact_lock(hashtextextended('ddt_crea_articolo|'||d.company_id::text,0));
    ws:=null;
    if nullif(btrim(r.codice_articolo),'') is not null then
     select s.* into ws from warehouse_stock s
      where s.company_id=d.company_id and s.warehouse_id=v_wh
        and (upper(btrim(coalesce(s.internal_code,'')))=upper(btrim(r.codice_articolo))
             or upper(btrim(coalesce(s.barcode,'')))=upper(btrim(r.codice_articolo)))
        and public.ddt_unita(s.unita_misura)=v_unita and coalesce(s.tracking_mode,'')<>'serialized'
      order by s.created_at, s.id limit 1 for update;
    end if;
    if ws.id is null then
     select s.* into ws from warehouse_stock s
      where s.company_id=d.company_id and s.warehouse_id=v_wh
        and lower(btrim(s.name))=lower(btrim(r.descrizione))
        and public.ddt_unita(s.unita_misura)=v_unita and coalesce(s.tracking_mode,'')<>'serialized'
        and (nullif(btrim(r.codice_articolo),'') is null
             or upper(btrim(coalesce(s.internal_code,'')))=upper(btrim(r.codice_articolo))
             or upper(btrim(coalesce(s.barcode,'')))=upper(btrim(r.codice_articolo)))
      order by s.created_at, s.id limit 1 for update;
    end if;
    if ws.id is null then
     if exists(select 1 from warehouse_stock s where s.company_id=d.company_id
               and (s.internal_code=r.codice_articolo or s.barcode=r.codice_articolo)) then
      raise exception 'Il codice % è già di un altro articolo di magazzino (altra unità, altro magazzino o a numeri di serie): scegli l’articolo invece di crearne uno nuovo', r.codice_articolo using errcode='P0001';
     end if;
    insert into warehouse_stock(company_id,warehouse_id,name,quantity,unit_cost,prezzo_da_definire,supplier_id,internal_code,unita_misura)
    values(d.company_id,v_wh,r.descrizione,0,coalesce(r.prezzo_unitario,0),r.prezzo_unitario is null,d.supplier_id,r.codice_articolo,r.unita_misura) returning * into ws;
    end if;
    v_stock:=ws.id;
   end if;
   if ws.quantity+segno*q<0 then raise exception 'Giacenza insufficiente per il reso'; end if;
   if segno=-1 and ws.quantity-coalesce(ws.quantity_reserved,0)<q then
    raise exception 'Giacenza prenotata: di questo articolo puoi rendere al massimo %', trim_scale(greatest(0,ws.quantity-coalesce(ws.quantity_reserved,0))) using errcode='P0001';
   end if;
   if ws.tracking_mode='serialized' then
    if q<>trunc(q) then raise exception 'Per questo articolo servono unità intere.' using errcode='22023'; end if;
    if jsonb_typeof(x->'serial_numbers') is distinct from 'array' then raise exception 'Scrivi una matricola diversa per ogni pezzo.' using errcode='22023'; end if;
    if jsonb_array_length(x->'serial_numbers')<>q or (select count(distinct btrim(s.value)) from jsonb_array_elements_text(x->'serial_numbers') s(value) where btrim(s.value)<>'')<>q then raise exception 'Scrivi una matricola diversa per ogni pezzo.' using errcode='22023'; end if;
   elsif jsonb_typeof(x->'serial_numbers')='array' and x->'serial_numbers'<>'[]'::jsonb then
    raise exception 'Articolo senza matricole: rimuovi i seriali.' using errcode='22023';
   end if;
   insert into warehouse_movements(company_id,warehouse_id,stock_item_id,quantity,movement_type,performed_by,order_id,order_item_id,unit_cost,notes)
   values(d.company_id,v_wh,v_stock,q,case when segno=1 then 'carico' else 'scarico' end,auth.uid(),case when segno=1 and pi.id is not null then (select o.id from public.orders o where o.id=po.order_id and o.company_id=d.company_id and o.deleted_at is null) end,null,coalesce(r.prezzo_unitario,case when segno=1 and pi.id is not null and not coalesce(pi.price_pending,false) and pi.quantity>0 and pi.line_total>0 then round(pi.line_total/pi.quantity,4) end),'DDT '||d.numero_ddt) returning id into v_mov;
   update warehouse_stock set quantity=quantity+segno*q,last_delivery_date=d.data_ricezione,updated_at=now() where id=v_stock;
   if ws.tracking_mode='serialized' then
    for v_matr in select btrim(s.value) from jsonb_array_elements_text(x->'serial_numbers') s(value) loop
     if segno=1 then
      if exists(select 1 from stock_units u where u.company_id=d.company_id and u.serial_number=v_matr) then
       raise exception 'Matricola % già registrata.', v_matr using errcode='P0001';
      end if;
      insert into stock_units(company_id,stock_item_id,serial_number,status,warehouse_id,supplier_id,purchase_price,purchase_ddt_ricezione_id,purchase_date,created_by)
      values(d.company_id,v_stock,v_matr,'available',v_wh,d.supplier_id,r.prezzo_unitario,d.id,coalesce(d.data_ricezione,(now() at time zone 'Europe/Rome')::date),auth.uid());
     else
      update stock_units set status='returned' where company_id=d.company_id and stock_item_id=v_stock and serial_number=v_matr
       and status='available' and warehouse_id=v_wh and purchase_ddt_ricezione_id=precedente.ddt_id;
      if not found then raise exception 'La matricola % non è disponibile fra quelle di questa bolla.', v_matr using errcode='P0001'; end if;
     end if;
    end loop;
   end if;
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

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_86453(p_oda_id uuid, p_warehouse_id uuid, p_scans jsonb, p_ddt_number text DEFAULT NULL::text, p_ddt_ricezione_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(shipped_items integer, created_units integer, oda_now_complete boolean, errors jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c uuid; po public.purchase_orders; item public.purchase_order_items; s public.warehouse_stock;
 scan jsonb; qty numeric; v_ricezione uuid; v_movimento uuid; sns jsonb; sn text; linked uuid; shipped integer:=0; units integer:=0; complete boolean;
begin
  -- RICEZIONE_DDT_LEGACY_LOCK_V1
  PERFORM public.ricezione_ddt_legacy_guard(p_ddt_ricezione_id,p_oda_id);
 SELECT * INTO po FROM public.purchase_orders WHERE id=p_oda_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ODA non accessibile.' USING ERRCODE='42501'; END IF;
 c:=po.company_id;
 PERFORM public.warehouse_access_v2(c,'can_edit_warehouse');
 PERFORM public.warehouse_location_access_v3(c,p_warehouse_id); PERFORM public.warehouse_receipt_assert_v4(p_oda_id);
 IF po.status NOT IN ('inviato','confermato','parziale') THEN
   RAISE EXCEPTION 'Ricezione non consentita per ODA in stato %.',po.status USING ERRCODE='PT409'; END IF;
 IF jsonb_typeof(p_scans) IS DISTINCT FROM 'array' OR jsonb_array_length(p_scans)=0 OR jsonb_array_length(p_scans)>500 THEN
   RAISE EXCEPTION 'Aggiungi almeno una riga valida (massimo 500).' USING ERRCODE='22023'; END IF;
 IF p_ddt_ricezione_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.ddt_ricezione WHERE id=p_ddt_ricezione_id AND company_id=c AND (purchase_order_id IS NULL OR purchase_order_id=p_oda_id) AND (warehouse_id IS NULL OR warehouse_id=p_warehouse_id)) THEN
   RAISE EXCEPTION 'DDT di un’altra azienda, ODA o deposito.' USING ERRCODE='42501'; END IF;
 -- Ordine stabile dei lock, comune agli altri movimenti.
 PERFORM id FROM public.warehouse_stock WHERE id IN(SELECT (v->>'stock_item_id')::uuid FROM jsonb_array_elements(p_scans) v) ORDER BY id FOR UPDATE;
 FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP
   v_ricezione:=NULL; v_movimento:=NULL;
   SELECT * INTO s FROM public.warehouse_stock WHERE id=(scan->>'stock_item_id')::uuid AND company_id=c AND warehouse_id=p_warehouse_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Articolo non presente nel deposito selezionato.' USING ERRCODE='42501'; END IF;
   qty:=(scan->>'quantity')::numeric;
   IF qty IS NULL OR qty::text IN ('NaN','Infinity','-Infinity') OR qty<=0 THEN RAISE EXCEPTION 'Quantità non valida.' USING ERRCODE='22023'; END IF;
   IF (s.tracking_mode='serialized' OR public.unita_confrontabile(s.unita_misura)='pz') AND qty<>trunc(qty) THEN
     RAISE EXCEPTION 'Per questo articolo servono unità intere.' USING ERRCODE='22023'; END IF;
   linked:=nullif(scan->>'oda_item_id','')::uuid;
   item:=NULL;
   IF linked IS NOT NULL THEN
     SELECT * INTO item FROM public.purchase_order_items WHERE id=linked AND purchase_order_id=p_oda_id AND company_id=c FOR UPDATE;
     IF NOT FOUND OR item.stock_item_id IS DISTINCT FROM s.id THEN
       RAISE EXCEPTION 'Abbinamento tra riga ODA e articolo non valido.' USING ERRCODE='22023'; END IF;
     IF public.riga_e_su_misura(item.order_item_id) THEN RAISE EXCEPTION 'Il su misura si riceve per posizione in cantiere.' USING ERRCODE='22023'; END IF;
     IF nullif(current_setting('app.oda_received_request',true),'') IS NOT NULL AND
       (item.quantity IS NULL OR item.quantity < 0 OR nullif(scan->>'expected_received','') IS NULL OR (scan->>'expected_received')::numeric IS DISTINCT FROM coalesce(item.quantity_received,0)) THEN
       RAISE EXCEPTION 'La riga è cambiata: aggiorna la proposta prima di confermare.' USING ERRCODE='PT409'; END IF;
     IF qty>item.quantity-coalesce(item.quantity_received,0) THEN RAISE EXCEPTION 'La quantità supera il residuo della riga ODA.' USING ERRCODE='PT409'; END IF;
     IF public.unita_confrontabile(item.unit_of_measure) IS DISTINCT FROM public.unita_confrontabile(s.unita_misura) THEN
       RAISE EXCEPTION 'Unità della riga ODA e dell’articolo diverse.' USING ERRCODE='22023'; END IF;
     INSERT INTO public.warehouse_oda_scan_receipts_v3(company_id,purchase_order_id,purchase_order_item_id,order_item_id,quantity_received,receipt_date,warehouse_id,confirmed_by,request_id,notes,ddt_ricezione_id)
     VALUES(c,p_oda_id,item.id,item.order_item_id,qty,coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date),p_warehouse_id,auth.uid(),nullif(current_setting('app.oda_received_request',true),'')::uuid,nullif(current_setting('app.oda_received_note',true),''),p_ddt_ricezione_id) RETURNING id INTO v_ricezione;
     UPDATE public.purchase_order_items SET quantity_received=coalesce(quantity_received,0)+qty,received_date=coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date) WHERE id=linked;
   ELSIF EXISTS(SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id=p_oda_id AND stock_item_id=s.id) THEN
     -- Una riga presente nell'ODA non può essere fatta passare come extra.
     RAISE EXCEPTION 'Seleziona la riga ODA di questo articolo.' USING ERRCODE='22023';
   END IF;
   sns:=coalesce(nullif(scan->'serial_numbers','null'::jsonb),'[]'::jsonb);
   IF jsonb_typeof(sns) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Matricole non valide.' USING ERRCODE='22023'; END IF;
   IF s.tracking_mode='serialized' THEN
     IF jsonb_array_length(sns)<>qty OR (SELECT count(DISTINCT btrim(value)) FROM jsonb_array_elements_text(sns))<>qty OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(sns) WHERE nullif(btrim(value),'') IS NULL) THEN
       RAISE EXCEPTION 'Serve una matricola unica per ogni unità ricevuta.' USING ERRCODE='22023'; END IF;
     FOR sn IN SELECT btrim(value) FROM jsonb_array_elements_text(sns) LOOP
       INSERT INTO public.stock_units(company_id,stock_item_id,serial_number,status,warehouse_id,supplier_id,purchase_ddt_ricezione_id,purchase_date,created_by,purchase_price)
       VALUES(c,s.id,sn,'available',p_warehouse_id,po.supplier_id,p_ddt_ricezione_id,current_date,auth.uid(),CASE WHEN linked IS NOT NULL THEN (item.line_total/nullif(item.quantity,0)) ELSE s.unit_cost END);
       units:=units+1;
     END LOOP;
   ELSIF jsonb_array_length(sns)>0 THEN RAISE EXCEPTION 'Questo articolo non usa matricole.' USING ERRCODE='22023'; END IF;
   INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost,order_id)
   VALUES(s.id,'carico',qty,'Carico da ODA '||po.oda_number||coalesce(' · DDT '||nullif(btrim(p_ddt_number),''),''),auth.uid(),c,p_warehouse_id,CASE WHEN linked IS NOT NULL THEN (item.line_total/nullif(item.quantity,0)) ELSE s.unit_cost END,CASE WHEN linked IS NOT NULL THEN (SELECT o.id FROM public.orders o WHERE o.id=po.order_id AND o.company_id=c AND o.deleted_at IS NULL) END) RETURNING id INTO v_movimento;
   IF v_ricezione IS NOT NULL THEN UPDATE public.warehouse_oda_scan_receipts_v3 SET movimento_id=v_movimento WHERE id=v_ricezione AND company_id=c; END IF;
   UPDATE public.warehouse_stock SET quantity=quantity+qty,supplier_id=coalesce(supplier_id,po.supplier_id),last_delivery_date=greatest(last_delivery_date,coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date)),updated_at=now() WHERE id=s.id;
   IF linked IS NOT NULL AND item.order_item_id IS NOT NULL AND nullif(current_setting('app.oda_received_request',true),'') IS NULL THEN
     UPDATE public.order_items SET warehouse_reserved_quantity=least(coalesce(quantity,0),public.warehouse_effective_reserve_v2(fulfillment_status,quantity,warehouse_reserved_quantity)+qty),quantity_received=coalesce(quantity_received,0)+qty,fulfillment_status='received',last_goods_receipt_date=now() WHERE id=item.order_item_id;
   END IF;
   INSERT INTO public.warehouse_scan_events(company_id,user_id,warehouse_id,scanned_code,scan_type,resolved_stock_item_id,resolution_status,supplier_id,purchase_order_id,quantity)
   VALUES(c,auth.uid(),p_warehouse_id,coalesce(scan->>'raw_code',''),'oda_receive',s.id,'matched',po.supplier_id,p_oda_id,qty);
   shipped:=shipped+1;
 END LOOP;
 SELECT NOT EXISTS(SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id=p_oda_id AND quantity_received<quantity) INTO complete;
 UPDATE public.purchase_orders SET status=CASE WHEN complete THEN 'ricevuto' ELSE 'parziale' END,actual_delivery_date=CASE WHEN complete THEN coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date) ELSE actual_delivery_date END,updated_at=now() WHERE id=p_oda_id;
 RETURN QUERY SELECT shipped,units,complete,'[]'::jsonb;
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_86453(p_oda_id uuid, p_warehouse_id uuid, p_scans jsonb, p_ddt_number text DEFAULT NULL::text, p_ddt_ricezione_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(shipped_items integer, created_units integer, oda_now_complete boolean, errors jsonb)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c uuid; po public.purchase_orders; item public.purchase_order_items; s public.warehouse_stock;
 scan jsonb; qty numeric; v_ricezione uuid; v_movimento uuid; sns jsonb; sn text; linked uuid; shipped integer:=0; units integer:=0; complete boolean;
begin
  -- RICEZIONE_DDT_LEGACY_LOCK_V1
  PERFORM private.ricezione_ddt_legacy_guard(p_ddt_ricezione_id,p_oda_id);
 SELECT * INTO po FROM public.purchase_orders WHERE id=p_oda_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ODA non accessibile.' USING ERRCODE='42501'; END IF;
 c:=po.company_id;
 PERFORM private.warehouse_access_v2(c,'can_edit_warehouse');
 PERFORM private.warehouse_location_access_v3(c,p_warehouse_id); PERFORM private.warehouse_receipt_assert_v4(p_oda_id);
 IF po.status NOT IN ('inviato','confermato','parziale') THEN
   RAISE EXCEPTION 'Ricezione non consentita per ODA in stato %.',po.status USING ERRCODE='PT409'; END IF;
 IF jsonb_typeof(p_scans) IS DISTINCT FROM 'array' OR jsonb_array_length(p_scans)=0 OR jsonb_array_length(p_scans)>500 THEN
   RAISE EXCEPTION 'Aggiungi almeno una riga valida (massimo 500).' USING ERRCODE='22023'; END IF;
 IF p_ddt_ricezione_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.ddt_ricezione WHERE id=p_ddt_ricezione_id AND company_id=c AND (purchase_order_id IS NULL OR purchase_order_id=p_oda_id) AND (warehouse_id IS NULL OR warehouse_id=p_warehouse_id)) THEN
   RAISE EXCEPTION 'DDT di un’altra azienda, ODA o deposito.' USING ERRCODE='42501'; END IF;
 -- Ordine stabile dei lock, comune agli altri movimenti.
 PERFORM id FROM public.warehouse_stock WHERE id IN(SELECT (v->>'stock_item_id')::uuid FROM jsonb_array_elements(p_scans) v) ORDER BY id FOR UPDATE;
 FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP
   v_ricezione:=NULL; v_movimento:=NULL;
   SELECT * INTO s FROM public.warehouse_stock WHERE id=(scan->>'stock_item_id')::uuid AND company_id=c AND warehouse_id=p_warehouse_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Articolo non presente nel deposito selezionato.' USING ERRCODE='42501'; END IF;
   qty:=(scan->>'quantity')::numeric;
   IF qty IS NULL OR qty::text IN ('NaN','Infinity','-Infinity') OR qty<=0 THEN RAISE EXCEPTION 'Quantità non valida.' USING ERRCODE='22023'; END IF;
   IF (s.tracking_mode='serialized' OR public.unita_confrontabile(s.unita_misura)='pz') AND qty<>trunc(qty) THEN
     RAISE EXCEPTION 'Per questo articolo servono unità intere.' USING ERRCODE='22023'; END IF;
   linked:=nullif(scan->>'oda_item_id','')::uuid;
   item:=NULL;
   IF linked IS NOT NULL THEN
     SELECT * INTO item FROM public.purchase_order_items WHERE id=linked AND purchase_order_id=p_oda_id AND company_id=c FOR UPDATE;
     IF NOT FOUND OR item.stock_item_id IS DISTINCT FROM s.id THEN
       RAISE EXCEPTION 'Abbinamento tra riga ODA e articolo non valido.' USING ERRCODE='22023'; END IF;
     IF private.riga_e_su_misura(item.order_item_id) THEN RAISE EXCEPTION 'Il su misura si riceve per posizione in cantiere.' USING ERRCODE='22023'; END IF;
     IF nullif(current_setting('app.oda_received_request',true),'') IS NOT NULL AND
       (item.quantity IS NULL OR item.quantity < 0 OR nullif(scan->>'expected_received','') IS NULL OR (scan->>'expected_received')::numeric IS DISTINCT FROM coalesce(item.quantity_received,0)) THEN
       RAISE EXCEPTION 'La riga è cambiata: aggiorna la proposta prima di confermare.' USING ERRCODE='PT409'; END IF;
     IF qty>item.quantity-coalesce(item.quantity_received,0) THEN RAISE EXCEPTION 'La quantità supera il residuo della riga ODA.' USING ERRCODE='PT409'; END IF;
     IF public.unita_confrontabile(item.unit_of_measure) IS DISTINCT FROM public.unita_confrontabile(s.unita_misura) THEN
       RAISE EXCEPTION 'Unità della riga ODA e dell’articolo diverse.' USING ERRCODE='22023'; END IF;
     INSERT INTO public.warehouse_oda_scan_receipts_v3(company_id,purchase_order_id,purchase_order_item_id,order_item_id,quantity_received,receipt_date,warehouse_id,confirmed_by,request_id,notes,ddt_ricezione_id)
     VALUES(c,p_oda_id,item.id,item.order_item_id,qty,coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date),p_warehouse_id,auth.uid(),nullif(current_setting('app.oda_received_request',true),'')::uuid,nullif(current_setting('app.oda_received_note',true),''),p_ddt_ricezione_id) RETURNING id INTO v_ricezione;
     UPDATE public.purchase_order_items SET quantity_received=coalesce(quantity_received,0)+qty,received_date=coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date) WHERE id=linked;
   ELSIF EXISTS(SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id=p_oda_id AND stock_item_id=s.id) THEN
     -- Una riga presente nell'ODA non può essere fatta passare come extra.
     RAISE EXCEPTION 'Seleziona la riga ODA di questo articolo.' USING ERRCODE='22023';
   END IF;
   sns:=coalesce(nullif(scan->'serial_numbers','null'::jsonb),'[]'::jsonb);
   IF jsonb_typeof(sns) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Matricole non valide.' USING ERRCODE='22023'; END IF;
   IF s.tracking_mode='serialized' THEN
     IF jsonb_array_length(sns)<>qty OR (SELECT count(DISTINCT btrim(value)) FROM jsonb_array_elements_text(sns))<>qty OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(sns) WHERE nullif(btrim(value),'') IS NULL) THEN
       RAISE EXCEPTION 'Serve una matricola unica per ogni unità ricevuta.' USING ERRCODE='22023'; END IF;
     FOR sn IN SELECT btrim(value) FROM jsonb_array_elements_text(sns) LOOP
       INSERT INTO public.stock_units(company_id,stock_item_id,serial_number,status,warehouse_id,supplier_id,purchase_ddt_ricezione_id,purchase_date,created_by,purchase_price)
       VALUES(c,s.id,sn,'available',p_warehouse_id,po.supplier_id,p_ddt_ricezione_id,current_date,auth.uid(),CASE WHEN linked IS NOT NULL THEN (item.line_total/nullif(item.quantity,0)) ELSE s.unit_cost END);
       units:=units+1;
     END LOOP;
   ELSIF jsonb_array_length(sns)>0 THEN RAISE EXCEPTION 'Questo articolo non usa matricole.' USING ERRCODE='22023'; END IF;
   INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost,order_id)
   VALUES(s.id,'carico',qty,'Carico da ODA '||po.oda_number||coalesce(' · DDT '||nullif(btrim(p_ddt_number),''),''),auth.uid(),c,p_warehouse_id,CASE WHEN linked IS NOT NULL THEN (item.line_total/nullif(item.quantity,0)) ELSE s.unit_cost END,CASE WHEN linked IS NOT NULL THEN (SELECT o.id FROM public.orders o WHERE o.id=po.order_id AND o.company_id=c AND o.deleted_at IS NULL) END) RETURNING id INTO v_movimento;
   IF v_ricezione IS NOT NULL THEN UPDATE public.warehouse_oda_scan_receipts_v3 SET movimento_id=v_movimento WHERE id=v_ricezione AND company_id=c; END IF;
   UPDATE public.warehouse_stock SET quantity=quantity+qty,supplier_id=coalesce(supplier_id,po.supplier_id),last_delivery_date=greatest(last_delivery_date,coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date)),updated_at=now() WHERE id=s.id;
   IF linked IS NOT NULL AND item.order_item_id IS NOT NULL AND nullif(current_setting('app.oda_received_request',true),'') IS NULL THEN
     UPDATE public.order_items SET warehouse_reserved_quantity=least(coalesce(quantity,0),private.warehouse_effective_reserve_v2(fulfillment_status,quantity,warehouse_reserved_quantity)+qty),quantity_received=coalesce(quantity_received,0)+qty,fulfillment_status='received',last_goods_receipt_date=now() WHERE id=item.order_item_id;
   END IF;
   INSERT INTO public.warehouse_scan_events(company_id,user_id,warehouse_id,scanned_code,scan_type,resolved_stock_item_id,resolution_status,supplier_id,purchase_order_id,quantity)
   VALUES(c,auth.uid(),p_warehouse_id,coalesce(scan->>'raw_code',''),'oda_receive',s.id,'matched',po.supplier_id,p_oda_id,qty);
   shipped:=shipped+1;
 END LOOP;
 SELECT NOT EXISTS(SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id=p_oda_id AND quantity_received<quantity) INTO complete;
 UPDATE public.purchase_orders SET status=CASE WHEN complete THEN 'ricevuto' ELSE 'parziale' END,actual_delivery_date=CASE WHEN complete THEN coalesce(nullif(current_setting('app.oda_received_date',true),'')::date,current_date) ELSE actual_delivery_date END,updated_at=now() WHERE id=p_oda_id;
 RETURN QUERY SELECT shipped,units,complete,'[]'::jsonb;
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1242349(p_oda_id uuid, p_warehouse_id uuid, p_scans jsonb, p_ddt_number text, p_ddt_ricezione_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c uuid; replay jsonb; result jsonb;
BEGIN
 SELECT company_id INTO c FROM public.purchase_orders WHERE id=p_oda_id;
 PERFORM public.warehouse_access_v2(c,'can_edit_warehouse');
 PERFORM public.warehouse_location_access_v3(c,p_warehouse_id);
 replay:=public.warehouse_claim_v2(c,p_request_id,'oda-receive',jsonb_build_object('oda',p_oda_id,'warehouse',p_warehouse_id,'scans',p_scans,'ddt_number',p_ddt_number,'ddt',p_ddt_ricezione_id));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT to_jsonb(r) INTO result FROM public.receive_from_oda_via_scans(p_oda_id,p_warehouse_id,p_scans,p_ddt_number,p_ddt_ricezione_id) r;
 UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=c AND request_id=p_request_id;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1467517(p_oda_id uuid, p_warehouse_id uuid, p_scans jsonb, p_received_date date, p_request_id uuid, p_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE company uuid; replay jsonb; result jsonb;
BEGIN
 IF p_received_date IS NULL OR p_received_date > (now() at time zone 'Europe/Rome')::date THEN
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
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1242211(p_warehouse_id uuid, p_supplier_id uuid, p_scans jsonb, p_request_id uuid, p_ddt_ricezione_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE company uuid; replay jsonb; result jsonb; scan jsonb; item public.warehouse_stock;
  qty numeric; price numeric; section uuid; offline uuid; serials jsonb; serial text;
  n integer:=0; units integer:=0; cost_data jsonb; cost_id uuid; cost_amount numeric:=0; cost_paid boolean; cost_date date; cost_vat numeric;
begin
  -- RICEZIONE_DDT_LEGACY_LOCK_V1
  PERFORM public.ricezione_ddt_legacy_guard(p_ddt_ricezione_id,NULL::uuid);
  SELECT company_id INTO company FROM public.warehouses WHERE id=p_warehouse_id AND is_active;
  PERFORM public.warehouse_access_v2(company,'can_edit_warehouse');
  PERFORM public.warehouse_location_access_v2(company,p_warehouse_id);
  IF p_supplier_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id=p_supplier_id AND company_id=company) THEN
    RAISE EXCEPTION 'Fornitore non accessibile.' USING ERRCODE='42501'; END IF;
  IF p_ddt_ricezione_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.ddt_ricezione WHERE id=p_ddt_ricezione_id AND company_id=company AND (warehouse_id IS NULL OR warehouse_id=p_warehouse_id)) THEN
    RAISE EXCEPTION 'Documento di ricezione non accessibile.' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_scans) IS DISTINCT FROM 'array' OR jsonb_array_length(p_scans)=0 OR jsonb_array_length(p_scans)>500 THEN
    RAISE EXCEPTION 'Elenco articoli non valido.' USING ERRCODE='22023'; END IF;
  cost_data:=p_scans->0->'company_cost';
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_scans) WITH ORDINALITY s(scan,ord) WHERE s.ord>1 AND s.scan ? 'company_cost') THEN
    RAISE EXCEPTION 'Indica un solo costo per il carico.' USING ERRCODE='22023'; END IF;
  IF cost_data IS NOT NULL THEN
    IF jsonb_typeof(cost_data)<>'object' OR p_ddt_ricezione_id IS NOT NULL THEN
      RAISE EXCEPTION 'Il costo facoltativo è disponibile solo per un carico libero.' USING ERRCODE='22023'; END IF;
    IF NOT coalesce(public.has_permission_for_company(auth.uid(),'can_view_costs',company),false)
      AND NOT coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',company),false)
      AND NOT coalesce(public.e_super_admin_dentro(company),false) THEN
      RAISE EXCEPTION 'Non hai il permesso di registrare costi aziendali.' USING ERRCODE='42501'; END IF;
    IF coalesce(public.utente_bloccato(),true) OR coalesce(public.utente_sola_lettura(company),true) THEN
      RAISE EXCEPTION 'Non hai il permesso di registrare costi aziendali.' USING ERRCODE='42501'; END IF;
    cost_paid:=coalesce((cost_data->>'is_paid')::boolean,false);
    cost_date:=nullif(cost_data->>'date','')::date;
    cost_vat:=(cost_data->>'vat_rate')::numeric;
    IF cost_date IS NULL OR cost_vat IS NULL OR cost_vat NOT IN (0,4,5,10,22)
      OR coalesce(length(btrim(cost_data->>'category')),0) NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'Verifica data, categoria e IVA del costo.' USING ERRCODE='22023'; END IF;
  END IF;
  replay:=public.warehouse_claim_v2(company,p_request_id,'carico',jsonb_build_object('warehouse',p_warehouse_id,'supplier',p_supplier_id,'scans',p_scans,'ddt',p_ddt_ricezione_id,'notes',p_notes));
  IF replay IS NOT NULL THEN RETURN replay; END IF;
  PERFORM id FROM public.warehouse_stock WHERE company_id=company AND id IN
    (SELECT (s->>'stock_item_id')::uuid FROM jsonb_array_elements(p_scans) s) ORDER BY id FOR UPDATE;
  FOR scan IN SELECT * FROM jsonb_array_elements(p_scans) LOOP
    SELECT * INTO item FROM public.warehouse_stock WHERE id=(scan->>'stock_item_id')::uuid AND company_id=company
      AND (warehouse_id=p_warehouse_id OR warehouse_id IS NULL);
    IF item.id IS NULL THEN RAISE EXCEPTION 'Articolo non presente nel magazzino scelto.' USING ERRCODE='P0002'; END IF;
    qty:=(scan->>'quantity')::numeric; price:=nullif(scan->>'unit_price','')::numeric;
    IF cost_data IS NOT NULL THEN
      IF price IS NULL THEN RAISE EXCEPTION 'Indica il prezzo di ogni articolo per registrare il costo.' USING ERRCODE='22023'; END IF;
      cost_amount:=cost_amount+round(qty*price,2);
    END IF;
    section:=nullif(scan->>'section_id','')::uuid; offline:=nullif(scan->>'offline_client_uuid','')::uuid;
    IF qty IS NULL OR qty::text IN ('NaN','Infinity','-Infinity') OR qty<=0 OR qty>2147483647 OR
      (price IS NOT NULL AND (price::text IN ('NaN','Infinity','-Infinity') OR price<0)) THEN
      RAISE EXCEPTION 'Quantità o prezzo non validi.' USING ERRCODE='22023'; END IF;
    IF (item.tracking_mode='serialized' OR public.unita_confrontabile(item.unita_misura)='pz') AND qty<>trunc(qty) THEN
      RAISE EXCEPTION 'Per questo articolo servono unità intere.' USING ERRCODE='22023'; END IF;
    IF section IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.warehouse_sections WHERE id=section AND company_id=company AND warehouse_id=p_warehouse_id) THEN
      RAISE EXCEPTION 'Ubicazione non valida.' USING ERRCODE='42501'; END IF;
    IF offline IS NULL THEN RAISE EXCEPTION 'Manca l’identità della riga di carico.' USING ERRCODE='22023'; END IF;
    IF EXISTS(SELECT 1 FROM public.warehouse_scan_events WHERE offline_client_uuid=offline) THEN
      RAISE EXCEPTION 'Questa riga è già stata caricata. Controlla i movimenti.' USING ERRCODE='PT409'; END IF;
    serials:=coalesce(scan->'serial_numbers','[]'::jsonb);
    IF item.tracking_mode='serialized' THEN
      IF jsonb_typeof(serials) IS DISTINCT FROM 'array' OR jsonb_array_length(serials)<>qty OR
        (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(serials) t(value) WHERE nullif(btrim(value),'') IS NOT NULL)<>qty THEN
        RAISE EXCEPTION 'Seleziona un seriale distinto per ogni pezzo.' USING ERRCODE='22023'; END IF;
      FOR serial IN SELECT jsonb_array_elements_text(serials) LOOP
        IF EXISTS(SELECT 1 FROM public.stock_units WHERE company_id=company AND serial_number=serial) THEN
          RAISE EXCEPTION 'Seriale % già presente.',serial USING ERRCODE='PT409'; END IF;
        INSERT INTO public.stock_units(company_id,stock_item_id,serial_number,status,warehouse_id,section_id,supplier_id,purchase_price,purchase_ddt_ricezione_id,purchase_date,created_by)
          VALUES(company,item.id,serial,'available',p_warehouse_id,section,p_supplier_id,price,p_ddt_ricezione_id,current_date,auth.uid());
        units:=units+1;
      END LOOP;
    ELSIF serials IS DISTINCT FROM 'null'::jsonb AND serials<>'[]'::jsonb THEN
      RAISE EXCEPTION 'Articolo senza matricole: rimuovi i seriali.' USING ERRCODE='22023';
    END IF;
    INSERT INTO public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id,unit_cost)
      VALUES(item.id,'carico',qty,coalesce(p_notes,'Carico merce'),auth.uid(),company,p_warehouse_id,price);
    UPDATE public.warehouse_stock SET quantity=quantity+qty,warehouse_id=coalesce(warehouse_id,p_warehouse_id),
      supplier_id=coalesce(supplier_id,p_supplier_id),section_id=coalesce(section,section_id),last_delivery_date=current_date,updated_at=now() WHERE id=item.id;
    INSERT INTO public.warehouse_scan_events(company_id,user_id,warehouse_id,scanned_code,scan_format,scan_type,resolved_stock_item_id,resolution_status,supplier_id,quantity,offline_client_uuid,synced_from_offline)
      VALUES(company,auth.uid(),p_warehouse_id,coalesce(scan->>'raw_code',''),nullif(scan->>'scan_format',''),'carico',item.id,'matched',p_supplier_id,qty,offline,true);
    n:=n+1;
  END LOOP;
  IF cost_data IS NOT NULL THEN
    IF cost_amount<=0 THEN RAISE EXCEPTION 'Il costo deve avere un imponibile maggiore di zero.' USING ERRCODE='22023'; END IF;
    INSERT INTO public.company_costs(company_id,name,cost_type,amount,vat_rate,supplier_id,due_date,is_paid,paid_date,category,recurrence,notes)
      VALUES(company,'Acquisto materiali · carico magazzino','variable',cost_amount,cost_vat,p_supplier_id,cost_date,cost_paid,
        CASE WHEN cost_paid THEN cost_date ELSE NULL END,btrim(cost_data->>'category'),'once','Carico magazzino · richiesta '||p_request_id::text)
      RETURNING id INTO cost_id;
  END IF;
  result:=jsonb_build_object('created_movements',n,'created_units',units,'updated_items',n,'errors','[]'::jsonb,'company_cost_id',cost_id,'company_cost_amount',CASE WHEN cost_id IS NOT NULL THEN cost_amount ELSE NULL END);
  UPDATE public.warehouse_operation_requests SET response=result WHERE company_id=company AND request_id=p_request_id;
  RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1467581(p_ddt uuid, p_ddt_riga uuid, p_ricezione uuid, p_quantita numeric, p_residuo_ddt numeric, p_residuo_ricezione numeric, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
 -- UNITA_RICEZIONE_SNAPSHOT_V1
 IF rec.unita_snapshot IS NULL THEN RAISE EXCEPTION 'Unità storica non verificata: serve una verifica separata.' USING ERRCODE='PT409'; END IF;
 IF public.ddt_unita(r.unita_misura)='' OR public.ddt_unita(r.unita_misura) IS DISTINCT FROM public.ddt_unita(rec.unita_snapshot)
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
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1467581(p_ddt uuid, p_ddt_riga uuid, p_ricezione uuid, p_quantita numeric, p_residuo_ddt numeric, p_residuo_ricezione numeric, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d public.ddt_ricezione; r public.ddt_righe; rec public.warehouse_oda_scan_receipts_v3;
 po public.purchase_orders; pi public.purchase_order_items; m public.warehouse_movements;
 residuo_ddt numeric; residuo_rec numeric; replay jsonb; result jsonb; nuova uuid;
BEGIN
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(d.company_id) OR NOT coalesce(public.user_can_access_company(d.company_id),false) THEN
  RAISE EXCEPTION 'Non puoi collegare questa ricezione.' USING ERRCODE='42501';
 END IF;
 PERFORM private.warehouse_access_v2(d.company_id,'can_edit_warehouse');
 IF p_quantita IS NULL OR p_quantita::text IN ('NaN','Infinity','-Infinity') OR p_quantita<=0 OR p_quantita>1000000000
   OR p_residuo_ddt IS NULL OR p_residuo_ricezione IS NULL THEN
  RAISE EXCEPTION 'Controlla quantità e residui.' USING ERRCODE='22023';
 END IF;
 replay:=private.warehouse_claim_v2(d.company_id,p_request_id,'collega-ricezione-ddt',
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
 PERFORM private.warehouse_location_access_v3(d.company_id,rec.warehouse_id);
 SELECT * INTO m FROM public.warehouse_movements WHERE id=rec.movimento_id AND company_id=d.company_id;
 IF NOT FOUND OR m.movement_type <> 'carico' OR m.warehouse_id IS DISTINCT FROM rec.warehouse_id OR m.stock_item_id IS DISTINCT FROM pi.stock_item_id OR m.quantity IS DISTINCT FROM rec.quantity_received THEN
  RAISE EXCEPTION 'Il movimento originale non coincide con la ricezione.' USING ERRCODE='PT409';
 END IF;
 -- UNITA_RICEZIONE_SNAPSHOT_V1
 IF rec.unita_snapshot IS NULL THEN RAISE EXCEPTION 'Unità storica non verificata: serve una verifica separata.' USING ERRCODE='PT409'; END IF;
 IF public.ddt_unita(r.unita_misura)='' OR public.ddt_unita(r.unita_misura) IS DISTINCT FROM public.ddt_unita(rec.unita_snapshot)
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
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1467585(p_oda uuid, p_dopo_ricezione uuid DEFAULT NULL::uuid, p_dopo_riga uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    pi.description,s.unita_snapshot as unit_of_measure,(s.unita_snapshot is null) as unita_da_verificare,d.id ddt_id,d.numero_ddt,d.data_ricezione,r.id riga_id,
    r.descrizione descrizione_bolla,r.unita_misura unita_bolla,
    (r.purchase_order_item_id=pi.id AND d.supplier_id=po.supplier_id AND public.ddt_unita(r.unita_misura)<>'' AND public.ddt_unita(r.unita_misura)=public.ddt_unita(s.unita_snapshot)) compatibile,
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
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1467585(p_oda uuid, p_dopo_ricezione uuid DEFAULT NULL::uuid, p_dopo_riga uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE po public.purchase_orders; x record; risultato jsonb := '[]'::jsonb; n integer := 0; altra boolean := false; ultima_ricezione uuid; ultima_riga uuid;
BEGIN
 IF (p_dopo_ricezione IS NULL) <> (p_dopo_riga IS NULL) THEN RAISE EXCEPTION 'Cursore non valido.' USING ERRCODE='22023'; END IF;
 SELECT * INTO po FROM public.purchase_orders WHERE id=p_oda;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(po.company_id) OR NOT coalesce(public.user_can_access_company(po.company_id),false) THEN
  RAISE EXCEPTION 'Non puoi consultare queste ricezioni.' USING ERRCODE='42501';
 END IF;
 PERFORM private.warehouse_access_v2(po.company_id,'can_edit_warehouse');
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
    pi.description,s.unita_snapshot as unit_of_measure,(s.unita_snapshot is null) as unita_da_verificare,d.id ddt_id,d.numero_ddt,d.data_ricezione,r.id riga_id,
    r.descrizione descrizione_bolla,r.unita_misura unita_bolla,
    (r.purchase_order_item_id=pi.id AND d.supplier_id=po.supplier_id AND public.ddt_unita(r.unita_misura)<>'' AND public.ddt_unita(r.unita_misura)=public.ddt_unita(s.unita_snapshot)) compatibile,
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
  PERFORM private.warehouse_location_access_v3(po.company_id,x.warehouse_id);
  IF n=25 THEN altra:=true; EXIT; END IF;
  risultato := risultato || jsonb_build_array(to_jsonb(x));
  n:=n+1; ultima_ricezione:=x.ricezione_id; ultima_riga:=x.riga_id;
 END LOOP;
 RETURN jsonb_build_object('candidati',risultato,'altra_pagina',altra,'dopo_ricezione',ultima_ricezione,'dopo_riga',ultima_riga);
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1467589(p_ddt uuid, p_riga uuid, p_ricezione uuid, p_motivazione text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1467589(p_ddt uuid, p_riga uuid, p_ricezione uuid, p_motivazione text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d public.ddt_ricezione; r public.ddt_righe; rec public.warehouse_oda_scan_receipts_v3;
 po public.purchase_orders; replay jsonb; risultato jsonb; nuovo uuid;
BEGIN
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(d.company_id) OR NOT coalesce(public.user_can_access_company(d.company_id),false) THEN
  RAISE EXCEPTION 'Non puoi verificare questa ricezione.' USING ERRCODE='42501';
 END IF;
 PERFORM private.warehouse_access_v2(d.company_id,'can_edit_warehouse');
 IF p_motivazione IS NULL OR length(btrim(p_motivazione)) NOT BETWEEN 10 AND 1000 THEN
  RAISE EXCEPTION 'Indica perché questa ricezione riguarda una consegna diversa.' USING ERRCODE='22023';
 END IF;
 replay:=private.warehouse_claim_v2(d.company_id,p_request_id,'escludi-ricezione-ddt',
  jsonb_build_object('ddt',p_ddt,'riga',p_riga,'ricezione',p_ricezione,'motivazione',btrim(p_motivazione)));
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt AND company_id=d.company_id FOR UPDATE;
 SELECT * INTO r FROM public.ddt_righe WHERE id=p_riga AND ddt_ricezione_id=d.id AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND OR coalesce(d.stato,'') IN ('annullato','annullata') THEN RAISE EXCEPTION 'Riga non disponibile.' USING ERRCODE='PT409'; END IF;
 SELECT * INTO rec FROM public.warehouse_oda_scan_receipts_v3 WHERE id=p_ricezione AND company_id=d.company_id AND request_id IS NOT NULL AND ddt_ricezione_id IS NULL FOR UPDATE;
 IF NOT FOUND OR rec.movimento_id IS NULL OR rec.warehouse_id IS NULL THEN RAISE EXCEPTION 'Ricezione non disponibile.' USING ERRCODE='42501'; END IF;
 PERFORM private.warehouse_location_access_v3(d.company_id,rec.warehouse_id);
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
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_985957(p_oda_id uuid, p_righe jsonb, p_ddt_number text DEFAULT NULL::text, p_ddt_data date DEFAULT NULL::date, p_warehouse_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_ddt_file_url text DEFAULT NULL::text, p_ddt_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(ddt_ricezione_id uuid, righe_registrate integer, quantita_totale numeric, oda_completo boolean, errori jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE
  v_company_id uuid := public.get_my_company_id();
  v_supplier_id uuid;
  v_oda_number text;
  v_order_id uuid;      -- commessa dell'ordine
  v_ticket_id uuid;     -- ticket di assistenza dell'ordine
  v_riga jsonb;
  v_item_id uuid; v_qty numeric; v_stock_item_id uuid;
  v_order_item_id uuid; -- riga di commessa della riga d'ordine
  v_ordered numeric; v_already numeric; v_residual numeric;
  v_righe int := 0; v_tot numeric := 0; v_errori jsonb := '[]'::jsonb;
  v_mancante numeric; v_completo boolean; v_testo_mancante text;
  v_ddt_id uuid; v_numero text; v_data date;
begin
  -- RICEZIONE_DDT_LEGACY_LOCK_V1
  PERFORM public.ricezione_ddt_legacy_guard(p_ddt_id,p_oda_id);
  IF p_ddt_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.ddt_consegne WHERE ddt_id=p_ddt_id) THEN RAISE EXCEPTION 'Questa bolla usa la conferma delle consegne: completa le righe dalla scheda DDT'; END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized: no auth.uid()'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'Nessuna azienda attiva'; END IF;
  -- RICEZIONE_AUTONOMA_DDT_LEGACY_GUARD
  IF (p_ddt_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.ricezione_autonoma_ddt_quote q JOIN public.ddt_righe r ON r.id=q.ddt_riga_id WHERE r.ddt_ricezione_id=p_ddt_id AND q.company_id=v_company_id)) OR EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s WHERE s.company_id=v_company_id AND s.purchase_order_id=p_oda_id AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL AND s.quantity_received > coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=s.company_id AND q.ricezione_id=s.id),0)) THEN RAISE EXCEPTION 'Bolla collegata a ricezioni già registrate o da verificare: usa la conferma per riga.' USING ERRCODE='PT409'; END IF;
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
  
  IF public.utente_bloccato() OR public.utente_e_cliente_esterno() THEN
    RAISE EXCEPTION 'Non puoi registrare arrivi merce' USING errcode = '42501';
  END IF;

  SELECT supplier_id, oda_number, order_id, ticket_id
    INTO v_supplier_id, v_oda_number, v_order_id, v_ticket_id
    FROM public.purchase_orders
   WHERE id = p_oda_id AND company_id = v_company_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ordine non valido per questa azienda'; END IF;
  IF EXISTS (SELECT 1 FROM public.purchase_orders WHERE id = p_oda_id AND status = 'annullato') THEN
    RAISE EXCEPTION 'Ordine annullato: non si registrano arrivi';
  END IF;

  -- ── Testata della bolla ────────────────────────────────────────────────────
  -- `numero_ddt` è NOT NULL e capita spessissimo che la bolla non ce l'abbia:
  -- meglio «S/N + data» che bloccare l'arrivo (ripiego di …0004, da tenere).
  v_data := coalesce(p_ddt_data, CURRENT_DATE);
  v_numero := NULLIF(btrim(coalesce(p_ddt_number, '')), '');
  IF v_numero IS NULL THEN
    v_numero := 'S/N ' || to_char(v_data, 'DD/MM/YYYY');
  END IF;

  IF p_ddt_id IS NOT NULL THEN
    -- la bolla c'è già (scritta dal modulo DDT): le righe si agganciano a lei
    SELECT id, numero_ddt INTO v_ddt_id, v_numero FROM public.ddt_ricezione
     WHERE id = p_ddt_id AND company_id = v_company_id AND public.bolla_tocca_ordine(p_ddt_id, p_oda_id);
    IF NOT FOUND THEN RAISE EXCEPTION 'Bolla non valida per questo ordine'; END IF;
  ELSE
  INSERT INTO public.ddt_ricezione (
    company_id, purchase_order_id, numero_ddt, data_ricezione, stato,
    note, source, warehouse_id, ddt_file_url, created_by, quantita_ricevuta
  ) VALUES (
    v_company_id, p_oda_id, v_numero, v_data, 'ricevuto',
    NULLIF(btrim(coalesce(p_note, '')), ''), 'manual', p_warehouse_id,
    NULLIF(btrim(coalesce(p_ddt_file_url, '')), ''), auth.uid(), 0
  )
  RETURNING id INTO v_ddt_id;
  END IF;

  -- ── Righe ──────────────────────────────────────────────────────────────────
  FOR v_riga IN SELECT * FROM jsonb_array_elements(p_righe)
  LOOP
    BEGIN
      v_item_id := NULLIF(v_riga->>'item_id', '')::uuid;
      v_qty := coalesce((v_riga->>'quantity')::numeric, 0);
      v_stock_item_id := NULLIF(v_riga->>'stock_item_id', '')::uuid;
      -- BUG-65: consegna diretta, nessuna disponibilità in magazzino.
      IF EXISTS (SELECT 1 FROM public.ddt_ricezione
        WHERE id = v_ddt_id AND company_id = v_company_id AND destinazione = 'cantiere') THEN
        v_stock_item_id := NULL;
      END IF;

      IF v_item_id IS NULL OR v_qty <= 0 THEN CONTINUE; END IF;

      SELECT quantity, coalesce(quantity_received, 0), order_item_id
        INTO v_ordered, v_already, v_order_item_id
        FROM public.purchase_order_items
       WHERE id = v_item_id AND purchase_order_id = p_oda_id;
      IF NOT FOUND THEN
        v_errori := v_errori || jsonb_build_object('item_id', v_item_id, 'errore', 'riga_non_trovata');
        CONTINUE;
      END IF;

      -- Su misura: mai in giacenza, qualunque articolo arrivi dal chiamante.
      IF public.riga_e_su_misura(v_order_item_id) THEN
        IF current_setting('app.arrivo_da_spunta', true) IS DISTINCT FROM 'on' THEN
          v_errori := v_errori || jsonb_build_object('item_id', v_item_id, 'errore', 'su_misura_da_spuntare');
          CONTINUE;
        END IF;
        v_stock_item_id := NULL;
      END IF;

      -- Mai oltre il residuo: se il fornitore manda di più, si ferma all'ordinato.
      v_residual := coalesce(v_ordered, 0) - v_already;
      IF v_residual <= 0 THEN
        v_errori := v_errori || jsonb_build_object('item_id', v_item_id, 'errore', 'gia_completa');
        CONTINUE;
      END IF;
      IF v_qty > v_residual THEN v_qty := v_residual; END IF;

      UPDATE public.purchase_order_items
         SET quantity_received = coalesce(quantity_received, 0) + v_qty,
             stock_item_id = coalesce(v_stock_item_id, stock_item_id),
             received_date = v_data
       WHERE id = v_item_id AND purchase_order_id = p_oda_id;

      -- Carico di magazzino SOLO se la riga è stata abbinata a un articolo.
      -- Il movimento porta con sé la commessa: così dal magazzino si sa per
      -- quale cantiere è entrata la merce, non solo che è entrata.
      IF v_stock_item_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM public.warehouse_stock WHERE id = v_stock_item_id AND company_id = v_company_id) THEN
          INSERT INTO public.warehouse_movements(
            stock_item_id, movement_type, quantity, notes, performed_by, company_id, warehouse_id,
            order_id, order_item_id, unit_cost
          ) VALUES (
            v_stock_item_id, 'carico', v_qty,
            'Arrivo merce ordine ' || coalesce(v_oda_number, '') ||
              ' · bolla ' || v_numero,
            auth.uid(), v_company_id, coalesce((select ws2.warehouse_id from public.warehouse_stock ws2 where ws2.id = v_stock_item_id), p_warehouse_id),
            v_order_id, NULL, -- senza riga: è così che i conti riconoscono la merce già pagata con l'ordine
            (SELECT round(i.line_total / i.quantity, 4) FROM public.purchase_order_items i JOIN public.warehouse_stock s ON s.id = v_stock_item_id
              WHERE i.id = v_item_id AND NOT coalesce(i.price_pending, false) AND i.quantity > 0 AND i.line_total > 0
                AND public.unita_confrontabile(i.unit_of_measure) = public.unita_confrontabile(s.unita_misura))
          );
          UPDATE public.warehouse_stock
             SET quantity = quantity + v_qty,
                 supplier_id = coalesce(supplier_id, v_supplier_id),
                 warehouse_id = coalesce(warehouse_id, p_warehouse_id),
                 last_delivery_date = CURRENT_DATE,
                 updated_at = now()
           WHERE id = v_stock_item_id;
        ELSE
          v_errori := v_errori || jsonb_build_object('stock_item_id', v_stock_item_id, 'errore', 'articolo_non_trovato');
        END IF;
      END IF;

      v_righe := v_righe + 1;
      v_tot := v_tot + v_qty;
    EXCEPTION WHEN OTHERS THEN
      v_errori := v_errori || jsonb_build_object('item_id', v_item_id, 'errore', SQLERRM);
    END;
  END LOOP;

  -- ── L'ordine avanza da solo ────────────────────────────────────────────────
  SELECT coalesce(sum(GREATEST(quantity - coalesce(quantity_received, 0), 0)), 0)
    INTO v_mancante
    FROM public.purchase_order_items
   WHERE purchase_order_id = p_oda_id;
  v_completo := v_mancante <= 0;

  UPDATE public.purchase_orders
     SET status = CASE WHEN v_completo THEN 'ricevuto' ELSE 'parziale' END,
         actual_delivery_date = CASE WHEN v_completo THEN v_data ELSE actual_delivery_date END,
         updated_at = now()
   WHERE id = p_oda_id AND company_id = v_company_id
     AND status NOT IN ('annullato')
     -- mai indietro: un ordine ricevuto resta ricevuto
     AND (v_completo OR status <> 'ricevuto')
     -- niente è entrato: l'ordine non si muove
     AND (v_righe > 0 OR v_completo);

  UPDATE public.ddt_ricezione
     SET quantita_ricevuta = coalesce(quantita_ricevuta, 0) + v_tot,
         stato = CASE WHEN stato IN ('verificato', 'non_conforme') THEN stato WHEN v_completo THEN 'ricevuto' ELSE 'parziale' END
   WHERE id = v_ddt_id;

  -- ── Il ticket di assistenza si aggiorna da solo ────────────────────────────
  -- Chi guarda il ticket vede lo stato della merce senza aprire l'ordine, e il
  -- riquadro rosso «cosa manca» si compila con le righe rimaste scoperte.
  IF v_ticket_id IS NOT NULL AND v_righe > 0 THEN
    IF NOT v_completo THEN
      SELECT string_agg(
               coalesce(NULLIF(btrim(i.description), ''), i.sku, 'Riga senza descrizione')
               || ': mancano '
               -- FM toglie gli zeri finali ma lascia il punto: «mancano 45.» no.
               || trim(TRAILING '.' FROM trim(to_char(i.quantity - coalesce(i.quantity_received, 0), 'FM999999990.999')))
               || coalesce(' ' || NULLIF(btrim(i.unit_of_measure), ''), ''),
               E'\n' ORDER BY i.sort_order NULLS LAST, i.description)
        INTO v_testo_mancante
        FROM public.purchase_order_items i
       WHERE i.purchase_order_id = p_oda_id
         AND i.quantity - coalesce(i.quantity_received, 0) > 0;
    END IF;

    UPDATE public.tickets
       SET merce_stato = CASE WHEN v_completo THEN 'arrivata' ELSE 'arrivata_parziale' END,
           merce_mancante = CASE WHEN v_completo THEN NULL ELSE v_testo_mancante END,
           updated_at = now()
     WHERE id = v_ticket_id AND company_id = v_company_id;
  END IF;

  RETURN QUERY SELECT v_ddt_id, v_righe, v_tot, v_completo, v_errori;
END
$function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_985957(p_oda_id uuid, p_righe jsonb, p_ddt_number text DEFAULT NULL::text, p_ddt_data date DEFAULT NULL::date, p_warehouse_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_ddt_file_url text DEFAULT NULL::text, p_ddt_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(ddt_ricezione_id uuid, righe_registrate integer, quantita_totale numeric, oda_completo boolean, errori jsonb)
 LANGUAGE plpgsql
 SET search_path TO 'public'
 SET "TimeZone" TO 'Europe/Rome'
AS $function$
DECLARE
  v_company_id uuid := public.get_my_company_id();
  v_supplier_id uuid;
  v_oda_number text;
  v_order_id uuid;      -- commessa dell'ordine
  v_ticket_id uuid;     -- ticket di assistenza dell'ordine
  v_riga jsonb;
  v_item_id uuid; v_qty numeric; v_stock_item_id uuid;
  v_order_item_id uuid; -- riga di commessa della riga d'ordine
  v_ordered numeric; v_already numeric; v_residual numeric;
  v_righe int := 0; v_tot numeric := 0; v_errori jsonb := '[]'::jsonb;
  v_mancante numeric; v_completo boolean; v_testo_mancante text;
  v_ddt_id uuid; v_numero text; v_data date;
begin
  -- RICEZIONE_DDT_LEGACY_LOCK_V1
  PERFORM private.ricezione_ddt_legacy_guard(p_ddt_id,p_oda_id);
  IF p_ddt_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.ddt_consegne WHERE ddt_id=p_ddt_id) THEN RAISE EXCEPTION 'Questa bolla usa la conferma delle consegne: completa le righe dalla scheda DDT'; END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized: no auth.uid()'; END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'Nessuna azienda attiva'; END IF;
  -- RICEZIONE_AUTONOMA_DDT_LEGACY_GUARD
  IF (p_ddt_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.ricezione_autonoma_ddt_quote q JOIN public.ddt_righe r ON r.id=q.ddt_riga_id WHERE r.ddt_ricezione_id=p_ddt_id AND q.company_id=v_company_id)) OR EXISTS (SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s WHERE s.company_id=v_company_id AND s.purchase_order_id=p_oda_id AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL AND s.quantity_received > coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=s.company_id AND q.ricezione_id=s.id),0)) THEN RAISE EXCEPTION 'Bolla collegata a ricezioni già registrate o da verificare: usa la conferma per riga.' USING ERRCODE='PT409'; END IF;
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
  
  IF public.utente_bloccato() OR public.utente_e_cliente_esterno() THEN
    RAISE EXCEPTION 'Non puoi registrare arrivi merce' USING errcode = '42501';
  END IF;

  SELECT supplier_id, oda_number, order_id, ticket_id
    INTO v_supplier_id, v_oda_number, v_order_id, v_ticket_id
    FROM public.purchase_orders
   WHERE id = p_oda_id AND company_id = v_company_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ordine non valido per questa azienda'; END IF;
  IF EXISTS (SELECT 1 FROM public.purchase_orders WHERE id = p_oda_id AND status = 'annullato') THEN
    RAISE EXCEPTION 'Ordine annullato: non si registrano arrivi';
  END IF;

  -- ── Testata della bolla ────────────────────────────────────────────────────
  -- `numero_ddt` è NOT NULL e capita spessissimo che la bolla non ce l'abbia:
  -- meglio «S/N + data» che bloccare l'arrivo (ripiego di …0004, da tenere).
  v_data := coalesce(p_ddt_data, CURRENT_DATE);
  v_numero := NULLIF(btrim(coalesce(p_ddt_number, '')), '');
  IF v_numero IS NULL THEN
    v_numero := 'S/N ' || to_char(v_data, 'DD/MM/YYYY');
  END IF;

  IF p_ddt_id IS NOT NULL THEN
    -- la bolla c'è già (scritta dal modulo DDT): le righe si agganciano a lei
    SELECT id, numero_ddt INTO v_ddt_id, v_numero FROM public.ddt_ricezione
     WHERE id = p_ddt_id AND company_id = v_company_id AND private.bolla_tocca_ordine(p_ddt_id, p_oda_id);
    IF NOT FOUND THEN RAISE EXCEPTION 'Bolla non valida per questo ordine'; END IF;
  ELSE
  INSERT INTO public.ddt_ricezione (
    company_id, purchase_order_id, numero_ddt, data_ricezione, stato,
    note, source, warehouse_id, ddt_file_url, created_by, quantita_ricevuta
  ) VALUES (
    v_company_id, p_oda_id, v_numero, v_data, 'ricevuto',
    NULLIF(btrim(coalesce(p_note, '')), ''), 'manual', p_warehouse_id,
    NULLIF(btrim(coalesce(p_ddt_file_url, '')), ''), auth.uid(), 0
  )
  RETURNING id INTO v_ddt_id;
  END IF;

  -- ── Righe ──────────────────────────────────────────────────────────────────
  FOR v_riga IN SELECT * FROM jsonb_array_elements(p_righe)
  LOOP
    BEGIN
      v_item_id := NULLIF(v_riga->>'item_id', '')::uuid;
      v_qty := coalesce((v_riga->>'quantity')::numeric, 0);
      v_stock_item_id := NULLIF(v_riga->>'stock_item_id', '')::uuid;
      -- BUG-65: consegna diretta, nessuna disponibilità in magazzino.
      IF EXISTS (SELECT 1 FROM public.ddt_ricezione
        WHERE id = v_ddt_id AND company_id = v_company_id AND destinazione = 'cantiere') THEN
        v_stock_item_id := NULL;
      END IF;

      IF v_item_id IS NULL OR v_qty <= 0 THEN CONTINUE; END IF;

      SELECT quantity, coalesce(quantity_received, 0), order_item_id
        INTO v_ordered, v_already, v_order_item_id
        FROM public.purchase_order_items
       WHERE id = v_item_id AND purchase_order_id = p_oda_id;
      IF NOT FOUND THEN
        v_errori := v_errori || jsonb_build_object('item_id', v_item_id, 'errore', 'riga_non_trovata');
        CONTINUE;
      END IF;

      -- Su misura: mai in giacenza, qualunque articolo arrivi dal chiamante.
      IF private.riga_e_su_misura(v_order_item_id) THEN
        IF current_setting('app.arrivo_da_spunta', true) IS DISTINCT FROM 'on' THEN
          v_errori := v_errori || jsonb_build_object('item_id', v_item_id, 'errore', 'su_misura_da_spuntare');
          CONTINUE;
        END IF;
        v_stock_item_id := NULL;
      END IF;

      -- Mai oltre il residuo: se il fornitore manda di più, si ferma all'ordinato.
      v_residual := coalesce(v_ordered, 0) - v_already;
      IF v_residual <= 0 THEN
        v_errori := v_errori || jsonb_build_object('item_id', v_item_id, 'errore', 'gia_completa');
        CONTINUE;
      END IF;
      IF v_qty > v_residual THEN v_qty := v_residual; END IF;

      UPDATE public.purchase_order_items
         SET quantity_received = coalesce(quantity_received, 0) + v_qty,
             stock_item_id = coalesce(v_stock_item_id, stock_item_id),
             received_date = v_data
       WHERE id = v_item_id AND purchase_order_id = p_oda_id;

      -- Carico di magazzino SOLO se la riga è stata abbinata a un articolo.
      -- Il movimento porta con sé la commessa: così dal magazzino si sa per
      -- quale cantiere è entrata la merce, non solo che è entrata.
      IF v_stock_item_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM public.warehouse_stock WHERE id = v_stock_item_id AND company_id = v_company_id) THEN
          INSERT INTO public.warehouse_movements(
            stock_item_id, movement_type, quantity, notes, performed_by, company_id, warehouse_id,
            order_id, order_item_id, unit_cost
          ) VALUES (
            v_stock_item_id, 'carico', v_qty,
            'Arrivo merce ordine ' || coalesce(v_oda_number, '') ||
              ' · bolla ' || v_numero,
            auth.uid(), v_company_id, coalesce((select ws2.warehouse_id from public.warehouse_stock ws2 where ws2.id = v_stock_item_id), p_warehouse_id),
            v_order_id, NULL, -- senza riga: è così che i conti riconoscono la merce già pagata con l'ordine
            (SELECT round(i.line_total / i.quantity, 4) FROM public.purchase_order_items i JOIN public.warehouse_stock s ON s.id = v_stock_item_id
              WHERE i.id = v_item_id AND NOT coalesce(i.price_pending, false) AND i.quantity > 0 AND i.line_total > 0
                AND public.unita_confrontabile(i.unit_of_measure) = public.unita_confrontabile(s.unita_misura))
          );
          UPDATE public.warehouse_stock
             SET quantity = quantity + v_qty,
                 supplier_id = coalesce(supplier_id, v_supplier_id),
                 warehouse_id = coalesce(warehouse_id, p_warehouse_id),
                 last_delivery_date = CURRENT_DATE,
                 updated_at = now()
           WHERE id = v_stock_item_id;
        ELSE
          v_errori := v_errori || jsonb_build_object('stock_item_id', v_stock_item_id, 'errore', 'articolo_non_trovato');
        END IF;
      END IF;

      v_righe := v_righe + 1;
      v_tot := v_tot + v_qty;
    EXCEPTION WHEN OTHERS THEN
      v_errori := v_errori || jsonb_build_object('item_id', v_item_id, 'errore', SQLERRM);
    END;
  END LOOP;

  -- ── L'ordine avanza da solo ────────────────────────────────────────────────
  SELECT coalesce(sum(GREATEST(quantity - coalesce(quantity_received, 0), 0)), 0)
    INTO v_mancante
    FROM public.purchase_order_items
   WHERE purchase_order_id = p_oda_id;
  v_completo := v_mancante <= 0;

  UPDATE public.purchase_orders
     SET status = CASE WHEN v_completo THEN 'ricevuto' ELSE 'parziale' END,
         actual_delivery_date = CASE WHEN v_completo THEN v_data ELSE actual_delivery_date END,
         updated_at = now()
   WHERE id = p_oda_id AND company_id = v_company_id
     AND status NOT IN ('annullato')
     -- mai indietro: un ordine ricevuto resta ricevuto
     AND (v_completo OR status <> 'ricevuto')
     -- niente è entrato: l'ordine non si muove
     AND (v_righe > 0 OR v_completo);

  UPDATE public.ddt_ricezione
     SET quantita_ricevuta = coalesce(quantita_ricevuta, 0) + v_tot,
         stato = CASE WHEN stato IN ('verificato', 'non_conforme') THEN stato WHEN v_completo THEN 'ricevuto' ELSE 'parziale' END
   WHERE id = v_ddt_id;

  -- ── Il ticket di assistenza si aggiorna da solo ────────────────────────────
  -- Chi guarda il ticket vede lo stato della merce senza aprire l'ordine, e il
  -- riquadro rosso «cosa manca» si compila con le righe rimaste scoperte.
  IF v_ticket_id IS NOT NULL AND v_righe > 0 THEN
    IF NOT v_completo THEN
      SELECT string_agg(
               coalesce(NULLIF(btrim(i.description), ''), i.sku, 'Riga senza descrizione')
               || ': mancano '
               -- FM toglie gli zeri finali ma lascia il punto: «mancano 45.» no.
               || trim(TRAILING '.' FROM trim(to_char(i.quantity - coalesce(i.quantity_received, 0), 'FM999999990.999')))
               || coalesce(' ' || NULLIF(btrim(i.unit_of_measure), ''), ''),
               E'\n' ORDER BY i.sort_order NULLS LAST, i.description)
        INTO v_testo_mancante
        FROM public.purchase_order_items i
       WHERE i.purchase_order_id = p_oda_id
         AND i.quantity - coalesce(i.quantity_received, 0) > 0;
    END IF;

    UPDATE public.tickets
       SET merce_stato = CASE WHEN v_completo THEN 'arrivata' ELSE 'arrivata_parziale' END,
           merce_mancante = CASE WHEN v_completo THEN NULL ELSE v_testo_mancante END,
           updated_at = now()
     WHERE id = v_ticket_id AND company_id = v_company_id;
  END IF;

  RETURN QUERY SELECT v_ddt_id, v_righe, v_tot, v_completo, v_errori;
END
$function$;
