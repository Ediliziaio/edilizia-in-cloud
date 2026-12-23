-- Dashboard Marketing: l'andamento giorno per giorno in un conto solo (23/12/2026).
--
-- `get_marketing_dashboard_stats` contava i lead e gli appuntamenti con due sottoquery PER OGNI
-- GIORNO del periodo, ognuna su tutti i contatti dell'azienda. Con «Quest'anno» sull'azienda più
-- grande (26 mila contatti) quel solo blocco impiegava 8,1 secondi su 9,1: oltre gli 8 secondi
-- concessi a chi chiama dal browser, quindi la pagina non si apriva. Con un conto per giorno solo
-- sono 25 millisecondi, stesso identico risultato (confrontato in produzione, in sola lettura).
--
-- Si sostituiscono i pezzi nel corpo che c'è, senza riscrivere le 55 mila lettere della funzione:
-- laboratorio e produzione hanno versioni un poco diverse, e una copia intera ne perderebbe una.
-- Se un pezzo non si trova una volta sola la migrazione si ferma, senza cambiare niente.
do $migrazione$
declare
  v_firma constant regprocedure := 'public.get_marketing_dashboard_stats(uuid,timestamptz,timestamptz,uuid[],text[],uuid)'::regprocedure;
  v_corpo text := pg_get_functiondef(v_firma);
  v_pezzi constant text[][] := array[
    array[
$vecchio$    GROUP BY 1
  )
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.day), '[]'::jsonb)
  INTO v_trend$vecchio$,
$nuovo$    GROUP BY 1
  ),
  -- un conto solo per tutto il periodo, non una lettura dei contatti per ogni giorno
  lead_giorno AS (
    SELECT (mc.created_at AT TIME ZONE 'Europe/Rome')::date AS day, COUNT(*) AS n
    FROM marketing_contacts mc
    WHERE mc.company_id = p_company_id AND mc.deleted_at IS NULL
      AND mc.created_at >= (v_giorno_da::timestamp AT TIME ZONE 'Europe/Rome')
      AND mc.created_at < ((v_giorno_a + 1)::timestamp AT TIME ZONE 'Europe/Rome')
      AND (p_assigned_user_ids IS NULL OR mc.assigned_to = ANY(p_assigned_user_ids))
      AND (p_sources IS NULL OR mc.source = ANY(p_sources))
    GROUP BY 1
  ),
  appuntamenti_giorno AS (
    SELECT a.appointment_date AS day, COUNT(*) AS n
    FROM appointments a
    WHERE a.company_id = p_company_id AND a.appointment_date BETWEEN v_giorno_da AND v_giorno_a
      AND a.calendar_id IS NOT NULL AND NOT COALESCE(a.is_blocked_slot, false) AND COALESCE(a.status, '') NOT IN ('annullato', 'riprogrammato')
      AND (p_assigned_user_ids IS NULL OR a.assigned_to = ANY(p_assigned_user_ids))
    GROUP BY 1
  )
  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.day), '[]'::jsonb)
  INTO v_trend$nuovo$],
    array[
$vecchio$      (SELECT COUNT(*) FROM marketing_contacts mc WHERE mc.company_id = p_company_id AND mc.deleted_at IS NULL AND (mc.created_at AT TIME ZONE 'Europe/Rome')::date = d.day
        AND (p_assigned_user_ids IS NULL OR mc.assigned_to = ANY(p_assigned_user_ids))
        AND (p_sources IS NULL OR mc.source = ANY(p_sources))) AS leads,
      (SELECT COUNT(*) FROM appointments a WHERE a.company_id = p_company_id AND a.appointment_date = d.day
        AND a.calendar_id IS NOT NULL AND NOT COALESCE(a.is_blocked_slot, false) AND COALESCE(a.status, '') NOT IN ('annullato', 'riprogrammato')
        AND (p_assigned_user_ids IS NULL OR a.assigned_to = ANY(p_assigned_user_ids))) AS appointments,$vecchio$,
$nuovo$      COALESCE(lg.n, 0) AS leads,
      COALESCE(ag.n, 0) AS appointments,$nuovo$],
    array[
$vecchio$    LEFT JOIN vendite_giorno vg ON vg.day = d.day::date$vecchio$,
$nuovo$    LEFT JOIN vendite_giorno vg ON vg.day = d.day::date
    LEFT JOIN lead_giorno lg ON lg.day = d.day::date
    LEFT JOIN appuntamenti_giorno ag ON ag.day = d.day::date$nuovo$]
  ];
  v_quante integer;
  i integer;
begin
  if position('lead_giorno AS (' in v_corpo) > 0 then
    return; -- già fatto
  end if;
  for i in 1 .. array_length(v_pezzi, 1) loop
    v_quante := (length(v_corpo) - length(replace(v_corpo, v_pezzi[i][1], ''))) / length(v_pezzi[i][1]);
    if v_quante <> 1 then
      raise exception 'get_marketing_dashboard_stats: il pezzo % si trova % volte, non una. Niente è stato cambiato.', i, v_quante;
    end if;
    v_corpo := replace(v_corpo, v_pezzi[i][1], v_pezzi[i][2]);
  end loop;
  execute v_corpo;
end
$migrazione$;
