-- Dedicated Storage fixture: permissive old company policies deliberately favor
-- an attacker; real ACL/ancestor migrations are loaded separately, never stubbed.
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean DEFAULT false);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text REFERENCES storage.buckets(id),name text,owner_id text,metadata jsonb,UNIQUE(bucket_id,name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE POLICY old_company_select ON storage.objects FOR SELECT TO authenticated USING(true);
CREATE POLICY old_company_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(true);
CREATE POLICY old_company_update ON storage.objects FOR UPDATE TO authenticated USING(true) WITH CHECK(true);
CREATE POLICY old_company_delete ON storage.objects FOR DELETE TO authenticated USING(true);
GRANT USAGE ON SCHEMA storage TO authenticated,service_role;
GRANT ALL ON ALL TABLES IN SCHEMA storage TO authenticated,service_role;
INSERT INTO storage.buckets(id,name,public)SELECT x,x,false FROM unnest(ARRAY['quote-pdfs','quote-materials','marketing-attachments','surveys','order-attachments','order-variation-documents','computi','documenti-smart','silvio-uploads','email-attachments','campo-rapportini','firme-tecnici','sr-progetti','fv-progetti'])x;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS pdf_storage_path text,ADD COLUMN IF NOT EXISTS contratto_firmato jsonb,ADD COLUMN IF NOT EXISTS computo_upload_id uuid,ADD COLUMN IF NOT EXISTS ai_pdf_run_id uuid;
-- Actual FK shapes required for Storage source resolution.
ALTER TABLE quotes ADD CONSTRAINT storage_fixture_quote_oppty FOREIGN KEY(opportunity_id) REFERENCES marketing_opportunities(id);
ALTER TABLE orders ADD CONSTRAINT storage_fixture_order_oppty FOREIGN KEY(opportunity_id) REFERENCES marketing_opportunities(id);
CREATE TABLE surveys(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),opportunity_id uuid REFERENCES marketing_opportunities(id),order_id uuid REFERENCES orders(id),pdf_report_url text);
CREATE TABLE survey_media(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),survey_id uuid REFERENCES surveys(id),storage_path text,url text,thumbnail_url text);
CREATE TABLE signature_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),quote_id uuid REFERENCES quotes(id),order_id uuid REFERENCES orders(id),gruppo_firma_id uuid,documento_path text,signed_pdf_path text);
CREATE TABLE appalto_sal(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),order_id uuid REFERENCES orders(id),pdf_path text,accettato_allegato_path text);
CREATE TABLE order_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid REFERENCES orders(id));
CREATE TABLE order_item_attachments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_item_id uuid REFERENCES order_items(id),file_url text);
CREATE TABLE order_attachments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid REFERENCES orders(id),file_url text,thumb_path text);
CREATE TABLE marketing_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),contact_id uuid REFERENCES marketing_contacts(id),opportunity_id uuid REFERENCES marketing_opportunities(id),file_url text);
CREATE TABLE computo_uploads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),quote_id uuid REFERENCES quotes(id),order_id uuid REFERENCES orders(id),storage_path text);
ALTER TABLE quotes ADD CONSTRAINT storage_fixture_quote_computo FOREIGN KEY(computo_upload_id) REFERENCES computo_uploads(id);
CREATE TABLE preventivo_da_foto_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),input_json jsonb);
ALTER TABLE quotes ADD CONSTRAINT storage_fixture_quote_run FOREIGN KEY(ai_pdf_run_id) REFERENCES preventivo_da_foto_runs(id);
CREATE TABLE document_analysis_results(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),uploaded_by uuid,storage_bucket text,storage_path text,related_entities jsonb);
CREATE TABLE quote_pdf_materials(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),storage_path text);
CREATE TABLE fv_template_pdf(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),pdf_blocchi jsonb);
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role,authenticated;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS source text;
CREATE TABLE bgn_progetti(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),ordine_id uuid REFERENCES orders(id),contratto_firmato jsonb);
CREATE TABLE computo_preventivo_drafts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),created_by uuid,payload jsonb,total numeric);
GRANT ALL ON bgn_progetti,computo_preventivo_drafts TO authenticated,service_role;
ALTER TABLE bgn_progetti ENABLE ROW LEVEL SECURITY;CREATE POLICY existing_company ON bgn_progetti TO authenticated USING(company_id=get_user_company_id(auth.uid())) WITH CHECK(company_id=get_user_company_id(auth.uid()));
ALTER TABLE computo_preventivo_drafts ENABLE ROW LEVEL SECURITY;CREATE POLICY existing_company ON computo_preventivo_drafts TO authenticated USING(company_id=get_user_company_id(auth.uid())) WITH CHECK(company_id=get_user_company_id(auth.uid()));
ALTER TABLE marketing_documents ENABLE ROW LEVEL SECURITY;CREATE POLICY existing_company ON marketing_documents TO authenticated USING(company_id=get_user_company_id(auth.uid())) WITH CHECK(company_id=get_user_company_id(auth.uid()));

-- Existing immutable receipts are service-readable only (no browser grant).
CREATE TABLE whatsapp_quote_artifacts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),module text DEFAULT 'bagni',project_id uuid REFERENCES bgn_progetti(id),storage_path text);
ALTER TABLE whatsapp_quote_artifacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON whatsapp_quote_artifacts FROM PUBLIC,anon,authenticated;
GRANT SELECT ON whatsapp_quote_artifacts TO service_role;
