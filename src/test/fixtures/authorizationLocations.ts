/** Synthetic schema for the real location policies and semantic RPC. */
export const authorizationLocationsFixture = `
CREATE FUNCTION public.has_permission_for_company(u uuid,k text,c uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u AND NOT is_blocked) THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM public.user_roles r JOIN public.profiles p ON p.id=r.user_id WHERE r.user_id=u AND (r.role='super_admin' OR r.role='company_admin' AND p.company_id=c)) THEN RETURN true; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=u AND p.company_id=c AND r.role='company_staff') AND NOT EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=u AND m.company_id=c AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())) THEN RETURN false; END IF;
 EXECUTE format('SELECT %I FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2',k) INTO result USING u,c;
 RETURN coalesce(result,false);
END $$;
CREATE FUNCTION public.get_my_company_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT company_id FROM public.profiles WHERE id=auth.uid()$$;
CREATE FUNCTION public.utente_e_cliente_esterno() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='customer') AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role<>'customer')$$;
CREATE TABLE public.sedi(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),nome text NOT NULL,tipo text NOT NULL,indirizzo text,citta text,cap text,provincia text,colore text DEFAULT '#1E3A5F',attiva boolean DEFAULT true,principale boolean DEFAULT false,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),regione text,nazione text DEFAULT 'Italia',telefono text,email text,responsabile_sede text,orari_apertura text,note_interne text,lat numeric,lng numeric,booking_capacity int NOT NULL DEFAULT 1);
CREATE TABLE public.company_subscriptions(company_id uuid,plan_id uuid,status text);
CREATE TABLE public.quotes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,sede_id uuid REFERENCES sedi(id));
CREATE TABLE public.orders(LIKE public.quotes INCLUDING ALL);
CREATE TABLE public.marketing_contacts(LIKE public.quotes INCLUDING ALL);
CREATE TABLE public.company_costs(LIKE public.quotes INCLUDING ALL);
CREATE TABLE public.invoices(LIKE public.quotes INCLUDING ALL);
ALTER TABLE public.sedi ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.sedi TO authenticated;
CREATE POLICY blocco_utente_bloccato ON public.sedi AS RESTRICTIVE FOR ALL TO authenticated USING(NOT public.utente_bloccato()) WITH CHECK(NOT public.utente_bloccato());
CREATE POLICY sedi_select ON public.sedi FOR SELECT USING(company_id=public.get_my_company_id() AND NOT public.utente_e_cliente_esterno());
CREATE POLICY sedi_scrittura ON public.sedi FOR ALL TO authenticated USING(NOT public.utente_e_cliente_esterno() AND public.has_permission_for_company(auth.uid(),'can_edit_settings_orders',company_id)) WITH CHECK(NOT public.utente_e_cliente_esterno() AND public.has_permission_for_company(auth.uid(),'can_edit_settings_orders',company_id));
`;
