-- Il numero dei messaggi non letti per chi ha aree riservate: 1,7 secondi, chiesto di continuo (29/12/2026).
-- 1. Il permesso si controllava su tutti i messaggi WhatsApp mai arrivati, anche quelli letti da mesi, che non
--    possono cambiare il conteggio: nell'azienda più grande 2.353 controlli per zero messaggi da leggere. Ora una
--    funzione interna trova prima quelli arrivati dopo l'ultima lettura, poi le regole di accesso di chi legge
--    decidono come prima quali contano.
-- 2. Nelle conversazioni il numero si ripuliva dentro il confronto coi contatti: sotto le regole di accesso l'indice
--    sul telefono non si poteva usare e ogni messaggio rileggeva i contatti. Ora il numero è già pronto.
-- Stesse regole, stesso conteggio. Nessun dato viene scritto.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- p_letto: ultima lettura per conversazione, «contatto:<id>» o «cliente:<id>», così come la vede chi chiama.
-- Dà solo id. Nel dubbio un messaggio resta nell'elenco: chi legge lo ricontrolla comunque.
CREATE OR REPLACE FUNCTION private.whatsapp_arrivo_da_leggere(p_company uuid, p_letto jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_ids uuid[]; v_letto jsonb := coalesce(p_letto, '{}'::jsonb);
BEGIN
  -- La stessa condizione che ogni riga deve comunque superare nelle regole della tabella.
  IF private.commercial_member(auth.uid(), p_company) IS NOT TRUE THEN RETURN '{}'; END IF;
  WITH arrivo AS MATERIALIZED (
    SELECT w.id, w.contact_id, w.created_at, public.telefono_chiave(w.from_phone) AS chiave
      FROM public.whatsapp_messages w WHERE w.company_id = p_company AND w.direction = 'inbound'
  ), clienti AS MATERIALIZED (
    SELECT public.telefono_chiave(p.phone) AS chiave,
           min(coalesce((v_letto->>('cliente:' || p.id))::timestamptz, '-infinity')) AS letto
      FROM public.profiles p WHERE p.company_id = p_company AND p.customer_type IS NOT NULL GROUP BY 1
  )
  SELECT array_agg(a.id) INTO v_ids FROM arrivo a
   WHERE a.contact_id IS NULL
      OR a.created_at > coalesce((v_letto->>('contatto:' || a.contact_id))::timestamptz, '-infinity')
      OR EXISTS (SELECT 1 FROM clienti k WHERE k.chiave = a.chiave AND a.created_at > k.letto);
  RETURN coalesce(v_ids, '{}');
END $function$;
REVOKE ALL ON FUNCTION private.whatsapp_arrivo_da_leggere(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.whatsapp_arrivo_da_leggere(uuid, jsonb) TO authenticated;

DO $migrazione$
DECLARE
  f oid := to_regprocedure('private.commercial_rls_rpc_' || to_regprocedure('public.conversazioni_non_lette(uuid)')::oid || '(uuid)');
  corpo text;
  nuovo text;
  prima_wa constant text := $sql$WITH wa_arrivo AS MATERIALIZED (
    SELECT w.* FROM public.whatsapp_messages w WHERE w.company_id = p_company_id AND w.direction = 'inbound'
  ), msg AS ($sql$;
  dopo_wa constant text := $sql$WITH wa_arrivo AS MATERIALIZED (
    SELECT w.* FROM public.whatsapp_messages w WHERE w.company_id = p_company_id AND w.direction = 'inbound'
       AND w.id = ANY ((SELECT private.whatsapp_arrivo_da_leggere(p_company_id, (
             SELECT jsonb_object_agg(l.entita_tipo || ':' || l.entita_id, l.last_read_at) FROM public.conversazioni l
              WHERE l.company_id = p_company_id AND l.entita_tipo IN ('contatto', 'cliente') AND l.last_read_at IS NOT NULL)))::uuid[])
  ), mm_arrivo AS MATERIALIZED (
    SELECT x.id, x.sender_type, x.content, x.transcription, x.media_url, x.created_at, c.company_id AS conv_company_id,
           c.phone_number AS conv_phone, regexp_replace(COALESCE(c.phone_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text) AS conv_numero
      FROM public.messaging_messages x JOIN public.messaging_conversations c ON c.id = x.conversation_id
     WHERE c.company_id = p_company_id AND x.sender_type = 'contact'
  ), msg AS ($sql$;
  prima_mm constant text := $sql$FROM messaging_messages mm
     JOIN messaging_conversations mc ON mc.id = mm.conversation_id
     JOIN marketing_contacts ct ON ct.company_id = mc.company_id AND ct.telefono_normalized IS NOT NULL AND ct.telefono_normalized = regexp_replace(COALESCE(mc.phone_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text)$sql$;
  dopo_mm constant text := $sql$FROM mm_arrivo mm
     CROSS JOIN LATERAL (SELECT mm.conv_company_id AS company_id, mm.conv_phone AS phone_number) mc
     JOIN marketing_contacts ct ON ct.company_id = mc.company_id AND ct.telefono_normalized = mm.conv_numero$sql$;
BEGIN
  IF f IS NULL THEN RAISE EXCEPTION 'Funzione dei messaggi non letti non trovata'; END IF;
  SELECT prosrc INTO corpo FROM pg_proc WHERE oid = f;
  IF strpos(corpo, 'whatsapp_arrivo_da_leggere') > 0 THEN RETURN; END IF;
  IF (length(corpo) - length(replace(corpo, prima_wa, ''))) <> length(prima_wa)
     OR (length(corpo) - length(replace(corpo, prima_mm, ''))) <> length(prima_mm) THEN
    RAISE EXCEPTION 'Il conteggio dei messaggi non letti è cambiato: rivedere la migrazione';
  END IF;
  nuovo := replace(replace(corpo, prima_wa, dopo_wa), prima_mm, dopo_mm);
  EXECUTE replace(pg_get_functiondef(f), corpo, nuovo);
END
$migrazione$;
