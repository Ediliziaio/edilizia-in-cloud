-- One COA default per supplier. No backfill and no replacement of historical category rules.
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='60s';
DO $contract$
DECLARE spec record;p pg_proc;t record;
BEGIN
 IF to_regclass('public.fornitori_conti_generali')IS NOT NULL THEN
  SELECT c.relrowsecurity,c.relforcerowsecurity,c.relowner INTO t FROM pg_class c WHERE c.oid='public.fornitori_conti_generali'::regclass;
  IF NOT t.relrowsecurity OR t.relforcerowsecurity OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=t.relowner AND(rolsuper OR rolbypassrls))
   OR EXISTS(SELECT 1 FROM aclexplode(coalesce((SELECT relacl FROM pg_class WHERE oid='public.fornitori_conti_generali'::regclass),acldefault('r',t.relowner)))a WHERE a.grantee<>t.relowner AND a.grantee<>(SELECT oid FROM pg_roles WHERE rolname='postgres'AND(rolsuper OR rolbypassrls)))
   OR(SELECT array_agg(attname::text ORDER BY attnum)FROM pg_attribute WHERE attrelid='public.fornitori_conti_generali'::regclass AND attnum>0 AND NOT attisdropped)IS DISTINCT FROM ARRAY['company_id','fornitore_id','conto_id','version']::text[]
   OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.fornitori_conti_generali'::regclass AND attnum>0 AND NOT attisdropped AND(atttypid<>'uuid'::regtype OR NOT attnotnull))
   OR(SELECT count(*)FROM pg_constraint WHERE conrelid='public.fornitori_conti_generali'::regclass AND contype='f')<>3
   OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.fornitori_conti_generali'::regclass AND contype='p'AND conkey=ARRAY[1,2]::smallint[])THEN RAISE EXCEPTION 'EIC_SUPPLIER_COA_CONTRACT table';END IF;
  IF EXISTS(SELECT 1 FROM(VALUES(1,'public.companies'::regclass,'c'),(2,'public.suppliers'::regclass,'c'),(3,'public.contabilita_conti'::regclass,'a'))v(num,ref,del)WHERE NOT EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conrelid='public.fornitori_conti_generali'::regclass AND k.contype='f'AND k.conkey=ARRAY[v.num]::smallint[]AND k.confrelid=v.ref AND k.confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=v.ref AND attname='id')]::smallint[]AND k.convalidated AND k.confdeltype::text=v.del))
   OR NOT EXISTS(SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON(a.attrelid,a.attnum)=(d.adrelid,d.adnum)WHERE d.adrelid='public.fornitori_conti_generali'::regclass AND a.attname='version'AND pg_get_expr(d.adbin,d.adrelid)~'^(pg_catalog\.|public\.|extensions\.)?gen_random_uuid\(\)$')THEN RAISE EXCEPTION 'EIC_SUPPLIER_COA_CONTRACT references';END IF;
 END IF;
 FOR spec IN SELECT *FROM(VALUES
('private.ricevuta_conto_generale_fornitore()','5f00eb7c3c15b33b7791b06c60d72246','trigger'::regtype,true,'v'::"char",NULL::text[],false),
('public.documenti_conti_elenco(uuid,uuid[],uuid[],uuid[])','87537e151d35cfd34e8c395719c50522','jsonb'::regtype,false,'s'::"char",ARRAY['p_company','p_ricevute','p_emesse','p_costi']::text[],true),
('public.fattura_conto_fornitore_anteprima(uuid,uuid,uuid,boolean)','656906e6cea1a3aa588ae91528d5f5e4','jsonb'::regtype,true,'s'::"char",ARRAY['p_company','p_fattura','p_conto','p_storico']::text[],true),
('public.fattura_conto_fornitore_salva(uuid,uuid,uuid,text,text)','fc9c35edc55828db3e5cbdab98a8b728','jsonb'::regtype,true,'v'::"char",ARRAY['p_company','p_fattura','p_conto','p_ambito','p_token']::text[],true)
 )v(signature,hash,rettype,definer,volatility,names,api)LOOP
  SELECT *INTO p FROM pg_proc WHERE oid=to_regprocedure(spec.signature);
  IF NOT FOUND THEN CONTINUE;END IF;
  IF md5(p.prosrc)<>spec.hash OR p.prorettype<>spec.rettype OR p.prosecdef IS DISTINCT FROM spec.definer OR p.provolatile<>spec.volatility OR p.proleakproof OR p.proisstrict OR p.proparallel<>'u' OR p.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql') OR p.proargnames IS DISTINCT FROM spec.names OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
   OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=p.proowner AND(rolsuper OR rolbypassrls))
   OR EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE a.grantor<>p.proowner OR a.is_grantable OR a.privilege_type<>'EXECUTE'OR NOT(a.grantee=p.proowner OR(spec.api AND r.rolname='authenticated')OR(r.rolname='postgres'AND(r.rolsuper OR r.rolbypassrls))))
   OR(spec.api AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE'))THEN RAISE EXCEPTION 'EIC_SUPPLIER_COA_CONTRACT function %',spec.signature;END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.fatture_ricevute'::regclass AND tgname='fattura_ricevuta_zz_conto_generale_fornitore'AND(tgfoid IS DISTINCT FROM to_regprocedure('private.ricevuta_conto_generale_fornitore()')OR tgtype<>23 OR tgenabled<>'O'OR tgattr::text IS DISTINCT FROM(SELECT attnum::text FROM pg_attribute WHERE attrelid='public.fatture_ricevute'::regclass AND attname='fornitore_id')))THEN RAISE EXCEPTION 'EIC_SUPPLIER_COA_CONTRACT trigger';END IF;
END $contract$;

CREATE TABLE IF NOT EXISTS public.fornitori_conti_generali(
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 fornitore_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
 conto_id uuid NOT NULL REFERENCES public.contabilita_conti(id),
 version uuid NOT NULL DEFAULT gen_random_uuid(),
 PRIMARY KEY(company_id,fornitore_id)
);
ALTER TABLE public.fornitori_conti_generali ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fornitori_conti_generali FROM PUBLIC,anon,authenticated,service_role;
-- Access exclusively through the finite invoice commands below; no direct API writes.
CREATE OR REPLACE FUNCTION private.ricevuta_conto_generale_fornitore() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE c public.contabilita_conti;
BEGIN
 IF TG_OP='UPDATE' AND NEW.conto_costo_origine IS DISTINCT FROM 'fornitore' AND nullif(btrim(NEW.categoria_ai),'') IS NOT NULL THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND NEW.fornitore_id IS NOT DISTINCT FROM OLD.fornitore_id THEN RETURN NEW; END IF;
 IF (NEW.conto_costo_origine IS NULL AND nullif(btrim(NEW.categoria_ai),'') IS NOT NULL)OR NEW.conto_generale_id IS NOT NULL OR NEW.company_cost_id IS NOT NULL OR NEW.conto_costo_origine='manuale'
  OR coalesce(NEW.conti_righe,'{}'::jsonb)<>'{}'::jsonb OR NEW.stato IN('rifiutata','annullata','scartata') THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.contabilita_scritture s WHERE s.company_id=NEW.company_id AND s.origine='fattura_ricevuta' AND s.origine_id=NEW.id) THEN RETURN NEW;END IF;
 PERFORM 1 FROM public.suppliers WHERE id=NEW.fornitore_id AND company_id=NEW.company_id FOR KEY SHARE;
 SELECT a.* INTO c FROM public.fornitori_conti_generali r
 JOIN public.suppliers s ON s.id=r.fornitore_id AND s.company_id=r.company_id
 JOIN public.contabilita_conti a ON a.id=r.conto_id AND a.company_id=r.company_id AND a.attivo AND a.movimentabile AND a.natura='costo'
 WHERE r.company_id=NEW.company_id AND r.fornitore_id=NEW.fornitore_id;
 IF FOUND THEN NEW.conto_generale_id:=c.id;NEW.categoria_ai:=c.descrizione;NEW.conto_costo_origine:='fornitore';END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.ricevuta_conto_generale_fornitore() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS fattura_ricevuta_zz_conto_generale_fornitore ON public.fatture_ricevute;
CREATE TRIGGER fattura_ricevuta_zz_conto_generale_fornitore BEFORE INSERT OR UPDATE OF fornitore_id ON public.fatture_ricevute
 FOR EACH ROW EXECUTE FUNCTION private.ricevuta_conto_generale_fornitore();

-- Bounded, invoker read. Every receipt keeps the already verified per-document authorization.
CREATE OR REPLACE FUNCTION public.documenti_conti_elenco(p_company uuid,p_ricevute uuid[] DEFAULT '{}',p_emesse uuid[] DEFAULT '{}',p_costi uuid[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $f$
DECLARE f record;ctx jsonb;out jsonb:='[]';n integer;
BEGIN
 n:=coalesce(cardinality(p_ricevute),0)+coalesce(cardinality(p_emesse),0)+coalesce(cardinality(p_costi),0);
 IF n>150 OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Richiesta conti non valida' USING ERRCODE='22023';END IF;
 FOR f IN SELECT id,company_cost_id,conti_righe FROM public.fatture_ricevute WHERE company_id=p_company
  AND(id=ANY(p_ricevute)OR company_cost_id=ANY(p_costi)) ORDER BY id LIMIT 151 LOOP
  IF jsonb_array_length(out)>=150 THEN RAISE EXCEPTION 'Troppi documenti collegati: riduci la pagina' USING ERRCODE='22023';END IF;
  BEGIN
   ctx:=public.fattura_conto_generale_leggi(p_company,f.id);
   out:=out||jsonb_build_array(jsonb_build_object('tipo','ricevuta','id',f.id,'costo_id',f.company_cost_id,
    'conto',ctx->'conto_effettivo','categoria_storica',ctx->'categoria_storica','per_riga',coalesce(f.conti_righe,'{}'::jsonb)<>'{}'::jsonb));
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 FOR f IN SELECT i.id,coalesce(jsonb_agg(DISTINCT jsonb_build_object('id',a.id,'codice',a.codice,'descrizione',a.descrizione))FILTER(WHERE a.id IS NOT NULL),'[]'::jsonb)conti
  FROM(SELECT id,company_id FROM public.invoices WHERE company_id=p_company AND id=ANY(p_emesse) UNION SELECT id,company_id FROM public.documenti_fiscali WHERE company_id=p_company AND id=ANY(p_emesse))i LEFT JOIN public.contabilita_scritture s ON s.company_id=i.company_id AND s.origine='fattura_emessa' AND s.origine_id=i.id AND s.storno_di IS NULL
   AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=s.id)
  LEFT JOIN public.contabilita_righe r ON r.scrittura_id=s.id
  LEFT JOIN public.contabilita_conti a ON a.id=r.conto_id AND a.company_id=i.company_id AND a.natura='ricavo'
  WHERE i.company_id=p_company AND i.id=ANY(p_emesse) GROUP BY i.id LOOP
  out:=out||jsonb_build_array(jsonb_build_object('tipo','emessa','id',f.id,'conti',f.conti));
 END LOOP;
 RETURN out;
END $f$;
REVOKE ALL ON FUNCTION public.documenti_conti_elenco(uuid,uuid[],uuid[],uuid[]) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.documenti_conti_elenco(uuid,uuid[],uuid[],uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.fattura_conto_fornitore_anteprima(p_company uuid,p_fattura uuid,p_conto uuid,p_storico boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE ctx jsonb;f public.fatture_ricevute;r public.fornitori_conti_generali;v record;c jsonb;righe jsonb:='[]';escluse integer:=0;tot integer:=0;esaminate integer:=0;
BEGIN
 ctx:=private.fattura_conto_generale_contesto(p_company,p_fattura,true);
 IF (ctx->>'modificabile')::boolean IS NOT TRUE OR (ctx->>'contabilita_attiva')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'Modifica non consentita' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.contabilita_conti WHERE id=p_conto AND company_id=p_company AND attivo AND movimentabile AND natura='costo')THEN RAISE EXCEPTION 'Conto non valido' USING ERRCODE='22023';END IF;
 SELECT *INTO STRICT f FROM public.fatture_ricevute WHERE id=p_fattura AND company_id=p_company;
 IF f.fornitore_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id=f.fornitore_id AND company_id=p_company)THEN RAISE EXCEPTION 'Fornitore incoerente' USING ERRCODE='22023';END IF;
 SELECT *INTO r FROM public.fornitori_conti_generali WHERE company_id=p_company AND fornitore_id=f.fornitore_id;
 IF p_storico AND f.fornitore_id IS NULL THEN RAISE EXCEPTION 'Collega prima il fornitore verificato' USING ERRCODE='22023';END IF;
 -- A preview discloses only documents authorized independently by the native context.
 FOR v IN SELECT q.* FROM public.fatture_ricevute q WHERE q.company_id=p_company
 AND(q.id=p_fattura OR(p_storico AND q.fornitore_id=f.fornitore_id))ORDER BY q.id LIMIT 101 LOOP
  esaminate:=esaminate+1;IF esaminate>100 THEN RAISE EXCEPTION 'Anteprima troppo ampia: usa la modifica singola o solo per le prossime' USING ERRCODE='22023';END IF;
  BEGIN
   c:=private.fattura_conto_generale_contesto(p_company,v.id,true);
   IF (c->>'modificabile')::boolean IS NOT TRUE THEN CONTINUE;END IF;
  EXCEPTION WHEN insufficient_privilege THEN CONTINUE;END;
  tot:=tot+1;IF tot>100 THEN RAISE EXCEPTION 'Oltre 100 fatture: usa la modifica singola o solo per le prossime' USING ERRCODE='22023';END IF;
  IF v.id<>p_fattura AND(v.stato IN('rifiutata','annullata','scartata','eliminata')OR coalesce(v.conti_righe,'{}'::jsonb)<>'{}'::jsonb OR EXISTS(SELECT 1 FROM public.fatture_ricevute other WHERE other.company_id=p_company AND other.company_cost_id=v.company_cost_id AND other.id<>v.id)
   OR EXISTS(SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id=p_company AND e.anno=extract(year FROM v.data_fattura) AND(e.chiuso_il IS NOT NULL OR e.stampato_fino_al>=v.data_fattura)))THEN escluse:=escluse+1;CONTINUE;END IF;
  righe:=righe||jsonb_build_array(jsonb_build_object('id',v.id,'numero',v.numero_fattura,'data',v.data_fattura,'atteso',c->'conto_generale_id','version',c->'version','conto',c->'conto_effettivo'));
 END LOOP;
 RETURN jsonb_build_object('fornitore_id',f.fornitore_id,'regola_version',r.version,'regola_conto',r.conto_id,'righe',righe,'escluse',escluse,
 'token',md5(jsonb_build_array(p_company,p_fattura,p_conto,p_storico,r.version,righe,escluse)::text));
END $f$;
REVOKE ALL ON FUNCTION public.fattura_conto_fornitore_anteprima(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fattura_conto_fornitore_anteprima(uuid,uuid,uuid,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.fattura_conto_fornitore_salva(p_company uuid,p_fattura uuid,p_conto uuid,p_ambito text,p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE a jsonb;v jsonb;result jsonb;precedente public.fornitori_conti_generali;fornitore uuid;n integer:=0;
BEGIN
 IF p_ambito NOT IN('singola','future','storico') OR p_ambito IS NULL THEN RAISE EXCEPTION 'Ambito non valido' USING ERRCODE='22023';END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Riprova in una nuova transazione' USING ERRCODE='25001';END IF;
 -- Same lock as the native command; all invoice and rule mutations roll back together.
 PERFORM private.fattura_conto_generale_contesto(p_company,p_fattura,true);
 PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||p_company,0));
 SELECT fornitore_id INTO fornitore FROM public.fatture_ricevute WHERE id=p_fattura AND company_id=p_company;
 IF p_ambito<>'singola' THEN
  IF fornitore IS NULL THEN RAISE EXCEPTION 'Collega prima il fornitore verificato' USING ERRCODE='22023';END IF;
  PERFORM 1 FROM public.suppliers WHERE id=fornitore AND company_id=p_company FOR UPDATE;
 END IF;
 a:=public.fattura_conto_fornitore_anteprima(p_company,p_fattura,p_conto,p_ambito='storico');
 IF p_token IS NULL OR a->>'token'<>p_token THEN RAISE EXCEPTION 'I documenti o la regola sono cambiati: rivedi l’anteprima' USING ERRCODE='PT409';END IF;
 FOR v IN SELECT value FROM jsonb_array_elements(a->'righe')LOOP
  result:=public.fattura_conto_generale_salva(p_company,(v->>'id')::uuid,p_conto,(v->>'atteso')::uuid,v->>'version');
  IF (result->>'invariata')::boolean IS NOT TRUE THEN n:=n+1;END IF;
 END LOOP;
 IF p_ambito<>'singola' THEN
  SELECT *INTO precedente FROM public.fornitori_conti_generali WHERE company_id=p_company AND fornitore_id=fornitore;
  INSERT INTO public.fornitori_conti_generali(company_id,fornitore_id,conto_id)VALUES(p_company,fornitore,p_conto)
   ON CONFLICT(company_id,fornitore_id)DO UPDATE SET conto_id=excluded.conto_id,version=gen_random_uuid();
  PERFORM public.log_activity(p_company,'modification','supplier_cost_account_changed',auth.uid(),'fornitori_conti_generali',fornitore::text,NULL,'Conto abituale del fornitore aggiornato',NULL,to_jsonb(precedente),jsonb_build_object('conto_id',p_conto,'ambito',p_ambito,'fatture_aggiornate',n),'normal',NULL,'fattura_conto_fornitore_salva',NULL);
 END IF;
 RETURN jsonb_build_object('aggiornate',n,'regola_aggiornata',p_ambito<>'singola');
END $f$;
REVOKE ALL ON FUNCTION public.fattura_conto_fornitore_salva(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fattura_conto_fornitore_salva(uuid,uuid,uuid,text,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
