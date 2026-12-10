-- PROPOSTA LOCALE: applicare solo dopo revisione dello schema completo e delle
-- funzioni effettivamente installate. Nessun aggiornamento remoto automatico.
-- I percorsi senza UUID DDT e le scritture dirette non sono identificabili da
-- questa guardia e richiedono un censimento ulteriore prima della promozione.
CREATE OR REPLACE FUNCTION public.ricezione_ddt_legacy_guard(p_ddt uuid,p_oda uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d public.ddt_ricezione;
BEGIN
 IF p_ddt IS NULL THEN RETURN; END IF;
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt;
 IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
   OR public.utente_sola_lettura(d.company_id) OR NOT coalesce(public.user_can_access_company(d.company_id),false) THEN
  RAISE EXCEPTION 'Documento non accessibile.' USING ERRCODE='42501';
 END IF;
 -- La testata viene bloccata prima delle righe di ordine e del magazzino.
 SELECT * INTO d FROM public.ddt_ricezione WHERE id=p_ddt AND company_id=d.company_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Documento non accessibile.' USING ERRCODE='42501'; END IF;
 -- Il percorso legacy non identifica affidabilmente le righe OdA. Serializza
 -- tutte le OdA possibili, in ordine stabile, prima di leggere le ricezioni.
 PERFORM p.id FROM public.purchase_orders p WHERE p.company_id=d.company_id
   AND (p.id=p_oda OR d.supplier_id IS NULL OR p.supplier_id IS NULL OR p.supplier_id=d.supplier_id)
   ORDER BY p.id FOR UPDATE;
 -- Senza attributi di riga non è possibile deduplicare il flusso legacy.
 IF EXISTS(SELECT 1 FROM public.ricezione_autonoma_ddt_esclusioni e JOIN public.ddt_righe r ON r.id=e.ddt_riga_id AND r.company_id=e.company_id WHERE e.company_id=d.company_id AND r.ddt_ricezione_id=d.id)
   OR EXISTS(SELECT 1 FROM public.ricezione_autonoma_ddt_quote q JOIN public.ddt_righe r ON r.id=q.ddt_riga_id AND r.company_id=q.company_id WHERE q.company_id=d.company_id AND r.ddt_ricezione_id=d.id)
   OR EXISTS(SELECT 1 FROM public.warehouse_oda_scan_receipts_v3 s JOIN public.purchase_orders po ON po.id=s.purchase_order_id AND po.company_id=s.company_id
     WHERE s.company_id=d.company_id AND (po.id=p_oda OR d.supplier_id IS NULL OR po.supplier_id IS NULL OR po.supplier_id=d.supplier_id) AND s.request_id IS NOT NULL AND s.ddt_ricezione_id IS NULL
       AND s.quantity_received>coalesce((SELECT sum(q.quantita) FROM public.ricezione_autonoma_ddt_quote q WHERE q.company_id=s.company_id AND q.ricezione_id=s.id),0)) THEN
  RAISE EXCEPTION 'Verifica le ricezioni precedenti e usa la conferma DDT per riga.' USING ERRCODE='PT409';
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.ricezione_ddt_legacy_guard(uuid,uuid) FROM PUBLIC,anon,authenticated;

-- Sul lato autonomo si acquisisce la stessa riga OdA; dopo il lock si
-- controllano le consegne non attribuite e i carichi legacy già confermati.
CREATE OR REPLACE FUNCTION public.ricezione_autonoma_verifica_ddt(p_oda uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE po public.purchase_orders;
BEGIN
 SELECT * INTO po FROM public.purchase_orders WHERE id=p_oda FOR UPDATE;
 IF NOT FOUND OR auth.uid() IS NULL OR NOT coalesce(public.user_can_access_company(po.company_id),false) THEN
  RAISE EXCEPTION 'Ordine non accessibile.' USING ERRCODE='42501';
 END IF;
 IF EXISTS(SELECT 1 FROM public.ddt_consegne c JOIN public.ddt_ricezione d ON d.id=c.ddt_id AND d.company_id=c.company_id
   WHERE c.company_id=po.company_id AND c.purchase_order_item_id IS NULL
     AND (d.supplier_id IS NULL OR po.supplier_id IS NULL OR d.supplier_id=po.supplier_id))
 OR EXISTS(SELECT 1 FROM public.warehouse_operation_requests w JOIN public.ddt_ricezione d ON d.id::text=w.payload->>'ddt' AND d.company_id=w.company_id
   WHERE w.company_id=po.company_id AND w.operation IN ('carico','oda-receive','goods-receive') AND w.response IS NOT NULL
     AND (d.supplier_id IS NULL OR po.supplier_id IS NULL OR d.supplier_id=po.supplier_id)) THEN
  RAISE EXCEPTION 'Esistono consegne DDT non riconciliate: verifica prima le ricezioni.' USING ERRCODE='PT409';
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.ricezione_autonoma_verifica_ddt(uuid) FROM PUBLIC,anon,authenticated;

-- Le ancore sono obbligatorie: arrestare l'installazione se uno dei corpi
-- effettivi non è quello previsto. La chiamata avviene prima dei lock OdA.
DO $patch$
DECLARE nome text; reg regprocedure; def text; prima text; parametro text; oda text;
BEGIN
 FOR nome IN SELECT unnest(ARRAY[
  'public.receive_from_oda_via_scans(uuid,uuid,jsonb,text,uuid)',
  'public.insert_goods_receipt_atomic(uuid,uuid,numeric,text,uuid,text,text,uuid,text,text)',
  'public.warehouse_register_carico_v2(uuid,uuid,jsonb,uuid,uuid,text)',
  'public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)'
 ]) LOOP
  reg:=to_regprocedure(nome);
  IF reg IS NULL THEN RAISE EXCEPTION 'Manca il percorso legacy %',nome; END IF;
  SELECT pg_get_functiondef(reg) INTO def;
  IF position('RICEZIONE_DDT_LEGACY_LOCK_V1' IN def)=0 THEN
   parametro:=CASE WHEN nome LIKE 'public.oda_registra_arrivo(%' THEN 'p_ddt_id' ELSE 'p_ddt_ricezione_id' END;
   oda:=CASE WHEN nome LIKE 'public.oda_registra_arrivo(%' OR nome LIKE 'public.receive_from_oda_via_scans(%' THEN 'p_oda_id' ELSE 'NULL::uuid' END;
   IF position(parametro IN def)=0 THEN RAISE EXCEPTION 'Parametro DDT mancante in %',nome; END IF;
   prima:=def;
   def:=regexp_replace(def,E'\n[ \t]*begin[ \t]*\r?\n',E'\nbegin\n  -- RICEZIONE_DDT_LEGACY_LOCK_V1\n  PERFORM public.ricezione_ddt_legacy_guard(' || parametro || ',' || oda || E');\n', 'i');
   IF def=prima THEN RAISE EXCEPTION 'Corpo funzione non riconosciuto: %',nome; END IF;
   EXECUTE def;
  END IF;
 END LOOP;
END $patch$;

DO $patch$
DECLARE def text; ancora text := $a$ PERFORM set_config('app.oda_received_request',p_request_id::text,true);$a$;
BEGIN
 SELECT pg_get_functiondef('public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text)'::regprocedure) INTO def;
 IF position('RICEZIONE_AUTONOMA_DDT_LOCK_V1' IN def)=0 THEN
  IF position(ancora IN def)=0 THEN RAISE EXCEPTION 'Funzione ricezione autonoma diversa dalla versione attesa'; END IF;
  def:=replace(def,ancora,E' -- RICEZIONE_AUTONOMA_DDT_LOCK_V1\n PERFORM public.ricezione_autonoma_verifica_ddt(p_oda_id);\n' || ancora);
  EXECUTE def;
 END IF;
END $patch$;
