-- File-reference indexes; access is bound after the finite artifact reader.
BEGIN;
CREATE INDEX authorization_billing_xml_path ON public.documenti_fiscali(sdi_file_xml_url) INCLUDE(id,company_id) WHERE sdi_file_xml_url IS NOT NULL;
CREATE INDEX authorization_billing_imported_xml_path ON public.invoices(external_xml_url) INCLUDE(id,company_id) WHERE external_xml_url IS NOT NULL;
COMMIT;
