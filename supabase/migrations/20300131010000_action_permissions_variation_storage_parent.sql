-- The native variation edge emits company/order/variation/document/file and
-- company/order/variation/evidence/id.pdf. The historical fallback classified
-- their ORDER id as an order_item. Recognize only those finite native paths;
-- the real variation -> order -> tenant remains the storage authority source.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $variation_parent$
DECLARE original record;patched text;
 -- main 20291216233000 distingue le varianti dagli allegati articolo.
 -- Verifica l'aggiunta completa e conserva il ramo nella definizione installata.
 precedente constant text:=$storico$ELSIF p_bucket IN('order-attachments','order-variation-documents') THEN$storico$;
 attuale constant text:=$variante$ELSIF p_bucket='order-variation-documents' AND array_length(p,1)>=5
    AND private.commercial_storage_uuid(p[1]) IS NOT NULL
    AND private.commercial_storage_uuid(p[2]) IS NOT NULL
    AND private.commercial_storage_uuid(p[3]) IS NOT NULL THEN
    company:=private.commercial_storage_uuid(p[1]);
    id:=private.commercial_storage_uuid(p[2]);
    kind:='orders';
  ELSIF p_bucket IN('order-attachments','order-variation-documents') THEN$variante$;
 base text;
 anchor text:=' IF p_bucket=''quote-pdfs'' THEN';
BEGIN
 SELECT p.*,pg_get_functiondef(p.oid) definition INTO original FROM pg_proc p
  WHERE p.oid='private.commercial_storage_path_sources(text,text)'::regprocedure;
 base:=original.prosrc;
 IF strpos(base,attuale)>0 THEN
  base:=replace(base,attuale,precedente);
  IF cardinality(string_to_array(base,precedente))<>2 OR replace(base,precedente,attuale) IS DISTINCT FROM original.prosrc THEN
   RAISE EXCEPTION 'Formato documenti variante inatteso.';END IF;
 END IF;
 IF NOT original.prosecdef OR original.prorettype<>'jsonb'::regtype
  OR md5(base) IS DISTINCT FROM 'cf0a610b587051060d80cfbb0071e3ff'
  OR cardinality(string_to_array(original.prosrc,anchor))<>2 THEN
  RAISE EXCEPTION 'Sorgente parser percorsi variante cambiata.';END IF;
 patched:=replace(original.prosrc,anchor,$paths$
 IF p_bucket='order-variation-documents' AND cardinality(p)=5
  AND private.commercial_storage_uuid(p[1]) IS NOT NULL
  AND private.commercial_storage_uuid(p[2]) IS NOT NULL
  AND private.commercial_storage_uuid(p[3]) IS NOT NULL THEN
  IF NOT ((p[4]='evidence' AND private.commercial_storage_uuid(regexp_replace(p[5],'[.]pdf$','')) IS NOT NULL AND p[5]~'[.]pdf$')
   OR(private.commercial_storage_uuid(p[4]) IS NOT NULL AND(p[5]='proposal.pdf'
    OR(private.commercial_storage_uuid(regexp_replace(p[5],'[.]pdf$','')) IS NOT NULL AND p[5]~'[.]pdf$')))) THEN
   RAISE EXCEPTION 'Percorso documento variante non valido.' USING ERRCODE='42501';END IF;
  company:=private.commercial_storage_uuid(p[1]);
  SELECT v.id INTO id FROM public.ordini_variazione v JOIN public.orders o ON o.id=v.order_id AND o.company_id=v.company_id
   WHERE v.id=private.commercial_storage_uuid(p[3]) AND v.order_id=private.commercial_storage_uuid(p[2]) AND v.company_id=company;
  IF id IS NULL THEN RAISE EXCEPTION 'Parent documento variante non disponibile.' USING ERRCODE='42501';END IF;
  RETURN jsonb_build_array(jsonb_build_object('source_type','ordini_variazione','source_id',id,'company_id',company));
 END IF;
$paths$||anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=original.oid AND p.prosrc=patched
  AND(to_jsonb(p)-'prosrc')=(to_jsonb(original)-ARRAY['prosrc','definition'])) THEN
  RAISE EXCEPTION 'Confine parser percorsi variante cambiato.';END IF;
END $variation_parent$;
-- No storage ACL, policy, link registration, dispatcher or business data changes.
COMMIT;
