-- Initial bonus allocations and the quote's existing price-lock link belong
-- to the same creation transaction. They do not grant later header, payment
-- or phase editing. The legacy native entrypoints and policies are unchanged.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_order_initial_links(_company uuid,_order uuid,_data jsonb,_quote uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();created public.orders;line jsonb;bp record;
BEGIN
 SELECT * INTO created FROM public.orders WHERE id=_order AND company_id=_company
  AND created_by=actor AND deleted_at IS NULL FOR UPDATE;
 IF actor IS NULL OR NOT FOUND OR created.quote_id IS DISTINCT FROM _quote THEN
  RAISE EXCEPTION 'Inizializzazione della commessa non confermata.' USING ERRCODE='42501';END IF;
 IF _data ? 'bonus_lines' THEN
  IF jsonb_typeof(_data->'bonus_lines') IS DISTINCT FROM 'array' OR jsonb_array_length(_data->'bonus_lines')>5000 THEN
   RAISE EXCEPTION 'Ripartizione bonus non valida.' USING ERRCODE='22023';END IF;
  IF jsonb_array_length(_data->'bonus_lines')>0 AND NOT coalesce(created.has_building_bonus,false) THEN
   RAISE EXCEPTION 'Abilita i bonus prima di ripartire gli importi.' USING ERRCODE='22023';END IF;
  FOR line IN SELECT value FROM jsonb_array_elements(_data->'bonus_lines') LOOP
   IF jsonb_typeof(line) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Riga bonus non valida.' USING ERRCODE='22023';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_object_keys(line) k WHERE k<>ALL(ARRAY['position','preset_id','label','imponibile','aliquota_detrazione','causale','note']))
    OR jsonb_typeof(line->'label') IS DISTINCT FROM 'string' OR nullif(btrim(line->>'label'),'') IS NULL
    OR jsonb_typeof(line->'imponibile') IS DISTINCT FROM 'number'
    OR (line->>'imponibile')::numeric<0
    OR (line->'aliquota_detrazione' IS NOT NULL AND line->'aliquota_detrazione'<>'null'::jsonb
     AND(jsonb_typeof(line->'aliquota_detrazione')<>'number' OR (line->>'aliquota_detrazione')::numeric NOT BETWEEN 0 AND 100)) THEN
    RAISE EXCEPTION 'Importi o dati della riga bonus non validi.' USING ERRCODE='22023';END IF;
  END LOOP;
  INSERT INTO public.order_bonus_lines(company_id,order_id,position,preset_id,label,imponibile,aliquota_detrazione,causale,note)
   SELECT _company,_order,(ordinality-1)::integer,value->>'preset_id',value->>'label',(value->>'imponibile')::numeric,
    (value->>'aliquota_detrazione')::numeric,value->>'causale',value->>'note'
   FROM jsonb_array_elements(_data->'bonus_lines') WITH ORDINALITY;
 END IF;
 IF _quote IS NOT NULL THEN
  -- The locked quote was already checked for view/edit by the conversion
  -- command. Preserve any further source boundary of each existing payment.
  FOR bp IN SELECT b.* FROM public.blocca_prezzo b
   WHERE b.company_id=_company AND b.quote_id=_quote AND b.order_id IS NULL ORDER BY b.id FOR UPDATE LOOP
   IF public.commercial_ancestor_access(_company,to_jsonb(bp),'view') IS NOT TRUE
    OR public.commercial_ancestor_access(_company,to_jsonb(bp),'edit') IS NOT TRUE THEN
    RAISE EXCEPTION 'Blocca prezzo del preventivo non accessibile.' USING ERRCODE='42501';END IF;
   UPDATE public.blocca_prezzo SET order_id=_order,customer_id=created.customer_id
    WHERE id=bp.id AND company_id=_company AND quote_id=_quote AND order_id IS NULL;
  END LOOP;
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_initial_links(uuid,uuid,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $commands$
DECLARE sig text;expected text;original record;patched text;new_links text;
 anchor text:=' created:=(result->>''id'')::uuid;';
BEGIN
 FOREACH sig IN ARRAY ARRAY['public.authorization_order_create(uuid,jsonb,jsonb,jsonb,jsonb)',
  'public.authorization_order_from_quote(uuid,uuid,integer,jsonb,jsonb,jsonb,jsonb)'] LOOP
  SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
   WHERE p.oid=sig::regprocedure AND p.prosecdef;
  expected:=CASE WHEN sig LIKE 'public.authorization_order_create(%' THEN '5764b3f234d6aa29d2228f3d65c2d479' ELSE '641c47c7cbb44a71f152c215fdae2d62' END;
  IF original.prosrc IS NULL OR md5(original.prosrc)<>expected
   OR (length(original.prosrc)-length(replace(original.prosrc,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'Comando iniziale commessa cambiato: %.',sig;END IF;
  new_links:=CASE WHEN sig LIKE 'public.authorization_order_create(%' THEN
   ' IF NOT coalesce((result->>''gia_creata'')::boolean,false) THEN PERFORM private.authorization_order_initial_links(_company,created,_data,NULL);END IF;'
   ELSE ' PERFORM private.authorization_order_initial_links(_company,created,_data,_quote);' END;
  patched:=replace(original.prosrc,anchor,anchor||chr(10)||new_links);
  EXECUTE replace(original.definition,original.prosrc,patched);
 END LOOP;
END $commands$;
COMMIT;
