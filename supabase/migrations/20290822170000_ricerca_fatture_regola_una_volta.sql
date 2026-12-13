-- 07/12/2026 — La ricerca delle fatture andava in timeout («Ricerca non disponibile»).
--
-- La regola di lettura di `search_private.invoice_postings` e `invoice_units` controllava la
-- fattura madre con un EXISTS (sotto le sue regole) e `extra_visible()` riga per riga. Poiché
-- `strpos(token, …)` non è leakproof, Postgres valuta la regola PRIMA del filtro sul termine:
-- su Demo 2 voleva dire 77.000 righe ricontrollate a ogni ricerca (oltre 60 secondi; la pagina
-- si arrende dopo 12). Le 18.000 parole che vengono dagli ordini collegati costavano di più.
--
-- Stesso significato, calcolato una volta per ricerca: le fatture leggibili, gli ordini, le
-- bolle e gli allegati collegati diventano insiemi (sottoquery non correlate, che Postgres
-- mette in una tabella hash), letti sempre con le regole di chi cerca. Resta riga per riga
-- solo ciò che è raro: le righe delle fatture importate e le letture OCR degli allegati.
-- Provato prima su un campione di 5.159 righe come utente vero: vecchia e nuova regola
-- danno le stesse 4.359 righe visibili.
--
-- ALTER POLICY prende per un istante i lock di supautils su auth: migrazione breve.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER POLICY source_visibility ON search_private.invoice_postings USING (
(CASE invoice_postings.source
   WHEN 'ricevute' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (SELECT f.id, f.company_id FROM public.fatture_ricevute f)
   WHEN 'native' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (SELECT f.id, f.company_id FROM public.documenti_fiscali f WHERE f.deleted_at IS NULL)
   WHEN 'importate' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (SELECT f.id, f.company_id FROM public.invoices f WHERE f.deleted_at IS NULL)
     AND (invoice_postings.unit_key !~~ 'import-line:%' OR EXISTS (SELECT 1 FROM public.invoice_lines l
           WHERE l.id = search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2)) AND l.invoice_id = invoice_postings.document_id))
   ELSE false END)
AND (CASE
   WHEN invoice_postings.unit_key !~ '^(attachment:|attachment_ocr:|related_ddt:|related_oda:|related_native_ddt:)' THEN true
   WHEN invoice_postings.unit_key ~~ 'related_oda:%' THEN invoice_postings.source = 'ricevute'
     AND (invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 3))) IN (
       SELECT p.company_id, x.doc, p.id, i.id FROM public.purchase_orders p
         JOIN public.purchase_order_items i ON i.purchase_order_id = p.id AND i.company_id = p.company_id
         JOIN (SELECT f.id AS doc, f.company_id, f.purchase_order_id AS po FROM public.fatture_ricevute f WHERE f.purchase_order_id IS NOT NULL
               UNION SELECT l.fattura_id, l.company_id, l.purchase_order_id FROM public.fattura_ricevuta_ordini l) x
           ON x.po = p.id AND x.company_id = p.company_id)
   WHEN invoice_postings.unit_key ~~ 'related_ddt:%' THEN invoice_postings.source = 'ricevute'
     AND (invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 3))) IN (
       SELECT l.company_id, l.fattura_ricevuta_id, l.ddt_ricezione_id, r.id FROM public.fattura_ddt l
         JOIN public.ddt_ricezione d ON d.id = l.ddt_ricezione_id AND d.company_id = l.company_id
         JOIN public.ddt_righe r ON r.ddt_ricezione_id = d.id AND r.company_id = d.company_id)
   WHEN invoice_postings.unit_key ~~ 'related_native_ddt:%' THEN invoice_postings.source = 'native'
     AND (invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2))) IN (
       SELECT d.company_id, d.ddt_fattura_id, d.id FROM public.documenti_fiscali d WHERE d.tipo = 'ddt' AND d.deleted_at IS NULL)
   WHEN invoice_postings.unit_key ~~ 'attachment:%' THEN
     (invoice_postings.source, invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2))) IN (
       SELECT 'ricevute'::text, a.company_id, a.fattura_ricevuta_id, a.id FROM public.fattura_allegati a WHERE a.fattura_ricevuta_id IS NOT NULL
       UNION ALL SELECT 'native'::text, a.company_id, a.documento_fiscale_id, a.id FROM public.fattura_allegati a WHERE a.documento_fiscale_id IS NOT NULL
       UNION ALL SELECT 'importate'::text, a.company_id, a.invoice_id, a.id FROM public.fattura_allegati a WHERE a.invoice_id IS NOT NULL)
   ELSE search_private.extra_visible(invoice_postings.source, invoice_postings.document_id, invoice_postings.company_id, invoice_postings.unit_key) END)

);

ALTER POLICY source_visibility ON search_private.invoice_units USING (
(CASE invoice_units.source
   WHEN 'ricevute' THEN (invoice_units.document_id, invoice_units.company_id) IN (SELECT f.id, f.company_id FROM public.fatture_ricevute f)
   WHEN 'native' THEN (invoice_units.document_id, invoice_units.company_id) IN (SELECT f.id, f.company_id FROM public.documenti_fiscali f WHERE f.deleted_at IS NULL)
   WHEN 'importate' THEN (invoice_units.document_id, invoice_units.company_id) IN (SELECT f.id, f.company_id FROM public.invoices f WHERE f.deleted_at IS NULL)
     AND (invoice_units.unit_key !~~ 'import-line:%' OR EXISTS (SELECT 1 FROM public.invoice_lines l
           WHERE l.id = search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2)) AND l.invoice_id = invoice_units.document_id))
   ELSE false END)
AND (CASE
   WHEN invoice_units.unit_key !~ '^(attachment:|attachment_ocr:|related_ddt:|related_oda:|related_native_ddt:)' THEN true
   WHEN invoice_units.unit_key ~~ 'related_oda:%' THEN invoice_units.source = 'ricevute'
     AND (invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 3))) IN (
       SELECT p.company_id, x.doc, p.id, i.id FROM public.purchase_orders p
         JOIN public.purchase_order_items i ON i.purchase_order_id = p.id AND i.company_id = p.company_id
         JOIN (SELECT f.id AS doc, f.company_id, f.purchase_order_id AS po FROM public.fatture_ricevute f WHERE f.purchase_order_id IS NOT NULL
               UNION SELECT l.fattura_id, l.company_id, l.purchase_order_id FROM public.fattura_ricevuta_ordini l) x
           ON x.po = p.id AND x.company_id = p.company_id)
   WHEN invoice_units.unit_key ~~ 'related_ddt:%' THEN invoice_units.source = 'ricevute'
     AND (invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 3))) IN (
       SELECT l.company_id, l.fattura_ricevuta_id, l.ddt_ricezione_id, r.id FROM public.fattura_ddt l
         JOIN public.ddt_ricezione d ON d.id = l.ddt_ricezione_id AND d.company_id = l.company_id
         JOIN public.ddt_righe r ON r.ddt_ricezione_id = d.id AND r.company_id = d.company_id)
   WHEN invoice_units.unit_key ~~ 'related_native_ddt:%' THEN invoice_units.source = 'native'
     AND (invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2))) IN (
       SELECT d.company_id, d.ddt_fattura_id, d.id FROM public.documenti_fiscali d WHERE d.tipo = 'ddt' AND d.deleted_at IS NULL)
   WHEN invoice_units.unit_key ~~ 'attachment:%' THEN
     (invoice_units.source, invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2))) IN (
       SELECT 'ricevute'::text, a.company_id, a.fattura_ricevuta_id, a.id FROM public.fattura_allegati a WHERE a.fattura_ricevuta_id IS NOT NULL
       UNION ALL SELECT 'native'::text, a.company_id, a.documento_fiscale_id, a.id FROM public.fattura_allegati a WHERE a.documento_fiscale_id IS NOT NULL
       UNION ALL SELECT 'importate'::text, a.company_id, a.invoice_id, a.id FROM public.fattura_allegati a WHERE a.invoice_id IS NOT NULL)
   ELSE search_private.extra_visible(invoice_units.source, invoice_units.document_id, invoice_units.company_id, invoice_units.unit_key) END)

);

