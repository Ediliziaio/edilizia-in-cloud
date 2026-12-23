-- L'email «integrazione guasta» parte dopo due controlli falliti di fila: dal 22/12/2026 devono anche essere lontani
-- almeno un'ora. In Integrazioni c'è «Ricontrolla ora», che registra un controllo in più: un fallimento e un clic nello
-- stesso intoppo facevano partire l'email. Il controllo automatico gira ogni 12 ore, quindi per lui non cambia niente.
create or replace function public.integrazioni_avvisa()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  r         RECORD;
  v_dest    text[];
  v_html    text;
  v_quante  int := 0;
  v_nomi    text[] := '{}';
  v_oggetto text;
  v_sano    text;
  v_da      text;
BEGIN
  SELECT array_agg(DISTINCT p.email) INTO v_dest
    FROM public.user_roles ur JOIN public.profiles p ON p.id = ur.user_id
   WHERE (ur.role::text = 'super_admin' OR ur.role::text LIKE 'platform%') AND p.email IS NOT NULL;

  FOR r IN
    WITH ultimo AS (
      SELECT DISTINCT ON (integration_name) integration_name, status, error_message, checked_at
        FROM public.integration_health_log
       ORDER BY integration_name, checked_at DESC
    ), ultimo_sano AS (
      SELECT integration_name, max(checked_at) AS sano_il
        FROM public.integration_health_log
       WHERE status IN ('healthy', 'ok')
       GROUP BY integration_name
    ), falliti AS (
      -- Quanti controlli sono andati male DOPO l'ultimo sano, e da quando.
      -- Sono per costruzione consecutivi: tutto ciò che sta dopo l'ultimo sano
      -- non è sano.
      SELECT l.integration_name,
             count(*)          AS quanti,
             min(l.checked_at) AS primo_fallito
        FROM public.integration_health_log l
        LEFT JOIN ultimo_sano s ON s.integration_name = l.integration_name
       WHERE l.status NOT IN ('healthy', 'ok', 'unconfigured')
         AND (s.sano_il IS NULL OR l.checked_at > s.sano_il)
       GROUP BY l.integration_name
    )
    SELECT u.integration_name, u.status, u.error_message, u.checked_at,
           s.sano_il, f.quanti, f.primo_fallito
      FROM ultimo u
      JOIN falliti f ON f.integration_name = u.integration_name
      LEFT JOIN ultimo_sano s ON s.integration_name = u.integration_name
     WHERE u.status NOT IN ('healthy', 'ok', 'unconfigured')
       -- Solo i controlli ancora vivi: un nome fermo da più di due giorni è un
       -- controllo spento o rinominato, non un guasto.
       AND u.checked_at > now() - interval '48 hours'
       -- IL PUNTO: due fallimenti di fila, non un conteggio di ore. Un solo
       -- controllo storto è un singhiozzo e non si avvisa.
       AND f.quanti >= 2
       -- E lontani almeno un'ora: «Ricontrolla ora», premuto durante un intoppo, scrive
       -- un secondo fallimento dopo pochi minuti, che non prova niente di più del primo.
       AND u.checked_at - f.primo_fallito >= interval '1 hour'
       AND NOT EXISTS (SELECT 1 FROM public.integrazioni_avvisi a
                        WHERE a.integration_name = u.integration_name
                          AND a.avvisato_il > now() - interval '24 hours')
  LOOP
    v_oggetto := 'Integrazione ' || r.integration_name || ': ' || r.quanti || ' controlli falliti di fila';

    v_sano := CASE
      WHEN r.sano_il IS NULL THEN 'mai, da quando esiste questo controllo'
      ELSE to_char(r.sano_il AT TIME ZONE 'Europe/Rome', 'DD/MM HH24:MI') || ' (ora italiana)'
    END;
    v_da := to_char(r.primo_fallito AT TIME ZONE 'Europe/Rome', 'DD/MM HH24:MI');

    v_html :=
      '<div style="max-width:560px;margin:0 auto;padding:24px;font-family:sans-serif;color:#111827;">'
      || '<h2 style="font-size:18px;margin:0 0 12px;">' || v_oggetto || '</h2>'
      || '<p style="font-size:14px;color:#374151;margin:0 0 12px;">Ultimo controllo: <strong>' || COALESCE(r.status, '?')
      || '</strong>' || COALESCE(' — ' || left(r.error_message, 400), '') || '</p>'
      || '<p style="font-size:14px;color:#374151;margin:0 0 12px;">Primo controllo fallito: ' || v_da
      || '. Ultima risposta sana: ' || v_sano || '.</p>'
      || '<p style="font-size:14px;color:#374151;margin:0 0 12px;">Questo avviso parte solo dopo due controlli falliti di fila, '
      || 'quindi non è un rallentamento di un attimo. Guarda l''errore qui sopra: se parla di token, permessi o credenziali '
      || 'è una cosa da sistemare da noi; se parla di timeout, rete o nessuna risposta, di solito è il fornitore.</p>'
      || '<p style="font-size:12px;color:#9ca3af;margin-top:20px;">Questo avviso non si ripete per 24 ore. Il dettaglio è nella pagina Connessioni del SuperAdmin.</p></div>';

    INSERT INTO public.integrazioni_avvisi (integration_name, stato, errore, guasto_da)
    VALUES (r.integration_name, r.status, left(r.error_message, 500), COALESCE(r.sano_il, r.primo_fallito));

    PERFORM public.battito_invia_email(v_dest, v_oggetto, v_html);
    v_quante := v_quante + 1;
    v_nomi := v_nomi || r.integration_name;
  END LOOP;

  RETURN jsonb_build_object('avvisi', v_quante, 'integrazioni', v_nomi);
END; $function$;

REVOKE ALL ON FUNCTION public.integrazioni_avvisa() FROM PUBLIC, anon, authenticated;
