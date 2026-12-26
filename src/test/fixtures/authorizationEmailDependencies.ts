import native from "./authorization-email-dependencies-native.json";

/** Real command/reader bodies with explicit synthetic dependencies. Encryption
 * and vector ranking are outside this action-boundary fixture; no secret/token
 * or provider connection is used. Canonical migration replay covers real DDL. */
export function authorizationEmailDependencies(
  company: string,
  actor: string,
  message: string,
) {
  return `
 CREATE FUNCTION public.get_effective_company_id() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT public.get_my_company_id()$$;
 CREATE FUNCTION public.aziende_con_uno_dei_permessi(keys text[]) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(array_agg(c.id),'{}') FROM public.companies c WHERE EXISTS(SELECT 1 FROM unnest(keys)k WHERE public.has_permission_for_company(auth.uid(),k,c.id))$$;
 CREATE FUNCTION public.is_super_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_role(u,'super_admin'::public.app_role)$$;
 CREATE TYPE public.email_categoria_v2 AS ENUM('fattura','altro','preventivo','spam');
 CREATE DOMAIN public.vector AS text;
 CREATE TABLE public.documenti_fiscali(id uuid PRIMARY KEY,company_id uuid,tipo text,numero text);
 CREATE TABLE public.email_delivery_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,sent_at timestamptz,recipient text,subject text,status text,delivered_at timestamptz,opened_at timestamptz,error_message text,metadata jsonb,template_type text,from_email text);
 CREATE TABLE public.email_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
 CREATE TABLE public.deliverability_metriche(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
 CREATE TABLE public.company_email_preferences(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,sender_name text);
 ALTER TABLE public.company_email_preferences ADD logo_url text,ADD primary_color text NOT NULL DEFAULT '#1E3A5F',
 ADD secondary_color text NOT NULL DEFAULT '#F97316',ADD footer_text text,ADD footer_show_powered_by boolean NOT NULL DEFAULT true,
 ADD sender_prefix text NOT NULL DEFAULT 'no-reply',ADD reply_to_email text NOT NULL DEFAULT 'reply@example.test',
 ADD transactional_domain_id uuid,ADD marketing_domain_id uuid,ADD unsubscribe_footer_html text;
 CREATE UNIQUE INDEX email_preferences_fixture_company ON public.company_email_preferences(company_id);
 CREATE TABLE public.company_email_domains(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,domain text);
 CREATE TABLE public.email_regole(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,nome text);
 CREATE TABLE public.mittenti_noti(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
 CREATE TABLE public.email_documento_estratto(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,email_id uuid,stato text);
 CREATE TABLE public.email_ddt_carico(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,email_id uuid,stato text);
 CREATE TABLE public.email_scadenza_bozza(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,email_id uuid,stato text);
 CREATE TABLE public.email_opportunita_bozza(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,email_id uuid,stato text);
 CREATE TABLE public.email_evento_bozza(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,email_id uuid,stato text);
 CREATE TABLE public.email_collegamenti(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,email_id uuid);
 CREATE TABLE public.email_attachments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,user_id uuid,inbox_id uuid,outbox_id uuid);
 CREATE TABLE public.email_inbox_labels(inbox_id uuid,label_id uuid);
 CREATE TABLE public.sequenze(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
 CREATE TABLE public.sequenze_esecuzioni(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,stato text);
 CREATE TABLE public.sequenze_invii(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
 CREATE TABLE public.bonifica_azioni(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
 CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY,company_id uuid);
 CREATE TABLE public.supplier_rfqs(id uuid PRIMARY KEY,company_id uuid);
 CREATE TABLE public.procurement_document_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,kind text);
 INSERT INTO public.supplier_rfqs VALUES('${message}','${company}');
 ${native.procurementGuard.definition}
 CREATE TRIGGER procurement_email_validate BEFORE INSERT OR UPDATE OF procurement_context,company_id ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION public.procurement_email_validate();
 GRANT SELECT ON public.purchase_orders,public.supplier_rfqs TO authenticated;
 CREATE TABLE public.digest_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
 CREATE TABLE public.notifiche_preferenze(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
 CREATE SCHEMA storage;
 CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text);
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
 GRANT USAGE ON SCHEMA storage TO authenticated;
 GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
 CREATE POLICY native_storage ON storage.objects FOR ALL TO authenticated USING(split_part(name,'/',1)=auth.uid()::text) WITH CHECK(split_part(name,'/',1)=auth.uid()::text);
 CREATE UNIQUE INDEX oauth_personal_key ON public.email_oauth_connections(company_id,user_id,provider,lower(email_address)) WHERE user_id IS NOT NULL;
 -- Test encryption primitive: never real encryption or a credential fixture.
 CREATE FUNCTION public.email_oauth_encrypt_token(token text) RETURNS bytea LANGUAGE sql AS $$SELECT convert_to(token,'UTF8')$$;
 INSERT INTO public.documenti_fiscali VALUES('${message}','${company}','fattura','1');
 INSERT INTO public.email_delivery_log(company_id,sent_at,recipient,subject,status,metadata,template_type) VALUES('${company}','2026-01-01','recipient@example.test','Native document','sent',jsonb_build_object('documento_id','${message}'),'documento_send');
 UPDATE public.email_inbox SET is_personale=false,is_trashed=false,categoria='fattura' WHERE id='${message}';
 UPDATE public.staff_permissions SET can_view_billing=true WHERE user_id='${actor}' AND company_id='${company}';
 ${native.oauth.definition}
 ${native.documentsGuard.definition}
 ${
    native.entries.map((entry) =>
      entry.definition.replace("vector(1536)", "vector")
    ).join("\n")
  }
 `;
}
