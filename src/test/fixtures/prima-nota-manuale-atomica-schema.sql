-- Synthetic PostgreSQL17 bootstrap ONLY. No company/customer/provider data.
-- Auth helpers emulate claims in this disposable cluster; real repository RLS,
-- account/payment guards, invoice ledger and proposal are loaded by the runner.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE TYPE public.app_role AS ENUM('super_admin','admin','accountant','user');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.user',true),'')::uuid$$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT current_user::text$$;
CREATE FUNCTION public.get_my_company_id() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.company',true),'')::uuid$$;
CREATE FUNCTION public.utente_bloccato() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.blocked',true),'false')='true'$$;
CREATE FUNCTION public.utente_sola_lettura(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.readonly',true),'false')='true'$$;
CREATE FUNCTION public.utente_e_cliente_esterno() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION public.user_can_access_company(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT $1=public.get_my_company_id()$$;
CREATE FUNCTION public.e_amministratore_di(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.user_can_access_company($1) AND coalesce(current_setting('test.admin',true),'true')='true'$$;
CREATE FUNCTION public.has_role(uuid,public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT $1=auth.uid() AND coalesce(current_setting('test.role',true),'user')=$2::text$$;
CREATE FUNCTION public.has_permission(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT $1=auth.uid() AND CASE WHEN $2='can_view_prima_nota' THEN coalesce(current_setting('test.pn',true),'true')='true' WHEN $2='can_view_billing' THEN coalesce(current_setting('test.billing',true),'true')='true' ELSE false END$$;
CREATE FUNCTION public.has_permission_for_company(uuid,text,uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.user_can_access_company($3) AND public.has_permission($1,$2)$$;
CREATE FUNCTION public.user_can_write_accountant_company(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.user_can_access_company($1) AND coalesce(current_setting('test.accountant',true),'false')='true'$$;
CREATE FUNCTION public.user_can_read_accountant_company(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.user_can_write_accountant_company($1)$$;
CREATE FUNCTION public.aziende_con_uno_dei_permessi(text[]) RETURNS uuid[] LANGUAGE sql STABLE AS $$SELECT CASE WHEN EXISTS(SELECT 1 FROM unnest($1) p WHERE public.has_permission(auth.uid(),p)) THEN ARRAY[public.get_my_company_id()] ELSE '{}'::uuid[] END$$;
CREATE FUNCTION public.contabilita_puo_scrivere(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT auth.uid() IS NOT NULL AND public.user_can_access_company($1) AND NOT public.utente_bloccato() AND NOT public.utente_sola_lettura($1) AND (public.e_amministratore_di($1) OR public.has_permission(auth.uid(),'can_view_prima_nota'))$$;
CREATE TABLE public.companies(id uuid PRIMARY KEY);
CREATE TABLE public.suppliers(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),name text,deleted_at timestamptz);
CREATE TABLE public.orders(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),order_code text,status text,deleted_at timestamptz);
CREATE TABLE public.bank_accounts(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),display_name text,account_name text,is_active boolean DEFAULT true,currency text DEFAULT 'EUR');
-- Reduced operational-bank projection; underlying fixture RLS remains active.
CREATE VIEW public.bank_accounts_operativi WITH(security_invoker=true) AS SELECT * FROM public.bank_accounts;
CREATE TABLE public.contabilita_conti(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),mastro_id uuid,descrizione text,codice text,codice_standard text,natura text DEFAULT 'attivo',movimentabile boolean DEFAULT true,attivo boolean DEFAULT true);
CREATE TABLE public.invoices(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),order_id uuid,deleted_at timestamptz,document_type text DEFAULT 'invoice',invoice_number text,client_company_name text,total numeric,paid_amount numeric DEFAULT 0,status text DEFAULT 'issued',external_provider text,payment_date date,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE public.invoice_payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),invoice_id uuid REFERENCES invoices(id),amount numeric,payment_date date,payment_method text,reference text,notes text,created_by uuid,created_at timestamptz DEFAULT now());
CREATE TABLE public.documenti_fiscali(id uuid PRIMARY KEY,company_id uuid,stato text);
CREATE TABLE public.fatture_ricevute(id uuid PRIMARY KEY,company_id uuid,company_cost_id uuid);
CREATE TABLE public.bank_transactions(id uuid PRIMARY KEY,company_id uuid,account_id uuid,amount numeric,amount_eur numeric,currency text DEFAULT 'EUR',booking_date date,value_date date,description text,reconciliation_status text DEFAULT 'pending',chiuso_senza_documento text);
CREATE TABLE public.bank_reconciliations(id uuid PRIMARY KEY,company_id uuid,transaction_id uuid,matched_amount numeric,unmatched_at timestamptz,unmatch_reason text,prima_nota_id uuid,invoice_id uuid,documento_id uuid,movimento_id uuid,scadenza_id uuid,fattura_ricevuta_id uuid);
CREATE TABLE public.prima_nota_gruppi(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id),direction text,entry_date date,importo numeric,created_by uuid);
CREATE TABLE public.prima_nota_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES companies(id),direction text NOT NULL CHECK(direction IN('entrata','uscita')),category text,description text,amount numeric CHECK(amount>0),entry_date date NOT NULL,payment_method text,reference_number text,account_label text,bank_account_id uuid,conto_liquidita_id uuid,supplier_id uuid,order_id uuid,invoice_id uuid,invoice_payment_id uuid,documento_fiscale_id uuid,movimento_id uuid,scadenza_id uuid,cost_id uuid,installment_id uuid,sal_sub_id uuid,unita_movimento_id uuid,gruppo_id uuid,order_item_id uuid,f24_id uuid,employee_id uuid,cedolino_id uuid,is_auto boolean DEFAULT false,auto_source text,created_by uuid,created_at timestamptz DEFAULT clock_timestamp(),updated_at timestamptz DEFAULT clock_timestamp(),payment_request_id uuid,payment_payload jsonb,bank_transaction_id uuid,reversal_of uuid REFERENCES prima_nota_entries(id),notes text,attachment_url text,attachment_name text,reconciliation_method text DEFAULT 'manual');
CREATE UNIQUE INDEX pn_payment_request_unique ON public.prima_nota_entries(company_id,payment_request_id) WHERE payment_request_id IS NOT NULL;
CREATE UNIQUE INDEX pn_reversal_unique ON public.prima_nota_entries(reversal_of) WHERE reversal_of IS NOT NULL;
CREATE UNIQUE INDEX prima_nota_invoice_payment_unico ON public.prima_nota_entries(invoice_payment_id) WHERE invoice_payment_id IS NOT NULL;
ALTER TABLE public.prima_nota_entries ADD CONSTRAINT prima_nota_entries_gruppo_id_fkey FOREIGN KEY(gruppo_id) REFERENCES public.prima_nota_gruppi(id) ON DELETE SET NULL;
CREATE TABLE public.company_costs(id uuid PRIMARY KEY,company_id uuid,amount numeric,is_paid boolean,cost_type text,paid_date date);
CREATE TABLE public.rate_fornitori(id uuid PRIMARY KEY,company_cost_id uuid,company_id uuid,stato text,importo numeric,pagata_il date);
CREATE TABLE public.sal_sub_pagamenti(company_id uuid,prima_nota_id uuid);
CREATE TABLE public.unita_movimenti(id uuid PRIMARY KEY,company_id uuid,prima_nota_id uuid,storno_prima_nota_id uuid);
CREATE TABLE public.order_installments(id uuid PRIMARY KEY,order_id uuid,is_paid boolean DEFAULT false,paid_date date,amount numeric,label text);
CREATE TABLE public.scadenze(id uuid PRIMARY KEY,company_id uuid,invoice_id uuid,prima_nota_entry_id uuid,amount numeric,paid_amount numeric DEFAULT 0,status text,direction text,due_date date);
GRANT USAGE ON SCHEMA public,private,auth TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
ALTER TABLE public.prima_nota_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
-- The runner installs real PN/invoice policies. Remaining reduced lookup tables
-- use explicit tenant-scoped fixture policies, never global visibility.
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['suppliers','orders','bank_accounts','contabilita_conti','invoices','documenti_fiscali','company_costs','prima_nota_gruppi'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY fixture_lookup_tenant ON public.%I FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id())',t);
 END LOOP;
END$$;
