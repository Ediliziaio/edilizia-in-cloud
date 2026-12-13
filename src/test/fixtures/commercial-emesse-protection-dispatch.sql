-- LIVE DDL snapshot2026-12-03. No fiscal documents or customer data.
CREATE OR REPLACE FUNCTION public.documenti_fiscali_proteggi_emessi()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_consentiti text[] := public.documento_fiscale_campi_modificabili();
  -- Ciò che identifica una fattura scartata: per rimandarla resta com'era.
  v_fissi_scartata text[] := ARRAY['id', 'company_id', 'tipo', 'numero', 'numero_progressivo',
                                   'anno', 'serie', 'data_emissione', 'created_at'];
  v_scartata   boolean := false;
  -- Emessa ma mai uscita: si corregge come una scartata (16/11/2026).
  v_mai_uscita boolean := false;
  v_correggibile boolean := false;
  v_prima      jsonb;
  v_dopo       jsonb;
  v_campo      text;
  v_violati    text[] := '{}';
  v_toccati    text[] := '{}';
  v_diff       jsonb  := '{}'::jsonb;
  v_motivo     text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF public.documento_fiscale_e_immutabile(OLD.tipo, OLD.stato) THEN
      -- Il consiglio dipende dallo stato: a un documento gia' annullato non
      -- si puo' dire "annullalo".
      IF OLD.stato = 'annullata' THEN
        v_motivo := format(
          'Un documento %s annullato non si cancella: la conservazione è obbligatoria anche per i documenti annullati. Resta nello storico.',
          OLD.tipo);
      ELSE
        v_motivo := format(
          'Un documento %s in stato "%s" non si cancella: la conservazione è obbligatoria. Se non vale più, annullalo: resterà nello storico come annullato.',
          OLD.tipo, OLD.stato);
      END IF;
      RAISE LOG 'documenti_fiscali: DELETE rifiutata su % (% %) da % / %',
        OLD.id, OLD.tipo, OLD.stato, coalesce(auth.uid()::text,'—'), current_user;
      RAISE EXCEPTION '%', v_motivo USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- L'esito dello SDI lo scrivono solo le funzioni del sistema (invia-sdi,
  -- sdi-stato-tick, sdi-webhook, con la chiave di servizio), mai un utente:
  -- è l'esito a dire se una fattura è stata scartata, e quindi se si può
  -- correggere. Senza questo, scrivere «NS» a mano bastava a riaprire una
  -- fattura consegnata.
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon')
     AND (NEW.sdi_stato IS DISTINCT FROM OLD.sdi_stato
          OR NEW.sdi_id_trasmissione IS DISTINCT FROM OLD.sdi_id_trasmissione
          OR NEW.sdi_identificativo IS DISTINCT FROM OLD.sdi_identificativo
          OR NEW.sdi_notifica_tipo IS DISTINCT FROM OLD.sdi_notifica_tipo
          OR NEW.sdi_data_consegna IS DISTINCT FROM OLD.sdi_data_consegna) THEN
    RAISE EXCEPTION 'Lo stato della fattura allo SDI lo aggiorna il sistema, non si scrive a mano.'
      USING ERRCODE = '42501';
  END IF;

  -- Bozza di un documento che va allo SDI (24/09/2026): stato e numero li
  -- cambia solo documento_emetti, che controlla date e numerazione. Eliminarla
  -- (annullata) resta possibile. Prima bastava una patch qualunque.
  IF OLD.stato = 'bozza'
     AND OLD.tipo IN ('fattura','fattura_pa','nota_credito','nota_debito','autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue')
     AND coalesce(current_setting('fatturazione.emissione', true), '') <> 'on' THEN
    IF NEW.stato NOT IN ('bozza', 'annullata') THEN
      RAISE EXCEPTION 'Per emettere il documento usa «Emetti»: il numero e i controlli sulla data si fanno lì. Se il pulsante non c''è, ricarica la pagina.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.numero IS DISTINCT FROM OLD.numero
       OR NEW.numero_progressivo IS DISTINCT FROM OLD.numero_progressivo
       OR NEW.anno IS DISTINCT FROM OLD.anno THEN
      RAISE EXCEPTION 'Il numero di una fattura lo assegna l''emissione, non si scrive a mano.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Una bozza finita nel cestino torna bozza: lo fa solo documento_ripristina.
  IF OLD.stato = 'annullata' AND NEW.stato = 'bozza'
     AND coalesce(current_setting('fatturazione.ripristino', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  IF NOT public.documento_fiscale_e_immutabile(OLD.tipo, OLD.stato) THEN
    RETURN NEW;
  END IF;

  -- Scartata dallo SDI (NS): per l'Agenzia non è mai stata emessa, si corregge
  -- e si rimanda con lo stesso numero e la stessa data (circ. 13/E/2018).
  v_scartata := upper(coalesce(OLD.sdi_stato, '')) = 'NS'
                AND OLD.stato NOT IN ('annullata', 'stornata');
  -- Emessa e mai uscita di qui: niente SDI, niente incassi, nessuna nota che la cita,
  -- nessuna email al cliente. Si corregge tenendo numero e data (16/11/2026).
  v_mai_uscita := case when OLD.tipo='ddt' then false else public.documento_fattura_mai_uscita(OLD) end;
  v_correggibile := v_scartata OR v_mai_uscita;

  -- Annullarla (26/11/2026): il numero torna alla serie, quindi al suo posto va il
  -- segnaposto «Bozza …». E' l'unico campo in piu' che si apre, e solo dentro
  -- documento_elimina_bozza: stato e deleted_at sono gia' modificabili.
  IF v_mai_uscita
     AND coalesce(current_setting('fatturazione.annullamento', true), '') = 'on'
     AND NEW.stato = 'annullata'
     AND NEW.deleted_at IS NOT NULL
     AND NEW.numero LIKE 'Bozza %' THEN
    v_consentiti := v_consentiti || 'numero'::text;
  END IF;

  v_prima := to_jsonb(OLD);
  v_dopo  := to_jsonb(NEW);

  FOR v_campo IN SELECT jsonb_object_keys(v_dopo) LOOP
    IF v_prima -> v_campo IS DISTINCT FROM v_dopo -> v_campo THEN
      v_toccati := v_toccati || v_campo;
      v_diff := v_diff || jsonb_build_object(v_campo, jsonb_build_object(
        'prima', left(coalesce(v_prima ->> v_campo, ''), 500),
        'dopo',  left(coalesce(v_dopo  ->> v_campo, ''), 500)
      ));
      IF NOT (v_campo = ANY(v_consentiti))
         AND NOT (v_correggibile AND NOT (v_campo = ANY(v_fissi_scartata))) THEN
        v_violati := v_violati || v_campo;
      END IF;
    END IF;
  END LOOP;

  IF NEW.stato = 'bozza' AND OLD.stato IS DISTINCT FROM 'bozza' THEN
    -- ::text obbligatorio: `text[] || 'letterale'` viene risolto come
    -- concatenazione fra array, il letterale viene letto come array literal e
    -- salta fuori un 22P02 al posto del messaggio giusto.
    v_violati := v_violati || 'stato→bozza'::text;
  END IF;

  IF cardinality(v_violati) > 0 THEN
    IF v_mai_uscita THEN
      v_motivo := format(
        'Fattura n. %s: non è ancora uscita, quindi il contenuto si corregge — ma numero e data restano quelli (%s).',
        OLD.numero, array_to_string(v_violati, ', '));
    ELSIF v_scartata THEN
      v_motivo := format(
        'Fattura n. %s scartata dallo SDI: si corregge e si rimanda con lo stesso numero e la stessa data (circolare 13/E del 2018), quindi non si possono cambiare %s.',
        OLD.numero, array_to_string(v_violati, ', '));
    ELSE
      v_motivo := format(
        'Documento %s n. %s in stato "%s": non si possono modificare %s. Per correggerlo emetti una nota di credito.',
        OLD.tipo, OLD.numero, OLD.stato, array_to_string(v_violati, ', '));
    END IF;

    RAISE LOG 'documenti_fiscali: UPDATE rifiutata su % (% n.% %) campi=% da % / %',
      OLD.id, OLD.tipo, OLD.numero, OLD.stato,
      array_to_string(v_violati, ','), coalesce(auth.uid()::text,'—'), current_user;

    RAISE EXCEPTION '%', v_motivo USING ERRCODE = '42501';
  END IF;

  IF cardinality(v_toccati) > 0
     AND v_toccati <> ARRAY['updated_at']::text[] THEN
    INSERT INTO public.documenti_fiscali_storico (
      documento_id, company_id, operazione, esito,
      stato_prima, stato_dopo, campi, differenze
    ) VALUES (
      OLD.id, OLD.company_id, 'update', 'applicata',
      OLD.stato, NEW.stato, v_toccati, v_diff
    );
  END IF;

  RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.documento_fattura_mai_uscita(p_doc documenti_fiscali)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_1425278($1); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_1425278($1); ELSE RETURN public.commercial_guard_rpc_1425278($1); END IF;END $function$
;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1425278(p_doc documenti_fiscali)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    p_doc.tipo = any (array['fattura','fattura_pa','nota_credito','nota_debito','autofattura',
                            'fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero',
                            'integrazione_beni_ue','integrazione_beni_extra_ue'])
    and p_doc.stato = 'emessa'
    and p_doc.sdi_id_trasmissione is null
    and coalesce(p_doc.sdi_stato, '') = ''
    and p_doc.sdi_identificativo is null
    and coalesce(p_doc.importo_pagato, 0) = 0
    and p_doc.pagato_at is null
    and not exists (select 1 from public.documenti_fiscali n
                     where n.documento_correlato_id = p_doc.id and n.deleted_at is null
                       and n.stato <> 'annullata')
    and not exists (select 1 from public.billing_sync_log l
                     where l.company_id = p_doc.company_id and l.provider = 'email' and l.status = 'success'
                       and (l.documento_fiscale_id = p_doc.id or l.invoice_id = p_doc.id))
    and not exists (select 1 from public.email_delivery_log l
                     where l.company_id = p_doc.company_id and l.template_type = 'documento_send'
                       and l.metadata->>'documento_id' = p_doc.id::text
                       and l.status in ('sent','delivered','bounced'))
    and not exists (select 1 from private.documento_email_richieste r
                     where r.company_id = p_doc.company_id and r.documento_id = p_doc.id
                       and r.stato = 'inviato'),
    false);
$function$
;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1425278(p_doc documenti_fiscali)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(
    p_doc.tipo = any (array['fattura','fattura_pa','nota_credito','nota_debito','autofattura',
                            'fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero',
                            'integrazione_beni_ue','integrazione_beni_extra_ue'])
    and p_doc.stato = 'emessa'
    and p_doc.sdi_id_trasmissione is null
    and coalesce(p_doc.sdi_stato, '') = ''
    and p_doc.sdi_identificativo is null
    and coalesce(p_doc.importo_pagato, 0) = 0
    and p_doc.pagato_at is null
    and not exists (select 1 from public.documenti_fiscali n
                     where n.documento_correlato_id = p_doc.id and n.deleted_at is null
                       and n.stato <> 'annullata')
    and not exists (select 1 from public.billing_sync_log l
                     where l.company_id = p_doc.company_id and l.provider = 'email' and l.status = 'success'
                       and (l.documento_fiscale_id = p_doc.id or l.invoice_id = p_doc.id))
    and not exists (select 1 from public.email_delivery_log l
                     where l.company_id = p_doc.company_id and l.template_type = 'documento_send'
                       and l.metadata->>'documento_id' = p_doc.id::text
                       and l.status in ('sent','delivered','bounced'))
    and not exists (select 1 from private.documento_email_richieste r
                     where r.company_id = p_doc.company_id and r.documento_id = p_doc.id
                       and r.stato = 'inviato'),
    false);
$function$
;
-- Canonical conditional-invoker guard emitted by factory249.
CREATE FUNCTION public.commercial_guard_rpc_1425278(p_doc public.documenti_fiscali)RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$BEGIN PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]);RETURN private.commercial_raw_rpc_1425278($1);END $$;
REVOKE ALL ON FUNCTION private.commercial_raw_rpc_1425278(public.documenti_fiscali),private.commercial_rls_rpc_1425278(public.documenti_fiscali),public.documenti_fiscali_proteggi_emessi()FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_1425278(public.documenti_fiscali)TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.documento_fattura_mai_uscita(public.documenti_fiscali),public.commercial_guard_rpc_1425278(public.documenti_fiscali)FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.documento_fattura_mai_uscita(public.documenti_fiscali),public.commercial_guard_rpc_1425278(public.documenti_fiscali)TO authenticated,service_role;
CREATE TRIGGER trg_documenti_fiscali_proteggi_emessi BEFORE UPDATE OR DELETE ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION public.documenti_fiscali_proteggi_emessi();
