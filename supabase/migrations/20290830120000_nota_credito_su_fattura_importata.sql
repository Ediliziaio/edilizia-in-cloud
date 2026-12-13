-- Permette di emettere una Nota di Credito NATIVA (che va allo SDI) a partire da una
-- fattura emessa importata da un altro gestionale (invoices/invoice_lines). Prima la
-- NC si poteva solo collegare se arrivava anch'essa importata (credited_invoice_id):
-- non si poteva CREARE una NC vera dentro Edilizia in Cloud su un documento importato.
--
-- fattura_esterna_origine_id ricorda da quale fattura importata nasce la NC: serve
-- per mostrare il collegamento e per sottrarre lo storno dal residuo della fattura
-- importata (vista sotto), cosi' una fattura gia' coperta da una NC nativa non resta
-- "da incassare" per sempre in scadenzario, cruscotto e previsionale.

ALTER TABLE public.documenti_fiscali
  ADD COLUMN IF NOT EXISTS fattura_esterna_origine_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.documenti_fiscali.fattura_esterna_origine_id IS
  'Nota di credito nativa emessa su una fattura importata: id della riga invoices stornata. Null per tutti gli altri documenti.';

CREATE INDEX IF NOT EXISTS idx_documenti_fiscali_fattura_esterna_origine
  ON public.documenti_fiscali (fattura_esterna_origine_id) WHERE fattura_esterna_origine_id IS NOT NULL;

CREATE OR REPLACE VIEW public.documenti_fiscali_elenco_con_importate WITH (security_invoker = true) AS
 SELECT e.id,
    e.company_id,
    'nativa'::text AS origine,
    NULL::text AS external_provider,
    e.tipo,
    e.numero,
    e.numero_progressivo,
    e.anno,
    e.serie,
    e.data_emissione,
    e.data_scadenza,
    e.anagrafica_id,
    e.cliente_snapshot,
    e.stato,
    e.sdi_id_trasmissione,
    e.sdi_stato,
    e.sdi_file_xml_url,
    e.trasmissione,
    e.imponibile_totale,
    e.iva_totale,
    e.totale_documento,
    e.totale_da_pagare,
    e.importo_pagato,
    e.pagato_at,
    e.documento_correlato_id,
    e.ddt_fattura_id,
    e.ddt_fatturato,
    e.note_documento,
    e.deleted_at,
    e.created_at,
    e.updated_at,
    e.elenco_cliente,
    e.elenco_scaduta,
    e.elenco_fase_sdi,
    false AS incasso_esterno_da_verificare
   FROM documenti_fiscali_elenco e
UNION ALL
 SELECT i.id,
    i.company_id,
    'importata'::text AS origine,
    i.external_provider,
    x.tipo,
    i.invoice_number AS numero,
    x.progressivo AS numero_progressivo,
    x.anno,
    NULL::text AS serie,
    i.issue_date AS data_emissione,
    i.due_date AS data_scadenza,
    NULL::uuid AS anagrafica_id,
    jsonb_strip_nulls(jsonb_build_object('ragione_sociale', NULLIF(btrim(i.client_company_name), ''::text), 'partita_iva', NULLIF(btrim(i.client_vat_number), ''::text), 'codice_fiscale', NULLIF(btrim(i.client_fiscal_code), ''::text), 'indirizzo', NULLIF(btrim(i.client_address), ''::text), 'cap', NULLIF(btrim(i.client_zip), ''::text), 'comune', NULLIF(btrim(i.client_city), ''::text), 'pec', NULLIF(btrim(i.client_pec), ''::text), 'codice_destinatario', NULLIF(btrim(i.client_sdi_code), ''::text))) AS cliente_snapshot,
    x.stato,
    i.external_sdi_id AS sdi_id_trasmissione,
    NULL::text AS sdi_stato,
    NULL::text AS sdi_file_xml_url,
    'esterna'::text AS trasmissione,
    COALESCE(i.subtotal, 0::numeric) AS imponibile_totale,
    COALESCE(i.tax_amount, 0::numeric) AS iva_totale,
    COALESCE(i.total, 0::numeric) AS totale_documento,
    x.da_pagare AS totale_da_pagare,
    p.pagato AS importo_pagato,
        CASE
            WHEN p.pagato > 0::numeric THEN
            CASE
                WHEN COALESCE(lp.importo, 0::numeric) >= COALESCE(i.paid_amount, 0::numeric) AND COALESCE(lp.importo, 0::numeric) > 0::numeric THEN lp.ultima::timestamp with time zone
                ELSE i.payment_date::timestamp with time zone
            END
            ELSE NULL::timestamp with time zone
        END AS pagato_at,
    i.credited_invoice_id AS documento_correlato_id,
    NULL::uuid AS ddt_fattura_id,
    NULL::boolean AS ddt_fatturato,
    i.notes AS note_documento,
    i.deleted_at,
    i.created_at,
    i.updated_at,
    NULLIF(btrim(i.client_company_name), ''::text) AS elenco_cliente,
    COALESCE(i.deleted_at IS NULL AND (x.stato <> ALL (ARRAY['bozza'::text, 'annullata'::text, 'stornata'::text, 'pagata'::text])) AND x.tipo <> 'nota_credito'::text AND i.due_date < (now() AT TIME ZONE 'Europe/Rome'::text)::date AND round(x.da_pagare - p.pagato, 2) > 0::numeric, false) AS elenco_scaduta,
    NULL::text AS elenco_fase_sdi,
    i.external_provider = 'fattureincloud'::text AND COALESCE(lp.importo, 0::numeric) > (COALESCE(i.paid_amount, 0::numeric) + 0.005) AS incasso_esterno_da_verificare
   FROM invoices i
     CROSS JOIN LATERAL ( SELECT sum(pm.amount) AS importo,
            max(pm.payment_date) FILTER (WHERE pm.amount > 0::numeric) AS ultima
           FROM invoice_payments pm
          WHERE pm.company_id = i.company_id AND pm.invoice_id = i.id) lp
     CROSS JOIN LATERAL ( SELECT GREATEST(COALESCE(i.paid_amount, 0::numeric), COALESCE(lp.importo, 0::numeric)) AS pagato) p
     CROSS JOIN LATERAL ( SELECT COALESCE(sum(nc.total), 0::numeric)
                            + COALESCE((
                                SELECT sum(d.totale_da_pagare)
                                  FROM documenti_fiscali d
                                 WHERE d.fattura_esterna_origine_id = i.id
                                   AND d.tipo = 'nota_credito'
                                   AND d.deleted_at IS NULL
                                   AND d.stato <> ALL (ARRAY['bozza'::text, 'annullata'::text, 'rifiutata'::text])
                              ), 0::numeric) AS stornato
           FROM invoices nc
          WHERE nc.credited_invoice_id = i.id AND nc.company_id = i.company_id AND nc.deleted_at IS NULL AND (nc.status <> ALL (ARRAY['cancelled'::text, 'draft'::text]))) s
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN i.document_type = ANY (ARRAY['credit_note'::text, 'TD04'::text, 'TD08'::text]) THEN 'nota_credito'::text
                    WHEN i.document_type = 'proforma'::text THEN 'proforma'::text
                    WHEN i.external_document_type = 'TD05'::text OR (i.document_type = ANY (ARRAY['debit_note'::text, 'TD05'::text])) THEN 'nota_debito'::text
                    ELSE 'fattura'::text
                END AS tipo,
            COALESCE(i.invoice_year, EXTRACT(year FROM i.issue_date)::integer) AS anno,
            COALESCE(i.progressive_number, NULLIF("substring"(i.invoice_number, '(\d{1,9})\s*/\s*\d{2,4}\s*$'::text), ''::text)::integer, NULLIF("substring"(i.invoice_number, '(\d{1,9})\s*$'::text), ''::text)::integer) AS progressivo,
            GREATEST(round(COALESCE(i.total, 0::numeric) - s.stornato, 2), 0::numeric) AS da_pagare,
                CASE
                    WHEN i.status = 'draft'::text THEN 'bozza'::text
                    WHEN i.status = ANY (ARRAY['cancelled'::text, 'canceled'::text, 'void'::text, 'deleted'::text]) THEN 'annullata'::text
                    WHEN i.status = 'credited'::text THEN 'stornata'::text
                    WHEN i.document_type = ANY (ARRAY['credit_note'::text, 'TD04'::text, 'TD08'::text]) THEN 'emessa'::text
                    WHEN COALESCE(i.total, 0::numeric) > 0::numeric AND s.stornato >= (COALESCE(i.total, 0::numeric) - 0.005) THEN 'stornata'::text
                    WHEN i.status = 'paid'::text THEN 'pagata'::text
                    WHEN p.pagato > 0.005 AND p.pagato >= (GREATEST(COALESCE(i.total, 0::numeric) - s.stornato, 0::numeric) - 0.005) THEN 'pagata'::text
                    WHEN p.pagato > 0.005 THEN 'parzialmente_pagata'::text
                    ELSE 'emessa'::text
                END AS stato) x;
