-- Actual schema column types/function definitions read from pg_catalog, no business records.
-- The surrounding ACL fixture deliberately uses broad legacy company policies.
CREATE TABLE IF NOT EXISTS marketing_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid());
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "id" uuid;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "contact_id" uuid;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "company_id" uuid;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "content" text;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "created_by" uuid;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "opportunity_id" uuid;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "updated_by" uuid;
ALTER TABLE public."marketing_contact_notes" ADD COLUMN IF NOT EXISTS "automatica" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "id" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "company_id" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "first_name" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "last_name" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "phone" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "email" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "company_name" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "tags" text[];
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "source" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "last_activity_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "assigned_to" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "follower_id" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "contact_type" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "address" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "city" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "province" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "postal_code" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "country" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "website" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "date_of_birth" date;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "call_center_id" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "preferred_language" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "preferred_channel" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "optout_whatsapp" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "optout_email" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "unsubscribed" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "unsubscribed_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "score" integer;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "optout_sms" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "optout_call" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "source_campaign_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "fiscal_code" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "vat_number" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "attr_source" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "attr_medium" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "attr_campaign" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "attr_content" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "attr_model" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "lead_score" integer;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "icp_score" integer;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "last_score_update" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "icp_tier" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "sede_id" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "customer_profile_id" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "opt_out" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "opt_out_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "stato" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "tipo" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "qualificazione_json" jsonb;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "telefono_normalized" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "is_decision_maker" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ai_score" integer;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ai_score_tier" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ai_score_reasoning" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ai_next_action" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ai_intent_signals" jsonb;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ai_predicted_value_eur" numeric(12,2);
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ai_scored_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ai_score_model" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "deleted_by" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "meta_campaign_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "meta_adset_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "meta_ad_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "meta_lead_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "fbc" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "fbp" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "fbclid" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "last_capi_event_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "google_customer_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "google_campaign_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "google_ad_group_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "google_ad_id" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "gclid" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "wbraid" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "gbraid" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "last_google_conversion_event_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "optout_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "optout_reason" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "region" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "created_by" uuid;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "source_channel" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "fatturato" numeric;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "lat" double precision;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "lng" double precision;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "geocoded_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ateco_code" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "dipendenti" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "company_size" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "marketing_consent" boolean;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "marketing_consent_at" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "marketing_consent_source" text;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "ricontatta_dopo" timestamp with time zone;
ALTER TABLE public."marketing_contacts" ADD COLUMN IF NOT EXISTS "meta_platform" text;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "id" uuid;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "contact_id" uuid;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "opportunity_id" uuid;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "company_id" uuid;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "file_name" text;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "file_url" text;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "file_type" text;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "file_size" integer;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "uploaded_by" uuid;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;
ALTER TABLE public."marketing_documents" ADD COLUMN IF NOT EXISTS "categoria" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "company_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "contact_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "pipeline_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "stage_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "name" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "value" numeric;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "status" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "source" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "assigned_to" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "follower_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "company_name" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "tags" text[];
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "call_center_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "probability" integer;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "expected_close_date" date;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "loss_reason" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "loss_notes" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "next_action" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "next_action_date" date;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "lost_reason_category" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "competitor_won" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "stalled_notified_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "sales_velocity_snapshot" jsonb;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "lost_reason" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "last_activity_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "stage_changed_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "fv_progetto_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "tipo_opportunita" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "deleted_by" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "meta_campaign_id" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "meta_adset_id" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "meta_ad_id" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "meta_lead_id" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "fbc" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "fbp" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "last_capi_event_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "capi_purchase_sent_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "google_customer_id" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "google_campaign_id" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "google_ad_group_id" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "google_ad_id" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "gclid" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "wbraid" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "gbraid" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "last_google_conversion_event_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "google_sale_sent_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "product_line_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "package_id" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "won_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "lost_at" timestamp with time zone;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "created_by" uuid;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "stato_prima_eliminazione" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "source_ref_table" text;
ALTER TABLE public."marketing_opportunities" ADD COLUMN IF NOT EXISTS "source_ref_id" uuid;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "id" uuid;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "pipeline_id" uuid;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "company_id" uuid;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "name" text;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "position" integer;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "show_in_reports" boolean;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "auto_status" text;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "win_probability" integer;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "expected_duration_days" integer;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "stalled_threshold_days" integer;
ALTER TABLE public."marketing_pipeline_stages" ADD COLUMN IF NOT EXISTS "playbook" jsonb;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "id" uuid;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "company_id" uuid;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "first_name" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "last_name" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "email" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "phone" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "address" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "fiscal_code" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "site_address" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "salesperson_id" uuid;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "password_changed_at" timestamp with time zone;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "failed_login_count" integer;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "locked_until" timestamp with time zone;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "require_2fa" boolean;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "last_login_at" timestamp with time zone;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "last_login_ip" inet;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "avatar_url" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "marketing_contact_id" uuid;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "area" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "is_blocked" boolean;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "blocked_at" timestamp with time zone;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "blocked_by" uuid;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "block_reason" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "portal_disabled" boolean;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "is_business" boolean;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "business_name" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "city" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "postal_code" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "province" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "country" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "site_city" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "site_postal_code" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "site_province" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "customer_type" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "preferred_briefing_channel" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "winback_opt_out" boolean;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "changelog_last_seen_at" timestamp with time zone;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "address_lat" double precision;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "address_lng" double precision;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "site_lat" double precision;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "site_lng" double precision;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "vat_number" text;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "version" integer;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "deleted_by" uuid;
ALTER TABLE public."profiles" ADD COLUMN IF NOT EXISTS "lingua" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "company_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "title" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "notes" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "status" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "priority" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "due_date" date;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "assigned_to" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "order_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "stock_item_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "cost_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "category" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "created_by" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "completed_at" timestamp with time zone;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "contact_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "opportunity_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "ticket_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "is_recurring" boolean;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "recurrence_rule" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "recurrence_end_date" date;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "parent_task_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "estimated_hours" numeric(4,1);
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "sort_order" integer;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "actual_hours" numeric(8,2);
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "bloccata_da_task_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "sblocco_giorni" smallint;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "ufficio_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "chiudi_su_evento" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "evento_gia_avvenuto" boolean;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "fase_al_completamento_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "acceptance_report_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "acceptance_action_index" integer;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "activity_scope" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "attende_fase_id" uuid;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "office_stage" text;
ALTER TABLE public."tasks" ADD COLUMN IF NOT EXISTS "fish_call_id" uuid;
ALTER TABLE marketing_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY legacy_company ON marketing_documents TO authenticated USING(company_id=public.get_user_company_id(auth.uid()));
GRANT SELECT,INSERT,UPDATE,DELETE ON marketing_documents TO authenticated;GRANT ALL ON marketing_documents TO service_role;
CREATE OR REPLACE FUNCTION public.opportunita_filtrate(p_pipeline uuid, p_filtri jsonb DEFAULT '{}'::jsonb)
 RETURNS SETOF marketing_opportunities
 LANGUAGE sql
 STABLE
AS $function$
  select o.*
    from public.marketing_opportunities o
   where o.pipeline_id = p_pipeline
     and o.deleted_at is null
     -- Ricerca: ogni parola scritta deve comparire in almeno un campo.
     and (coalesce(btrim(p_filtri->>'cerca'), '') = ''
          or not exists (
            select 1
              from unnest(string_to_array(lower(btrim(p_filtri->>'cerca')), ' ')) as parola
             where parola <> ''
               and strpos(lower(concat_ws(' ', o.name, o.source, o.company_name,
                     (select concat_ws(' ', c.first_name, c.last_name, c.email, c.phone, c.company_name)
                        from public.marketing_contacts c
                       where c.id = o.contact_id))), parola) = 0))
     and (coalesce(jsonb_array_length(p_filtri->'stati'), 0) = 0
          or o.status in (select jsonb_array_elements_text(p_filtri->'stati')))
     -- Senza stato scelto (chiave «chiuse_al_loro_posto», la manda l'app):
     -- le chiuse compaiono solo nelle fasi di chiusura (auto_status vinto,
     -- perso o abbandonato), non mescolate alle aperte nelle colonne normali.
     -- L'elenco delle fasi di chiusura si legge una volta per query.
     and (coalesce((p_filtri->>'chiuse_al_loro_posto')::boolean, false) = false
          or o.status = 'open'
          or o.stage_id = any (array(
               select s.id from public.marketing_pipeline_stages s
                where s.pipeline_id = p_pipeline
                  and s.auto_status in ('won', 'lost', 'abandoned'))))
     and (coalesce(p_filtri->>'venditore', '') = '' or o.assigned_to = (p_filtri->>'venditore')::uuid)
     and (coalesce(p_filtri->>'follower', '') = '' or o.follower_id = (p_filtri->>'follower')::uuid)
     and (coalesce(p_filtri->>'call_center', '') = '' or o.call_center_id = (p_filtri->>'call_center')::uuid)
     and (coalesce(p_filtri->>'fonte', '') = ''
          or strpos(lower(coalesce(o.source, '')), lower(p_filtri->>'fonte')) > 0)
     and (coalesce(p_filtri->>'valore_min', '') = '' or coalesce(o.value, 0) >= (p_filtri->>'valore_min')::numeric)
     and (coalesce(p_filtri->>'valore_max', '') = '' or coalesce(o.value, 0) <= (p_filtri->>'valore_max')::numeric)
     -- Le date del filtro sono giorni italiani, non UTC.
     and (coalesce(p_filtri->>'dal', '') = ''
          or o.created_at >= ((p_filtri->>'dal')::date::timestamp at time zone 'Europe/Rome'))
     and (coalesce(p_filtri->>'al', '') = ''
          or o.created_at < (((p_filtri->>'al')::date + 1)::timestamp at time zone 'Europe/Rome'))
     and (coalesce(jsonb_array_length(p_filtri->'tag'), 0) = 0
          or exists (select 1
                       from unnest(o.tags) as t
                      where lower(btrim(regexp_replace(t, '\s+', ' ', 'g')))
                            in (select jsonb_array_elements_text(p_filtri->'tag'))))
     -- «I miei deal» e «vede solo i propri»: venditore, call center o follower
     -- (stesso criterio delle regole del database, 20280914000010).
     and (coalesce(p_filtri->>'miei', '') = ''
          or (p_filtri->>'miei')::uuid in (o.assigned_to, o.call_center_id, o.follower_id))
     and (coalesce(p_filtri->>'visibili_a', '') = ''
          or (p_filtri->>'visibili_a')::uuid in (o.assigned_to, o.call_center_id, o.follower_id))
     -- I due filtri della striscia: «Da fare» (prossima azione scaduta) e
     -- «In stallo» (ferma nella fase oltre la soglia della fase, 14 giorni se
     -- non impostata). Le soglie si leggono UNA volta, come mappa fase→giorni:
     -- cercarle riga per riga faceva scattare le regole di visibilità delle
     -- fasi a ogni opportunità (mezzo secondo in più per un operatore).
     and (case p_filtri->>'striscia'
            when 'azioni_scadute' then
              o.status = 'open' and o.next_action_date < (now() at time zone 'Europe/Rome')::date
            when 'stallo' then
              o.status = 'open'
              and coalesce(o.stage_changed_at, o.updated_at, o.created_at)
                  < now() - make_interval(days => coalesce(
                      ((select jsonb_object_agg(s.id, nullif(s.stalled_threshold_days, 0))
                          from public.marketing_pipeline_stages s
                         where s.pipeline_id = p_pipeline) ->> o.stage_id::text)::int, 14))
            else true
          end)
$function$;
CREATE OR REPLACE FUNCTION public.opportunita_ordine_sql(p_ordine text, p_direzione text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- created_at e updated_at sono NOT NULL: senza «nulls first/last» l'ordine è
  -- lo stesso e l'indice (pipeline, fase, created_at desc) lo può fornire.
  select case p_ordine
    when 'name' then 'lower(coalesce(o.name, '''')) ' || case when lower(coalesce(p_direzione, 'desc')) = 'asc' then 'asc' else 'desc' end
    when 'value' then 'coalesce(o.value, 0) ' || case when lower(coalesce(p_direzione, 'desc')) = 'asc' then 'asc' else 'desc' end
    when 'updated_at' then 'o.updated_at ' || case when lower(coalesce(p_direzione, 'desc')) = 'asc' then 'asc' else 'desc' end
    else 'o.created_at ' || case when lower(coalesce(p_direzione, 'desc')) = 'asc' then 'asc' else 'desc' end
  end
$function$;
CREATE OR REPLACE FUNCTION public.opportunita_schede(p_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
declare
  v_schede jsonb;
begin
  select coalesce(jsonb_agg(
           to_jsonb(o) || jsonb_build_object(
             'marketing_contacts', (
               select jsonb_build_object(
                        'id', c.id, 'first_name', c.first_name, 'last_name', c.last_name,
                        'email', c.email, 'phone', c.phone, 'city', c.city, 'address', c.address,
                        'province', c.province, 'region', c.region, 'postal_code', c.postal_code,
                        'source', c.source, 'company_name', c.company_name, 'tags', c.tags,
                        'last_activity_at', c.last_activity_at, 'created_at', c.created_at)
                 from public.marketing_contacts c
                where c.id = o.contact_id),
             'assigned_profile', persone.per_id -> o.assigned_to::text,
             'call_center_profile', persone.per_id -> o.call_center_id::text,
             'notes_count', (
               select count(*)
                 from public.marketing_contact_notes n
                where n.opportunity_id = o.id and n.company_id = o.company_id and not n.automatica),
             'documents_count', (
               select count(*)
                 from public.marketing_documents d
                where d.opportunity_id = o.id and d.company_id = o.company_id),
             'next_appointment', appuntamenti.prossimo,
             'agenda', (
               select jsonb_build_object(
                        'appuntamenti', appuntamenti.quanti,
                        'attivita', count(*),
                        'scadute', count(*) filter (where t.due_date < (now() at time zone 'Europe/Rome')::date))
                 from public.tasks t
                where t.company_id = o.company_id
                  and t.status <> 'completata'
                  and (t.opportunity_id = o.id
                       or (t.opportunity_id is null and t.contact_id = o.contact_id))),
             'richiesta_ripetuta', (
               select case when r.richieste > 0 or r.altre > 0
                           then jsonb_build_object('richieste', r.richieste, 'ultima', r.ultima, 'altre_opportunita', r.altre)
                      end
                 from (select richieste.quante as richieste,
                              richieste.ultima,
                              (select count(*) from public.marketing_opportunities o2
                                where o2.contact_id = o.contact_id and o2.id <> o.id and o2.deleted_at is null) as altre
                      ) r)
           )
           order by array_position(p_ids, o.id)), '[]'::jsonb)
    into v_schede
    from public.marketing_opportunities o
    -- Venditore e call center in una sola lettura dei profili.
    left join lateral (
      select jsonb_object_agg(p.id::text, jsonb_build_object('id', p.id, 'first_name', p.first_name,
                                                             'last_name', p.last_name, 'avatar_url', p.avatar_url)) as per_id
        from public.profiles p
       where p.id in (o.assigned_to, o.call_center_id)
    ) persone on true
    -- Il prossimo appuntamento e quanti ce ne sono, in una sola lettura.
    left join lateral (
      select (array_agg(jsonb_build_object('date', a.appointment_date, 'time', a.appointment_time)
                        order by a.appointment_date, a.appointment_time nulls last))[1] as prossimo,
             count(*) as quanti
        from public.appointments a
       where a.company_id = o.company_id
         and a.contact_id = o.contact_id
         and a.appointment_date >= (now() at time zone 'Europe/Rome')::date
         and a.status <> 'annullato'
    ) appuntamenti on true
    -- Le richieste dai moduli: quante e l'ultima, in una sola lettura.
    left join lateral (
      select count(*) as quante, max(a.created_at) as ultima
        from public.marketing_contact_activities a
       where a.contact_id = o.contact_id and a.activity_type = 'lead_form_submission'
    ) richieste on true
   where o.id = any (p_ids);

  return v_schede;
end;
$function$;
CREATE OR REPLACE FUNCTION public.opportunita_pagina(p_pipeline uuid, p_filtri jsonb DEFAULT '{}'::jsonb, p_fase uuid DEFAULT NULL::uuid, p_ordine text DEFAULT 'created_at'::text, p_direzione text DEFAULT 'desc'::text, p_da integer DEFAULT 0, p_quante integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_ids uuid[];
begin
  -- Query costruita al momento: il pianificatore vede i filtri veri e scarta
  -- quelli vuoti, e con la colonna fissata usa l'indice (pipeline, fase, data).
  execute format(
    'select array(select o.id from public.opportunita_filtrate($1, $2) o %s order by %s, o.id limit $3 offset $4)',
    case when p_fase is null then '' else 'where o.stage_id = $5' end,
    public.opportunita_ordine_sql(p_ordine, p_direzione)
  )
  into v_ids
  using p_pipeline, coalesce(p_filtri, '{}'::jsonb),
        least(greatest(coalesce(p_quante, 50), 1), 200), greatest(coalesce(p_da, 0), 0), p_fase;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return '[]'::jsonb;
  end if;
  return public.opportunita_schede(v_ids);
end;
$function$;
CREATE OR REPLACE FUNCTION public.opportunita_kanban(p_pipeline uuid, p_filtri jsonb DEFAULT '{}'::jsonb, p_fasi uuid[] DEFAULT NULL::uuid[], p_ordine text DEFAULT 'created_at'::text, p_direzione text DEFAULT 'desc'::text, p_quante integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_ids uuid[];
begin
  if coalesce(array_length(p_fasi, 1), 0) = 0 then
    return '{}'::jsonb;
  end if;

  -- Le prime p_quante di ogni colonna richiesta, in ordine: una ricerca per
  -- colonna, che con l'indice (pipeline, fase, created_at) si ferma appena
  -- ha le schede che servono.
  execute format(
    'select coalesce(array_agg(x.id order by f.fase, x.rn), ''{}'') '
    'from (select distinct unnest($3) as fase) f '
    'cross join lateral ('
    '  select o.id, row_number() over (order by %1$s, o.id) as rn '
    '    from public.opportunita_filtrate($1, $2) o '
    '   where o.stage_id = f.fase '
    '   order by %1$s, o.id '
    '   limit $4) x',
    public.opportunita_ordine_sql(p_ordine, p_direzione)
  )
  into v_ids
  using p_pipeline, coalesce(p_filtri, '{}'::jsonb), p_fasi, least(greatest(coalesce(p_quante, 30), 1), 100);

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return '{}'::jsonb;
  end if;

  return coalesce((
    select jsonb_object_agg(g.fase, g.schede)
      from (select s.scheda->>'stage_id' as fase,
                   jsonb_agg(s.scheda order by s.posizione) as schede
              from jsonb_array_elements(public.opportunita_schede(v_ids)) with ordinality as s(scheda, posizione)
             group by s.scheda->>'stage_id') g
  ), '{}'::jsonb);
end;
$function$;
CREATE OR REPLACE FUNCTION public.opportunita_ids(p_pipeline uuid, p_filtri jsonb DEFAULT '{}'::jsonb, p_fase uuid DEFAULT NULL::uuid)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_ids uuid[];
begin
  execute format(
    'select coalesce(array_agg(o.id), ''{}''::uuid[]) from public.opportunita_filtrate($1, $2) o %s',
    case when p_fase is null then '' else 'where o.stage_id = $3' end
  )
  into v_ids
  using p_pipeline, coalesce(p_filtri, '{}'::jsonb), p_fase;
  return v_ids;
end;
$function$;
CREATE OR REPLACE FUNCTION public.opportunita_riepilogo(p_pipeline uuid, p_filtri jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_riepilogo jsonb;
begin
  -- Query costruita al momento (EXECUTE): il pianificatore vede i filtri veri
  -- e toglie di mezzo quelli vuoti invece di valutarli riga per riga.
  execute $q$
    with soglie as materialized (
      select coalesce(jsonb_object_agg(s.id, nullif(s.stalled_threshold_days, 0)), '{}'::jsonb) as giorni
        from public.marketing_pipeline_stages s
       where s.pipeline_id = $1
    ),
    base as materialized (
      select o.stage_id,
             o.status,
             coalesce(o.value, 0)::numeric as valore,
             o.probability,
             coalesce(o.status = 'open'
               and o.next_action_date < (now() at time zone 'Europe/Rome')::date, false) as scaduta,
             coalesce(o.status = 'open'
               and coalesce(o.stage_changed_at, o.updated_at, o.created_at)
                   < now() - make_interval(days => coalesce(((select giorni from soglie) ->> o.stage_id::text)::int, 14)), false) as in_stallo
        from public.opportunita_filtrate($1, $2) o
    ),
    -- Le colonne mostrano quello che resta DOPO il filtro della striscia; i
    -- numeri della striscia no, altrimenti cliccando «In stallo» le altre
    -- caselle andrebbero a zero.
    visibili as (
      select *
        from base
       where case $3
               when 'stallo' then in_stallo
               when 'azioni_scadute' then scaduta
               else true
             end
    )
    select jsonb_build_object(
      'totale', (select count(*) from visibili),
      'per_fase', coalesce((
          select jsonb_object_agg(f.stage_id, jsonb_build_object('n', f.n, 'valore', f.valore))
            from (select stage_id, count(*) as n, sum(valore) as valore
                    from visibili
                   where stage_id is not null
                   group by stage_id) f
        ), '{}'::jsonb),
      'aperte', count(*) filter (where status = 'open'),
      'vinte', count(*) filter (where status = 'won'),
      'perse', count(*) filter (where status = 'lost'),
      'abbandonate', count(*) filter (where status = 'abandoned'),
      'valore_pipeline', coalesce(sum(valore) filter (where status = 'open'), 0),
      -- Probabilità non impostata = 50%, come nella striscia di prima.
      'valore_ponderato', coalesce(sum(valore * greatest(0, least(100, coalesce(probability, 50))) / 100.0)
                                   filter (where status = 'open'), 0),
      'senza_stima', count(*) filter (where status = 'open' and probability is null),
      'valore_vinto', coalesce(sum(valore) filter (where status = 'won'), 0),
      'in_stallo', count(*) filter (where in_stallo),
      'azioni_scadute', count(*) filter (where scaduta)
    )
    from base
  $q$
  into v_riepilogo
  using p_pipeline, coalesce(p_filtri, '{}'::jsonb) - 'striscia', coalesce(p_filtri->>'striscia', '');

  return v_riepilogo;
end;
$function$;
CREATE OR REPLACE FUNCTION public.opportunita_etichette(p_pipeline uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(z.t order by z.t), '[]'::jsonb)
    from (select distinct lower(btrim(regexp_replace(x, '\s+', ' ', 'g'))) as t
            from public.marketing_opportunities o
           cross join lateral unnest(o.tags) as x
           where o.pipeline_id = p_pipeline
             and o.deleted_at is null) z
   where z.t <> ''
$function$;
