-- PROPOSTA LOCALE. Non applicare in produzione senza revisione dello storico,
-- dei writer e del piano di riconciliazione. Le quote ricezione-DDT sono solo
-- documentali e NON vengono sommate come consegne fisiche.
CREATE SCHEMA IF NOT EXISTS private;
CREATE OR REPLACE FUNCTION private.warehouse_ddt_quantita_sicura(p_company uuid,p_item uuid,p_order_item uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE totale numeric;
BEGIN
 IF EXISTS(SELECT 1 FROM public.ddt_consegne c
    LEFT JOIN public.ddt_consegne origine ON origine.id=c.consegna_origine_id AND origine.company_id=c.company_id
    LEFT JOIN public.ddt_ricezione d ON d.id=c.ddt_id AND d.company_id=c.company_id
    LEFT JOIN public.ddt_ricezione od ON od.id=origine.ddt_id AND od.company_id=origine.company_id
    WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo='reso'
      AND (origine.id IS NULL OR origine.tipo IS DISTINCT FROM 'ingresso'
        OR origine.purchase_order_item_id IS DISTINCT FROM c.purchase_order_item_id
        OR origine.order_item_id IS DISTINCT FROM c.order_item_id
        OR origine.destinazione IS DISTINCT FROM c.destinazione OR origine.warehouse_id IS DISTINCT FROM c.warehouse_id
        OR origine.order_id IS DISTINCT FROM c.order_id OR origine.stock_item_id IS DISTINCT FROM c.stock_item_id
        OR origine.unita_misura IS DISTINCT FROM c.unita_misura OR d.id IS NULL OR od.id IS NULL
        OR d.supplier_id IS DISTINCT FROM od.supplier_id
        OR (SELECT coalesce(sum(z.quantita),0) FROM public.ddt_consegne z WHERE z.company_id=c.company_id AND z.tipo='reso' AND z.consegna_origine_id=origine.id)>origine.quantita)) THEN
  RAISE EXCEPTION 'Reso DDT non coerente con la consegna originale: verifica prima la riconciliazione.' USING ERRCODE='PT409';
 END IF;
 -- Senza prova di identità non si può dedurre se una ricezione legacy e una
 -- consegna DDT rappresentino o meno lo stesso evento fisico.
 IF EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.goods_receipts g
    ON g.company_id=c.company_id AND g.order_item_id=p_order_item
      AND (g.ddt_ricezione_id=c.ddt_id OR g.ddt_ricezione_id IS NULL)
    WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo IN ('ingresso','reso'))
 OR EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.warehouse_oda_scan_receipts_v3 s
    ON s.company_id=c.company_id AND s.purchase_order_item_id=c.purchase_order_item_id AND s.ddt_ricezione_id=c.ddt_id
    WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo IN ('ingresso','reso'))
 OR EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.warehouse_receipt_opening_balances_v4 b
    ON b.company_id=c.company_id AND b.purchase_order_item_id=c.purchase_order_item_id AND c.created_at<=b.created_at
    WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo IN ('ingresso','reso')) THEN
  RAISE EXCEPTION 'Consegne DDT e ricezioni o saldi storici potenzialmente sovrapposti: verifica prima la riconciliazione.' USING ERRCODE='PT409';
 END IF;
 SELECT coalesce(sum(CASE c.tipo WHEN 'reso' THEN -c.quantita ELSE c.quantita END),0) INTO totale
 FROM public.ddt_consegne c WHERE c.company_id=p_company AND c.purchase_order_item_id=p_item AND c.tipo IN ('ingresso','reso');
 IF totale<0 THEN RAISE EXCEPTION 'Quantità netta DDT negativa: verifica prima la riconciliazione.' USING ERRCODE='PT409'; END IF;
 RETURN totale;
END $$;
REVOKE ALL ON FUNCTION private.warehouse_ddt_quantita_sicura(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE definizione text; prima text; ancora text := $a$),0),
 coalesce((SELECT sum(s.quantity_received)$a$;
BEGIN
 SELECT pg_get_functiondef('public.warehouse_receipt_totals_v4(uuid)'::regprocedure) INTO definizione;
 IF position('RICEZIONE_DDT_CONTATORI_V1' IN definizione)=0 THEN
  IF position(ancora IN definizione)=0 THEN RAISE EXCEPTION 'Totali ricezioni diversi dalla versione verificata'; END IF;
  prima:=definizione;
  definizione:=replace(definizione,ancora,E'),0) + private.warehouse_ddt_quantita_sicura(i.company_id,i.id,i.order_item_id) /* RICEZIONE_DDT_CONTATORI_V1 */,\n coalesce((SELECT sum(s.quantity_received)');
  IF definizione=prima THEN RAISE EXCEPTION 'Totali ricezioni non aggiornati'; END IF;
  EXECUTE definizione;
 END IF;
 -- Il fingerprint storico deve cambiare anche se cambiano provenienza o
 -- documento di una consegna lasciando invariata la sua quantità complessiva.
 SELECT pg_get_functiondef('public.warehouse_receipt_reconciliation_preview_v4(uuid)'::regprocedure) INTO definizione;
 IF position('RICEZIONE_DDT_FINGERPRINT_V3' IN definizione)>0 THEN
  NULL;
 ELSIF position('RICEZIONE_DDT_FINGERPRINT_V2' IN definizione)=0 AND position('RICEZIONE_DDT_FINGERPRINT_V1' IN definizione)>0 THEN
  ancora:='jsonb_build_array(c.id,c.ddt_id,c.riga_id,c.purchase_order_item_id,c.order_item_id,c.quantita,c.tipo,c.created_at)';
  IF position(ancora IN definizione)=0 THEN RAISE EXCEPTION 'Fingerprint DDT precedente diverso dalla versione verificata'; END IF;
  definizione:=replace(definizione,ancora,'jsonb_build_array(c.id,c.ddt_id,c.riga_id,c.purchase_order_item_id,c.order_item_id,c.quantita,c.tipo,c.consegna_origine_id,c.destinazione,c.movimento_id,c.stock_item_id,c.warehouse_id,c.order_id,c.unita_misura,c.created_at)');
  definizione:=replace(definizione,'RICEZIONE_DDT_FINGERPRINT_V1','RICEZIONE_DDT_FINGERPRINT_V2');
  EXECUTE definizione;
 ELSIF position('RICEZIONE_DDT_FINGERPRINT_V2' IN definizione)=0 THEN
  ancora:=$a$'items',(SELECT$a$;
  IF position(ancora IN definizione)=0 THEN RAISE EXCEPTION 'Anteprima riconciliazione diversa dalla versione verificata'; END IF;
  definizione:=replace(definizione,ancora,$a$/* RICEZIONE_DDT_FINGERPRINT_V2 */ 'ddt_consegne',(SELECT coalesce(jsonb_agg(jsonb_build_array(c.id,c.ddt_id,c.riga_id,c.purchase_order_item_id,c.order_item_id,c.quantita,c.tipo,c.consegna_origine_id,c.destinazione,c.movimento_id,c.stock_item_id,c.warehouse_id,c.order_id,c.unita_misura,c.created_at) ORDER BY c.id),'[]') FROM public.ddt_consegne c WHERE c.company_id=p_company_id),
  'items',(SELECT$a$);
  EXECUTE definizione;
 END IF;
 -- Il totale aggregato non identifica le singole scansioni e i saldi: un
 -- cambio compensato o di provenienza deve invalidare la stessa anteprima.
 SELECT pg_get_functiondef('public.warehouse_receipt_reconciliation_preview_v4(uuid)'::regprocedure) INTO definizione;
 IF position('RICEZIONE_DDT_FINGERPRINT_V3' IN definizione)=0 THEN
  ancora:=$a$/* RICEZIONE_DDT_FINGERPRINT_V2 */ 'ddt_consegne'$a$;
  IF position(ancora IN definizione)=0 THEN RAISE EXCEPTION 'Fingerprint DDT V2 non trovato'; END IF;
  definizione:=replace(definizione,ancora,$a$/* RICEZIONE_DDT_FINGERPRINT_V3 */
  'scansioni',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id),'[]') FROM public.warehouse_oda_scan_receipts_v3 s WHERE s.company_id=p_company_id),
  'saldi_iniziali',(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.id),'[]') FROM public.warehouse_receipt_opening_balances_v4 b WHERE b.company_id=p_company_id),
  'ddt_consegne'$a$);
  EXECUTE definizione;
 END IF;
END $patch$;
