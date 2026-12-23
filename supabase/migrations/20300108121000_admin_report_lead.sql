-- Pagina /admin/marketing/reportistica, scheda «Dai contatti ai clienti»: una riga per persona arrivata alla piattaforma
-- negli ultimi 24 mesi, con provenienza, passo della trattativa, demo e azienda registrata.
-- Solo lettura. Va applicata PRIMA di pubblicare la pagina.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

-- p_liste = fonti delle liste importate in blocco (LISTE_IMPORTATE in src/lib/admin/dashboardCrm.ts): quelle persone
-- contano solo da quando si muovono: dalla prima trattativa, o da quando registrano un'azienda.
CREATE OR REPLACE FUNCTION public.admin_report_lead(p_liste text[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='20s' AS $f$
DECLARE
  v_utente uuid := auth.uid();
  v_piattaforma constant uuid := '00000000-0000-0000-0000-000000000001';
  v_dal constant timestamptz := date_trunc('month', now() AT TIME ZONE 'Europe/Rome') AT TIME ZONE 'Europe/Rome' - interval '24 months';
  v_oggi constant date := (now() AT TIME ZONE 'Europe/Rome')::date;
BEGIN
  -- Stessa regola della pagina (useSuperAdminPermissions): superadmin sempre; per il team vale la riga dei permessi
  -- e, se manca, il ruolo.
  IF v_utente IS NULL OR coalesce(public.utente_bloccato(),true) OR NOT (
    coalesce(public.has_role(v_utente,'super_admin'::public.app_role),false)
    OR (coalesce(public.is_platform_staff(v_utente),false) AND coalesce(
      (SELECT coalesce(p.can_manage_marketing,false) FROM public.super_admin_permissions p WHERE p.user_id=v_utente LIMIT 1),
      EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=v_utente AND r.role::text IN ('platform_manager','platform_marketing'))))
  ) THEN
    RAISE EXCEPTION 'Accesso riservato a chi gestisce il marketing della piattaforma' USING ERRCODE='42501';
  END IF;

  RETURN (
    WITH opp AS (
      SELECT DISTINCT ON (o.contact_id) o.contact_id, o.id, o.status, o.stage_id, o.pipeline_id,
        coalesce(o.stage_changed_at,o.created_at) AS nel_passo_dal,
        min(o.created_at) OVER (PARTITION BY o.contact_id) AS prima,
        first_value(o.source) OVER (PARTITION BY o.contact_id ORDER BY o.created_at) AS fonte
      FROM public.marketing_opportunities o
      WHERE o.company_id=v_piattaforma AND o.deleted_at IS NULL AND o.contact_id IS NOT NULL
      ORDER BY o.contact_id, o.created_at DESC, o.id
    ), contatti AS MATERIALIZED (
      SELECT c.id, nullif(btrim(concat_ws(' ',c.first_name,c.last_name)),'') AS nome, nullif(btrim(c.company_name),'') AS azienda,
        nullif(lower(btrim(c.email)),'') AS email, nullif(btrim(c.phone),'') AS telefono,
        CASE WHEN length(regexp_replace(coalesce(c.phone,''),'\D','','g'))>=9 THEN right(regexp_replace(c.phone,'\D','','g'),9) END AS numero,
        nullif(btrim(c.attr_campaign),'') AS campagna, l.importata, c.created_at AS inserito,
        CASE WHEN l.importata THEN coalesce(o.fonte,'lista_importata') ELSE coalesce(nullif(btrim(c.source),''),o.fonte) END AS fonte,
        -- NULL = nome di una lista che non ha mai aperto una trattativa.
        CASE WHEN l.importata THEN o.prima ELSE least(c.created_at,o.prima) END AS arrivo,
        o.id AS trattativa, o.status, o.stage_id, o.pipeline_id, o.nel_passo_dal
      FROM public.marketing_contacts c
      CROSS JOIN LATERAL (SELECT coalesce(c.source=ANY(p_liste),false) AS importata) l
      LEFT JOIN opp o ON o.contact_id=c.id
      WHERE c.company_id=v_piattaforma AND c.deleted_at IS NULL
        AND coalesce(c.source,'') NOT LIKE 'test\_%'
        AND coalesce(c.source_channel,'')<>'cliente_servizio'
    ), clienti AS (
      SELECT c.id, c.name, c.status, c.created_at, lower(btrim(c.email)) AS email, coalesce(m.mrr_incassato,0)>0 AS paga,
        CASE WHEN length(regexp_replace(coalesce(c.phone,''),'\D','','g'))>=9 THEN right(regexp_replace(c.phone,'\D','','g'),9) END AS numero
      FROM public.companies c LEFT JOIN public.mv_company_metrics m ON m.company_id=c.id
      WHERE c.deleted_at IS NULL AND NOT coalesce(c.is_platform_admin_company,false)
    ), agganci AS MATERIALIZED (
      SELECT a.id AS persona, c.id AS cliente FROM contatti a JOIN clienti c ON c.email=a.email
      UNION SELECT a.id, c.id FROM contatti a JOIN clienti c ON c.numero=a.numero
      -- Solo chi lavora nell'azienda: chi ne è cliente (portale) non l'ha registrata.
      UNION SELECT a.id, p.company_id FROM contatti a JOIN public.profiles p ON lower(btrim(p.email))=a.email
        WHERE p.company_id IS NOT NULL AND coalesce((SELECT bool_or(r.role::text<>'customer') FROM public.user_roles r WHERE r.user_id=p.id),true)
    ), una_persona AS (
      -- Ogni azienda va a una persona sola, la prima arrivata: i numeri si sommano e coincidono con gli elenchi.
      SELECT DISTINCT ON (c.id) a.id AS persona, c.*, c.created_at < coalesce(a.arrivo,a.inserito) - interval '1 day' AS gia_cliente
      FROM agganci g JOIN contatti a ON a.id=g.persona JOIN clienti c ON c.id=g.cliente
      ORDER BY c.id, (c.created_at < coalesce(a.arrivo,a.inserito) - interval '1 day'), coalesce(a.arrivo,c.created_at), a.importata, a.id
    ), registrata AS (
      SELECT DISTINCT ON (persona) * FROM una_persona ORDER BY persona, gia_cliente, paga DESC, created_at, id
    ), arrivi AS MATERIALIZED (
      -- Chi stava in una lista e si è registrato da solo arriva il giorno in cui si registra.
      SELECT x.* FROM (
        SELECT a.id, a.nome, a.azienda, a.email, a.telefono, a.campagna, a.importata, a.fonte, a.trattativa, a.status, a.stage_id, a.pipeline_id, a.nel_passo_dal,
          coalesce(a.arrivo, CASE WHEN NOT r.gia_cliente THEN r.created_at END) AS arrivo
        FROM contatti a LEFT JOIN registrata r ON r.persona=a.id
      ) x WHERE x.arrivo>=v_dal
    ), passi AS (
      -- Tutti i passi toccati dalle trattative della persona, dallo storico e da quello attuale.
      SELECT o.contact_id,
        bool_or(s.name ~* '^(demo|appuntamento)') AS demo,
        bool_or(s.name ~* '(effettuat|proposta|attivare prova|negoziazion)' OR s.auto_status='won') AS fatta,
        bool_or(s.name ~* 'no.?show') AS assente
      FROM public.marketing_opportunities o
      JOIN LATERAL (
        SELECT o.stage_id UNION SELECT h.stage_id FROM public.marketing_opportunity_stage_history h WHERE h.opportunity_id=o.id
      ) t ON true
      JOIN public.marketing_pipeline_stages s ON s.id=t.stage_id
      WHERE o.company_id=v_piattaforma AND o.deleted_at IS NULL AND o.contact_id IN (SELECT id FROM arrivi)
      GROUP BY 1
    ), demo AS (
      SELECT a.contact_id, max(a.appointment_date) AS ultima, max(a.appointment_date) FILTER (WHERE a.appointment_date<=v_oggi) AS passata,
        bool_or(a.is_completed OR a.status IN ('presentato','da_preventivare','preventivo_inviato','venduto','perso','non_qualificato','completato')) AS fatta,
        -- L'appuntamento da segnare: l'ultimo passato.
        (array_agg(a.id ORDER BY a.appointment_date DESC, a.appointment_time DESC NULLS LAST, a.id) FILTER (WHERE a.appointment_date<v_oggi))[1] AS da_segnare,
        bool_or(a.status='no_show') AS assente
      FROM public.appointments a
      WHERE a.company_id=v_piattaforma AND NOT a.is_blocked_slot AND a.contact_id IN (SELECT id FROM arrivi)
        AND a.cancelled_at IS NULL AND a.status NOT IN ('annullato','annullata','cancelled','cancellato','disdetto','riprogrammato')
      GROUP BY 1
    ), esiti AS (
      SELECT a.id AS persona, d.ultima, d.passata, d.da_segnare, CASE
          WHEN d.contact_id IS NULL AND NOT coalesce(p.demo OR p.assente,false) THEN NULL
          WHEN coalesce(p.fatta,false) OR coalesce(d.fatta,false) THEN 'fatta'
          WHEN d.ultima>=v_oggi THEN 'futura'
          WHEN coalesce(p.assente,false) OR coalesce(d.assente,false) THEN 'assente'
          ELSE 'da_segnare' END AS esito
      FROM arrivi a LEFT JOIN passi p ON p.contact_id=a.id LEFT JOIN demo d ON d.contact_id=a.id
    )
    SELECT jsonb_build_object(
      'dal', v_dal, 'al', now(),
      'persone', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id',a.id, 'nome',a.nome, 'azienda',a.azienda, 'telefono',a.telefono, 'email',a.email,
          'fonte',a.fonte, 'importata',a.importata, 'campagna',a.campagna, 'arrivo',a.arrivo,
          'trattativa',a.trattativa, 'stato',a.status, 'pipeline',pl.name, 'passo',s.name, 'nel_passo_dal',a.nel_passo_dal,
          'primo_passo', coalesce(a.status,'open')='open' AND s.position=(SELECT min(z.position) FROM public.marketing_pipeline_stages z WHERE z.pipeline_id=a.pipeline_id),
          'demo', e.esito IS NOT NULL, 'demo_il', CASE WHEN e.esito='futura' THEN e.ultima ELSE e.passata END, 'esito_demo', e.esito,
          'demo_id', CASE WHEN e.esito='da_segnare' THEN e.da_segnare END, 'demo_stato', CASE WHEN e.esito='da_segnare' THEN (SELECT x.status FROM public.appointments x WHERE x.id=e.da_segnare) END,
          'cliente', CASE WHEN r.id IS NOT NULL THEN jsonb_build_object('id',r.id,'nome',r.name,'stato',r.status,'creata',r.created_at,'paga',r.paga,
            -- Era già registrata quando la persona è arrivata: non è una prova portata da questo contatto.
            'gia_cliente', r.gia_cliente) END
        ) ORDER BY a.arrivo DESC, a.id)
        FROM arrivi a
        LEFT JOIN public.marketing_pipeline_stages s ON s.id=a.stage_id
        LEFT JOIN public.marketing_pipelines pl ON pl.id=a.pipeline_id
        LEFT JOIN esiti e ON e.persona=a.id
        LEFT JOIN registrata r ON r.persona=a.id),'[]'::jsonb),
      'senza_contatto', coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'nome',c.name,'stato',c.status,'creata',c.created_at,'paga',c.paga) ORDER BY c.created_at DESC, c.id)
        FROM clienti c WHERE c.created_at>=v_dal AND NOT EXISTS (SELECT 1 FROM agganci g WHERE g.cliente=c.id)),'[]'::jsonb)
    )
  );
END $f$;
REVOKE ALL ON FUNCTION public.admin_report_lead(text[]) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.admin_report_lead(text[]) TO authenticated;
COMMENT ON FUNCTION public.admin_report_lead(text[]) IS 'Report superadmin: persone arrivate negli ultimi 24 mesi con demo e azienda registrata.';
COMMIT;
