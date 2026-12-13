-- 07/12/2026 — Ricerca fatture, seconda parte: gli insiemi della regola di lettura (vedi
-- 20290822170000) si calcolano solo sull'azienda che si sta cercando, non su tutta la
-- piattaforma: Demo 2, fatture leggibili da 370 a 14 ms, e la ricerca per numero fa fino a 15
-- interrogazioni, ognuna con i suoi insiemi.
--
-- `search_invoice_documents` scrive `search.azienda` (solo per la transazione) dopo aver
-- validato i parametri. Il filtro può solo RESTRINGERE: una riga deve comunque stare fra quelle
-- che chi cerca può leggere con le sue regole; un valore scritto a mano nasconde righe, non ne
-- mostra. Senza il valore (chi legge le tabelle da fuori della ricerca) vale tutto come prima:
-- il secondo ramo di ogni UNION ALL scatta solo se `search.azienda` è vuota.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER POLICY source_visibility ON search_private.invoice_postings USING (
(CASE invoice_postings.source
   WHEN 'ricevute' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (
         SELECT f.id, f.company_id FROM public.fatture_ricevute f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
         UNION ALL SELECT f.id, f.company_id FROM public.fatture_ricevute f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL)
   WHEN 'native' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (
         SELECT f.id, f.company_id FROM public.documenti_fiscali f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND f.deleted_at IS NULL
         UNION ALL SELECT f.id, f.company_id FROM public.documenti_fiscali f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND f.deleted_at IS NULL)
   WHEN 'importate' THEN (invoice_postings.document_id, invoice_postings.company_id) IN (
         SELECT f.id, f.company_id FROM public.invoices f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND f.deleted_at IS NULL
         UNION ALL SELECT f.id, f.company_id FROM public.invoices f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND f.deleted_at IS NULL)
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
           ON x.po = p.id AND x.company_id = p.company_id
        WHERE p.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
       UNION ALL
       SELECT p.company_id, x.doc, p.id, i.id FROM public.purchase_orders p
         JOIN public.purchase_order_items i ON i.purchase_order_id = p.id AND i.company_id = p.company_id
         JOIN (SELECT f.id AS doc, f.company_id, f.purchase_order_id AS po FROM public.fatture_ricevute f WHERE f.purchase_order_id IS NOT NULL
               UNION SELECT l.fattura_id, l.company_id, l.purchase_order_id FROM public.fattura_ricevuta_ordini l) x
           ON x.po = p.id AND x.company_id = p.company_id
        WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL)
   WHEN invoice_postings.unit_key ~~ 'related_ddt:%' THEN invoice_postings.source = 'ricevute'
     AND (invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 3))) IN (
       SELECT l.company_id, l.fattura_ricevuta_id, l.ddt_ricezione_id, r.id FROM public.fattura_ddt l
         JOIN public.ddt_ricezione d ON d.id = l.ddt_ricezione_id AND d.company_id = l.company_id
         JOIN public.ddt_righe r ON r.ddt_ricezione_id = d.id AND r.company_id = d.company_id
        WHERE l.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
       UNION ALL
       SELECT l.company_id, l.fattura_ricevuta_id, l.ddt_ricezione_id, r.id FROM public.fattura_ddt l
         JOIN public.ddt_ricezione d ON d.id = l.ddt_ricezione_id AND d.company_id = l.company_id
         JOIN public.ddt_righe r ON r.ddt_ricezione_id = d.id AND r.company_id = d.company_id
        WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL)
   WHEN invoice_postings.unit_key ~~ 'related_native_ddt:%' THEN invoice_postings.source = 'native'
     AND (invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2))) IN (
         SELECT d.company_id, d.ddt_fattura_id, d.id FROM public.documenti_fiscali d WHERE d.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND d.tipo = 'ddt' AND d.deleted_at IS NULL
         UNION ALL SELECT d.company_id, d.ddt_fattura_id, d.id FROM public.documenti_fiscali d WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND d.tipo = 'ddt' AND d.deleted_at IS NULL)
   WHEN invoice_postings.unit_key ~~ 'attachment:%' THEN
     (invoice_postings.source, invoice_postings.company_id, invoice_postings.document_id, search_private.safe_uuid(split_part(invoice_postings.unit_key, ':', 2))) IN (
         SELECT 'ricevute'::text, a.company_id, a.fattura_ricevuta_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.fattura_ricevuta_id IS NOT NULL
         UNION ALL SELECT 'ricevute'::text, a.company_id, a.fattura_ricevuta_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.fattura_ricevuta_id IS NOT NULL
       UNION ALL SELECT 'native'::text, a.company_id, a.documento_fiscale_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.documento_fiscale_id IS NOT NULL
         UNION ALL SELECT 'native'::text, a.company_id, a.documento_fiscale_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.documento_fiscale_id IS NOT NULL
       UNION ALL SELECT 'importate'::text, a.company_id, a.invoice_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.invoice_id IS NOT NULL
         UNION ALL SELECT 'importate'::text, a.company_id, a.invoice_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.invoice_id IS NOT NULL)
   ELSE search_private.extra_visible(invoice_postings.source, invoice_postings.document_id, invoice_postings.company_id, invoice_postings.unit_key) END)
);

ALTER POLICY source_visibility ON search_private.invoice_units USING (
(CASE invoice_units.source
   WHEN 'ricevute' THEN (invoice_units.document_id, invoice_units.company_id) IN (
         SELECT f.id, f.company_id FROM public.fatture_ricevute f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
         UNION ALL SELECT f.id, f.company_id FROM public.fatture_ricevute f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL)
   WHEN 'native' THEN (invoice_units.document_id, invoice_units.company_id) IN (
         SELECT f.id, f.company_id FROM public.documenti_fiscali f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND f.deleted_at IS NULL
         UNION ALL SELECT f.id, f.company_id FROM public.documenti_fiscali f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND f.deleted_at IS NULL)
   WHEN 'importate' THEN (invoice_units.document_id, invoice_units.company_id) IN (
         SELECT f.id, f.company_id FROM public.invoices f WHERE f.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND f.deleted_at IS NULL
         UNION ALL SELECT f.id, f.company_id FROM public.invoices f WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND f.deleted_at IS NULL)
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
           ON x.po = p.id AND x.company_id = p.company_id
        WHERE p.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
       UNION ALL
       SELECT p.company_id, x.doc, p.id, i.id FROM public.purchase_orders p
         JOIN public.purchase_order_items i ON i.purchase_order_id = p.id AND i.company_id = p.company_id
         JOIN (SELECT f.id AS doc, f.company_id, f.purchase_order_id AS po FROM public.fatture_ricevute f WHERE f.purchase_order_id IS NOT NULL
               UNION SELECT l.fattura_id, l.company_id, l.purchase_order_id FROM public.fattura_ricevuta_ordini l) x
           ON x.po = p.id AND x.company_id = p.company_id
        WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL)
   WHEN invoice_units.unit_key ~~ 'related_ddt:%' THEN invoice_units.source = 'ricevute'
     AND (invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2)), search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 3))) IN (
       SELECT l.company_id, l.fattura_ricevuta_id, l.ddt_ricezione_id, r.id FROM public.fattura_ddt l
         JOIN public.ddt_ricezione d ON d.id = l.ddt_ricezione_id AND d.company_id = l.company_id
         JOIN public.ddt_righe r ON r.ddt_ricezione_id = d.id AND r.company_id = d.company_id
        WHERE l.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid)
       UNION ALL
       SELECT l.company_id, l.fattura_ricevuta_id, l.ddt_ricezione_id, r.id FROM public.fattura_ddt l
         JOIN public.ddt_ricezione d ON d.id = l.ddt_ricezione_id AND d.company_id = l.company_id
         JOIN public.ddt_righe r ON r.ddt_ricezione_id = d.id AND r.company_id = d.company_id
        WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL)
   WHEN invoice_units.unit_key ~~ 'related_native_ddt:%' THEN invoice_units.source = 'native'
     AND (invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2))) IN (
         SELECT d.company_id, d.ddt_fattura_id, d.id FROM public.documenti_fiscali d WHERE d.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND d.tipo = 'ddt' AND d.deleted_at IS NULL
         UNION ALL SELECT d.company_id, d.ddt_fattura_id, d.id FROM public.documenti_fiscali d WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND d.tipo = 'ddt' AND d.deleted_at IS NULL)
   WHEN invoice_units.unit_key ~~ 'attachment:%' THEN
     (invoice_units.source, invoice_units.company_id, invoice_units.document_id, search_private.safe_uuid(split_part(invoice_units.unit_key, ':', 2))) IN (
         SELECT 'ricevute'::text, a.company_id, a.fattura_ricevuta_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.fattura_ricevuta_id IS NOT NULL
         UNION ALL SELECT 'ricevute'::text, a.company_id, a.fattura_ricevuta_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.fattura_ricevuta_id IS NOT NULL
       UNION ALL SELECT 'native'::text, a.company_id, a.documento_fiscale_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.documento_fiscale_id IS NOT NULL
         UNION ALL SELECT 'native'::text, a.company_id, a.documento_fiscale_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.documento_fiscale_id IS NOT NULL
       UNION ALL SELECT 'importate'::text, a.company_id, a.invoice_id, a.id FROM public.fattura_allegati a WHERE a.company_id = (SELECT nullif(current_setting('search.azienda', true), '')::uuid) AND a.invoice_id IS NOT NULL
         UNION ALL SELECT 'importate'::text, a.company_id, a.invoice_id, a.id FROM public.fattura_allegati a WHERE (SELECT nullif(current_setting('search.azienda', true), '')::uuid) IS NULL AND a.invoice_id IS NOT NULL)
   ELSE search_private.extra_visible(invoice_units.source, invoice_units.document_id, invoice_units.company_id, invoice_units.unit_key) END)
);

DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.search_invoice_documents(uuid,text,jsonb,integer,integer)'::regprocedure);
  IF position('search.azienda' IN d) = 0 THEN
    d := replace(d, $a$if p_query->>'mode'='ids'then return search_private.search_broad_documents($a$,
      $a$-- Le regole di lettura dell'indice calcolano i loro insiemi solo su questa azienda (20290822170100).
 perform set_config('search.azienda', p_company_id::text, true);
 if p_query->>'mode'='ids'then return search_private.search_broad_documents($a$);
    IF position('search.azienda' IN d) = 0 THEN RAISE EXCEPTION 'search_invoice_documents: punto di aggancio non trovato'; END IF;
    EXECUTE d;
  END IF;
END $$;
