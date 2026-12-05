-- Disposable full history only. No replacement authorization helpers or grants.
BEGIN;
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='60s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,contabilita_generale_attiva)VALUES
 ('af131100-0000-4000-a000-000000000001','Synthetic accounting repair','account-repair@example.test','active','comped',true),
 ('af131100-0000-4000-a000-000000000002','Foreign untouched laboratory','foreign-repair@example.test','active','comped',true);
INSERT INTO public.contabilita_conti(id,company_id,codice,descrizione,natura,attivo,movimentabile)VALUES
 ('af131100-0000-4000-a000-000000000100','af131100-0000-4000-a000-000000000001','30.01','Materiali','costo',true,true),
 ('af131100-0000-4000-a000-000000000101','af131100-0000-4000-a000-000000000001','30.03','Servizi','costo',true,true),
 ('af131100-0000-4000-a000-000000000102','af131100-0000-4000-a000-000000000001','13.04','Fornitori','passivo',true,true),
 ('af131100-0000-4000-a000-000000000103','af131100-0000-4000-a000-000000000001','05.10','IVA acquisti','attivo',true,true),
 ('af131100-0000-4000-a000-000000000104','af131100-0000-4000-a000-000000000002','30.03','Foreign expense','costo',true,true);
INSERT INTO public.company_costs(id,company_id,name,cost_type,amount,category,recurrence,is_paid,due_date)VALUES
 ('af131100-0000-4000-a000-000000000050','af131100-0000-4000-a000-000000000001','Synthetic professional service','variable',100,'professionisti','once',false,'2026-03-31');
INSERT INTO public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,cedente_piva,imponibile_totale,iva_totale,totale_documento,categoria_ai,conto_costo_origine,stato,tipo_documento,righe,conti_righe,company_cost_id)SELECT
 ('af131100-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af131100-0000-4000-a000-000000000001','SYN-REPAIR-'||n,'2026-03-01','Synthetic supplier','11111111111',100,22,122,'professionisti','manuale','contabilizzata','TD01','[{"numero_linea":1,"imponibile":100,"aliquota_iva":22}]','{}',CASE WHEN n=20 THEN 'af131100-0000-4000-a000-000000000050'::uuid END FROM generate_series(20,21)n;
INSERT INTO public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,cedente_piva,imponibile_totale,iva_totale,totale_documento,stato,tipo_documento)VALUES
 ('af131100-0000-4000-a000-000000000029','af131100-0000-4000-a000-000000000002','FOREIGN-UNTOUCHED','2026-03-01','Foreign synthetic supplier','22222222222',987,0,987,'letta','TD01');
UPDATE public.fatture_ricevute SET xml_raw='<synthetic invoice="'||id||'"/>',xml_sha256=encode(extensions.digest('<synthetic invoice="'||id||'"/>','sha256'),'hex'),xml_bytes=octet_length('<synthetic invoice="'||id||'"/>'),firma_stato='assente',impronta_at='2026-03-01T00:00:00Z'WHERE company_id='af131100-0000-4000-a000-000000000001';
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{}';SET LOCAL request.jwt.claim.sub='';SET LOCAL request.jwt.claim.role='';
DO $seed$DECLARE f uuid;BEGIN
 FOR f IN SELECT id FROM public.fatture_ricevute WHERE company_id='af131100-0000-4000-a000-000000000001' LOOP
  PERFORM public.contabilita_inserisci_scrittura('af131100-0000-4000-a000-000000000001','2026-03-01','Fattura ricevuta','Originale sintetica','SYN-REPAIR','2026-03-01',
   '[{"conto_id":"af131100-0000-4000-a000-000000000100","dare":100,"avere":0},{"conto_id":"af131100-0000-4000-a000-000000000103","dare":22,"avere":0},{"conto_id":"af131100-0000-4000-a000-000000000102","dare":0,"avere":122}]','fattura_ricevuta',f,NULL);
 END LOOP;
END $seed$;
DO $scenario$
DECLARE c constant uuid:='af131100-0000-4000-a000-000000000001';f constant uuid:='af131100-0000-4000-a000-000000000020';
 target constant uuid:='af131100-0000-4000-a000-000000000101';
 cmd constant text:=$command$/* EIC_AUDIT_REPAIR_COMMAND */$command$;
 manifest jsonb;changed jsonb; foreign_before jsonb; originals_before text; n integer;
BEGIN
 SELECT to_jsonb(x) INTO foreign_before FROM public.fatture_ricevute x WHERE id='af131100-0000-4000-a000-000000000029';
 SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY s.id)::text) INTO originals_before FROM public.contabilita_scritture s WHERE company_id=c;
 SELECT jsonb_agg(jsonb_build_object('company_id',x.company_id,'id',x.id,'target_id',target,'target_code','30.03','old_core_id','af131100-0000-4000-a000-000000000100','reason','Classificazione documentata nel laboratorio sintetico',
   'fattura_hash',md5(to_jsonb(x)::text),'costo_hash',md5(coalesce(to_jsonb(cc),'null'::jsonb)::text),'journal_id',s.id,
   'journal_hash',md5((to_jsonb(s)||jsonb_build_object('righe',(SELECT jsonb_agg(to_jsonb(r) ORDER BY r.riga)FROM public.contabilita_righe r WHERE r.scrittura_id=s.id)))::text),
   'target_hash',(SELECT md5(to_jsonb(a)::text)FROM public.contabilita_conti a WHERE a.id=target))ORDER BY x.id)
 INTO manifest FROM public.fatture_ricevute x JOIN public.contabilita_scritture s ON s.company_id=c AND s.origine='fattura_ricevuta' AND s.origine_id=x.id LEFT JOIN public.company_costs cc ON cc.id=x.company_cost_id WHERE x.company_id=c;
 PERFORM set_config('eic.audit_conti_tag','AUDIT-CONTI-SYNTHETIC-FULL',true);
 PERFORM set_config('eic.audit_conti_manifest',manifest::text,true);
 BEGIN
  UPDATE public.fatture_ricevute SET note='Changed after preview' WHERE id=f;
  EXECUTE cmd;
  RAISE EXCEPTION 'EIC_MASTER_AUDIT_STALE_ACCEPTED';
 EXCEPTION WHEN SQLSTATE '40001' THEN NULL; END;
 changed:=jsonb_set(manifest,'{0,target_id}','"af131100-0000-4000-a000-000000000104"'::jsonb);
 PERFORM set_config('eic.audit_conti_manifest',changed::text,true);
 BEGIN EXECUTE cmd;RAISE EXCEPTION 'EIC_MASTER_AUDIT_FOREIGN_ACCEPTED';EXCEPTION WHEN SQLSTATE '40001' THEN NULL;END;
 PERFORM set_config('eic.audit_conti_manifest',manifest::text,true);
 BEGIN
  INSERT INTO public.contabilita_esercizi(company_id,anno,chiuso_il)VALUES(c,2026,now()) ON CONFLICT(company_id,anno)DO UPDATE SET chiuso_il=excluded.chiuso_il;
  EXECUTE cmd;RAISE EXCEPTION 'EIC_MASTER_AUDIT_CLOSED_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF (SELECT conto_generale_id FROM public.fatture_ricevute WHERE id=f)IS NOT NULL OR(SELECT count(*)FROM public.contabilita_scritture WHERE company_id=c)<>2 THEN RAISE EXCEPTION 'EIC_MASTER_AUDIT_ROLLBACK_FAILED';END IF;
 BEGIN EXECUTE cmd;EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'EIC_MASTER_AUDIT_NATIVE_FAILURE_%',SQLSTATE;END;
 EXECUTE cmd;
 IF(SELECT count(*)FROM public.contabilita_scritture WHERE company_id=c)<>6
  OR(SELECT count(*)FROM public.central_audit_log WHERE request_id='AUDIT-CONTI-SYNTHETIC-FULL')<>7
  OR(SELECT count(*)FROM public.fatture_ricevute WHERE company_id=c AND conto_generale_id=target)<>2
  OR(SELECT count(*)FROM public.company_costs WHERE company_id=c AND category='Servizi' AND amount=100)<>1 THEN RAISE EXCEPTION 'EIC_MASTER_AUDIT_POSTCONDITION';END IF;
 IF EXISTS(SELECT 1 FROM public.fatture_ricevute WHERE company_id=c AND(xml_raw IS DISTINCT FROM '<synthetic invoice="'||id||'"/>'OR xml_sha256 IS DISTINCT FROM encode(extensions.digest('<synthetic invoice="'||id||'"/>','sha256'),'hex')OR xml_bytes IS DISTINCT FROM octet_length('<synthetic invoice="'||id||'"/>')OR firma_stato IS DISTINCT FROM 'assente'OR impronta_at IS DISTINCT FROM transaction_timestamp()))THEN RAISE EXCEPTION 'EIC_MASTER_AUDIT_XML_OR_DIGEST_CHANGED';END IF;
 IF(SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY s.id)::text)FROM public.contabilita_scritture s WHERE company_id=c AND storno_di IS NULL AND id IN(SELECT(value->>'journal_id')::uuid FROM jsonb_array_elements(manifest)))IS DISTINCT FROM originals_before
  OR(SELECT to_jsonb(x)FROM public.fatture_ricevute x WHERE id='af131100-0000-4000-a000-000000000029')IS DISTINCT FROM foreign_before THEN RAISE EXCEPTION 'EIC_MASTER_AUDIT_ORIGINAL_OR_FOREIGN_CHANGED';END IF;
END $scenario$;
ROLLBACK;
