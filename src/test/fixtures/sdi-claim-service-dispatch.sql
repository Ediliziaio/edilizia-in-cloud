-- Snapshot DDL del 3 dicembre: nessun documento o dato aziendale.
CREATE OR REPLACE FUNCTION public.claim_documento_per_invio(p_documento_id uuid)
 RETURNS TABLE(claimed boolean, previous_stato text, current_stato text)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN QUERY SELECT * FROM public.commercial_guard_rpc_526770($1);RETURN; END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN QUERY SELECT * FROM private.commercial_rls_rpc_526770($1); RETURN; ELSE RETURN QUERY SELECT * FROM public.commercial_guard_rpc_526770($1);RETURN; END IF;END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_526770(p_documento_id uuid)
 RETURNS TABLE(claimed boolean, previous_stato text, current_stato text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_stato text;
  v_sdi_id text;
  v_sdi_stato text;
  v_mai_trasmessa boolean;
  v_scartata boolean;
BEGIN
  -- [audit sicurezza 2026-08-27] guardia anti cross-tenant
  IF (SELECT x.company_id FROM public.documenti_fiscali x WHERE x.id = p_documento_id) IS NOT NULL
     AND NOT public.user_can_access_company((SELECT x.company_id FROM public.documenti_fiscali x WHERE x.id = p_documento_id)) THEN
    RAISE EXCEPTION 'accesso negato: azienda non consentita' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.documenti_fiscali x WHERE x.id = p_documento_id)
     AND NOT public.puo_gestire_documento_fiscale(
           (SELECT x.company_id FROM public.documenti_fiscali x WHERE x.id = p_documento_id),
           (SELECT x.tipo FROM public.documenti_fiscali x WHERE x.id = p_documento_id)) THEN
    RAISE EXCEPTION 'Non hai il permesso di inviare documenti fiscali (serve «Fatturazione»).' USING ERRCODE = '42501';
  END IF;

  SELECT d.stato, d.sdi_id_trasmissione, d.sdi_stato
    INTO v_stato, v_sdi_id, v_sdi_stato
    FROM public.documenti_fiscali d
   WHERE d.id = p_documento_id AND d.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text; RETURN;
  END IF;

  v_sdi_stato := upper(coalesce(v_sdi_stato, ''));
  -- In carico allo SDI, consegnata, messa a disposizione, accettata o
  -- rifiutata dall'ente: la trasmissione è chiusa, un nuovo invio sarebbe un
  -- doppione. Per correggerla c'è la nota di credito.
  IF v_sdi_stato IN ('AT', 'RC', 'MC', 'DT', 'EC', 'EC01', 'EC02') THEN
    RETURN QUERY SELECT false, v_stato, v_stato; RETURN;
  END IF;

  v_mai_trasmessa := coalesce(v_sdi_id, '') = '' AND v_sdi_stato = '';
  v_scartata := v_sdi_stato = 'NS';

  IF v_stato IN ('emessa', 'rifiutata', 'scartata')
     OR ((v_mai_trasmessa OR v_scartata) AND v_stato IN ('pagata', 'parzialmente_pagata')) THEN
    UPDATE public.documenti_fiscali SET stato = 'in_invio', updated_at = now() WHERE id = p_documento_id;
    RETURN QUERY SELECT true, v_stato, 'in_invio'::text;
  ELSE
    RETURN QUERY SELECT false, v_stato, v_stato;
  END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_526770(p_documento_id uuid)
 RETURNS TABLE(claimed boolean, previous_stato text, current_stato text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN QUERY SELECT * FROM private.commercial_raw_rpc_526770($1); RETURN; END $function$
;
