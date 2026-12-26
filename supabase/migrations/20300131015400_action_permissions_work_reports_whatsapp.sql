-- Only the existing verified WhatsApp report producer; no impersonation,
-- generic patch writer or client-controlled permission context.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_work_report_service_preflight(_company uuid,_actor uuid,_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb;
BEGIN
 IF _actor IS NULL OR NOT private.authorization_target_in_company(_company,_actor)
  OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false)) THEN
  RAISE EXCEPTION 'Identità del rapportino non verificata.' USING ERRCODE='42501';END IF;
 context:=private.authorization_work_reports_context(_actor,_company);
 RETURN jsonb_build_object('actor',_actor,'company',_company,'order',_order,
  'create',public.authorization_work_report_allowed(context,_company,_order,_actor,'can_view_giornale_lavori.2'),
  'edit',public.authorization_work_report_allowed(context,_company,_order,_actor,'can_view_giornale_lavori.3'),
  'send',public.authorization_work_report_allowed(context,_company,_order,_actor,'can_view_giornale_lavori.4'));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_report_service_preflight(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_report_service_preflight(uuid,uuid,uuid) TO service_role;

CREATE FUNCTION public.authorization_work_report_whatsapp_save(_company uuid,_actor uuid,_order uuid,_id uuid,_expected_updated_at timestamptz,_patch jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE previous public.campo_rapportini;proposed public.campo_rapportini;patch jsonb;columns text;values_sql text;confirmed uuid;
 operation text:=CASE WHEN _id IS NULL THEN 'INSERT' ELSE 'UPDATE' END;part jsonb;previous_materials jsonb;ordinal bigint;context jsonb;assignment jsonb;
 allowed text[]:=ARRAY['ore_lavorate','ore_straordinario','descrizione_lavori','materiali_usati','meteo','note','source',
  'whatsapp_message_id','role_type','data_lavoro','stato','presenze','motivo_rifiuto','updated_at',
  -- Campi propri dell'azienda (main, 10/12/2026): crea_rapportino e aggiungi_attivita li scrivono.
  'campi_extra'];
BEGIN
 IF _actor IS NULL OR NOT private.authorization_target_in_company(_company,_actor)
  OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false))
  OR NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=_order AND o.company_id=_company AND o.deleted_at IS NULL) THEN
  RAISE EXCEPTION 'Identità o cantiere del rapportino non verificati.' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(_patch) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(_patch)k WHERE NOT k=ANY(allowed)) THEN
  RAISE EXCEPTION 'Campi del rapportino WhatsApp non supportati.' USING ERRCODE='22023';END IF;
 IF _patch->>'stato' IS NULL OR _patch->>'stato' NOT IN('bozza','inviato')
  OR(_patch ? 'motivo_rifiuto' AND _patch->'motivo_rifiuto'<>'null')
  OR(_patch ? 'role_type' AND _patch->>'role_type'<>'employee') THEN
  RAISE EXCEPTION 'Flusso del rapportino WhatsApp non valido.' USING ERRCODE='22023';END IF;
 PERFORM private.authorization_orders_lock(_company,_actor);
 IF _id IS NOT NULL THEN
  SELECT r.* INTO previous FROM public.campo_rapportini r WHERE r.id=_id AND r.company_id=_company AND r.order_id=_order AND r.user_id=_actor FOR UPDATE;
  IF NOT FOUND OR previous.annullato_at IS NOT NULL OR previous.updated_at IS DISTINCT FROM _expected_updated_at
   OR previous.stato NOT IN('bozza','rifiutato','inviato') OR previous.stato='inviato' AND _patch->>'stato'<>'inviato'
   OR previous.stato='inviato' AND coalesce(previous.approvato,false) THEN
   RAISE EXCEPTION 'Rapportino cambiato: verifica prima di inviarlo.' USING ERRCODE='PT409';END IF;
  -- Inviato e non approvato (main, 07/12/2026): si aggiunge soltanto. Attività e nota allungano
  -- il testo che c'era, i materiali si accodano (controllo più sotto); ore e presenze non si toccano.
  IF previous.stato='inviato' AND(
   EXISTS(SELECT 1 FROM jsonb_object_keys(_patch)k WHERE k<>ALL(ARRAY['descrizione_lavori','materiali_usati','note','campi_extra','stato','updated_at']))
   OR _patch ? 'descrizione_lavori' AND coalesce(previous.descrizione_lavori,'')<>'' AND left(_patch->>'descrizione_lavori',length(previous.descrizione_lavori))<>previous.descrizione_lavori
   OR _patch ? 'note' AND coalesce(previous.note,'')<>'' AND left(coalesce(_patch->>'note',''),length(previous.note))<>previous.note) THEN
   RAISE EXCEPTION 'A un rapportino inviato si aggiunge soltanto.' USING ERRCODE='22023';END IF;
  IF _patch ? 'data_lavoro' OR _patch ? 'role_type' THEN RAISE EXCEPTION 'Identità del rapportino non modificabile.' USING ERRCODE='22023';END IF;
 END IF;
 -- New WhatsApp materials are annotations, never phase/stock declarations.
 -- Preserve the exact existing prefix when completing a draft from the app.
 IF _patch ? 'materiali_usati' THEN
  IF jsonb_typeof(_patch->'materiali_usati') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Materiali WhatsApp non validi.' USING ERRCODE='22023';END IF;
  previous_materials:=CASE WHEN jsonb_typeof(previous.materiali_usati)='array' THEN previous.materiali_usati ELSE '[]'::jsonb END;
  IF jsonb_array_length(_patch->'materiali_usati')<jsonb_array_length(previous_materials) THEN RAISE EXCEPTION 'Materiali esistenti non modificabili da WhatsApp.' USING ERRCODE='22023';END IF;
  FOR part,ordinal IN SELECT value,ordinality FROM jsonb_array_elements(_patch->'materiali_usati') WITH ORDINALITY LOOP
   IF ordinal<=jsonb_array_length(previous_materials) THEN
    IF part IS DISTINCT FROM previous_materials->(ordinal::int-1) THEN RAISE EXCEPTION 'Materiali esistenti cambiati.' USING ERRCODE='PT409';END IF;
   ELSIF jsonb_typeof(part) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(part)k WHERE k<>ALL(ARRAY['descrizione','quantita','unita_misura'])) THEN
    RAISE EXCEPTION 'WhatsApp registra solo annotazioni materiali, senza riferimenti a fasi o magazzino.' USING ERRCODE='22023';END IF;
  END LOOP;
 END IF;
 patch:=(_patch-'updated_at')||jsonb_build_object('company_id',_company,'order_id',_order,'user_id',_actor,'source',CASE WHEN operation='INSERT' OR _patch ? 'source' THEN 'whatsapp' ELSE previous.source END,'updated_at',clock_timestamp());
 IF operation='INSERT' THEN patch:=patch||jsonb_build_object('id',gen_random_uuid());END IF;
 SELECT * INTO proposed FROM jsonb_populate_record(previous,patch);
 context:=private.authorization_work_reports_context(_actor,_company);
 IF context IS NOT NULL THEN
  assignment:=private.authorization_field_assignment(_company,_actor,_order);
  IF NOT coalesce((assignment->>'assigned')::boolean,false)
   AND NOT(private.authorization_work_report_office_eligible(_company,_actor,'company') AND public.has_permission_for_company(_actor,'can_edit_orders',_company)) THEN
   RAISE EXCEPTION 'Assegnazione del rapportino non più disponibile.' USING ERRCODE='42501';END IF;
 END IF;
 PERFORM private.authorization_work_report_assert(_actor,previous,proposed,operation);
 IF operation='INSERT' THEN
  SELECT string_agg(format('%I',key),',' ORDER BY key),string_agg(format('r.%I',key),',' ORDER BY key) INTO columns,values_sql FROM jsonb_object_keys(patch)key;
  EXECUTE format('INSERT INTO public.campo_rapportini(%s) SELECT %s FROM jsonb_populate_record(NULL::public.campo_rapportini,$1)r RETURNING id',columns,values_sql)
   INTO confirmed USING patch;
 ELSE
  SELECT string_agg(format('%1$I=r.%1$I',key),',' ORDER BY key) INTO columns FROM jsonb_object_keys(patch)key;
  EXECUTE format('UPDATE public.campo_rapportini t SET %s FROM jsonb_populate_record(NULL::public.campo_rapportini,$1)r WHERE t.id=$2 RETURNING t.id',columns)
   INTO confirmed USING patch,_id;
 END IF;
 IF confirmed IS NULL THEN RAISE EXCEPTION 'Salvataggio del rapportino non confermato.' USING ERRCODE='PT409';END IF;
 RETURN jsonb_build_object('id',confirmed);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_work_report_whatsapp_save(uuid,uuid,uuid,uuid,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_work_report_whatsapp_save(uuid,uuid,uuid,uuid,timestamptz,jsonb) TO service_role;
COMMIT;
