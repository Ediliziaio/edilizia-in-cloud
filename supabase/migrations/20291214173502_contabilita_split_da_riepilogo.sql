-- La stessa quota XML va esclusa dal credito e dal massimo incassabile.
-- Il codice del destinatario resta un fallback solo per vecchi import senza esigibilità.
CREATE OR REPLACE FUNCTION public.contabilita_quota_split_importata(righe jsonb, imposta numeric, destinatario text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $fn$
DECLARE quota numeric;
BEGIN
  IF coalesce(imposta,0) = 0 THEN RETURN 0; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(righe)='array' THEN righe ELSE '[]'::jsonb END) r
    WHERE nullif(btrim(r->>'esigibilita'),'') IS NOT NULL
  ) THEN
    RETURN CASE WHEN btrim(coalesce(destinatario,'')) ~ '^[A-Z0-9]{6}$' THEN abs(imposta) ELSE 0 END;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(righe) r
      WHERE public.iva_imposta_versata_dal_cessionario(r->>'esigibilita') AND coalesce(btrim(r->>'imposta'),'') !~ '^-?[0-9]+([.][0-9]+)?$')
  THEN RAISE EXCEPTION 'Imposta in scissione mancante nel riepilogo IVA'; END IF;
  quota := abs(public.iva_split_payment_imposta(righe));
  IF quota > abs(imposta) THEN RAISE EXCEPTION 'Imposta in scissione superiore all’IVA del documento'; END IF;
  RETURN quota;
END $fn$;
REVOKE ALL ON FUNCTION public.contabilita_quota_split_importata(jsonb,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contabilita_quota_split_importata(jsonb,numeric,text) TO authenticated, service_role;

DO $mig$
DECLARE
  firma text;
  definizione text;
  prima constant text := $a$v_split := coalesce(r.esigibilita_iva, 'I') = 'S'
          OR (iva <> 0 AND EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = e.id AND btrim(coalesce(i.client_sdi_code, '')) ~ '^[A-Z0-9]{6}$'));
        IF v_split THEN tot := tot - iva; iva := 0; END IF;$a$;
  dopo constant text := $b$DECLARE quota_split numeric;
        BEGIN
          quota_split := CASE WHEN r.esigibilita_iva = 'S' THEN iva ELSE
            coalesce((SELECT sign(iva) * public.contabilita_quota_split_importata(i.external_tax_summary,iva,i.client_sdi_code)
                      FROM public.invoices i WHERE i.id=e.id AND i.company_id=p_company AND r.origine='importata'),0) END;
          v_split := quota_split <> 0;
          tot := tot - quota_split;
          iva := iva - quota_split;
        END;$b$;
  incasso constant text := $c$IF EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = e.id AND coalesce(i.tax_amount, 0) <> 0
                     AND btrim(coalesce(i.client_sdi_code, '')) ~ '^[A-Z0-9]{6}$') THEN
          tot := sign(tot) * least(abs(tot), (SELECT abs(i.total) - abs(i.tax_amount) FROM public.invoices i WHERE i.id = e.id));
        END IF;$c$;
  nuovo constant text := $d$DECLARE quota_split numeric; lordo numeric;
        BEGIN
          SELECT public.contabilita_quota_split_importata(i.external_tax_summary,i.tax_amount,i.client_sdi_code),abs(i.total)
            INTO quota_split,lordo FROM public.invoices i WHERE i.id=e.id AND i.company_id=p_company;
          IF quota_split > 0 THEN
            tot := sign(tot) * least(abs(tot), greatest(0,lordo-quota_split));
          END IF;
        END;$d$;
BEGIN
  FOREACH firma IN ARRAY ARRAY[format('private.commercial_rls_rpc_%s(uuid,integer,uuid)', to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')::oid),
    format('private.commercial_raw_rpc_%s(uuid,integer,uuid)', to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')::oid),'private.fattura_conto_generale_genera(uuid,integer,uuid)',
    'public.contabilita_genera_da_documenti(uuid,integer,uuid)'] LOOP
    IF to_regprocedure(firma) IS NULL THEN CONTINUE; END IF;
    definizione := pg_get_functiondef(to_regprocedure(firma));
    IF firma LIKE 'public.%' AND position('v_split' in definizione)=0 THEN CONTINUE; END IF;
    IF position(dopo in definizione)>0 AND position(nuovo in definizione)>0 THEN CONTINUE; END IF;
    IF array_length(string_to_array(definizione,prima),1) IS DISTINCT FROM 2 OR
       array_length(string_to_array(definizione,incasso),1) IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'Verificare il ramo vendite e incassi in %', firma;
    END IF;
    EXECUTE replace(replace(definizione,prima,dopo),incasso,nuovo);
  END LOOP;
END $mig$;
