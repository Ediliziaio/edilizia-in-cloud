import columns from "./authorization-staff-columns.json";
import { DEFAULT_PERMISSIONS } from "@/components/users/permissionsDefaults";
export const AUTH_COMPANY_A = "a0000000-0000-4000-8000-000000000001";
export const AUTH_COMPANY_B = "a0000000-0000-4000-8000-000000000002";
export const AUTH_ADMIN = "10000000-0000-4000-8000-000000000001";
export const AUTH_STAFF = "10000000-0000-4000-8000-000000000002";
export const AUTH_OTHER_ADMIN = "10000000-0000-4000-8000-000000000003";
const ident = (s: string) => '"' + s.replaceAll('"', '""') + '"';
export function authorizationDatabaseFixture() {
  const extra = columns
    .filter(
      (c) =>
        !["id", "user_id", "company_id", "created_at", "updated_at"].includes(
          c.column_name,
        ),
    )
    .map((c) => {
      const key = c.column_name;
      const raw = (DEFAULT_PERMISSIONS as unknown as Record<string, unknown>)[
        key
      ];
      if (key === "must_change_password")
        return ident(key) + " boolean DEFAULT true";
      if (c.data_type === "boolean")
        return (
          ident(key) +
          " boolean NOT NULL DEFAULT " +
          (raw === true ? "true" : "false")
        );
      if (c.data_type === "ARRAY") return ident(key) + " text[] DEFAULT '{}'";
      if (c.data_type === "bigint") return ident(key) + " bigint DEFAULT 0";
      return ident(key) + " text";
    });
  return `
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;CREATE SCHEMA private;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
 CREATE TABLE public.companies(id uuid PRIMARY KEY);
 CREATE TABLE public.profiles(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),is_blocked boolean NOT NULL DEFAULT false);
 CREATE TABLE public.user_roles(user_id uuid REFERENCES profiles(id),role text);
 CREATE TABLE public.multi_company_access(user_id uuid REFERENCES profiles(id),company_id uuid REFERENCES companies(id),access_role text,status text,expires_at timestamptz);
 CREATE TABLE public.accountant_firm_members(firm_id uuid,user_id uuid REFERENCES profiles(id),status text);
 CREATE TABLE public.accountant_company_access(firm_id uuid,company_id uuid REFERENCES companies(id),status text,access_mode text);
 CREATE TABLE public.hr_profili(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),user_id uuid REFERENCES profiles(id),responsabile_id uuid,nome text,cognome text,mansione text,reparto text,sede_id uuid,posizione_organigramma int DEFAULT 0,attivo boolean NOT NULL DEFAULT true,data_cessazione date);
 CREATE TABLE public.staff_permissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES profiles(id),company_id uuid REFERENCES companies(id),created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),${extra.join(",")},UNIQUE(user_id,company_id));
 CREATE FUNCTION public.utente_bloccato() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT is_blocked FROM public.profiles WHERE id=auth.uid()),true)$$;
 CREATE FUNCTION public.e_amministratore_di(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=auth.uid() AND p.company_id=c AND r.role='company_admin') OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=auth.uid() AND m.company_id=c AND m.access_role='company_admin' AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))$$;
 CREATE FUNCTION public.can_view_company_people(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT public.e_amministratore_di(c) OR EXISTS(SELECT 1 FROM public.staff_permissions p WHERE p.user_id=auth.uid() AND p.company_id=c AND p.can_view_settings_people)$$;
 ALTER TABLE public.staff_permissions ENABLE ROW LEVEL SECURITY;
 CREATE POLICY own_permissions ON public.staff_permissions FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.e_amministratore_di(company_id));
 CREATE POLICY admin_permissions ON public.staff_permissions FOR ALL TO authenticated USING(public.e_amministratore_di(company_id)) WITH CHECK(public.e_amministratore_di(company_id));
 GRANT USAGE ON SCHEMA public,auth TO authenticated;
 GRANT ALL ON public.staff_permissions TO authenticated;
 INSERT INTO companies VALUES('${AUTH_COMPANY_A}'),('${AUTH_COMPANY_B}');
 INSERT INTO profiles(id,company_id) VALUES('${AUTH_ADMIN}','${AUTH_COMPANY_A}'),('${AUTH_STAFF}','${AUTH_COMPANY_A}'),('${AUTH_OTHER_ADMIN}','${AUTH_COMPANY_B}');
 INSERT INTO user_roles VALUES('${AUTH_ADMIN}','company_admin'),('${AUTH_STAFF}','company_staff'),('${AUTH_OTHER_ADMIN}','company_admin');
 INSERT INTO staff_permissions(user_id,company_id,can_view_orders,can_edit_orders) VALUES('${AUTH_STAFF}','${AUTH_COMPANY_A}',true,true);
 `;
}
