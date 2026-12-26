-- File-reference indexes; access is bound after the finite artifact reader.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS authorization_billing_xml_path ON public.documenti_fiscali(sdi_file_xml_url) INCLUDE(id,company_id) WHERE sdi_file_xml_url IS NOT NULL;
CREATE INDEX IF NOT EXISTS authorization_billing_imported_xml_path ON public.invoices(external_xml_url) INCLUDE(id,company_id) WHERE external_xml_url IS NOT NULL;
COMMIT;
