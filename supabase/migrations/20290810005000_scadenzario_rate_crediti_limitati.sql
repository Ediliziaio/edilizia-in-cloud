SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- I calcoli rate usano i crediti documentali soltanto per le commesse a misura.
-- Filtrare dopo una funzione set-returning ricostruiva invece tutte le fatture
-- dell'azienda, più volte per richiesta, fino al timeout dello Scadenzario.
CREATE OR REPLACE FUNCTION private.scadenzario_crediti_a_misura(p_company uuid)
RETURNS TABLE(order_id uuid,documento_id uuid,invoice_id uuid,numero text,
 da_pagare_originale numeric,credito_lordo numeric,pagato_lordo numeric,pagato_il date,scadenza date)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT c.order_id,c.documento_id,c.invoice_id,c.numero,c.da_pagare_originale,
  CASE WHEN upper(btrim(coalesce(d.sdi_stato,'')))='NS' THEN c.pagato_lordo ELSE c.credito_lordo END,
  c.pagato_lordo,c.pagato_il,c.scadenza
 FROM private.fattura_crediti_per_commessa_scope(p_company,
  coalesce((SELECT array_agg(o.id) FROM public.orders o
   WHERE o.company_id=p_company AND o.deleted_at IS NULL
    AND o.order_type='appaltatore_lavoro' AND o.valorizzazione='a_misura'),'{}'::uuid[]),NULL) c
 LEFT JOIN public.documenti_fiscali d ON d.id=c.documento_id AND d.company_id=p_company;
$$;
REVOKE ALL ON FUNCTION private.scadenzario_crediti_a_misura(uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $do$
DECLARE nome text; definizione text;
BEGIN
 FOREACH nome IN ARRAY ARRAY['rate_importi','rate_incassi','rate_da_incassare'] LOOP
  definizione := pg_get_functiondef(to_regprocedure('public.'||nome||'(uuid)'));
  IF definizione IS NULL THEN RAISE EXCEPTION 'Funzione rate assente: %',nome; END IF;
  IF position('public.commessa_documenti_credito(p_company)' IN definizione)>0 THEN
   EXECUTE replace(definizione,'public.commessa_documenti_credito(p_company)',
    'private.scadenzario_crediti_a_misura(p_company)');
  ELSIF position('private.scadenzario_crediti_a_misura(p_company)' IN definizione)=0 THEN
   RAISE EXCEPTION 'Definizione rate inattesa: %',nome;
  END IF;
 END LOOP;
END $do$;
