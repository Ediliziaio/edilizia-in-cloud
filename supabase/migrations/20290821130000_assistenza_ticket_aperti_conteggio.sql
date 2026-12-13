-- Assistenza da WhatsApp (07/12/2026): «ticket aperti» contava anche i 24 chiusi (escludeva solo «risolto»)
-- e gli «urgenti» cercavano priority = 'urgente', che i ticket non usano. Stati chiusi come TICKET_STATI_CHIUSI
-- (src/types/tickets.ts): preventivo_rifiutato, risolto, chiuso, annullato. Urgente = priorità alta.

-- Il nome dei due involucri è commercial_{rls,raw}_rpc_<OID di public.silvio_tool_manutenzione_overview(uuid)>:
-- l'OID dipende dal database (in produzione 164049), quindi si calcola. Scritto a mano, su un database
-- ricostruito dalle migrazioni creava due funzioni orfane e lasciava il conteggio vecchio.
DO $migr$
DECLARE
  n oid := 'public.silvio_tool_manutenzione_overview(uuid)'::regprocedure::oid;
  k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['rls','raw'] LOOP
    IF to_regprocedure(format('private.commercial_%s_rpc_%s(uuid)', k, n)) IS NULL THEN
      RAISE EXCEPTION 'Involucro % di silvio_tool_manutenzione_overview mancante (OID %)', k, n USING ERRCODE = '55000';
    END IF;
  END LOOP;
  EXECUTE replace($def$
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_@ID@(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._solo_ufficio();
  PERFORM public.assert_company_access(p_company_id);
  RETURN (

  SELECT jsonb_build_object(
    'ticket', jsonb_build_object(
      'aperti',          (SELECT count(*) FROM public.tickets t WHERE t.company_id = p_company_id AND t.status::text NOT IN ('preventivo_rifiutato','risolto','chiuso','annullato')),
      'in_lavorazione',  (SELECT count(*) FROM public.tickets t WHERE t.company_id = p_company_id AND t.status = 'in_lavorazione'),
      'urgenti',         (SELECT count(*) FROM public.tickets t WHERE t.company_id = p_company_id AND t.status::text NOT IN ('preventivo_rifiutato','risolto','chiuso','annullato') AND (t.priorita = 'alta' OR t.priority::text IN ('alta','urgente'))),
      'lista', COALESCE((
        SELECT jsonb_agg(x) FROM (
          SELECT t.id,
                 COALESCE(NULLIF(t.titolo, ''), t.subject)            AS titolo,
                 t.status::text                                       AS stato,
                 COALESCE(NULLIF(t.priorita, ''), t.priority::text)   AS priorita,
                 NULLIF(trim(concat(p.first_name, ' ', p.last_name)), '') AS cliente,
                 t.data_intervento_prevista                          AS data_prevista,
                 t.created_at
            FROM public.tickets t
            LEFT JOIN public.profiles p ON p.id = t.customer_id
           WHERE t.company_id = p_company_id AND t.status::text NOT IN ('preventivo_rifiutato','risolto','chiuso','annullato')
           ORDER BY ((t.priorita = 'alta' OR t.priority::text IN ('alta','urgente'))) DESC, t.created_at DESC
           LIMIT 15
        ) x
      ), '[]'::jsonb)
    ),
    'contratti_in_scadenza', COALESCE((
      SELECT jsonb_agg(x) FROM (
        SELECT c.id,
               c.nome_contratto AS nome,
               NULLIF(trim(concat(p.first_name, ' ', p.last_name)), '') AS cliente,
               c.data_scadenza,
               c.importo_canone,
               (c.data_scadenza - CURRENT_DATE) AS giorni_alla_scadenza
          FROM public.contratti_manutenzione c
          LEFT JOIN public.profiles p ON p.id = c.customer_id
         WHERE c.company_id = p_company_id
           AND c.data_scadenza IS NOT NULL
           AND c.data_scadenza BETWEEN CURRENT_DATE - 7 AND CURRENT_DATE + 90
           AND COALESCE(lower(c.stato), 'attivo') NOT IN ('cessato', 'annullato', 'disdetto', 'chiuso')
         ORDER BY c.data_scadenza ASC
         LIMIT 15
      ) x
    ), '[]'::jsonb),
    'garanzie_in_scadenza', COALESCE((
      SELECT jsonb_agg(x) FROM (
        SELECT i.id,
               NULLIF(trim(concat_ws(' ', i.tipo_impianto, i.marca, i.modello)), '') AS impianto,
               NULLIF(trim(concat(p.first_name, ' ', p.last_name)), '') AS cliente,
               i.garanzia_scadenza,
               (i.garanzia_scadenza - CURRENT_DATE) AS giorni_alla_scadenza
          FROM public.impianti_cliente i
          LEFT JOIN public.profiles p ON p.id = i.customer_id
         WHERE i.company_id = p_company_id
           AND COALESCE(i.attivo, true) = true
           AND i.garanzia_scadenza IS NOT NULL
           AND i.garanzia_scadenza BETWEEN CURRENT_DATE - 7 AND CURRENT_DATE + 90
         ORDER BY i.garanzia_scadenza ASC
         LIMIT 15
      ) x
    ), '[]'::jsonb)
  )
);
END;
$function$;
$def$, '@ID@', n::text);
  EXECUTE replace($def$
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_@ID@(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._solo_ufficio();
  PERFORM public.assert_company_access(p_company_id);
  RETURN (

  SELECT jsonb_build_object(
    'ticket', jsonb_build_object(
      'aperti',          (SELECT count(*) FROM public.tickets t WHERE t.company_id = p_company_id AND t.status::text NOT IN ('preventivo_rifiutato','risolto','chiuso','annullato')),
      'in_lavorazione',  (SELECT count(*) FROM public.tickets t WHERE t.company_id = p_company_id AND t.status = 'in_lavorazione'),
      'urgenti',         (SELECT count(*) FROM public.tickets t WHERE t.company_id = p_company_id AND t.status::text NOT IN ('preventivo_rifiutato','risolto','chiuso','annullato') AND (t.priorita = 'alta' OR t.priority::text IN ('alta','urgente'))),
      'lista', COALESCE((
        SELECT jsonb_agg(x) FROM (
          SELECT t.id,
                 COALESCE(NULLIF(t.titolo, ''), t.subject)            AS titolo,
                 t.status::text                                       AS stato,
                 COALESCE(NULLIF(t.priorita, ''), t.priority::text)   AS priorita,
                 NULLIF(trim(concat(p.first_name, ' ', p.last_name)), '') AS cliente,
                 t.data_intervento_prevista                          AS data_prevista,
                 t.created_at
            FROM public.tickets t
            LEFT JOIN public.profiles p ON p.id = t.customer_id
           WHERE t.company_id = p_company_id AND t.status::text NOT IN ('preventivo_rifiutato','risolto','chiuso','annullato')
           ORDER BY ((t.priorita = 'alta' OR t.priority::text IN ('alta','urgente'))) DESC, t.created_at DESC
           LIMIT 15
        ) x
      ), '[]'::jsonb)
    ),
    'contratti_in_scadenza', COALESCE((
      SELECT jsonb_agg(x) FROM (
        SELECT c.id,
               c.nome_contratto AS nome,
               NULLIF(trim(concat(p.first_name, ' ', p.last_name)), '') AS cliente,
               c.data_scadenza,
               c.importo_canone,
               (c.data_scadenza - CURRENT_DATE) AS giorni_alla_scadenza
          FROM public.contratti_manutenzione c
          LEFT JOIN public.profiles p ON p.id = c.customer_id
         WHERE c.company_id = p_company_id
           AND c.data_scadenza IS NOT NULL
           AND c.data_scadenza BETWEEN CURRENT_DATE - 7 AND CURRENT_DATE + 90
           AND COALESCE(lower(c.stato), 'attivo') NOT IN ('cessato', 'annullato', 'disdetto', 'chiuso')
         ORDER BY c.data_scadenza ASC
         LIMIT 15
      ) x
    ), '[]'::jsonb),
    'garanzie_in_scadenza', COALESCE((
      SELECT jsonb_agg(x) FROM (
        SELECT i.id,
               NULLIF(trim(concat_ws(' ', i.tipo_impianto, i.marca, i.modello)), '') AS impianto,
               NULLIF(trim(concat(p.first_name, ' ', p.last_name)), '') AS cliente,
               i.garanzia_scadenza,
               (i.garanzia_scadenza - CURRENT_DATE) AS giorni_alla_scadenza
          FROM public.impianti_cliente i
          LEFT JOIN public.profiles p ON p.id = i.customer_id
         WHERE i.company_id = p_company_id
           AND COALESCE(i.attivo, true) = true
           AND i.garanzia_scadenza IS NOT NULL
           AND i.garanzia_scadenza BETWEEN CURRENT_DATE - 7 AND CURRENT_DATE + 90
         ORDER BY i.garanzia_scadenza ASC
         LIMIT 15
      ) x
    ), '[]'::jsonb)
  )
);
END;
$function$;
$def$, '@ID@', n::text);
END
$migr$;
