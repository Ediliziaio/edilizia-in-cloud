-- Solo metadati nullable: nessun backfill o modifica di ordini esistenti.
BEGIN;
ALTER TABLE public.purchase_orders ADD COLUMN IF NOT EXISTS creation_request_id uuid,
  ADD COLUMN IF NOT EXISTS creation_fingerprint text,
  ADD COLUMN IF NOT EXISTS source_document_sha256 text;
CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_creation_request_uidx ON public.purchase_orders(company_id,creation_request_id) WHERE creation_request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_document_sha_uidx ON public.purchase_orders(company_id,source_document_sha256) WHERE source_document_sha256 IS NOT NULL;
CREATE OR REPLACE FUNCTION public.oda_creation_identity_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE owner_name text;
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.creation_request_id IS NOT NULL OR NEW.creation_fingerprint IS NOT NULL OR NEW.source_document_sha256 IS NOT NULL THEN RAISE EXCEPTION 'Identità creazione riservata al sigillo verificato' USING ERRCODE='42501'; END IF;
 ELSIF (NEW.creation_request_id,NEW.creation_fingerprint,NEW.source_document_sha256) IS DISTINCT FROM (OLD.creation_request_id,OLD.creation_fingerprint,OLD.source_document_sha256) THEN
   SELECT pg_get_userbyid(proowner) INTO owner_name FROM pg_proc WHERE oid='public.oda_sigilla_creazione(uuid,uuid,jsonb,text)'::regprocedure;
   IF current_user IS DISTINCT FROM owner_name OR OLD.creation_request_id IS NOT NULL OR OLD.creation_fingerprint IS NOT NULL OR OLD.source_document_sha256 IS NOT NULL THEN RAISE EXCEPTION 'Identità della creazione non modificabile' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.oda_creation_identity_immutable() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS oda_creation_identity_immutable ON public.purchase_orders;
CREATE TRIGGER oda_creation_identity_immutable BEFORE INSERT OR UPDATE OF creation_request_id,creation_fingerprint,source_document_sha256 ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.oda_creation_identity_immutable();
-- SECDEF finita, senza scritture economiche: attesta soltanto una propria bozza
-- identica al payload dopo i medesimi permessi server. Anche l'invocazione diretta
-- non può certificare una testata vuota, altrui o con prezzi/IVA/sconti differenti.
CREATE OR REPLACE FUNCTION public.oda_sigilla_creazione(p_po_id uuid,p_request_id uuid,p_payload jsonb,p_source_sha256 text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE po public.purchase_orders%ROWTYPE; r record; expected jsonb; h jsonb:=p_payload->'testata'; field text; n integer:=0; fingerprint text; actor uuid:=auth.uid();
BEGIN
 SELECT * INTO po FROM public.purchase_orders WHERE id=p_po_id FOR UPDATE;
 IF NOT FOUND OR actor IS NULL OR po.created_by IS DISTINCT FROM actor OR po.status<>'bozza'
   OR po.company_id::text IS DISTINCT FROM p_payload->>'company_id'
   OR po.order_id::text IS DISTINCT FROM p_payload->>'order_id'
   OR po.supplier_id::text IS DISTINCT FROM p_payload->>'supplier_id'
   OR NOT coalesce(public.user_can_access_company(po.company_id),false)
   OR coalesce(public.utente_bloccato(),true) OR coalesce(public.utente_e_cliente_esterno(),true)
   OR coalesce(public.utente_sola_lettura(po.company_id),true)
   OR NOT coalesce(public.has_permission_for_company(actor,'can_manage_purchasing',po.company_id) OR public.has_permission_for_company(actor,'can_edit_orders',po.company_id),false)
   OR NOT coalesce(public.commercial_document_access(po.company_id,'purchase_order',po.id,'edit'),false)
 THEN RAISE EXCEPTION 'Sigillo ordine non autorizzato' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR jsonb_typeof(h) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'righe') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'righe') NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Payload creazione non valido' USING ERRCODE='22023'; END IF;
 IF p_payload->>'source_sha256' IS DISTINCT FROM p_source_sha256 THEN RAISE EXCEPTION 'Impronta payload non coerente' USING ERRCODE='23514'; END IF;
 IF p_source_sha256 IS NOT NULL AND (p_source_sha256 !~ '^[a-f0-9]{64}$' OR nullif(po.attachment_url,'') IS NULL) THEN RAISE EXCEPTION 'Impronta documento non valida' USING ERRCODE='22023'; END IF;
 FOREACH field IN ARRAY ARRAY['origine','expected_delivery_date','supplier_reference','payment_terms','payment_method','notes','attachment_url'] LOOP
   IF nullif(to_jsonb(po)->>field,'') IS DISTINCT FROM nullif(h->>field,'') THEN RAISE EXCEPTION 'Testata diversa dal payload verificato' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF coalesce(to_jsonb(po)->>'order_discount_type','none')<>'none' OR coalesce((to_jsonb(po)->>'order_discount_value')::numeric,0)<>0 THEN RAISE EXCEPTION 'Sconto finale non previsto nella creazione' USING ERRCODE='23514'; END IF;
 FOR r IN SELECT * FROM public.purchase_order_items WHERE purchase_order_id=po.id ORDER BY sort_order,id FOR UPDATE LOOP
   expected:=p_payload->'righe'->n;
   IF expected IS NULL OR r.company_id IS DISTINCT FROM po.company_id
     OR r.order_item_id IS DISTINCT FROM nullif(expected->>'order_item_id','')::uuid
     OR r.description IS DISTINCT FROM trim(expected->>'description')
     OR r.quantity IS DISTINCT FROM (expected->>'quantity')::numeric
     OR r.unit_price IS DISTINCT FROM (expected->>'unit_price')::numeric
     OR r.vat_rate IS DISTINCT FROM (expected->>'vat_rate')::numeric
     OR r.discount_percent IS DISTINCT FROM coalesce((expected->>'discount_percent')::numeric,0)
     OR r.unit_of_measure IS DISTINCT FROM coalesce(nullif(expected->>'unit_of_measure',''),'pz')
     OR r.price_pending IS DISTINCT FROM coalesce((expected->>'price_pending')::boolean,false)
     OR coalesce((to_jsonb(r)->>'discount_fixed')::numeric,0) IS DISTINCT FROM coalesce((expected->>'discount_fixed')::numeric,0)
     OR coalesce((to_jsonb(r)->>'discount_excluded')::boolean,false) IS DISTINCT FROM coalesce((expected->>'discount_excluded')::boolean,false)
     OR coalesce((to_jsonb(r)->>'global_discount_amount')::numeric,0)<>0
     OR expected ? 'global_discount_amount'
     OR nullif(to_jsonb(r)->>'sku','') IS DISTINCT FROM nullif(expected->>'sku','')
     OR nullif(to_jsonb(r)->>'notes','') IS DISTINCT FROM nullif(expected->>'notes','')
   THEN RAISE EXCEPTION 'Righe diverse dal payload verificato' USING ERRCODE='23514'; END IF;
   n:=n+1;
 END LOOP;
 IF n=0 OR n<>jsonb_array_length(p_payload->'righe') THEN RAISE EXCEPTION 'Righe mancanti nel sigillo creazione' USING ERRCODE='23514'; END IF;
 fingerprint:=encode(sha256(convert_to(p_payload::text,'UTF8')),'hex');
 IF po.creation_request_id IS NOT NULL THEN
   IF po.creation_request_id IS DISTINCT FROM p_request_id OR po.creation_fingerprint IS DISTINCT FROM fingerprint OR po.source_document_sha256 IS DISTINCT FROM p_source_sha256 THEN RAISE EXCEPTION 'Identità creazione già certificata diversamente' USING ERRCODE='PT409'; END IF;
   RETURN;
 END IF;
 UPDATE public.purchase_orders SET creation_request_id=p_request_id,creation_fingerprint=fingerprint,source_document_sha256=p_source_sha256 WHERE id=po.id;
END $$;
REVOKE ALL ON FUNCTION public.oda_sigilla_creazione(uuid,uuid,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.oda_sigilla_creazione(uuid,uuid,jsonb,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.crea_oda_documento_atomica(
 p_company_id uuid,p_order_id uuid,p_supplier_id uuid,p_request_id uuid,p_testata jsonb,p_righe jsonb,p_source_sha256 text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE v_existing public.purchase_orders%ROWTYPE; v_po public.purchase_orders%ROWTYPE;
 v_fp text; v_line jsonb; v_n integer:=0; v_path text; v_hash text:=nullif(lower(p_source_sha256),'');
BEGIN
 IF auth.uid() IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'Accesso richiesto' USING ERRCODE='42501'; END IF;
 IF v_hash IS NOT NULL AND v_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Impronta documento non valida' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_testata) IS DISTINCT FROM 'object' OR jsonb_typeof(p_righe) IS DISTINCT FROM 'array' OR jsonb_array_length(p_righe) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Testata o righe non valide' USING ERRCODE='22023'; END IF;
 IF (p_order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders_visibili WHERE id=p_order_id AND company_id=p_company_id))
 OR NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id=p_supplier_id AND company_id=p_company_id) THEN RAISE EXCEPTION 'Commessa o fornitore non accessibili' USING ERRCODE='42501'; END IF;
 v_fp:=encode(sha256(convert_to(jsonb_build_object('company_id',p_company_id,'order_id',p_order_id,'supplier_id',p_supplier_id,'testata',p_testata,'righe',p_righe,'source_sha256',v_hash)::text,'UTF8')),'hex');
 -- Serializza anche richieste diverse relative allo stesso file, senza blocco globale.
 IF v_hash IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text||':oda-file:'||v_hash,0)); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text||':oda-request:'||p_request_id::text,0));
 SELECT * INTO v_existing FROM public.purchase_orders WHERE company_id=p_company_id AND creation_request_id=p_request_id;
 IF FOUND THEN
   IF v_existing.creation_fingerprint IS DISTINCT FROM v_fp THEN RAISE EXCEPTION 'Richiesta già usata con dati diversi' USING ERRCODE='PT409'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id=v_existing.id AND company_id=p_company_id) THEN RAISE EXCEPTION 'L’ordine originale non contiene righe: controllalo prima di reimportare' USING ERRCODE='PT409'; END IF;
   RETURN jsonb_build_object('poId',v_existing.id,'oda_number',v_existing.oda_number,'riutilizzata',true);
 END IF;
 IF v_hash IS NOT NULL THEN
   SELECT * INTO v_existing FROM public.purchase_orders WHERE company_id=p_company_id AND source_document_sha256=v_hash;
   IF FOUND THEN
     -- Il documento è unico. Nessuna riattribuzione implicita a un altro fornitore/commessa.
     IF v_existing.order_id IS DISTINCT FROM p_order_id OR v_existing.supplier_id IS DISTINCT FROM p_supplier_id THEN RAISE EXCEPTION 'Documento già importato per un altro ordine: controlla l’originale' USING ERRCODE='PT409'; END IF;
     IF NOT EXISTS(SELECT 1 FROM public.purchase_order_items WHERE purchase_order_id=v_existing.id AND company_id=p_company_id) THEN RAISE EXCEPTION 'L’ordine originale non contiene righe: controllalo prima di reimportare' USING ERRCODE='PT409'; END IF;
   RETURN jsonb_build_object('poId',v_existing.id,'oda_number',v_existing.oda_number,'riutilizzata',true);
   END IF;
 END IF;
 IF coalesce(p_testata->>'origine','')='' THEN RAISE EXCEPTION 'Origine richiesta' USING ERRCODE='22023'; END IF;
 v_path:=nullif(p_testata->>'attachment_url','');
 IF v_path IS NOT NULL AND (v_path LIKE '%..%' OR v_path LIKE '%\\%' OR
   (p_order_id IS NOT NULL AND left(v_path,length('orders/'||p_order_id::text||'/')) <> 'orders/'||p_order_id::text||'/') OR
   (p_order_id IS NULL AND left(v_path,length(p_company_id::text||'/controlli-fornitore/oda-import-'||p_request_id::text||'/')) <> p_company_id::text||'/controlli-fornitore/oda-import-'||p_request_id::text||'/')) THEN RAISE EXCEPTION 'Percorso allegato non valido' USING ERRCODE='22023'; END IF;
 INSERT INTO public.purchase_orders(company_id,order_id,supplier_id,created_by,status,oda_number,origine,expected_delivery_date,supplier_reference,payment_terms,payment_method,notes,attachment_url)
 VALUES(p_company_id,p_order_id,p_supplier_id,auth.uid(),'bozza','',p_testata->>'origine',nullif(p_testata->>'expected_delivery_date','')::date,nullif(p_testata->>'supplier_reference',''),nullif(p_testata->>'payment_terms',''),nullif(p_testata->>'payment_method',''),p_testata->>'notes',v_path) RETURNING * INTO v_po;
 FOR v_line IN SELECT value FROM jsonb_array_elements(p_righe) LOOP
   IF coalesce(length(trim(v_line->>'description')),0) NOT BETWEEN 1 AND 5000
     OR coalesce((v_line->>'quantity')::numeric,0) NOT BETWEEN 0.001 AND 1000000000
     OR (v_line->>'quantity')::numeric IS DISTINCT FROM round((v_line->>'quantity')::numeric,3)
     OR coalesce((v_line->>'unit_price')::numeric,-1) NOT BETWEEN 0 AND 1000000000
     OR coalesce((v_line->>'vat_rate')::numeric,-1) NOT BETWEEN 0 AND 100
     OR coalesce((v_line->>'discount_percent')::numeric,0) NOT BETWEEN 0 AND 100
     OR coalesce((v_line->>'discount_fixed')::numeric,0) < 0
     OR (v_line->>'unit_price')::numeric IS DISTINCT FROM round((v_line->>'unit_price')::numeric,4)
     OR (v_line->>'vat_rate')::numeric IS DISTINCT FROM round((v_line->>'vat_rate')::numeric,2)
     OR coalesce((v_line->>'discount_percent')::numeric,0) IS DISTINCT FROM round(coalesce((v_line->>'discount_percent')::numeric,0),2)
     OR coalesce((v_line->>'discount_fixed')::numeric,0) IS DISTINCT FROM round(coalesce((v_line->>'discount_fixed')::numeric,0),2) OR v_line ? 'global_discount_amount' THEN RAISE EXCEPTION 'Riga ordine non valida' USING ERRCODE='22023'; END IF;
   IF nullif(v_line->>'order_item_id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_items WHERE id=(v_line->>'order_item_id')::uuid AND order_id=p_order_id) THEN RAISE EXCEPTION 'Articolo non accessibile nella commessa' USING ERRCODE='42501'; END IF;
   INSERT INTO public.purchase_order_items(company_id,purchase_order_id,order_item_id,sku,description,quantity,unit_of_measure,unit_price,price_pending,vat_rate,discount_percent,discount_fixed,discount_excluded,sort_order)
   VALUES(p_company_id,v_po.id,nullif(v_line->>'order_item_id','')::uuid,nullif(v_line->>'sku',''),trim(v_line->>'description'),(v_line->>'quantity')::numeric,coalesce(nullif(v_line->>'unit_of_measure',''),'pz'),(v_line->>'unit_price')::numeric,coalesce((v_line->>'price_pending')::boolean,false),(v_line->>'vat_rate')::numeric,coalesce((v_line->>'discount_percent')::numeric,0),coalesce((v_line->>'discount_fixed')::numeric,0),coalesce((v_line->>'discount_excluded')::boolean,false),v_n);
   v_n:=v_n+1;
 END LOOP;
 IF v_path IS NOT NULL THEN
   IF coalesce(p_testata->>'file_name','')='' OR coalesce((p_testata->>'file_size')::bigint,0)<=0 THEN RAISE EXCEPTION 'Metadati allegato mancanti' USING ERRCODE='22023'; END IF;
   IF p_order_id IS NOT NULL THEN
   INSERT INTO public.order_attachments(order_id,access_scope,file_name,file_url,file_type,file_size,uploaded_by,visible_to_customer)
   VALUES(p_order_id,'costi',p_testata->>'file_name',v_path,coalesce(p_testata->>'file_type','application/octet-stream'),(p_testata->>'file_size')::bigint,auth.uid(),false);
   END IF;
 END IF;
 PERFORM public.oda_sigilla_creazione(v_po.id,p_request_id,jsonb_build_object('company_id',p_company_id,'order_id',p_order_id,'supplier_id',p_supplier_id,'testata',p_testata,'righe',p_righe,'source_sha256',v_hash),v_hash);
 RETURN jsonb_build_object('poId',v_po.id,'oda_number',v_po.oda_number,'riutilizzata',false,'n',v_n);
END $$;
REVOKE ALL ON FUNCTION public.crea_oda_documento_atomica(uuid,uuid,uuid,uuid,jsonb,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crea_oda_documento_atomica(uuid,uuid,uuid,uuid,jsonb,jsonb,text) TO authenticated;
COMMIT;
