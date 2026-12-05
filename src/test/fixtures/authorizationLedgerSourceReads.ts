import { readFileSync } from "node:fs";
import { authorizationLedgerCommandsFixture } from "./authorizationLedgerCommands";
import sources from "./authorization-ledger-sources-native.json";
import credits from "./authorization-ledger-source-credit-native.json";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U } from "./authorizationDatabase";

/** Native selector SQL, with synthetic invoice, supplier and HR source RLS. */
export function authorizationLedgerSourceReadsFixture() {
  return authorizationLedgerCommandsFixture() + `
ALTER TABLE public.orders ADD COLUMN order_code text;
ALTER TABLE public.invoices ADD COLUMN invoice_number text,ADD COLUMN issue_date date,ADD COLUMN client_company_name text,
 ADD COLUMN total numeric,ADD COLUMN paid_amount numeric,ADD COLUMN order_id uuid,ADD COLUMN deleted_at timestamptz,
 ADD COLUMN document_type text DEFAULT 'invoice',ADD COLUMN status text DEFAULT 'issued',ADD COLUMN source_denied boolean DEFAULT false;
CREATE TABLE public.documenti_fiscali(id uuid PRIMARY KEY,company_id uuid NOT NULL,numero text NOT NULL,numero_progressivo integer NOT NULL,anno integer,data_emissione date,cliente_snapshot jsonb,
 totale_da_pagare numeric,totale_documento numeric,importo_pagato numeric,ordine_id uuid,deleted_at timestamptz,tipo text NOT NULL,stato text,
 documento_correlato_id uuid,sdi_stato text,source_denied boolean DEFAULT false);
CREATE TABLE public.fattura_ordine(company_id uuid,fattura_id uuid,ordine_id uuid);
CREATE TABLE private.fattura_commessa_quote(company_id uuid,fattura_id uuid,ordine_id uuid);
CREATE TABLE public.fatture_ricevute(id uuid PRIMARY KEY,company_id uuid,company_cost_id uuid,numero_fattura text,data_fattura date,cedente_ragione_sociale text,
 totale_documento numeric,imponibile_totale numeric,iva_totale numeric,ritenuta_importo numeric,stato text,tipo_documento text);
CREATE TABLE public.note_credito_storni(nota_id uuid);
CREATE TABLE public.employees(id uuid PRIMARY KEY,company_id uuid,first_name text,last_name text,net_salary numeric,is_active boolean);
CREATE TABLE public.hr_cedolini(id uuid,company_id uuid,employee_id uuid,anno int,mese int,netto numeric,data_pagamento date,stato text);
-- Native credit bodies use synthetic commercial-source primitives here;
-- the full-history chain supplies the actual source graph and RLS.
CREATE FUNCTION private.fattura_riga_commerciale_visibile(c uuid,r jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT r->>'company_id'=c::text AND NOT coalesce((r->>'source_denied')::boolean,false)$$;
CREATE FUNCTION private.office_visible_order(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
CREATE FUNCTION private.fattura_commessa_commerciale_visibile(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
CREATE FUNCTION private.office_order_rights(uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT '{"amounts":true}'::jsonb$$;
CREATE FUNCTION public.puo_gestire_documento_fiscale(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(auth.uid(),'can_view_billing',$1)$$;
CREATE FUNCTION public.nota_credito_importo(numeric,numeric,numeric,numeric) RETURNS numeric LANGUAGE sql STABLE AS $$SELECT coalesce($1,0)$$;
CREATE FUNCTION public.e_nota_credito_ricevuta(text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT $1='TD04'$$;
CREATE FUNCTION public.puo_vedere_documenti_fornitore() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission(auth.uid(),'can_view_costs')$$;
CREATE FUNCTION public.e_super_admin_dentro(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION private.fatture_ricevute_calcola_saldi(uuid,integer,uuid) RETURNS TABLE(id uuid,dovuto numeric,residuo numeric,stornata boolean) LANGUAGE sql STABLE AS $$SELECT f.id,f.totale_documento,f.totale_documento,false FROM public.fatture_ricevute f WHERE f.company_id=$1$$;
REVOKE ALL ON FUNCTION private.fatture_ricevute_calcola_saldi(uuid,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.fatture_ricevute_saldi(uuid,integer) RETURNS TABLE(id uuid,dovuto numeric,residuo numeric,stornata boolean) LANGUAGE sql STABLE SECURITY INVOKER AS $$SELECT f.id,f.totale_documento,f.totale_documento,false FROM public.fatture_ricevute f WHERE f.company_id=$1$$;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['invoices','documenti_fiscali'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY source_billing ON public.%I FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND public.has_permission(auth.uid(),''can_view_billing''))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['employees','hr_cedolini'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY source_hr ON public.%I FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND public.has_permission(auth.uid(),''can_view_employees''))',t);
 END LOOP;
END$$;
CREATE POLICY source_invoice_scope ON public.invoices AS RESTRICTIVE FOR SELECT TO authenticated USING(NOT source_denied);
CREATE POLICY source_document_scope ON public.documenti_fiscali AS RESTRICTIVE FOR SELECT TO authenticated USING(NOT source_denied);
ALTER TABLE public.fatture_ricevute ENABLE ROW LEVEL SECURITY;
CREATE POLICY source_supplier ON public.fatture_ricevute FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND public.puo_vedere_documenti_fornitore());
INSERT INTO public.invoices(id,company_id,invoice_number,issue_date,client_company_name,total,paid_amount,source_denied) VALUES
 ('ff460000-0000-4000-8000-000000000001','${A}','Visible','2026-01-03','Visible customer',100,20,false),
 ('ff460000-0000-4000-8000-000000000002','${B}','Foreign','2026-01-03','Foreign customer',900,0,false),
 ('ff460000-0000-4000-8000-000000000003','${A}','Restricted source','2026-01-03','Restricted customer',999,0,true);
INSERT INTO public.fatture_ricevute(id,company_id,numero_fattura,totale_documento,stato,tipo_documento)
 VALUES('ff460000-0000-4000-8000-000000000004','${A}','Supplier invoice',60,'registrata','TD01');
INSERT INTO public.employees VALUES('ff460000-0000-4000-8000-000000000005','${A}','Visible','Employee',1800,true),
 ('ff460000-0000-4000-8000-000000000006','${B}','Foreign','Employee',9900,true);
UPDATE public.staff_permissions SET can_view_billing=true,can_view_costs=true,can_view_employees=true WHERE user_id='${U}' AND company_id='${A}';
` + credits.map(f => f.definition + `;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.acl?.includes("service_role=X") ? `GRANT EXECUTE ON FUNCTION ${f.signature} TO service_role;` : ""}`).join("\n")
    + sources.map(f => f.definition + ";").join("\n") + `
CREATE OR REPLACE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure) RETURNS TABLE(funzione regprocedure,ristretta boolean) LANGUAGE sql AS $$
 SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('public.prima_nota_documenti_aperti(uuid,text)','private.commercial_raw_rpc_1405182(uuid,text)',false),
 ('public.prima_nota_documenti_aperti(uuid,text)','private.commercial_rls_rpc_1405182(uuid,text)',true),
 ('public.prima_nota_dipendenti(uuid,integer,integer)','private.commercial_raw_rpc_1405430(uuid,integer,integer)',false),
 ('public.prima_nota_dipendenti(uuid,integer,integer)','private.commercial_rls_rpc_1405430(uuid,integer,integer)',true)
 ) f(original,sig,restricted) WHERE f.original::regprocedure=rpc$$;
CREATE FUNCTION public.prima_nota_documenti_aperti(p_company uuid,p_direction text)
 RETURNS TABLE(tipo text,id uuid,numero text,data date,controparte text,totale numeric,residuo numeric,order_id uuid,order_code text)
 LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT * FROM private.commercial_raw_rpc_1405182(p_company,p_direction)$$;
CREATE FUNCTION public.prima_nota_dipendenti(p_company uuid,p_anno int,p_mese int)
 RETURNS TABLE(id uuid,nome text,netto_proposto numeric,origine text,cedolino_id uuid,pagato_il date)
 LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT * FROM private.commercial_raw_rpc_1405430(p_company,p_anno,p_mese)$$;
` + readFileSync("supabase/migrations/20290810172000_action_permissions_ledger_source_reads.sql", "utf8");
}
