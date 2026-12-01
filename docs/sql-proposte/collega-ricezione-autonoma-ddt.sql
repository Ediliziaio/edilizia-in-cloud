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
