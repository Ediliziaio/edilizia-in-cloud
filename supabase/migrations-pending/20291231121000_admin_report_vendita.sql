-- Pagina /admin/marketing/reportistica, schede «Riepilogo», «Trattative», «Videochiamate» e «Prove e abbonamenti»:
-- i dati della vendita dell'abbonamento negli ultimi 24 mesi. Solo lettura. Va applicata PRIMA di pubblicare la pagina,
-- insieme a 20291231120000_admin_report_lead.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

CREATE OR REPLACE FUNCTION public.admin_report_vendita() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='20s' AS $f$
DECLARE
  v_utente uuid := auth.uid();
  v_piattaforma constant uuid := '00000000-0000-0000-0000-000000000001';
  v_dal constant timestamptz := date_trunc('month', now() AT TIME ZONE 'Europe/Rome') AT TIME ZONE 'Europe/Rome' - interval '24 months';
  v_adesso constant timestamp := now() AT TIME ZONE 'Europe/Rome';
  v_super boolean := coalesce(public.has_role(v_utente,'super_admin'::public.app_role),false);
  v_canoni boolean;
BEGIN
  -- Stessa regola di admin_report_lead.
  IF v_utente IS NULL OR coalesce(public.utente_bloccato(),true) OR NOT (
    v_super
    OR (coalesce(public.is_platform_staff(v_utente),false) AND coalesce(
      (SELECT coalesce(p.can_manage_marketing,false) FROM public.super_admin_permissions p WHERE p.user_id=v_utente LIMIT 1),
      EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=v_utente AND r.role::text IN ('platform_manager','platform_marketing'))))
  ) THEN
    RAISE EXCEPTION 'Accesso riservato a chi gestisce il marketing della piattaforma' USING ERRCODE='42501';
  END IF;
  -- Gli importi solo a chi può vedere il Fatturato; agli altri resta chi paga, senza quanto.
  v_canoni := v_super OR coalesce((SELECT coalesce(p.billing_read,p.can_manage_plans) FROM public.super_admin_permissions p WHERE p.user_id=v_utente LIMIT 1),
    EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=v_utente AND r.role::text='platform_manager'));

  RETURN (
    WITH opp AS MATERIALIZED (
      SELECT o.id, o.contact_id, o.pipeline_id, o.stage_id, o.status, o.name, o.company_name, o.created_at,
        coalesce(o.stage_changed_at,o.created_at) AS nel_passo_dal, coalesce(o.lost_reason_category,o.lost_reason,o.loss_reason) AS motivo,
        CASE o.status WHEN 'won' THEN coalesce(o.won_at,o.stage_changed_at,o.updated_at) WHEN 'lost' THEN coalesce(o.lost_at,o.stage_changed_at,o.updated_at) END AS chiusa
      FROM public.marketing_opportunities o
      LEFT JOIN public.marketing_contacts c ON c.id=o.contact_id
      WHERE o.company_id=v_piattaforma AND o.deleted_at IS NULL AND (o.created_at>=v_dal OR coalesce(o.status,'open')='open')
        AND coalesce(c.source,'') NOT LIKE 'test\_%' AND coalesce(c.source_channel,'')<>'cliente_servizio'
    ), ultima AS (
      SELECT DISTINCT ON (contact_id) contact_id, pipeline_id FROM opp WHERE contact_id IS NOT NULL ORDER BY contact_id, created_at DESC, id
    ), app AS MATERIALIZED (
      SELECT a.id, a.contact_id, a.title, a.booking_email, a.appointment_date, a.appointment_time, a.created_at, a.status, a.assigned_to,
        a.calendar_id, a.is_completed, coalesce(p.pipeline_id,u.pipeline_id) AS pipeline_id,
        CASE
          WHEN a.cancelled_at IS NOT NULL OR a.status IN ('annullato','annullata','cancelled','cancellato','disdetto','riprogrammato') THEN 'annullata'
          WHEN a.status='no_show' THEN 'assente'
          WHEN a.is_completed OR a.status IN ('presentato','da_preventivare','preventivo_inviato','venduto','perso','non_qualificato','completato') THEN 'fatta'
          WHEN a.appointment_date+coalesce(a.appointment_end_time,a.appointment_time,time '23:59')>v_adesso THEN 'futura'
          WHEN t.fatta THEN 'fatta' WHEN t.assente THEN 'assente'
          ELSE 'da_segnare' END AS esito
      FROM public.appointments a
      LEFT JOIN public.marketing_opportunities p ON p.id=a.opportunity_id AND p.company_id=v_piattaforma
      LEFT JOIN ultima u ON u.contact_id=a.contact_id
      LEFT JOIN public.marketing_contacts c ON c.id=a.contact_id
      LEFT JOIN LATERAL (
        -- Esito non segnato in calendario: vale il passo in cui la trattativa è entrata dal giorno della videochiamata
        -- in poi, se nel frattempo non ce n'è stata un'altra. Stessi passi di admin_report_lead.
        SELECT bool_or(s.name ~* '(effettuat|proposta|attivare prova|negoziazion)' OR s.auto_status='won') AS fatta, bool_or(s.name ~* 'no.?show') AS assente
        FROM public.marketing_opportunities o
        JOIN LATERAL (
          SELECT o.stage_id, coalesce(o.stage_changed_at,o.created_at) AS il
          UNION SELECT h.stage_id, h.entered_at FROM public.marketing_opportunity_stage_history h WHERE h.opportunity_id=o.id
        ) m ON (m.il AT TIME ZONE 'Europe/Rome')::date>=a.appointment_date
        JOIN public.marketing_pipeline_stages s ON s.id=m.stage_id
        WHERE o.contact_id=a.contact_id AND o.company_id=v_piattaforma AND o.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.appointments b WHERE b.contact_id=a.contact_id AND b.company_id=v_piattaforma AND b.id<>a.id AND NOT b.is_blocked_slot
            AND b.cancelled_at IS NULL AND b.status NOT IN ('annullato','annullata','cancelled','cancellato','disdetto','riprogrammato')
            AND b.appointment_date>a.appointment_date AND b.appointment_date<=(m.il AT TIME ZONE 'Europe/Rome')::date)
      ) t ON true
      WHERE a.company_id=v_piattaforma AND NOT a.is_blocked_slot AND a.appointment_date>=(v_dal AT TIME ZONE 'Europe/Rome')::date
        AND coalesce(c.source,'') NOT LIKE 'test\_%' AND coalesce(c.source_channel,'')<>'cliente_servizio'
    ), di_solito AS (
      -- Chi prenota senza trattativa segue il percorso più comune del suo calendario.
      SELECT calendar_id, mode() WITHIN GROUP (ORDER BY pipeline_id) AS pipeline_id FROM app WHERE pipeline_id IS NOT NULL GROUP BY 1
    )
    SELECT jsonb_build_object(
      'al', now(),
      'passi', coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'percorso',pl.name,'nome',s.name,'posizione',s.position) ORDER BY pl.name, s.position, s.id)
        FROM public.marketing_pipeline_stages s JOIN public.marketing_pipelines pl ON pl.id=s.pipeline_id WHERE pl.company_id=v_piattaforma),'[]'::jsonb),
      'trattative', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id',o.id, 'contatto',c.id, 'nome',coalesce(nullif(btrim(concat_ws(' ',c.first_name,c.last_name)),''),o.name), 'azienda',coalesce(nullif(btrim(c.company_name),''),o.company_name),
          'telefono',nullif(btrim(c.phone),''), 'percorso',pl.name, 'passo',o.stage_id, 'stato',coalesce(o.status,'open'), 'creata',o.created_at, 'nel_passo_dal',o.nel_passo_dal, 'motivo',o.motivo, 'chiusa',o.chiusa,
          'storico', coalesce((SELECT jsonb_agg(jsonb_build_object('passo',h.stage_id,'il',h.entered_at) ORDER BY h.entered_at, h.id)
            FROM public.marketing_opportunity_stage_history h WHERE h.opportunity_id=o.id AND h.stage_id IS NOT NULL),
            CASE WHEN o.stage_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('passo',o.stage_id,'il',o.nel_passo_dal)) END)
        ) ORDER BY o.nel_passo_dal, o.id)
        FROM opp o LEFT JOIN public.marketing_contacts c ON c.id=o.contact_id LEFT JOIN public.marketing_pipelines pl ON pl.id=o.pipeline_id),'[]'::jsonb),
      'videochiamate', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id',a.id, 'contatto',c.id, 'nome',coalesce(nullif(btrim(concat_ws(' ',c.first_name,c.last_name)),''),nullif(btrim(a.booking_email),''),a.title), 'azienda',nullif(btrim(c.company_name),''),
          'telefono',nullif(btrim(c.phone),''), 'giorno',a.appointment_date, 'ora',to_char(a.appointment_time,'HH24:MI'), 'prenotata',a.created_at, 'stato',a.status, 'esito',a.esito,
          'calendario',k.name, 'responsabile',(SELECT nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),'') FROM public.profiles p WHERE p.id=a.assigned_to), 'percorso',pl.name
        ) ORDER BY a.appointment_date DESC, a.appointment_time DESC NULLS LAST, a.id)
        FROM app a LEFT JOIN public.marketing_contacts c ON c.id=a.contact_id LEFT JOIN public.marketing_calendars k ON k.id=a.calendar_id
        LEFT JOIN di_solito d ON d.calendar_id=a.calendar_id LEFT JOIN public.marketing_pipelines pl ON pl.id=coalesce(a.pipeline_id,d.pipeline_id)),'[]'::jsonb),
      'aziende', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id',c.id, 'nome',c.name, 'creata',c.created_at, 'piano',s.name, 'scade',c.trial_ends_at, 'ultimo_accesso',m.ultimo_accesso,
          'situazione', CASE
            WHEN coalesce(m.mrr_incassato,0)>0 THEN 'pagante'
            WHEN c.stripe_subscription_status IN ('past_due','unpaid') THEN 'insoluto'
            WHEN c.status='trial' THEN 'prova' WHEN c.status='expired' THEN 'scaduta' WHEN c.status='suspended' THEN 'sospesa'
            ELSE 'senza_canone' END,
          'canone', CASE WHEN v_canoni THEN coalesce(m.mrr_incassato,0) END,
          'primo_pagamento',(SELECT min(coalesce(i.paid_at,i.created_at)) FROM public.subscription_invoices i WHERE i.company_id=c.id AND i.status='paid' AND i.amount_paid>0)
        ) ORDER BY c.created_at DESC, c.id)
        FROM public.companies c LEFT JOIN public.mv_company_metrics m ON m.company_id=c.id LEFT JOIN public.subscription_plans s ON s.id=c.subscription_plan_id
        WHERE c.deleted_at IS NULL AND NOT coalesce(c.is_platform_admin_company,false)),'[]'::jsonb)
    )
  );
END $f$;
REVOKE ALL ON FUNCTION public.admin_report_vendita() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.admin_report_vendita() TO authenticated;
COMMENT ON FUNCTION public.admin_report_vendita() IS 'Report superadmin: trattative, videochiamate, prove e abbonamenti degli ultimi 24 mesi.';
COMMIT;
