-- Converting a proforma/preventivo creates2 and edits3 its source. Preserve
-- those separate authorities and perform the existing two effects atomically.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_billing_convert(c uuid,source uuid,data jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;created jsonb;existing uuid[];note text;
 marker constant text:='Convertito in fattura: la trovi tra le bozze, prende il numero quando la emetti';
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.2');
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');
 SELECT * INTO doc FROM public.documenti_fiscali d WHERE d.id=source AND d.company_id=c AND d.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR doc.tipo<>ALL(ARRAY['proforma','preventivo']) THEN RAISE EXCEPTION 'Conversion source unavailable' USING ERRCODE='42501';END IF;
 IF doc.stato='annullata' THEN
  SELECT array_agg(id) INTO existing FROM public.documenti_fiscali d WHERE d.company_id=c AND d.documento_correlato_id=source AND d.tipo='fattura' AND d.deleted_at IS NULL AND d.stato<>'annullata';
  IF cardinality(existing)=1 AND strpos(coalesce(doc.note_interne,''),marker)>0 THEN RETURN jsonb_build_object('id',existing[1],'riutilizzata',true);END IF;
  RAISE EXCEPTION 'Verify the existing conversion before creating another invoice' USING ERRCODE='22023';
 END IF;
 IF data->>'tipo' IS DISTINCT FROM 'fattura' OR data->>'documento_correlato_id' IS DISTINCT FROM source::text THEN
  RAISE EXCEPTION 'Invalid conversion source' USING ERRCODE='22023';END IF;
 created:=public.authorization_billing_create(c,data);
 note:=CASE WHEN strpos(coalesce(doc.note_interne,''),marker)>0 THEN doc.note_interne
  ELSE concat_ws(E'\n',nullif(doc.note_interne,''),marker) END;
 UPDATE public.documenti_fiscali SET stato='annullata',note_interne=note,updated_at=clock_timestamp() WHERE id=source AND company_id=c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conversion source changed' USING ERRCODE='42501';END IF;
 RETURN created;
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_edit_executor;
ALTER FUNCTION public.authorization_billing_convert(uuid,uuid,jsonb) OWNER TO eic_billing_edit_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_edit_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_convert(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_convert(uuid,uuid,jsonb) TO authenticated;
COMMIT;
