-- Gli interni sono alias vocali dell'assistente, mai numeri forniti dal chiamante.
-- Il client può solo rinnovare una presenza già accesa, mai riattivare un'altra scheda.
CREATE FUNCTION public.centralino_battito(p_company uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM public.assert_company_access(p_company);
 UPDATE public.operatori_presenza SET ultimo_segnale=now()
 WHERE company_id=p_company AND user_id=auth.uid() AND disponibile;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.centralino_battito(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.centralino_battito(uuid) TO authenticated;

CREATE FUNCTION public.fish_route_operator(p_company uuid,p_agent uuid,p_session text,p_phone text,p_name text,p_summary text,p_context jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
 cfg jsonb; destinations jsonb; members jsonb; ext text:=nullif(trim(p_context->>'interno'),'');
 fixed_phone text; old_pass public.passaggi_chiamata; candidate record; pass uuid;
 result_reason text; previous boolean; requested_user text;
BEGIN
 IF jsonb_typeof(p_context) IS DISTINCT FROM 'object' OR p_context->>'provider' IS DISTINCT FROM 'fish_audio'
 OR octet_length(p_context::text)>12000 OR nullif(trim(p_session),'') IS NULL OR length(p_session)>256
 THEN RAISE EXCEPTION 'Contesto non valido'; END IF;
 SELECT a.tools_config,b.transfer_destinations INTO cfg,destinations
 FROM public.ai_fish_agents b JOIN public.ai_agents_v2 a ON a.id=b.agent_id AND a.company_id=b.company_id
 WHERE b.company_id=p_company AND b.agent_id=p_agent AND b.enabled AND b.published AND a.stato='attivo'
 AND a.tools_config#>>'{system_tools,transfer_number}'='true' AND a.tools_config->>'voice_provider'='fish_audio';
 IF jsonb_typeof(destinations) IS DISTINCT FROM 'array' OR jsonb_array_length(destinations)=0 THEN
  RETURN jsonb_build_object('trovato',false,'motivo','non_configurato','risposta','Nessuna destinazione abilitata. Proponi un richiamo.');
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company::text||':fish-transfer:'||p_session,0));
 SELECT * INTO old_pass FROM public.passaggi_chiamata WHERE company_id=p_company AND conversation_id='fish:'||p_session ORDER BY creato_il DESC LIMIT 1;
 previous:=FOUND;
 IF previous AND (old_pass.stato IS DISTINCT FROM 'in_attesa' OR old_pass.chiuso_il IS NOT NULL OR old_pass.creato_il<=now()-interval '2 minutes'
 OR old_pass.contesto_ai->>'routing_agent' IS DISTINCT FROM p_agent::text OR old_pass.contesto_ai->>'interno' IS DISTINCT FROM ext) THEN
   RETURN jsonb_build_object('trovato',false,'motivo','gia_gestito','risposta','Tentativo già gestito. Non ripetere il trasferimento. Proponi un richiamo.');
 END IF;
 IF cfg#>>'{fish,routing}'='first_available' THEN
  members:=nullif(cfg#>'{fish,routing_member_ids}','null'::jsonb);
  IF NOT public.fish_operator_window_open(cfg->'fish',now()) THEN result_reason:='fuori_orario'; END IF;
  IF ext IS NOT NULL THEN
   SELECT min(key) INTO requested_user FROM jsonb_each_text(coalesce(cfg#>'{fish,routing_extensions}','{}'::jsonb))
    WHERE value=ext AND ext ~ '^[1-9][0-9]{1,4}$' HAVING count(*)=1;
   IF requested_user IS NULL THEN result_reason:='interno_non_disponibile'; END IF;
  END IF;
 ELSE
  fixed_phone:=public.fish_customer_phone(cfg#>>'{trasferimento,numero}','IT');
  IF fixed_phone IS NULL OR ext IS NOT NULL THEN result_reason:='interno_non_disponibile'; END IF;
 END IF;
 IF result_reason IS NULL THEN
  -- Nessun recapito ambiguo, nessun altro collega quando viene richiesto un interno.
  SELECT op.user_id, d.value->>'phone_number' AS phone, d.value->>'label' AS label,
    trim(concat_ws(' ',p.first_name,p.last_name)) AS name INTO candidate
  FROM public.operatori_presenza op
  JOIN public.profiles p ON p.company_id=op.company_id AND p.id=op.user_id AND p.deleted_at IS NULL
  CROSS JOIN LATERAL jsonb_array_elements(destinations) d(value)
  WHERE op.company_id=p_company AND op.disponibile AND op.ultimo_segnale>now()-interval '3 minutes'
  AND d.value->>'phone_number'=public.fish_customer_phone(op.telefono,'IT')
  AND d.value->>'phone_number' ~ '^[+][1-9][0-9]{6,14}$' AND nullif(d.value->>'label','') IS NOT NULL
  AND (fixed_phone IS NULL OR d.value->>'phone_number'=fixed_phone)
  AND (members IS NULL OR (jsonb_typeof(members)='array' AND members ? op.user_id::text))
  AND (fixed_phone IS NOT NULL OR cfg#>>ARRAY['fish','routing_extensions',op.user_id::text] IS NULL
    OR d.value->>'label'='Interno '||(cfg#>>ARRAY['fish','routing_extensions',op.user_id::text]))
  AND (requested_user IS NULL OR requested_user=op.user_id::text)
  AND d.value->>'phone_number' IS DISTINCT FROM public.fish_customer_phone(p_phone,'IT')
  AND (NOT previous OR (op.user_id=old_pass.operatore_id AND old_pass.contesto_ai->>'routing_label'=d.value->>'label'
    AND old_pass.contesto_ai->>'routing_phone_hash'=encode(sha256(convert_to(d.value->>'phone_number','UTF8')),'hex')))
  AND (previous OR op.occupato_fino_a IS NULL OR op.occupato_fino_a<now())
  AND NOT EXISTS(SELECT 1 FROM public.operatori_presenza dup WHERE dup.company_id=p_company AND dup.user_id<>op.user_id
    AND public.fish_customer_phone(dup.telefono,'IT')=d.value->>'phone_number')
  AND NOT EXISTS(SELECT 1 FROM public.passaggi_chiamata busy WHERE busy.company_id=p_company AND busy.operatore_id=op.user_id
    AND busy.chiuso_il IS NULL AND (busy.stato='risposto' AND busy.contesto_ai->>'provider'='fish_audio'
    OR busy.stato='in_attesa' AND busy.creato_il>now()-interval '2 minutes' AND busy.id IS DISTINCT FROM old_pass.id))
  ORDER BY CASE WHEN cfg#>>'{fish,routing_strategy}'='priority' AND members IS NOT NULL
   THEN array_position(ARRAY(SELECT jsonb_array_elements_text(members)),op.user_id::text) END,
   op.ultimo_passaggio_at NULLS FIRST,op.ultimo_segnale DESC,op.user_id LIMIT 1 FOR UPDATE OF op SKIP LOCKED;
  IF FOUND THEN
   IF NOT previous THEN
    UPDATE public.operatori_presenza SET occupato_fino_a=now()+interval '2 minutes',ultimo_passaggio_at=now(),aggiornato_il=now()
    WHERE company_id=p_company AND user_id=candidate.user_id;
    INSERT INTO public.passaggi_chiamata(company_id,operatore_id,nome_cliente,telefono_cliente,riassunto,stato,conversation_id,contesto_ai)
    VALUES(p_company,candidate.user_id,p_name,p_phone,p_summary,'in_attesa','fish:'||p_session,
      p_context||jsonb_build_object('routing_agent',p_agent,'routing_label',candidate.label,'routing_phone_hash',encode(sha256(convert_to(candidate.phone,'UTF8')),'hex'),'interno',ext)) RETURNING id INTO pass;
   ELSE pass:=old_pass.id; END IF;
   RETURN jsonb_build_object('trovato',true,'operatore',coalesce(nullif(candidate.name,''),'Collega'),'destinazione',candidate.label,
    'numero_operatore',candidate.phone,'passaggio_id',pass,'contesto_ai',coalesce(old_pass.contesto_ai,p_context)-'routing_phone_hash',
    'risposta','Tenta solo il passaggio assistito autorizzato. Attendi conferma. Se fallisce, proponi un richiamo.');
  END IF;
  result_reason:=CASE WHEN ext IS NULL THEN 'nessun_libero' ELSE 'interno_non_disponibile' END;
 END IF;
 IF NOT previous THEN
  INSERT INTO public.passaggi_chiamata(company_id,nome_cliente,telefono_cliente,riassunto,stato,conversation_id,contesto_ai)
  VALUES(p_company,p_name,p_phone,p_summary,'persa','fish:'||p_session,p_context||jsonb_build_object('motivo',result_reason,'routing_agent',p_agent))
  RETURNING id INTO pass;
 ELSE pass:=old_pass.id; END IF;
 RETURN jsonb_build_object('trovato',false,'motivo',result_reason,'passaggio_id',pass,
 'risposta','Passaggio non disponibile. Non trasferire ad altri. Proponi un richiamo senza promettere tempi.');
END $$;
REVOKE ALL ON FUNCTION public.fish_route_operator(uuid,uuid,text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fish_route_operator(uuid,uuid,text,text,text,text,jsonb) TO service_role;
