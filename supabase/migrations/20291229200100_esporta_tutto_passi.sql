-- «Tutto, ma proprio tutto», dopo il primo giro vero: i passi sono più corti (2 secondi di CPU per
-- istanza), quindi una presa abbandonata si libera prima; e restano fuori la bacheca di assistenza
-- della piattaforma e le campagne del WhatsApp collegato dal computer.

create or replace function private.esporta_tutto_esclusa(p_tabella text)
returns text language sql immutable set search_path to '' as $f$
  select case
    when p_tabella ~ '(_tokens|_vectors|_embeddings|_connections|_credentials)$'
      or p_tabella ~ '^(integration|bank_saltedge|cassa_in_cloud_(webhooks|punti_vendita)|webhook)'
      or p_tabella in ('api_keys', 'billing_integrations', 'sms_provider_config', 'sms_telnyx_accounts',
        'telegram_bot_configs', 'messaging_whatsapp_config', 'ai_elevenlabs_config', 'campo_link_accesso',
        'tesserini_codici', 'commessa_qr_cantiere', 'automation_webhook_endpoints', 'mcp_oauth_grants',
        'public_chatbot_settings', 'meta_conversion_pixel', 'giornale_invii_dl', 'push_subscriptions')
      then 'accessi e codici'
    when p_tabella ~ '^(admin_|platform_support_|openwa_|agenzia_|aedix_|outreach_|referral_|sa_|cs_|mkt_|distyra_|internal_(a|call|outbound)|lifecycle_|superadmin_|subscription_|esportazioni_)'
      or p_tabella in ('company_notes', 'company_status_events', 'company_tags', 'company_addons_log',
        'company_billing_overrides', 'company_feature_overrides', 'dunning_attempts', 'feature_bundles',
        'health_score_history', 'customer_health_history', 'nps_surveys', 'topup_outbox', 'whatsapp_credit_topups',
        'wa_routing_errors', 'sdi_provider_responses', 'plan_feature_defaults', 'playbook_executions',
        'render_economics_alerts', 'onboarding_task', 'modulo_richieste_attivazione', 'free_signup_audit',
        'ops_completezza_storico', 'demo_scenario_eventi', 'quote_demo_memory', 'ai_kb_external_sources',
        'ai_crediti_illimitati', 'product_events', 'support_conversations', 'ad_spend_guard',
        'openapi_document_requests', 'commercial_resource_audit', 'campaign_events', 'listino_modelli_installazioni')
      then 'lavoro interno della piattaforma'
    when p_tabella ~ '^(ai_persona_|ai_memory|ai_brain_chat|internal_chat_|apple_calendar|google_calendar|outlook_calendar|commessa_bozze|silvio_(user|folders|reminders|canali|memory|correzioni))'
      or p_tabella in ('email_outbox', 'email_threads', 'email_labels', 'email_inbox_labels', 'email_attachments',
        'email_message_activity', 'email_documento_estratto', 'email_evento_bozza', 'email_opportunita_bozza',
        'email_scadenza_bozza', 'email_accessi', 'email_correzioni', 'email_regole', 'chat_notifications',
        'notifiche_preferenze', 'task_saved_views', 'task_office_mentions', 'gare_saved_searches',
        'gare_tender_preferences', 'reporting_preferences', 'preventivo_copy_requests', 'user_messaging_channels',
        'arrivi_posizione', 'computo_modelli_lavoro', 'sync_ricevute')
      or p_tabella ~ '^company_openwa_'
      then 'personale: non la vede nemmeno un amministratore'
    when p_tabella ~ '(_queue|_jobs|_leases|_locks|_tentativi|_tombstones|_event_keys|_rate_limit|_lock_resets|_reminders_sent)$'
      or p_tabella in ('ai_provider_requests', 'system_email_sends', 'bulk_scheduler_deliveries',
        'bulk_scheduler_runs', 'ticket_read_status', 'note_cantiere_letture', 'ai_attivita_live',
        'ai_fish_events', 'ai_fish_rates', 'ai_fish_tool_results')
      then 'coda o registro tecnico'
  end;
$f$;

-- Prende in carico il lavoro: due giri sovrapposti non preparano lo stesso zip.
create or replace function public.esporta_tutto_prendi(p_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare r public.esportazioni_azienda;
begin
  update public.esportazioni_azienda e
     set presa = gen_random_uuid(), presa_fino = now() + interval '4 minutes', tentativi = e.tentativi + 1
   where e.id = p_id and e.stato = 'in_corso' and (e.presa_fino is null or e.presa_fino < now())
  returning * into r;
  if r.id is null then return null; end if;
  if r.tentativi > 5 then
    update public.esportazioni_azienda set stato = 'errore', finita_il = now(), presa = null, presa_fino = null where id = p_id;
    insert into public.notifications (company_id, user_id, type, title, body, action_url)
    select r.company_id, r.richiesta_da, 'esporta_tutto', 'Archivio completo non riuscito',
           'La preparazione si è fermata. Puoi riprovare dalla pagina Esporta i dati.', '/azienda/impostazioni/esporta-dati'
     where r.richiesta_da is not null;
    return null;
  end if;
  return jsonb_build_object('presa', r.presa, 'company_id', r.company_id, 'lavoro', r.lavoro, 'creata_il', r.creata_il,
    'tabelle', (select coalesce(jsonb_agg(x->>'tabella'), '[]'::jsonb) from jsonb_array_elements(r.piano) x),
    'parti', jsonb_array_length(r.parti), 'esiti', r.tabelle, 'mancanti', jsonb_array_length(r.mancanti),
    'file_attesi', r.file_attesi, 'azienda', (select c.name from public.companies c where c.id = r.company_id));
end $f$;
