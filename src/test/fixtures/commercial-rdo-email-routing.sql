-- Synthetic tenant, identity and mailbox policies; all data is created by the test.
CREATE SCHEMA auth;CREATE SCHEMA private;
CREATE ROLE authenticated;CREATE ROLE anon;CREATE ROLE service_role BYPASSRLS;
CREATE FUNCTION auth.uid()RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.user',true),'')::uuid$$;
CREATE FUNCTION private.commercial_verified_config_actor()RETURNS uuid LANGUAGE sql AS $$SELECT CASE WHEN current_setting('role',true)='service_role' THEN NULL::uuid ELSE auth.uid()END$$;
CREATE FUNCTION private.commercial_system_writer()RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('role',true)IN('service_role','postgres','supabase_admin')OR(coalesce(current_setting('role',true),'none')IN('none','')AND session_user::text IN('postgres','supabase_admin'))$$;
CREATE FUNCTION private.commercial_member(uuid,uuid)RETURNS boolean LANGUAGE sql AS $$SELECT $1 IS NOT NULL AND $2=nullif(current_setting('test.company',true),'')::uuid$$;
CREATE FUNCTION private.commercial_admin(uuid,uuid)RETURNS boolean LANGUAGE sql AS $$SELECT private.commercial_member($1,$2)AND current_setting('test.admin',true)='yes'$$;
CREATE FUNCTION public.user_can_access_company(uuid)RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('role',true)='service_role'OR $1=nullif(current_setting('test.company',true),'')::uuid$$;
CREATE TABLE public.companies(id uuid PRIMARY KEY);
CREATE TABLE public.marketing_contacts(id uuid,company_id uuid);
CREATE TABLE public.marketing_opportunities(id uuid,company_id uuid);
CREATE TABLE public.marketing_calendars(id uuid,company_id uuid,booking_settings jsonb);
CREATE TABLE public.appointments(id uuid,company_id uuid);
CREATE TABLE public.quotes(id uuid,company_id uuid);
CREATE TABLE public.orders(id uuid,company_id uuid);
CREATE TABLE public.commercial_resource_policies(company_id uuid);
CREATE TABLE public.email_inbox(id uuid PRIMARY KEY,company_id uuid,user_id uuid,from_email text,subject text,raw_text text,mailbox_folder text,rfq_supplier_id uuid);
CREATE TABLE public.supplier_rfqs(id uuid PRIMARY KEY,company_id uuid,rfq_number text,status text);
CREATE TABLE public.suppliers(id uuid PRIMARY KEY,company_id uuid,email text);
CREATE TABLE public.supplier_rfq_suppliers(id uuid PRIMARY KEY,company_id uuid,rfq_id uuid REFERENCES public.supplier_rfqs(id),supplier_id uuid REFERENCES public.suppliers(id),created_at timestamptz DEFAULT now(),email_inbox_id uuid,aggancio_da text,aggancio_confidenza numeric,aggancio_da_confermare boolean,status text,risposta_at timestamptz);
GRANT USAGE ON SCHEMA public,private,auth TO authenticated,service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT,INSERT ON public.email_inbox TO authenticated;
ALTER TABLE public.email_inbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY email_own_read ON public.email_inbox FOR SELECT TO authenticated USING(company_id=nullif(current_setting('test.company',true),'')::uuid AND user_id=auth.uid());
-- A legitimate actor insert is included to ensure the trigger never becomes a permission bypass.
CREATE POLICY email_own_insert ON public.email_inbox FOR INSERT TO authenticated WITH CHECK(company_id=nullif(current_setting('test.company',true),'')::uuid AND user_id=auth.uid());
