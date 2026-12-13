-- Schema-only snapshot: canonical view definitions from pg_catalog, no business records.
-- Minimal table columns and tenant policies are synthetic; commercial ACL helpers are real migrations.
DROP VIEW public.v_conversazioni_social;
DROP VIEW public.v_conversazioni_messaggi;
CREATE TABLE IF NOT EXISTS public.contact_messages(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS channel text;
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS contact_id uuid;
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS content text;
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.contact_messages ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.contact_messages FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.contact_messages AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(contact_messages),'view'));
GRANT SELECT ON public.contact_messages TO authenticated;
CREATE TABLE IF NOT EXISTS public.customer_messages(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS channel text;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS customer_id uuid;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS sender_role text;
ALTER TABLE public.customer_messages ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE public.customer_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.customer_messages FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.customer_messages AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(customer_messages),'view'));
GRANT SELECT ON public.customer_messages TO authenticated;
CREATE TABLE IF NOT EXISTS public.email_campaigns(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.email_campaigns ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.email_campaigns ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.email_campaigns ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.email_campaigns ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.email_campaigns ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.email_campaigns ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE public.email_campaigns ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE public.email_campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.email_campaigns FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.email_campaigns AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(email_campaigns),'view'));
GRANT SELECT ON public.email_campaigns TO authenticated;
CREATE TABLE IF NOT EXISTS public.email_delivery_log(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS metadata jsonb;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS recipient text;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE public.email_delivery_log ADD COLUMN IF NOT EXISTS template_type text;
ALTER TABLE public.email_delivery_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.email_delivery_log FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.email_delivery_log AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(email_delivery_log),'view'));
GRANT SELECT ON public.email_delivery_log TO authenticated;
CREATE TABLE IF NOT EXISTS public.email_inbox(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS from_email text;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS in_reply_to text;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS is_personale boolean;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS is_trashed boolean;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS matched_contact_id uuid;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS oauth_connection_id uuid;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS raw_html text;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS raw_text text;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS received_at timestamptz;
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS references_ids text[];
ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE public.email_inbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.email_inbox FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.email_inbox AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(email_inbox),'view'));
GRANT SELECT ON public.email_inbox TO authenticated;
CREATE TABLE IF NOT EXISTS public.email_logs(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS campaign_id uuid;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS clicked_at timestamptz;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS contact_id uuid;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS event_timestamp timestamptz;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS opened_at timestamptz;
ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.email_logs FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.email_logs AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(email_logs),'view'));
GRANT SELECT ON public.email_logs TO authenticated;
CREATE TABLE IF NOT EXISTS public.email_outbox(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS body_html text;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS body_text text;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS oauth_connection_id uuid;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS origine text;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS to_emails text[];
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.email_outbox FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.email_outbox AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(email_outbox),'view'));
GRANT SELECT ON public.email_outbox TO authenticated;
CREATE TABLE IF NOT EXISTS public.email_templates(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS html_content text;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.email_templates FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.email_templates AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(email_templates),'view'));
GRANT SELECT ON public.email_templates TO authenticated;
CREATE TABLE IF NOT EXISTS public.marketing_contacts(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS first_name text;
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS telefono_normalized text;
ALTER TABLE public.marketing_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.marketing_contacts FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.marketing_contacts AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(marketing_contacts),'view'));
GRANT SELECT ON public.marketing_contacts TO authenticated;
CREATE TABLE IF NOT EXISTS public.messaging_conversations(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.messaging_conversations ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.messaging_conversations ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.messaging_conversations ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.messaging_conversations ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.messaging_conversations ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.messaging_conversations ADD COLUMN IF NOT EXISTS phone_number text;
ALTER TABLE public.messaging_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.messaging_conversations FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.messaging_conversations AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(messaging_conversations),'view'));
GRANT SELECT ON public.messaging_conversations TO authenticated;
CREATE TABLE IF NOT EXISTS public.messaging_messages(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS content text;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS conversation_id uuid;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS media_url text;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS sender_type text;
ALTER TABLE public.messaging_messages ADD COLUMN IF NOT EXISTS transcription text;
ALTER TABLE public.messaging_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.messaging_messages FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.messaging_messages AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(messaging_messages),'view'));
GRANT SELECT ON public.messaging_messages TO authenticated;
CREATE TABLE IF NOT EXISTS public.openwa_messages(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS contact_id uuid;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS contact_phone text;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS direction text;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS media_url text;
ALTER TABLE public.openwa_messages ADD COLUMN IF NOT EXISTS number_id uuid;
ALTER TABLE public.openwa_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.openwa_messages FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.openwa_messages AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(openwa_messages),'view'));
GRANT SELECT ON public.openwa_messages TO authenticated;
CREATE TABLE IF NOT EXISTS public.openwa_numbers(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.openwa_numbers ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.openwa_numbers ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.openwa_numbers ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.openwa_numbers ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.openwa_numbers ADD COLUMN IF NOT EXISTS display_name text;
ALTER TABLE public.openwa_numbers ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.openwa_numbers ADD COLUMN IF NOT EXISTS numero text;
ALTER TABLE public.openwa_numbers ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.openwa_numbers FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.openwa_numbers AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(openwa_numbers),'view'));
GRANT SELECT ON public.openwa_numbers TO authenticated;
CREATE TABLE IF NOT EXISTS public.profiles(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS customer_type text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.profiles FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.profiles AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(profiles),'view'));
GRANT SELECT ON public.profiles TO authenticated;
CREATE TABLE IF NOT EXISTS public.sms_logs(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS contact_id uuid;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS direction text;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS from_number text;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS to_number text;
ALTER TABLE public.sms_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.sms_logs FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.sms_logs AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(sms_logs),'view'));
GRANT SELECT ON public.sms_logs TO authenticated;
CREATE TABLE IF NOT EXISTS public.whatsapp_broadcast_recipients(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS broadcast_id uuid;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS contact_id uuid;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS error_message text;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE public.whatsapp_broadcast_recipients ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.whatsapp_broadcast_recipients ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.whatsapp_broadcast_recipients FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.whatsapp_broadcast_recipients AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(whatsapp_broadcast_recipients),'view'));
GRANT SELECT ON public.whatsapp_broadcast_recipients TO authenticated;
CREATE TABLE IF NOT EXISTS public.whatsapp_broadcasts(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS nome text;
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE public.whatsapp_broadcasts ADD COLUMN IF NOT EXISTS template_name text;
ALTER TABLE public.whatsapp_broadcasts ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.whatsapp_broadcasts FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.whatsapp_broadcasts AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(whatsapp_broadcasts),'view'));
GRANT SELECT ON public.whatsapp_broadcasts TO authenticated;
CREATE TABLE IF NOT EXISTS public.whatsapp_messages(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS contact_id uuid;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS content_text text;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS delivery_error text;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS delivery_status text;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS direction text;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS from_phone text;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS media_url text;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS message_type text;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS to_phone text;
ALTER TABLE public.whatsapp_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.whatsapp_messages FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.whatsapp_messages AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(whatsapp_messages),'view'));
GRANT SELECT ON public.whatsapp_messages TO authenticated;
CREATE TABLE IF NOT EXISTS public.social_messaggi(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS allegati jsonb;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS direzione text;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS identita_id uuid;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS inviato_at timestamptz;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS media_url text;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS piattaforma text;
ALTER TABLE public.social_messaggi ADD COLUMN IF NOT EXISTS testo text;
ALTER TABLE public.social_messaggi ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.social_messaggi FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.social_messaggi AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(social_messaggi),'view'));
GRANT SELECT ON public.social_messaggi TO authenticated;
CREATE TABLE IF NOT EXISTS public.social_identita(id uuid DEFAULT gen_random_uuid());
ALTER TABLE public.social_identita ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid;
ALTER TABLE public.social_identita ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid;
ALTER TABLE public.social_identita ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid;
ALTER TABLE public.social_identita ADD COLUMN IF NOT EXISTS company_id uuid;
ALTER TABLE public.social_identita ADD COLUMN IF NOT EXISTS contact_id uuid;
ALTER TABLE public.social_identita ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.social_identita ADD COLUMN IF NOT EXISTS nome text;
ALTER TABLE public.social_identita ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE public.social_identita ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_conversation_tenant ON public.social_identita FOR SELECT TO authenticated USING(company_id=nullif(current_setting('fixture.company_id',true),'')::uuid);
CREATE POLICY fixture_conversation_scope ON public.social_identita AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(social_identita),'view'));
GRANT SELECT ON public.social_identita TO authenticated;
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS provider_message_id text;
alter table public.email_outbox add column if not exists rfc_message_id text;
comment on column public.email_outbox.rfc_message_id is
  'Message-ID RFC dell''email spedita, quando provider_message_id è un id interno del provider (Gmail).';

create index if not exists idx_email_outbox_rfc_msgid_conversazioni
  on public.email_outbox (company_id, rfc_message_id)
  where origine = 'conversazioni' and rfc_message_id is not null;

create or replace function public.email_risponde_a_conversazioni(p_company uuid, p_in_reply_to text, p_references text[])
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1
      from public.email_outbox o
     where o.company_id = p_company
       and o.origine = 'conversazioni'
       and (
         (o.provider_message_id is not null
          and (o.provider_message_id = p_in_reply_to or o.provider_message_id = any (coalesce(p_references, '{}'::text[]))))
         or
         (o.rfc_message_id is not null
          and (o.rfc_message_id = p_in_reply_to or o.rfc_message_id = any (coalesce(p_references, '{}'::text[]))))
       )
  )
$function$;

revoke all on function public.email_risponde_a_conversazioni(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.email_risponde_a_conversazioni(uuid, text, text[]) to service_role;

create or replace function public.telefono_chiave(p_telefono text)
returns text
language sql
immutable
parallel safe
as $$
  select nullif(
    pg_catalog.regexp_replace(
      pg_catalog.regexp_replace(coalesce(p_telefono, ''), '[^0-9]', '', 'g'),
      '^(0039|39(?=[0-9]{9})|00)', ''),
    '')
$$;

comment on function public.telefono_chiave(text) is
  'Chiave di confronto di un numero di telefono: solo cifre, senza prefisso 39/0039/00. NULL se non ci sono cifre.';

revoke all on function public.telefono_chiave(text) from public, anon;
grant execute on function public.telefono_chiave(text) to authenticated, service_role;


CREATE VIEW public.v_conversazioni_messaggi WITH(security_invoker=true) AS
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    ei.company_id,
    'email'::text AS canale,
    'in'::text AS direzione,
    ei.from_email AS controparte,
    ei.subject AS oggetto,
    "left"(COALESCE(NULLIF(ei.raw_text, ''::text), regexp_replace(COALESCE(ei.raw_html, ''::text), '<[^>]+>'::text, ' '::text, 'g'::text)), 4000) AS testo,
    NULL::text AS media_url,
    ei.received_at AS ts,
    'email_inbox'::text AS ref_tabella,
    ei.id AS ref_id
   FROM email_inbox ei
     JOIN marketing_contacts ct ON ct.company_id = ei.company_id AND ei.from_email IS NOT NULL AND lower(ct.email) = lower(ei.from_email)
  WHERE ei.is_personale IS NOT TRUE AND COALESCE(ei.is_trashed, false) = false AND (ei.oauth_connection_id IS NULL OR email_risponde_a_conversazioni(ei.company_id, ei.in_reply_to, ei.references_ids))
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    ei.company_id,
    'email'::text AS canale,
    'in'::text AS direzione,
    ei.from_email AS controparte,
    ei.subject AS oggetto,
    "left"(COALESCE(NULLIF(ei.raw_text, ''::text), regexp_replace(COALESCE(ei.raw_html, ''::text), '<[^>]+>'::text, ' '::text, 'g'::text)), 4000) AS testo,
    NULL::text AS media_url,
    ei.received_at AS ts,
    'email_inbox'::text AS ref_tabella,
    ei.id AS ref_id
   FROM email_inbox ei
     JOIN marketing_contacts ct ON ct.company_id = ei.company_id AND ct.id = ei.matched_contact_id AND (ei.from_email IS NOT NULL AND lower(ct.email) = lower(ei.from_email)) IS NOT TRUE
  WHERE ei.matched_contact_id IS NOT NULL AND ei.is_personale IS NOT TRUE AND COALESCE(ei.is_trashed, false) = false AND (ei.oauth_connection_id IS NULL OR email_risponde_a_conversazioni(ei.company_id, ei.in_reply_to, ei.references_ids))
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    eo.company_id,
    'email'::text AS canale,
    'out'::text AS direzione,
    addr.email AS controparte,
    eo.subject AS oggetto,
    "left"(COALESCE(NULLIF(eo.body_text, ''::text), regexp_replace(COALESCE(eo.body_html, ''::text), '<[^>]+>'::text, ' '::text, 'g'::text)), 4000) AS testo,
    NULL::text AS media_url,
    COALESCE(eo.sent_at, eo.created_at) AS ts,
    'email_outbox'::text AS ref_tabella,
    eo.id AS ref_id
   FROM email_outbox eo
     CROSS JOIN LATERAL unnest(eo.to_emails) addr(email)
     JOIN marketing_contacts ct ON ct.company_id = eo.company_id AND lower(ct.email) = lower(addr.email)
  WHERE COALESCE(eo.status, ''::text) <> 'draft'::text AND (eo.oauth_connection_id IS NULL OR eo.origine = 'conversazioni'::text)
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    s.company_id,
    'sms'::text AS canale,
        CASE
            WHEN s.direction = 'inbound'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
        CASE
            WHEN s.direction = 'inbound'::text THEN s.from_number
            ELSE s.to_number
        END AS controparte,
    NULL::text AS oggetto,
    s.body AS testo,
    NULL::text AS media_url,
    s.created_at AS ts,
    'sms_logs'::text AS ref_tabella,
    s.id AS ref_id
   FROM sms_logs s
     JOIN marketing_contacts ct ON ct.company_id = s.company_id AND ct.id = s.contact_id
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    s.company_id,
    'sms'::text AS canale,
        CASE
            WHEN s.direction = 'inbound'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
        CASE
            WHEN s.direction = 'inbound'::text THEN s.from_number
            ELSE s.to_number
        END AS controparte,
    NULL::text AS oggetto,
    s.body AS testo,
    NULL::text AS media_url,
    s.created_at AS ts,
    'sms_logs'::text AS ref_tabella,
    s.id AS ref_id
   FROM sms_logs s
     JOIN marketing_contacts ct ON ct.company_id = s.company_id AND ct.telefono_normalized IS NOT NULL AND ct.telefono_normalized = regexp_replace(COALESCE(
        CASE
            WHEN s.direction = 'inbound'::text THEN s.from_number
            ELSE s.to_number
        END, ''::text), '[^0-9]'::text, ''::text, 'g'::text) AND (ct.id = s.contact_id) IS NOT TRUE
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    mc.company_id,
    'whatsapp'::text AS canale,
        CASE
            WHEN mm.sender_type = 'contact'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
    mc.phone_number AS controparte,
    NULL::text AS oggetto,
    COALESCE(NULLIF(mm.content, ''::text), mm.transcription) AS testo,
    mm.media_url,
    mm.created_at AS ts,
    'messaging_messages'::text AS ref_tabella,
    mm.id AS ref_id
   FROM messaging_messages mm
     JOIN messaging_conversations mc ON mc.id = mm.conversation_id
     JOIN marketing_contacts ct ON ct.company_id = mc.company_id AND ct.telefono_normalized IS NOT NULL AND ct.telefono_normalized = regexp_replace(COALESCE(mc.phone_number, ''::text), '[^0-9]'::text, ''::text, 'g'::text)
UNION ALL
 SELECT 'cliente'::text AS entita_tipo,
    cm.customer_id AS entita_id,
    cm.company_id,
        CASE cm.channel
            WHEN 'nota_interna'::text THEN 'nota'::text
            WHEN 'internal'::text THEN 'nota'::text
            WHEN 'whatsapp'::text THEN 'whatsapp'::text
            WHEN 'sms'::text THEN 'sms'::text
            ELSE 'email'::text
        END AS canale,
        CASE
            WHEN cm.sender_role = 'customer'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
    p.email AS controparte,
    cm.subject AS oggetto,
    cm.body AS testo,
    NULL::text AS media_url,
    cm.created_at AS ts,
    'customer_messages'::text AS ref_tabella,
    cm.id AS ref_id
   FROM customer_messages cm
     JOIN profiles p ON p.id = cm.customer_id
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    cm.contact_id AS entita_id,
    cm.company_id,
    'whatsapp'::text AS canale,
    'out'::text AS direzione,
    ct.phone AS controparte,
    NULL::text AS oggetto,
    cm.content AS testo,
    NULL::text AS media_url,
    cm.created_at AS ts,
    'contact_messages'::text AS ref_tabella,
    cm.id AS ref_id
   FROM contact_messages cm
     JOIN marketing_contacts ct ON ct.id = cm.contact_id
  WHERE cm.contact_id IS NOT NULL AND cm.channel = 'whatsapp'::text
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    el.contact_id AS entita_id,
    el.company_id,
    'email'::text AS canale,
    'out'::text AS direzione,
    ct.email AS controparte,
    COALESCE(ec.subject, ec.name) AS oggetto,
    (('📣 Campagna "'::text || ec.name) || '"'::text) ||
        CASE
            WHEN el.clicked_at IS NOT NULL THEN ' · ✓ cliccata'::text
            WHEN el.opened_at IS NOT NULL THEN ' · ✓ aperta'::text
            WHEN el.status = 'bounced'::text THEN ' · ✗ respinta'::text
            ELSE ''::text
        END AS testo,
    NULL::text AS media_url,
    el.event_timestamp AS ts,
    'email_logs'::text AS ref_tabella,
    el.id AS ref_id
   FROM email_logs el
     JOIN email_campaigns ec ON ec.id = el.campaign_id
     JOIN marketing_contacts ct ON ct.id = el.contact_id
  WHERE el.contact_id IS NOT NULL AND el.status <> 'failed'::text
UNION ALL
 SELECT 'cliente'::text AS entita_tipo,
    p.id AS entita_id,
    ei.company_id,
    'email'::text AS canale,
    'in'::text AS direzione,
    ei.from_email AS controparte,
    ei.subject AS oggetto,
    "left"(COALESCE(NULLIF(ei.raw_text, ''::text), regexp_replace(COALESCE(ei.raw_html, ''::text), '<[^>]+>'::text, ' '::text, 'g'::text)), 4000) AS testo,
    NULL::text AS media_url,
    ei.received_at AS ts,
    'email_inbox'::text AS ref_tabella,
    ei.id AS ref_id
   FROM email_inbox ei
     JOIN profiles p ON p.company_id = ei.company_id AND p.customer_type IS NOT NULL AND ei.from_email IS NOT NULL AND lower(p.email) = lower(ei.from_email)
  WHERE ei.is_personale IS NOT TRUE AND COALESCE(ei.is_trashed, false) = false AND (ei.oauth_connection_id IS NULL OR email_risponde_a_conversazioni(ei.company_id, ei.in_reply_to, ei.references_ids))
UNION ALL
 SELECT 'cliente'::text AS entita_tipo,
    p.id AS entita_id,
    eo.company_id,
    'email'::text AS canale,
    'out'::text AS direzione,
    addr.email AS controparte,
    eo.subject AS oggetto,
    "left"(COALESCE(NULLIF(eo.body_text, ''::text), regexp_replace(COALESCE(eo.body_html, ''::text), '<[^>]+>'::text, ' '::text, 'g'::text)), 4000) AS testo,
    NULL::text AS media_url,
    COALESCE(eo.sent_at, eo.created_at) AS ts,
    'email_outbox'::text AS ref_tabella,
    eo.id AS ref_id
   FROM email_outbox eo
     CROSS JOIN LATERAL unnest(eo.to_emails) addr(email)
     JOIN profiles p ON p.company_id = eo.company_id AND p.customer_type IS NOT NULL AND lower(p.email) = lower(addr.email)
  WHERE COALESCE(eo.status, ''::text) <> 'draft'::text AND (eo.oauth_connection_id IS NULL OR eo.origine = 'conversazioni'::text)
UNION ALL
 SELECT 'cliente'::text AS entita_tipo,
    p.id AS entita_id,
    s.company_id,
    'sms'::text AS canale,
        CASE
            WHEN s.direction = 'inbound'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
        CASE
            WHEN s.direction = 'inbound'::text THEN s.from_number
            ELSE s.to_number
        END AS controparte,
    NULL::text AS oggetto,
    s.body AS testo,
    NULL::text AS media_url,
    s.created_at AS ts,
    'sms_logs'::text AS ref_tabella,
    s.id AS ref_id
   FROM sms_logs s
     JOIN profiles p ON p.company_id = s.company_id AND p.customer_type IS NOT NULL AND regexp_replace(COALESCE(p.phone, ''::text), '[^0-9]'::text, ''::text, 'g'::text) <> ''::text AND regexp_replace(COALESCE(p.phone, ''::text), '[^0-9]'::text, ''::text, 'g'::text) = regexp_replace(COALESCE(
        CASE
            WHEN s.direction = 'inbound'::text THEN s.from_number
            ELSE s.to_number
        END, ''::text), '[^0-9]'::text, ''::text, 'g'::text)
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    om.contact_id AS entita_id,
    ct.company_id,
    'whatsapp'::text AS canale,
        CASE
            WHEN om.direction = 'inbound'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
    om.contact_phone AS controparte,
    NULLIF(TRIM(BOTH FROM
        CASE
            WHEN onum.display_name IS NOT NULL AND onum.numero IS NOT NULL THEN (onum.display_name || ' · '::text) || onum.numero
            ELSE COALESCE(onum.display_name, onum.numero, ''::text)
        END), ''::text) AS oggetto,
    COALESCE(NULLIF(om.body, ''::text),
        CASE
            WHEN om.media_url IS NOT NULL THEN '📎 allegato'::text
            ELSE ''::text
        END) AS testo,
        CASE
            WHEN om.media_url ~* '^https?://'::text THEN om.media_url
            ELSE NULL::text
        END AS media_url,
    om.created_at AS ts,
    'openwa_messages'::text AS ref_tabella,
    om.id AS ref_id
   FROM openwa_messages om
     JOIN marketing_contacts ct ON ct.id = om.contact_id
     LEFT JOIN openwa_numbers onum ON onum.id = om.number_id
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    dl.company_id,
    'email'::text AS canale,
    'out'::text AS direzione,
    dl.recipient AS controparte,
    dl.subject AS oggetto,
    "left"(COALESCE(NULLIF(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(replace(replace(regexp_replace(COALESCE(tp.html_content, ''::text), '<div style="display:none[^>]*?>.*?</div>'::text, ''::text, 'i'::text), '{{contact.first_name}}'::text, COALESCE(ct.first_name, ''::text)), '{{contatto.first_name}}'::text, COALESCE(ct.first_name, ''::text)), '<br\s*/?>|</(p|div|li|tr|h[1-6])>'::text, chr(10), 'gi'::text), '<[^>]+>|&nbsp;|&zwnj;'::text, ' '::text, 'g'::text), '[ \t]+'::text, ' '::text, 'g'::text), '[ \t]*\n[ \t]*(\n[ \t]*)+'::text, chr(10) || chr(10), 'g'::text), '[ \t]*\n[ \t]*'::text, chr(10), 'g'::text), chr(10) || ' '::text), ''::text), '✉️ Email automatica (il testo non è nel registro degli invii)'::text), 4000) AS testo,
    NULL::text AS media_url,
    dl.sent_at AS ts,
    'email_delivery_log'::text AS ref_tabella,
    dl.id AS ref_id
   FROM email_delivery_log dl
     JOIN marketing_contacts ct ON ct.company_id = dl.company_id AND ct.id =
        CASE
            WHEN (dl.metadata ->> 'contact_id'::text) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'::text THEN (dl.metadata ->> 'contact_id'::text)::uuid
            ELSE NULL::uuid
        END
     LEFT JOIN email_templates tp ON tp.company_id = dl.company_id AND tp.id =
        CASE
            WHEN (dl.metadata ->> 'template_id'::text) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'::text THEN (dl.metadata ->> 'template_id'::text)::uuid
            ELSE NULL::uuid
        END
  WHERE dl.template_type = 'automation_send'::text AND dl.status = 'sent'::text
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    wa.company_id,
    'whatsapp'::text AS canale,
        CASE
            WHEN wa.direction = 'inbound'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
        CASE
            WHEN wa.direction = 'inbound'::text THEN wa.from_phone
            ELSE wa.to_phone
        END AS controparte,
        CASE
            WHEN wa.direction = 'inbound'::text THEN NULL::text
            ELSE NULLIF(concat_ws(' · '::text,
            CASE
                WHEN wa.message_type = 'template'::text THEN 'modello'::text
                ELSE NULL::text
            END,
            CASE wa.delivery_status
                WHEN 'failed'::text THEN '✗ non consegnato'::text || COALESCE(': '::text || wa.delivery_error, ''::text)
                WHEN 'read'::text THEN '✓✓ letto'::text
                WHEN 'delivered'::text THEN '✓✓ consegnato'::text
                WHEN 'sent'::text THEN '✓ inviato'::text
                ELSE NULL::text
            END), ''::text)
        END AS oggetto,
    COALESCE(NULLIF(wa.content_text, ''::text), '📎 allegato'::text) AS testo,
    wa.media_url,
    wa.created_at AS ts,
    'whatsapp_messages'::text AS ref_tabella,
    wa.id AS ref_id
   FROM whatsapp_messages wa
     JOIN marketing_contacts ct ON ct.id = wa.contact_id AND ct.company_id = wa.company_id
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    ct.id AS entita_id,
    wa.company_id,
    'whatsapp'::text AS canale,
        CASE
            WHEN wa.direction = 'inbound'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
        CASE
            WHEN wa.direction = 'inbound'::text THEN wa.from_phone
            ELSE wa.to_phone
        END AS controparte,
        CASE
            WHEN wa.direction = 'inbound'::text THEN NULL::text
            ELSE NULLIF(concat_ws(' · '::text,
            CASE
                WHEN wa.message_type = 'template'::text THEN 'modello'::text
                ELSE NULL::text
            END,
            CASE wa.delivery_status
                WHEN 'failed'::text THEN '✗ non consegnato'::text || COALESCE(': '::text || wa.delivery_error, ''::text)
                WHEN 'read'::text THEN '✓✓ letto'::text
                WHEN 'delivered'::text THEN '✓✓ consegnato'::text
                WHEN 'sent'::text THEN '✓ inviato'::text
                ELSE NULL::text
            END), ''::text)
        END AS oggetto,
    COALESCE(NULLIF(wa.content_text, ''::text), '📎 allegato'::text) AS testo,
    wa.media_url,
    wa.created_at AS ts,
    'whatsapp_messages'::text AS ref_tabella,
    wa.id AS ref_id
   FROM whatsapp_messages wa
     JOIN marketing_contacts ct ON ct.company_id = wa.company_id AND regexp_replace(COALESCE(ct.phone, ''::text), '[^0-9]'::text, ''::text, 'g'::text) <> ''::text AND regexp_replace(COALESCE(ct.phone, ''::text), '[^0-9]'::text, ''::text, 'g'::text) = regexp_replace(COALESCE(
        CASE
            WHEN wa.direction = 'inbound'::text THEN wa.from_phone
            ELSE wa.to_phone
        END, ''::text), '[^0-9]'::text, ''::text, 'g'::text)
  WHERE wa.contact_id IS NULL
UNION ALL
 SELECT 'cliente'::text AS entita_tipo,
    p.id AS entita_id,
    wa.company_id,
    'whatsapp'::text AS canale,
        CASE
            WHEN wa.direction = 'inbound'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direzione,
        CASE
            WHEN wa.direction = 'inbound'::text THEN wa.from_phone
            ELSE wa.to_phone
        END AS controparte,
        CASE
            WHEN wa.direction = 'inbound'::text THEN NULL::text
            ELSE NULLIF(concat_ws(' · '::text,
            CASE
                WHEN wa.message_type = 'template'::text THEN 'modello'::text
                ELSE NULL::text
            END,
            CASE wa.delivery_status
                WHEN 'failed'::text THEN '✗ non consegnato'::text || COALESCE(': '::text || wa.delivery_error, ''::text)
                WHEN 'read'::text THEN '✓✓ letto'::text
                WHEN 'delivered'::text THEN '✓✓ consegnato'::text
                WHEN 'sent'::text THEN '✓ inviato'::text
                ELSE NULL::text
            END), ''::text)
        END AS oggetto,
    COALESCE(NULLIF(wa.content_text, ''::text), '📎 allegato'::text) AS testo,
    wa.media_url,
    wa.created_at AS ts,
    'whatsapp_messages'::text AS ref_tabella,
    wa.id AS ref_id
   FROM whatsapp_messages wa
     JOIN profiles p ON p.company_id = wa.company_id AND p.customer_type IS NOT NULL AND telefono_chiave(p.phone) IS NOT NULL AND telefono_chiave(p.phone) = telefono_chiave(
        CASE
            WHEN wa.direction = 'inbound'::text THEN wa.from_phone
            ELSE wa.to_phone
        END)
UNION ALL
 SELECT 'contatto'::text AS entita_tipo,
    r.contact_id AS entita_id,
    b.company_id,
    'whatsapp'::text AS canale,
    'out'::text AS direzione,
    r.phone AS controparte,
    NULLIF(concat_ws(' · '::text, 'modello'::text,
        CASE r.status
            WHEN 'failed'::text THEN '✗ non consegnato'::text || COALESCE(': '::text || r.error_message, ''::text)
            WHEN 'replied'::text THEN '✓✓ letto'::text
            WHEN 'read'::text THEN '✓✓ letto'::text
            WHEN 'delivered'::text THEN '✓✓ consegnato'::text
            WHEN 'sent'::text THEN '✓ inviato'::text
            ELSE NULL::text
        END), ''::text) AS oggetto,
    ('📣 Broadcast «'::text || COALESCE(NULLIF(b.nome, ''::text), b.template_name, 'WhatsApp'::text)) || '»'::text AS testo,
    NULL::text AS media_url,
    COALESCE(r.sent_at, b.started_at, b.created_at) AS ts,
    'whatsapp_broadcast_recipients'::text AS ref_tabella,
    r.id AS ref_id
   FROM whatsapp_broadcast_recipients r
     JOIN whatsapp_broadcasts b ON b.id = r.broadcast_id
     JOIN marketing_contacts ct ON ct.id = r.contact_id AND ct.company_id = b.company_id;
CREATE VIEW public.v_conversazioni_social WITH(security_invoker=true) AS
 SELECT 'contatto'::text AS entita_tipo,
    si.contact_id AS entita_id,
    sm.company_id,
    sm.piattaforma AS canale,
    sm.direzione,
    COALESCE(NULLIF(si.username, ''::text), si.nome) AS controparte,
    NULL::text AS oggetto,
    COALESCE(NULLIF(sm.testo, ''::text),
        CASE
            WHEN sm.media_url IS NOT NULL OR jsonb_array_length(sm.allegati) > 0 THEN '📎 allegato'::text
            ELSE ''::text
        END) AS testo,
    sm.media_url,
    sm.inviato_at AS ts,
    'social_messaggi'::text AS ref_tabella,
    sm.id AS ref_id
   FROM social_messaggi sm
     JOIN social_identita si ON si.id = sm.identita_id
  WHERE si.contact_id IS NOT NULL;
REVOKE ALL ON public.v_conversazioni_messaggi FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.v_conversazioni_social TO authenticated;
DROP FUNCTION public.conversazioni_non_lette(uuid);
CREATE OR REPLACE FUNCTION public.conversazioni_non_lette(p_company_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
DECLARE n integer;
BEGIN
  IF public.conversazioni_puo_accedere(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- 08/10/2026: prima ricostruiva l'intera lista (nomi, anteprime) solo per contarne le righe, ogni 30 secondi per
  -- ogni utente con il gestionale aperto. Ora conta solo i messaggi in arrivo dopo l'ultima lettura.
  WITH msg AS (
    SELECT m.entita_tipo, m.entita_id, m.ts FROM public.v_conversazioni_messaggi m WHERE m.company_id = p_company_id AND m.direzione = 'in'
    UNION ALL
    SELECT s.entita_tipo, s.entita_id, s.ts FROM public.v_conversazioni_social s WHERE s.company_id = p_company_id AND s.direzione = 'in'
  )
  SELECT count(*)::integer INTO n FROM (
    SELECT m.entita_tipo, m.entita_id
      FROM msg m
      LEFT JOIN public.conversazioni cv
             ON cv.company_id = p_company_id AND cv.entita_tipo = m.entita_tipo AND cv.entita_id = m.entita_id
     WHERE m.ts > COALESCE(cv.last_read_at, '-infinity'::timestamptz)
     GROUP BY m.entita_tipo, m.entita_id
  ) x;
  RETURN n;
END;
$function$;


REVOKE ALL ON FUNCTION public.conversazioni_non_lette(uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.conversazioni_non_lette(uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.conversazioni_lista(p_company_id uuid)
 RETURNS TABLE(entita_tipo text, entita_id uuid, nome text, email text, telefono text, ultimo_ts timestamp with time zone, ultimo_canale text, ultimo_direzione text, anteprima text, non_letti bigint, totale_messaggi bigint, stato text, assegnato_a uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
BEGIN
  IF public.conversazioni_puo_accedere(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  -- 08/10/2026: i non letti si contano in UN passaggio (prima: un conteggio sull'intera lista dei messaggi per OGNI
  -- conversazione, quadratico: 633 ms su BeMade a riposo, 1,5 s sotto carico, il 44% del tempo del database).
  -- Stesso risultato riga per riga, verificato su 4 aziende; ora 37 ms.
  RETURN QUERY
  WITH msg AS MATERIALIZED (
    SELECT m.entita_tipo, m.entita_id, m.ts, m.canale, m.direzione, m.testo FROM public.v_conversazioni_messaggi m WHERE m.company_id = p_company_id
    UNION ALL
    SELECT s.entita_tipo, s.entita_id, s.ts, s.canale, s.direzione, s.testo FROM public.v_conversazioni_social s WHERE s.company_id = p_company_id
  ),
  conv AS (
    SELECT c.entita_tipo, c.entita_id, c.stato, c.assegnato_a, c.last_read_at FROM public.conversazioni c WHERE c.company_id = p_company_id
  ),
  agg AS (
    SELECT m.entita_tipo, m.entita_id, count(*) AS tot, max(m.ts) AS last_ts,
           count(*) FILTER (WHERE m.direzione = 'in' AND m.ts > COALESCE(cv.last_read_at, '-infinity'::timestamptz)) AS nl
      FROM msg m
      LEFT JOIN conv cv ON cv.entita_tipo = m.entita_tipo AND cv.entita_id = m.entita_id
     GROUP BY m.entita_tipo, m.entita_id
  ),
  ultimo AS (
    SELECT DISTINCT ON (m.entita_tipo, m.entita_id) m.entita_tipo, m.entita_id, m.canale, m.direzione, m.testo
      FROM msg m ORDER BY m.entita_tipo, m.entita_id, m.ts DESC
  )
  SELECT
    a.entita_tipo, a.entita_id,
    CASE a.entita_tipo
      WHEN 'contatto' THEN NULLIF(trim(COALESCE(mc.first_name,'')||' '||COALESCE(mc.last_name,'')), '')
      WHEN 'cliente'  THEN NULLIF(trim(COALESCE(pr.first_name,'')||' '||COALESCE(pr.last_name,'')), '')
    END,
    CASE a.entita_tipo WHEN 'contatto' THEN mc.email WHEN 'cliente' THEN pr.email END,
    CASE a.entita_tipo WHEN 'contatto' THEN mc.phone WHEN 'cliente' THEN pr.phone END,
    a.last_ts, u.canale, u.direzione, left(u.testo, 140),
    a.nl::bigint, a.tot::bigint,
    COALESCE(cv.stato, 'aperta'), cv.assegnato_a
  FROM agg a
  JOIN ultimo u ON u.entita_tipo = a.entita_tipo AND u.entita_id = a.entita_id
  LEFT JOIN conv cv ON cv.entita_tipo = a.entita_tipo AND cv.entita_id = a.entita_id
  LEFT JOIN public.marketing_contacts mc ON a.entita_tipo = 'contatto' AND mc.id = a.entita_id
  LEFT JOIN public.profiles pr ON a.entita_tipo = 'cliente' AND pr.id = a.entita_id
  ORDER BY a.last_ts DESC
;
END;
$function$;
