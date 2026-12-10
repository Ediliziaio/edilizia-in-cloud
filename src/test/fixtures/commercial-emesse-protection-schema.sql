-- Synthetic fiscal data and actor policies; the rule and trigger are loaded separately.
CREATE FUNCTION auth.role()RETURNS text LANGUAGE sql STABLE AS $$SELECT current_setting('role',true)$$;
CREATE TABLE public.documenti_fiscali(
 id uuid PRIMARY KEY,company_id uuid,tipo text,stato text,numero text,numero_progressivo integer,anno integer,serie text,
 data_emissione date,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
 sdi_id_trasmissione text,sdi_stato text,sdi_identificativo text,sdi_notifica_tipo text,sdi_data_consegna timestamptz,
 importo_pagato numeric DEFAULT 0,pagato_at timestamptz,documento_correlato_id uuid,deleted_at timestamptz,
 oggetto text,note_interne text,ddt_fatturato boolean,ddt_fattura_id uuid);
CREATE TABLE public.documenti_fiscali_storico(documento_id uuid,company_id uuid,operazione text,esito text,stato_prima text,stato_dopo text,campi text[],differenze jsonb);
CREATE TABLE public.billing_sync_log(company_id uuid,provider text,status text,documento_fiscale_id uuid,invoice_id uuid);
CREATE TABLE public.email_delivery_log(company_id uuid,template_type text,metadata jsonb,status text);
CREATE TABLE private.documento_email_richieste(company_id uuid,documento_id uuid,stato text);
GRANT SELECT,UPDATE,DELETE ON public.documenti_fiscali TO authenticated;
GRANT ALL ON public.documenti_fiscali,public.documenti_fiscali_storico,public.billing_sync_log,public.email_delivery_log TO service_role;
ALTER TABLE public.documenti_fiscali ENABLE ROW LEVEL SECURITY;
CREATE POLICY doc_read ON public.documenti_fiscali FOR SELECT TO authenticated USING(company_id=nullif(current_setting('test.company',true),'')::uuid);
CREATE POLICY doc_edit ON public.documenti_fiscali FOR UPDATE TO authenticated USING(company_id=nullif(current_setting('test.company',true),'')::uuid AND current_setting('test.edit',true)='yes') WITH CHECK(company_id=nullif(current_setting('test.company',true),'')::uuid AND current_setting('test.edit',true)='yes');
CREATE POLICY doc_delete ON public.documenti_fiscali FOR DELETE TO authenticated USING(company_id=nullif(current_setting('test.company',true),'')::uuid AND current_setting('test.edit',true)='yes');
-- No authenticated grants to billing evidence, audit history or private email evidence.
