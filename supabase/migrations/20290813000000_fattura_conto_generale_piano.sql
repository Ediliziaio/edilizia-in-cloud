BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='60s';
-- Exact existing contracts, including repeat application. No permissive object replacement.
DO $contracts$
DECLARE root oid:=to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)');owner_id oid;p record;r record;match text[];actual text[];column_id smallint;technical oid;platform boolean;expected_acl text[];
BEGIN
 IF root IS NULL THEN RAISE EXCEPTION 'EIC_COA_CONTRACT missing dispatcher';END IF;
 SELECT *INTO p FROM pg_proc WHERE oid=root;owner_id:=p.proowner;
 IF md5(regexp_replace(p.prosrc,'(commercial_(guard|rls)_rpc_)[0-9]+','\1OID','g'))<>'ba9cabbe6c3d83071ac90151331319b3'OR p.prosecdef OR p.provolatile<>'v'OR p.proconfig IS DISTINCT FROM array['search_path=""']::text[]OR p.prorettype<>'jsonb'::regtype THEN RAISE EXCEPTION 'EIC_COA_CONTRACT dispatcher';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=owner_id AND(rolsuper OR rolbypassrls))OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('anon','authenticated','service_role')AND pg_has_role(oid,owner_id,'MEMBER'))THEN RAISE EXCEPTION 'EIC_COA_CONTRACT owner';END IF;
 -- Prove the platform's technical default grant, never a client wildcard.
 SELECT t.oid INTO technical FROM pg_roles t WHERE t.rolname='postgres'AND(t.rolsuper OR t.rolbypassrls)AND NOT EXISTS(SELECT 1 FROM pg_roles c WHERE c.rolname IN('anon','authenticated','service_role')AND(c.oid=t.oid OR pg_has_role(c.oid,t.oid,'MEMBER')));
 SELECT EXISTS(SELECT 1 FROM pg_roles o JOIN pg_default_acl d ON d.defaclrole=o.oid AND d.defaclobjtype='f'AND d.defaclnamespace IN(0,'public'::regnamespace)CROSS JOIN LATERAL aclexplode(d.defaclacl)a WHERE o.oid=owner_id AND o.rolname='supabase_admin'AND o.rolsuper AND o.rolbypassrls AND a.grantee=technical AND a.grantor=owner_id AND a.privilege_type='EXECUTE'AND NOT a.is_grantable)INTO platform;
 SELECT regexp_match(p.prosrc,'public.commercial_guard_rpc_([0-9]+)')INTO match;
 FOR r IN SELECT root AS oid,false AS definer,ARRAY['@owner:EXECUTE:false','authenticated:EXECUTE:false','service_role:EXECUTE:false']AS acl,NULL::text AS kind UNION ALL SELECT to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,integer,uuid)',match[1])),true,ARRAY['@owner:EXECUTE:false'],'raw' UNION ALL SELECT to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,integer,uuid)',match[1])),false,ARRAY['@owner:EXECUTE:false','authenticated:EXECUTE:false','service_role:EXECUTE:false'],'rls'LOOP
  SELECT *INTO p FROM pg_proc WHERE oid=r.oid;
  IF NOT FOUND OR p.proowner<>owner_id OR p.prosecdef IS DISTINCT FROM r.definer OR p.provolatile<>'v'OR p.prorettype<>'jsonb'::regtype OR p.proisstrict OR p.proleakproof OR p.proparallel<>'u'OR p.prokind<>'f'OR p.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')OR(r.kind IS NOT NULL AND(p.proconfig IS DISTINCT FROM array['search_path=public','statement_timeout=120s']::text[]OR md5(p.prosrc)NOT IN('3015c220fc86b75e35e1b48d183373a4','062837b23954bead4acf03fde329d9be')))THEN RAISE EXCEPTION 'EIC_COA_CONTRACT native %',r.kind;END IF;
  SELECT array_agg(CASE WHEN a.grantee=owner_id THEN '@owner'ELSE coalesce(g.rolname,'PUBLIC')END||':'||a.privilege_type||':'||a.is_grantable::text ORDER BY CASE WHEN a.grantee=owner_id THEN '@owner'ELSE coalesce(g.rolname,'PUBLIC')END||':'||a.privilege_type||':'||a.is_grantable::text COLLATE "C")INTO actual FROM aclexplode(coalesce(p.proacl,acldefault('f',owner_id)))a LEFT JOIN pg_roles g ON g.oid=a.grantee WHERE a.grantor=owner_id;
  expected_acl:=r.acl;
  IF r.kind IS NULL AND platform AND EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',owner_id)))a WHERE a.grantee=technical AND a.grantor=owner_id AND a.privilege_type='EXECUTE'AND NOT a.is_grantable)THEN expected_acl:=array_append(expected_acl,'postgres:EXECUTE:false');END IF;
  SELECT array_agg(v ORDER BY v COLLATE "C")INTO expected_acl FROM unnest(expected_acl)v;
  IF actual IS DISTINCT FROM expected_acl OR EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',owner_id)))a WHERE a.grantor<>owner_id)THEN RAISE EXCEPTION 'EIC_COA_CONTRACT native ACL %',r.kind;END IF;
 END LOOP;
 FOR r IN SELECT *FROM(VALUES
('private.fattura_conto_generale_guard()','88efc1812d487e3d3ddf19c2083d1cf5','trigger'::regtype,'v'::"char",false,ARRAY['@owner:EXECUTE:false'],array['search_path=""']::text[]),
('private.fattura_conto_generale_contesto(uuid,uuid,boolean)','16319006043c1995f982869a8ded224d','jsonb'::regtype,'s'::"char",true,ARRAY['@owner:EXECUTE:false'],array['search_path=""']::text[]),
('public.fattura_conto_generale_leggi(uuid,uuid)','d242a609e35e8d2ca0c84571a2030d0f','jsonb'::regtype,'s'::"char",true,ARRAY['@owner:EXECUTE:false','authenticated:EXECUTE:false'],array['search_path=""']::text[]),
('public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)','4d09282ccb8774449523aeb4ac2bfe41','jsonb'::regtype,'v'::"char",true,ARRAY['@owner:EXECUTE:false','authenticated:EXECUTE:false'],array['search_path=""']::text[]),
('private.fattura_conto_generale_costo_protetto(uuid,uuid,text)','a4e67625d8eea244b0762f26e4260788','boolean'::regtype,'s'::"char",true,ARRAY['@owner:EXECUTE:false','authenticated:EXECUTE:false','service_role:EXECUTE:false'],array['search_path=""']::text[]),
('private.fattura_conto_generale_costo_guard()','ec5a350fcc2025453075e1ce27818899','trigger'::regtype,'v'::"char",false,ARRAY['@owner:EXECUTE:false'],array['search_path=""']::text[]),
('private.fattura_conto_generale_genera(uuid,integer,uuid)','cab5acc1f6bb2d684d99139ac9a80765','jsonb'::regtype,'v'::"char",true,ARRAY['@owner:EXECUTE:false'],array['search_path=public','statement_timeout=120s']::text[])
 )v(signature,digest,rettype,volatility,definer,acl,config)LOOP
  IF EXISTS(SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace WHERE n.nspname=split_part(r.signature,'.',1)AND f.proname=split_part(split_part(r.signature,'.',2),'(',1)AND f.oid IS DISTINCT FROM to_regprocedure(r.signature))THEN RAISE EXCEPTION 'EIC_COA_CONTRACT unexpected overload %',r.signature;END IF;
  SELECT *INTO p FROM pg_proc WHERE oid=to_regprocedure(r.signature);
  IF FOUND THEN
   IF md5(p.prosrc)<>r.digest OR p.proowner<>owner_id OR p.prorettype<>r.rettype OR p.provolatile<>r.volatility OR p.prosecdef IS DISTINCT FROM r.definer OR p.proconfig IS DISTINCT FROM r.config OR p.proisstrict OR p.proleakproof OR p.proparallel<>'u'OR p.prokind<>'f'OR p.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')THEN RAISE EXCEPTION 'EIC_COA_CONTRACT existing helper %',r.signature;END IF;
   SELECT array_agg(CASE WHEN a.grantee=owner_id THEN '@owner'ELSE coalesce(g.rolname,'PUBLIC')END||':'||a.privilege_type||':'||a.is_grantable::text ORDER BY CASE WHEN a.grantee=owner_id THEN '@owner'ELSE coalesce(g.rolname,'PUBLIC')END||':'||a.privilege_type||':'||a.is_grantable::text COLLATE "C")INTO actual FROM aclexplode(coalesce(p.proacl,acldefault('f',owner_id)))a LEFT JOIN pg_roles g ON g.oid=a.grantee WHERE a.grantor=owner_id;
   expected_acl:=r.acl;
   IF split_part(r.signature,'.',1)='public' AND platform AND EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',owner_id)))a WHERE a.grantee=technical AND a.grantor=owner_id AND a.privilege_type='EXECUTE'AND NOT a.is_grantable)THEN expected_acl:=array_append(expected_acl,'postgres:EXECUTE:false');END IF;
   SELECT array_agg(v ORDER BY v COLLATE "C")INTO expected_acl FROM unnest(expected_acl)v;
   IF actual IS DISTINCT FROM expected_acl OR EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',owner_id)))a WHERE a.grantor<>owner_id)THEN RAISE EXCEPTION 'EIC_COA_CONTRACT helper ACL %',r.signature;END IF;
  END IF;
 END LOOP;
 SELECT attnum INTO column_id FROM pg_attribute WHERE attrelid='public.fatture_ricevute'::regclass AND attname='conto_generale_id'AND NOT attisdropped;
 IF FOUND AND(EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.fatture_ricevute'::regclass AND attnum=column_id AND(atttypid<>'uuid'::regtype OR attnotnull OR attidentity<>''OR attgenerated<>''))OR EXISTS(SELECT 1 FROM pg_attrdef WHERE adrelid='public.fatture_ricevute'::regclass AND adnum=column_id)OR(SELECT count(*)FROM pg_constraint WHERE conrelid='public.fatture_ricevute'::regclass AND contype='f'AND conkey=ARRAY[column_id]AND confrelid='public.contabilita_conti'::regclass AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.contabilita_conti'::regclass AND attname='id')]AND confupdtype='a'AND confdeltype='a'AND convalidated AND NOT condeferrable)<>1)THEN RAISE EXCEPTION 'EIC_COA_CONTRACT existing column';END IF;
END $contracts$;
ALTER TABLE public.fatture_ricevute ADD COLUMN IF NOT EXISTS conto_generale_id uuid REFERENCES public.contabilita_conti(id);
COMMENT ON COLUMN public.fatture_ricevute.conto_generale_id IS 'Conto di costo esplicito scelto per la fattura; NULL mantiene la classificazione storica. Nessun backfill.';
CREATE OR REPLACE FUNCTION private.fattura_conto_generale_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE owner_oid oid;
BEGIN
 IF TG_OP='UPDATE'AND NEW.conto_generale_id IS NOT DISTINCT FROM OLD.conto_generale_id AND(OLD.conto_generale_id IS NULL OR(NEW.categoria_ai IS NOT DISTINCT FROM OLD.categoria_ai AND NEW.conto_costo_origine IS NOT DISTINCT FROM OLD.conto_costo_origine AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id AND NEW.company_cost_id IS NOT DISTINCT FROM OLD.company_cost_id))THEN RETURN NEW;END IF;
 IF TG_OP='INSERT'AND NEW.conto_generale_id IS NULL THEN RETURN NEW;END IF;
 SELECT proowner INTO owner_oid FROM pg_proc WHERE oid='public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)'::regprocedure;
 IF current_user<>pg_get_userbyid(owner_oid)THEN RAISE EXCEPTION 'Modifica il conto tramite il comando della fattura' USING ERRCODE='42501';END IF;
 IF NEW.conto_generale_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_conti c WHERE c.id=NEW.conto_generale_id AND c.company_id=NEW.company_id AND c.natura='costo'AND c.attivo AND c.movimentabile)THEN RAISE EXCEPTION 'Conto di costo non valido per questa azienda' USING ERRCODE='22023';END IF;
 IF NEW.conto_generale_id IS NOT NULL AND(TG_OP='INSERT'OR NEW.conto_generale_id IS DISTINCT FROM OLD.conto_generale_id OR NEW.categoria_ai IS DISTINCT FROM OLD.categoria_ai)AND NOT EXISTS(SELECT 1 FROM public.contabilita_conti c WHERE c.id=NEW.conto_generale_id AND lower(btrim(c.descrizione))=lower(btrim(NEW.categoria_ai)))THEN RAISE EXCEPTION 'La categoria deriva dal conto selezionato' USING ERRCODE='22023';END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.fattura_conto_generale_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.fattura_conto_generale_contesto(p_company uuid,p_fattura uuid,p_edit boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE f public.fatture_ricevute;cat text;k jsonb;ruolo text;eff uuid;n6 numeric;is_n6 boolean;account_record public.contabilita_conti;cfg boolean;can_cost boolean;can_edit_cost boolean;cc_stamp timestamptz;
BEGIN
 IF auth.uid()IS NULL OR public.utente_bloccato() OR NOT coalesce(public.user_can_access_company(p_company)OR(not p_edit AND public.user_can_read_accountant_company(p_company)),false)THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501';END IF;
 SELECT * INTO f FROM public.fatture_ricevute WHERE id=p_fattura AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fattura non disponibile' USING ERRCODE='42501';END IF;
 can_edit_cost:=coalesce(public.has_permission_for_company(auth.uid(),'can_view_costs',p_company)OR public.has_permission_for_company(auth.uid(),'can_manage_purchasing',p_company)OR public.contabilita_puo_scrivere(p_company),false);
 can_cost:=can_edit_cost OR(not p_edit AND coalesce(public.user_can_read_accountant_company(p_company),false));
 IF NOT can_cost OR NOT coalesce((p_company=public.get_my_company_id()AND public.puo_vedere_documenti_fornitore())OR(not p_edit AND(public.user_can_read_accountant_company(p_company)OR(p_company=ANY(public.aziende_con_permesso('can_view_subappaltatori'))AND NOT public.e_solo_campo()AND(f.contratto_subappalto_id IS NOT NULL OR f.sal_subappaltatore_id IS NOT NULL)))),false) OR(p_edit AND(public.utente_sola_lettura(p_company)OR f.stato='rifiutata'))THEN RAISE EXCEPTION 'Non puoi modificare o leggere il conto di questa fattura' USING ERRCODE='42501';END IF;
 -- A delegated accountant reads received documents under the existing financial
 -- policy, without becoming a CRM member. This exception is read-only and finite.
 IF NOT p_edit AND public.user_can_read_accountant_company(p_company)IS TRUE THEN
  IF private.ricevuta_saldo_native_read(f)IS NOT TRUE THEN RAISE EXCEPTION 'Fattura non disponibile' USING ERRCODE='42501';END IF;
 ELSE
  IF private.commercial_actor_scope_allowed(auth.uid(),p_company,private.commercial_uuid(to_jsonb(f)->>'commercial_pipeline_id'),private.commercial_uuid(to_jsonb(f)->>'commercial_calendar_id'),private.commercial_uuid(to_jsonb(f)->>'commercial_opportunity_id'),CASE WHEN p_edit THEN 'edit'ELSE 'view'END)IS NOT TRUE THEN RAISE EXCEPTION 'Commercial source scope denied' USING ERRCODE='42501';END IF;
 END IF;
 SELECT contabilita_generale_attiva INTO cfg FROM public.companies WHERE id=p_company;
 SELECT c.category,coalesce(c.updated_at,c.created_at,'epoch'::timestamptz) INTO cat,cc_stamp FROM public.company_costs c WHERE c.id=f.company_cost_id AND c.company_id=p_company;cat:=coalesce(cat,f.categoria_ai);
 k:=public.contabilita_conti_per_ruolo(p_company);
 SELECT coalesce(sum(coalesce(nullif(x->>'imponibile','')::numeric,0)),0)INTO n6 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.righe)='array'THEN f.righe ELSE '[]'::jsonb END)x WHERE x->>'natura_iva'LIKE'N6%';
 IF n6=0 THEN SELECT coalesce(sum(coalesce(nullif(x->>'imponibile','')::numeric,0)),0)INTO n6 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.riepilogo_iva)='array'THEN f.riepilogo_iva ELSE '[]'::jsonb END)x WHERE x->>'natura'LIKE'N6%';END IF;
 is_n6:=n6<>0 AND f.tipo_documento NOT IN('TD16','TD17','TD18','TD19','self_invoice')AND NOT EXISTS(SELECT 1 FROM public.fatture_ricevute g WHERE g.company_id=p_company AND g.tipo_documento='TD16' AND g.cedente_piva IS NOT DISTINCT FROM f.cedente_piva AND abs(abs(g.imponibile_totale)-abs(n6))<0.01);
 ruolo:=public.contabilita_ruolo_disponibile(k,CASE WHEN cat IS NULL AND is_n6 THEN '30.02'ELSE public.contabilita_conto_da_categoria(cat)END);
 eff:=coalesce(f.conto_generale_id,nullif(k->>ruolo,'')::uuid);
 IF f.conto_generale_id IS NULL AND coalesce(f.conti_righe,'{}'::jsonb)='{}'::jsonb
 AND (SELECT count(*)FROM public.contabilita_scritture s WHERE s.company_id=p_company AND s.origine='fattura_ricevuta'AND s.origine_id=p_fattura AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=s.id))=1
 AND (SELECT count(DISTINCT r.conto_id)FROM public.contabilita_righe r JOIN public.contabilita_scritture s ON s.id=r.scrittura_id JOIN public.contabilita_conti a ON a.id=r.conto_id AND a.company_id=p_company AND a.natura='costo' WHERE s.company_id=p_company AND s.origine='fattura_ricevuta'AND s.origine_id=p_fattura AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=s.id))=1 THEN
 SELECT r.conto_id INTO eff FROM public.contabilita_righe r JOIN public.contabilita_scritture s ON s.id=r.scrittura_id JOIN public.contabilita_conti a ON a.id=r.conto_id AND a.company_id=p_company AND a.natura='costo'WHERE s.company_id=p_company AND s.origine='fattura_ricevuta'AND s.origine_id=p_fattura AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=s.id)LIMIT 1;
 END IF;
 SELECT *INTO account_record FROM public.contabilita_conti WHERE id=eff AND company_id=p_company;
 RETURN jsonb_build_object('version',md5(jsonb_build_array(extract(epoch from f.updated_at),extract(epoch from f.created_at),f.categoria_ai,f.conto_costo_origine,f.conto_generale_id,f.company_cost_id,f.conti_righe,extract(epoch from cc_stamp),cat,eff)::text),'contabilita_attiva',coalesce(cfg,false),'conto_generale_id',f.conto_generale_id,'conto_effettivo',CASE WHEN account_record.id IS NOT NULL THEN jsonb_build_object('id',account_record.id,'codice',account_record.codice,'descrizione',account_record.descrizione)ELSE NULL END,'categoria_storica',cat,'modificabile',coalesce(can_edit_cost AND p_company=public.get_my_company_id()AND public.puo_vedere_documenti_fornitore()AND NOT public.utente_sola_lettura(p_company)AND f.stato<>'rifiutata'AND private.commercial_actor_scope_allowed(auth.uid(),p_company,private.commercial_uuid(to_jsonb(f)->>'commercial_pipeline_id'),private.commercial_uuid(to_jsonb(f)->>'commercial_calendar_id'),private.commercial_uuid(to_jsonb(f)->>'commercial_opportunity_id'),'edit'),false),'conti',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'codice',c.codice,'descrizione',c.descrizione)ORDER BY c.codice)FROM public.contabilita_conti c WHERE c.company_id=p_company AND c.attivo AND c.movimentabile AND c.natura='costo'),'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION private.fattura_conto_generale_contesto(uuid,uuid,boolean)FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.fattura_conto_generale_leggi(p_company uuid,p_fattura uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''AS $f$
BEGIN RETURN private.fattura_conto_generale_contesto(p_company,p_fattura,false);END $f$;
REVOKE ALL ON FUNCTION public.fattura_conto_generale_leggi(uuid,uuid)FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fattura_conto_generale_leggi(uuid,uuid)TO authenticated;

DO $patch$
DECLARE root oid:='public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure;p record;body text;ddl text;native text;raw_oid oid;match text[];owner_name text;
BEGIN
 SELECT regexp_match(prosrc,'public.commercial_guard_rpc_([0-9]+)')INTO match FROM pg_proc WHERE oid=root;
 IF match IS NULL THEN RAISE EXCEPTION 'EIC_CONTO_GENERALE_GUARD dispatcher';END IF;
 raw_oid:=to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,integer,uuid)',match[1]));
 SELECT prosrc INTO native FROM pg_proc WHERE oid=raw_oid;
 IF md5(native)='062837b23954bead4acf03fde329d9be'THEN RETURN;END IF;
 IF md5(native)<>'3015c220fc86b75e35e1b48d183373a4'THEN RAISE EXCEPTION 'EIC_CONTO_GENERALE_GUARD source %',md5(native);END IF;
 FOR p IN SELECT *FROM pg_proc WHERE oid IN(raw_oid,to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,integer,uuid)',match[1])))LOOP
 IF p.prosrc<>native OR p.proowner<>(SELECT proowner FROM pg_proc WHERE oid=root)THEN RAISE EXCEPTION 'EIC_CONTO_GENERALE_GUARD clone';END IF;
 ddl:=pg_get_functiondef(p.oid);ddl:=replace(ddl,'    v_origine := CASE e.tipo',E'    k:=k-''__conto_fattura'';\n    v_origine := CASE e.tipo');ddl:=replace(ddl,$old$          v_conto := public.contabilita_ruolo_disponibile(k, CASE WHEN v_cat IS NULL AND v_n6 THEN '30.02' ELSE public.contabilita_conto_da_categoria(v_cat) END);$old$,$new$          v_conto := public.contabilita_ruolo_disponibile(k, CASE WHEN v_cat IS NULL AND v_n6 THEN '30.02' ELSE public.contabilita_conto_da_categoria(v_cat) END);
          k:=k-'__conto_fattura';
          IF r.conto_generale_id IS NOT NULL THEN
            IF NOT EXISTS(SELECT 1 FROM public.contabilita_conti a WHERE a.id=r.conto_generale_id AND a.company_id=p_company AND a.attivo AND a.movimentabile AND a.natura='costo')THEN RAISE EXCEPTION 'Conto generale della fattura non più utilizzabile' USING ERRCODE='22023';END IF;
            k:=k||jsonb_build_object('__conto_fattura',r.conto_generale_id);v_conto:='__conto_fattura';
          END IF;$new$);EXECUTE ddl;
 END LOOP;
 SELECT prosrc INTO body FROM pg_proc WHERE oid=raw_oid;
 body:=replace(body,$old$  IF NOT public.contabilita_puo_scrivere(p_company) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;$old$,$new$  IF p_solo IS NULL OR NOT EXISTS(SELECT 1 FROM public.fatture_ricevute f WHERE f.company_id=p_company AND f.id=p_solo)THEN RAISE EXCEPTION 'Comando ricevuta non valido' USING ERRCODE='42501';END IF;$new$);
 body:=replace(body,'  PERFORM private.fattura_collisioni_prepara_contabilita(p_company,p_anno,false,true);','  -- Comando di una ricevuta: nessun controllo o scrittura sulle fatture emesse.');
 body:=replace(body,$all$  FOR e IN SELECT * FROM (
  SELECT 'emessa', v.id, v.data_emissione, 1 FROM public.fatture_vendite_iva v
   WHERE v.company_id = p_company AND v.deleted_at IS NULL AND v.data_emissione BETWEEN v_dal AND v_al
     AND v.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'fattura_accompagnatoria', 'parcella', 'nota_credito', 'nota_debito')
     AND coalesce(v.stato, '') NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata')
  UNION ALL
  SELECT 'ricevuta', f.id, f.data_fattura, 2 FROM public.fatture_ricevute f
   WHERE f.company_id = p_company AND f.stato <> 'rifiutata' AND f.data_fattura BETWEEN v_dal AND v_al
  UNION ALL
  -- Un incasso o un pagamento datato prima della sua fattura si registra alla data della fattura:
  -- prima saltava un giro (la fattura non c'era ancora), o restava nell'anno prima per sempre.
  SELECT 'incasso', p.id, greatest(p.payment_date, i.issue_date), 3 FROM public.invoice_payments p JOIN public.invoices i ON i.id = p.invoice_id
   WHERE p.company_id = p_company AND greatest(p.payment_date, i.issue_date) BETWEEN v_dal AND v_al AND p.amount <> 0
     -- Le fatture native hanno gli incassi nella prima nota del documento: qui sarebbero doppi.
     AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = p.invoice_id)
  UNION ALL
  SELECT 'incasso_fattura', i.id, greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date), 3 FROM public.invoices i
   WHERE i.company_id = p_company AND i.deleted_at IS NULL AND i.document_type IN ('invoice', 'credit_note')
     -- Anche le fatture tornate a zero: un incasso registrato e poi tolto va stornato.
     AND (coalesce(i.paid_amount, 0) > 0 OR EXISTS (SELECT 1 FROM public.contabilita_scritture s
            WHERE s.company_id = p_company AND s.origine = 'incasso_fattura' AND s.origine_id = i.id))
     AND greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date) BETWEEN v_dal AND v_al
     AND NOT EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.invoice_id = i.id)
     AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = i.id)
  UNION ALL
  SELECT 'incasso_documento', pn.id, pn.entry_date, 3 FROM public.prima_nota_entries pn
   WHERE pn.company_id = p_company AND pn.documento_fiscale_id IS NOT NULL AND pn.entry_date BETWEEN v_dal AND v_al AND pn.amount <> 0
  UNION ALL
  SELECT 'ritenuta_subita', d.id, coalesce((d.pagato_at AT TIME ZONE 'Europe/Rome')::date, d.data_emissione), 4 FROM public.documenti_fiscali d
   WHERE d.company_id = p_company AND d.deleted_at IS NULL AND d.stato = 'pagata' AND coalesce(d.ritenuta_importo, 0) > 0
     AND coalesce((d.pagato_at AT TIME ZONE 'Europe/Rome')::date, d.data_emissione) BETWEEN v_dal AND v_al
  UNION ALL
  -- La data del pagamento: quella della fattura, altrimenti quella del costo collegato segnato pagato
  -- (le importazioni la mettono lì). Mai prima della fattura.
  SELECT 'pagamento', f.id, greatest(coalesce(f.pagata_il, cc.paid_date), f.data_fattura), 4 FROM public.fatture_ricevute f
    LEFT JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id AND cc.is_paid
   WHERE f.company_id = p_company AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL
     AND greatest(coalesce(f.pagata_il, cc.paid_date), f.data_fattura) BETWEEN v_dal AND v_al AND f.stato <> 'rifiutata'
     AND f.tipo_documento NOT IN ('TD04', 'TD08', 'TD16', 'passive_credit_note')
     -- Pagata dalla prima nota (pagamento del costo): lì c'è ogni versamento, con la sua data.
     AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.company_id = p_company AND pn.cost_id = f.company_cost_id AND f.company_cost_id IS NOT NULL
                    AND pn.invoice_id IS NULL AND pn.documento_fiscale_id IS NULL)
     AND coalesce(f.totale_documento, 0) > 0 AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.fattura_ricevuta_id=f.id AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL)
  UNION ALL
  -- Ogni quota bancaria verificata è un fatto distinto, anche prima del saldo.
  SELECT 'pagamento_banca',br.id,greatest(t.booking_date,f.data_fattura),4
   FROM public.bank_reconciliations br
   JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id
   JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id
   WHERE br.company_id=p_company AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL
    AND f.stato NOT IN('rifiutata','annullata','scartata','eliminata') AND br.matched_amount>0
    AND greatest(t.booking_date,f.data_fattura) BETWEEN v_dal AND v_al
    AND (p_solo IS NULL OR p_solo IN(br.id,f.id))
  UNION ALL
  -- Movimenti di prima nota che nessun documento racconta già: pagamenti dei costi, stipendi,
  -- F24, incassi e uscite senza fattura. Fuori gli incassi delle fatture (registro pagamenti e
  -- prima nota del documento) e i movimenti ricostruiti dagli F24 registrati a parte.
  SELECT 'prima_nota', pn.id, pn.entry_date, 5 FROM public.prima_nota_entries pn
   WHERE pn.company_id = p_company AND pn.entry_date BETWEEN v_dal AND v_al AND pn.amount <> 0
     AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL AND pn.auto_source IS DISTINCT FROM 'bank_alignment'
     -- Un movimento «sciolto» che ha la sua gemella in un pagamento o incasso registrato dal documento
     -- (stesso importo entro 7 giorni, abbinati uno a uno) è lo stesso soldo: conta il documento.
     AND pn.id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
  UNION ALL
  -- I cedolini del mese, tutti insieme: costo del personale e debiti che nascono.
  SELECT 'cedolini', md5('cedolini:' || p_company || ':' || h.anno || ':' || h.mese)::uuid,
         (make_date(h.anno, h.mese, 1) + interval '1 month - 1 day')::date, 5
    FROM public.hr_cedolini h
   WHERE h.company_id = p_company AND h.anno = p_anno AND h.stato IN ('emesso', 'pagato')
   GROUP BY h.anno, h.mese
  UNION
  SELECT 'cedolini', s.origine_id, s.data_registrazione, 5 FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'cedolini' AND s.esercizio = p_anno
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
  UNION ALL
  SELECT 'f24', f.id, f.data_pagamento, 5 FROM public.f24_entries f
   WHERE f.company_id = p_company AND f.stato = 'pagato' AND f.data_pagamento BETWEEN v_dal AND v_al AND coalesce(f.importo, 0) <> 0
     -- Lo stesso versamento già in prima nota (stesso giorno, stesso importo): conta lì.
     AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.company_id = p_company AND pn.direction = 'uscita'
                      AND pn.entry_date = f.data_pagamento AND pn.cost_id IS NULL
                      AND (abs(pn.amount - f.importo) < 0.01
                           -- Con più righe dello stesso importo il movimento ne copre una sola, la prima.
                           AND f.id = (SELECT h.id FROM public.f24_entries h WHERE h.company_id = p_company AND h.stato = 'pagato'
                                        AND h.data_pagamento = f.data_pagamento AND abs(h.importo - pn.amount) < 0.01 ORDER BY h.id LIMIT 1)
                        -- Un solo movimento per tutto l'F24 del giorno (più tributi): conta lì, diviso per tributo.
                        OR abs(pn.amount - (SELECT sum(g.importo) FROM public.f24_entries g WHERE g.company_id = p_company
                                              AND g.stato = 'pagato' AND g.data_pagamento = f.data_pagamento)) < 0.01))
  UNION ALL
  -- Scritture vive il cui documento non c'è più (annullato, rifiutato, cancellato, pagamento tolto):
  -- si stornano. L'id è quello della scrittura; con p_solo si guarda il documento.
  SELECT 'sparita', s.id, s.data_registrazione, 0 FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.esercizio = p_anno
     AND s.origine IN ('fattura_emessa', 'fattura_ricevuta', 'pagamento', 'incasso', 'prima_nota', 'pagamento_banca')
     AND (p_solo IS NULL OR s.origine_id = p_solo OR (s.origine='pagamento_banca' AND EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.id=s.origine_id AND br.company_id=p_company AND br.fattura_ricevuta_id=p_solo)))
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
     AND NOT CASE s.origine
       WHEN 'fattura_emessa' THEN EXISTS (SELECT 1 FROM public.fatture_vendite_iva v WHERE v.id = s.origine_id AND v.company_id = p_company
              AND v.deleted_at IS NULL
              AND v.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'fattura_accompagnatoria', 'parcella', 'nota_credito', 'nota_debito')
              AND coalesce(v.stato, '') NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata'))
       WHEN 'fattura_ricevuta' THEN EXISTS (SELECT 1 FROM public.fatture_ricevute f WHERE f.id = s.origine_id AND f.company_id = p_company AND f.stato <> 'rifiutata')
       WHEN 'pagamento' THEN EXISTS (SELECT 1 FROM public.fatture_ricevute f
              LEFT JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id AND cc.is_paid
              WHERE f.id = s.origine_id AND f.company_id = p_company
              AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL AND f.stato <> 'rifiutata' AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.fattura_ricevuta_id=f.id AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL))
       WHEN 'pagamento_banca' THEN EXISTS(SELECT 1 FROM public.bank_reconciliations br
         JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id
         WHERE br.id=s.origine_id AND br.company_id=p_company AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1'
          AND br.unmatched_at IS NULL AND br.matched_amount>0 AND f.stato NOT IN('rifiutata','annullata','scartata','eliminata'))
       WHEN 'incasso' THEN EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.id = s.origine_id AND p.company_id = p_company AND p.amount <> 0)
       -- Un movimento che ha trovato dopo la sua gemella sul documento esce: il soldo lo conta il documento.
       WHEN 'prima_nota' THEN EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.id = s.origine_id AND pn.company_id = p_company AND pn.amount <> 0)
              AND s.origine_id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
     END
  ) ev(tipo, id, data, ordine)
  WHERE p_solo IS NULL OR ev.id = p_solo OR ev.tipo = 'sparita'
   OR (ev.tipo='pagamento_banca' AND EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.id=ev.id AND br.company_id=p_company AND br.fattura_ricevuta_id=p_solo))
  ORDER BY ev.data, ev.ordine, ev.id
$all$,$finite$  FOR e IN SELECT 'ricevuta'::text AS tipo,f.id,f.data_fattura AS data,2 AS ordine FROM public.fatture_ricevute f WHERE f.company_id=p_company AND f.id=p_solo AND f.stato<>'rifiutata'AND f.data_fattura BETWEEN v_dal AND v_al
$finite$);
 IF position($all$  FOR e IN SELECT * FROM (
  SELECT 'emessa', v.id, v.data_emissione, 1 FROM public.fatture_vendite_iva v
   WHERE v.company_id = p_company AND v.deleted_at IS NULL AND v.data_emissione BETWEEN v_dal AND v_al
     AND v.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'fattura_accompagnatoria', 'parcella', 'nota_credito', 'nota_debito')
     AND coalesce(v.stato, '') NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata')
  UNION ALL
  SELECT 'ricevuta', f.id, f.data_fattura, 2 FROM public.fatture_ricevute f
   WHERE f.company_id = p_company AND f.stato <> 'rifiutata' AND f.data_fattura BETWEEN v_dal AND v_al
  UNION ALL
  -- Un incasso o un pagamento datato prima della sua fattura si registra alla data della fattura:
  -- prima saltava un giro (la fattura non c'era ancora), o restava nell'anno prima per sempre.
  SELECT 'incasso', p.id, greatest(p.payment_date, i.issue_date), 3 FROM public.invoice_payments p JOIN public.invoices i ON i.id = p.invoice_id
   WHERE p.company_id = p_company AND greatest(p.payment_date, i.issue_date) BETWEEN v_dal AND v_al AND p.amount <> 0
     -- Le fatture native hanno gli incassi nella prima nota del documento: qui sarebbero doppi.
     AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = p.invoice_id)
  UNION ALL
  SELECT 'incasso_fattura', i.id, greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date), 3 FROM public.invoices i
   WHERE i.company_id = p_company AND i.deleted_at IS NULL AND i.document_type IN ('invoice', 'credit_note')
     -- Anche le fatture tornate a zero: un incasso registrato e poi tolto va stornato.
     AND (coalesce(i.paid_amount, 0) > 0 OR EXISTS (SELECT 1 FROM public.contabilita_scritture s
            WHERE s.company_id = p_company AND s.origine = 'incasso_fattura' AND s.origine_id = i.id))
     AND greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date) BETWEEN v_dal AND v_al
     AND NOT EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.invoice_id = i.id)
     AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = i.id)
  UNION ALL
  SELECT 'incasso_documento', pn.id, pn.entry_date, 3 FROM public.prima_nota_entries pn
   WHERE pn.company_id = p_company AND pn.documento_fiscale_id IS NOT NULL AND pn.entry_date BETWEEN v_dal AND v_al AND pn.amount <> 0
  UNION ALL
  SELECT 'ritenuta_subita', d.id, coalesce((d.pagato_at AT TIME ZONE 'Europe/Rome')::date, d.data_emissione), 4 FROM public.documenti_fiscali d
   WHERE d.company_id = p_company AND d.deleted_at IS NULL AND d.stato = 'pagata' AND coalesce(d.ritenuta_importo, 0) > 0
     AND coalesce((d.pagato_at AT TIME ZONE 'Europe/Rome')::date, d.data_emissione) BETWEEN v_dal AND v_al
  UNION ALL
  -- La data del pagamento: quella della fattura, altrimenti quella del costo collegato segnato pagato
  -- (le importazioni la mettono lì). Mai prima della fattura.
  SELECT 'pagamento', f.id, greatest(coalesce(f.pagata_il, cc.paid_date), f.data_fattura), 4 FROM public.fatture_ricevute f
    LEFT JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id AND cc.is_paid
   WHERE f.company_id = p_company AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL
     AND greatest(coalesce(f.pagata_il, cc.paid_date), f.data_fattura) BETWEEN v_dal AND v_al AND f.stato <> 'rifiutata'
     AND f.tipo_documento NOT IN ('TD04', 'TD08', 'TD16', 'passive_credit_note')
     -- Pagata dalla prima nota (pagamento del costo): lì c'è ogni versamento, con la sua data.
     AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.company_id = p_company AND pn.cost_id = f.company_cost_id AND f.company_cost_id IS NOT NULL
                    AND pn.invoice_id IS NULL AND pn.documento_fiscale_id IS NULL)
     AND coalesce(f.totale_documento, 0) > 0 AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.fattura_ricevuta_id=f.id AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL)
  UNION ALL
  -- Ogni quota bancaria verificata è un fatto distinto, anche prima del saldo.
  SELECT 'pagamento_banca',br.id,greatest(t.booking_date,f.data_fattura),4
   FROM public.bank_reconciliations br
   JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id
   JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id
   WHERE br.company_id=p_company AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL
    AND f.stato NOT IN('rifiutata','annullata','scartata','eliminata') AND br.matched_amount>0
    AND greatest(t.booking_date,f.data_fattura) BETWEEN v_dal AND v_al
    AND (p_solo IS NULL OR p_solo IN(br.id,f.id))
  UNION ALL
  -- Movimenti di prima nota che nessun documento racconta già: pagamenti dei costi, stipendi,
  -- F24, incassi e uscite senza fattura. Fuori gli incassi delle fatture (registro pagamenti e
  -- prima nota del documento) e i movimenti ricostruiti dagli F24 registrati a parte.
  SELECT 'prima_nota', pn.id, pn.entry_date, 5 FROM public.prima_nota_entries pn
   WHERE pn.company_id = p_company AND pn.entry_date BETWEEN v_dal AND v_al AND pn.amount <> 0
     AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL AND pn.auto_source IS DISTINCT FROM 'bank_alignment'
     -- Un movimento «sciolto» che ha la sua gemella in un pagamento o incasso registrato dal documento
     -- (stesso importo entro 7 giorni, abbinati uno a uno) è lo stesso soldo: conta il documento.
     AND pn.id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
  UNION ALL
  -- I cedolini del mese, tutti insieme: costo del personale e debiti che nascono.
  SELECT 'cedolini', md5('cedolini:' || p_company || ':' || h.anno || ':' || h.mese)::uuid,
         (make_date(h.anno, h.mese, 1) + interval '1 month - 1 day')::date, 5
    FROM public.hr_cedolini h
   WHERE h.company_id = p_company AND h.anno = p_anno AND h.stato IN ('emesso', 'pagato')
   GROUP BY h.anno, h.mese
  UNION
  SELECT 'cedolini', s.origine_id, s.data_registrazione, 5 FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'cedolini' AND s.esercizio = p_anno
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
  UNION ALL
  SELECT 'f24', f.id, f.data_pagamento, 5 FROM public.f24_entries f
   WHERE f.company_id = p_company AND f.stato = 'pagato' AND f.data_pagamento BETWEEN v_dal AND v_al AND coalesce(f.importo, 0) <> 0
     -- Lo stesso versamento già in prima nota (stesso giorno, stesso importo): conta lì.
     AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.company_id = p_company AND pn.direction = 'uscita'
                      AND pn.entry_date = f.data_pagamento AND pn.cost_id IS NULL
                      AND (abs(pn.amount - f.importo) < 0.01
                           -- Con più righe dello stesso importo il movimento ne copre una sola, la prima.
                           AND f.id = (SELECT h.id FROM public.f24_entries h WHERE h.company_id = p_company AND h.stato = 'pagato'
                                        AND h.data_pagamento = f.data_pagamento AND abs(h.importo - pn.amount) < 0.01 ORDER BY h.id LIMIT 1)
                        -- Un solo movimento per tutto l'F24 del giorno (più tributi): conta lì, diviso per tributo.
                        OR abs(pn.amount - (SELECT sum(g.importo) FROM public.f24_entries g WHERE g.company_id = p_company
                                              AND g.stato = 'pagato' AND g.data_pagamento = f.data_pagamento)) < 0.01))
  UNION ALL
  -- Scritture vive il cui documento non c'è più (annullato, rifiutato, cancellato, pagamento tolto):
  -- si stornano. L'id è quello della scrittura; con p_solo si guarda il documento.
  SELECT 'sparita', s.id, s.data_registrazione, 0 FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.esercizio = p_anno
     AND s.origine IN ('fattura_emessa', 'fattura_ricevuta', 'pagamento', 'incasso', 'prima_nota', 'pagamento_banca')
     AND (p_solo IS NULL OR s.origine_id = p_solo OR (s.origine='pagamento_banca' AND EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.id=s.origine_id AND br.company_id=p_company AND br.fattura_ricevuta_id=p_solo)))
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
     AND NOT CASE s.origine
       WHEN 'fattura_emessa' THEN EXISTS (SELECT 1 FROM public.fatture_vendite_iva v WHERE v.id = s.origine_id AND v.company_id = p_company
              AND v.deleted_at IS NULL
              AND v.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'fattura_accompagnatoria', 'parcella', 'nota_credito', 'nota_debito')
              AND coalesce(v.stato, '') NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata'))
       WHEN 'fattura_ricevuta' THEN EXISTS (SELECT 1 FROM public.fatture_ricevute f WHERE f.id = s.origine_id AND f.company_id = p_company AND f.stato <> 'rifiutata')
       WHEN 'pagamento' THEN EXISTS (SELECT 1 FROM public.fatture_ricevute f
              LEFT JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id AND cc.is_paid
              WHERE f.id = s.origine_id AND f.company_id = p_company
              AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL AND f.stato <> 'rifiutata' AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.fattura_ricevuta_id=f.id AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL))
       WHEN 'pagamento_banca' THEN EXISTS(SELECT 1 FROM public.bank_reconciliations br
         JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id
         WHERE br.id=s.origine_id AND br.company_id=p_company AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1'
          AND br.unmatched_at IS NULL AND br.matched_amount>0 AND f.stato NOT IN('rifiutata','annullata','scartata','eliminata'))
       WHEN 'incasso' THEN EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.id = s.origine_id AND p.company_id = p_company AND p.amount <> 0)
       -- Un movimento che ha trovato dopo la sua gemella sul documento esce: il soldo lo conta il documento.
       WHEN 'prima_nota' THEN EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.id = s.origine_id AND pn.company_id = p_company AND pn.amount <> 0)
              AND s.origine_id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
     END
  ) ev(tipo, id, data, ordine)
  WHERE p_solo IS NULL OR ev.id = p_solo OR ev.tipo = 'sparita'
   OR (ev.tipo='pagamento_banca' AND EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.id=ev.id AND br.company_id=p_company AND br.fattura_ricevuta_id=p_solo))
  ORDER BY ev.data, ev.ordine, ev.id
$all$in body)>0 OR position($anchor$FOR e IN SELECT 'ricevuta'$anchor$in body)=0 THEN RAISE EXCEPTION 'EIC_CONTO_GENERALE_GUARD finite';END IF;
 EXECUTE 'CREATE OR REPLACE FUNCTION private.fattura_conto_generale_genera(p_company uuid,p_anno integer,p_solo uuid)RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public SET statement_timeout=''120s''AS $body$'||body||'$body$';
 SELECT pg_get_userbyid(proowner)INTO owner_name FROM pg_proc WHERE oid=raw_oid;
 EXECUTE format('ALTER FUNCTION private.fattura_conto_generale_genera(uuid,integer,uuid)OWNER TO %I',owner_name);
END $patch$;
REVOKE ALL ON FUNCTION private.fattura_conto_generale_genera(uuid,integer,uuid)FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.fattura_conto_generale_salva(p_company uuid,p_fattura uuid,p_conto uuid,p_atteso uuid,p_version text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE f public.fatture_ricevute;c public.contabilita_conti;ctx jsonb;old_category text;old_ai text;old_account uuid;posting public.contabilita_scritture;n integer;ris jsonb;before_doc jsonb;after_doc jsonb;changed_category text;
BEGIN
 -- Authorization is checked before waiting and again after both locks. No role/JWT substitution.
 ctx:=private.fattura_conto_generale_contesto(p_company,p_fattura,true);
 IF coalesce((ctx->>'contabilita_attiva')::boolean,false)IS NOT TRUE THEN RAISE EXCEPTION 'Attiva e configura il piano dei conti prima di scegliere un conto' USING ERRCODE='22023';END IF;
 IF current_setting('transaction_isolation')<>'read committed'THEN RAISE EXCEPTION 'Riprova in una nuova transazione' USING ERRCODE='25001';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||p_company,0));
 BEGIN
  SELECT *INTO f FROM public.fatture_ricevute WHERE company_id=p_company AND id=p_fattura FOR UPDATE NOWAIT;
  IF f.company_cost_id IS NOT NULL THEN PERFORM 1 FROM public.company_costs cc WHERE cc.company_id=p_company AND cc.id=f.company_cost_id FOR UPDATE NOWAIT;END IF;
 EXCEPTION WHEN lock_not_available THEN RAISE EXCEPTION 'Fattura o costo in modifica: ricarica e riprova' USING ERRCODE='PT409';END;
 ctx:=private.fattura_conto_generale_contesto(p_company,p_fattura,true);
 SELECT *INTO c FROM public.contabilita_conti WHERE id=p_conto AND company_id=p_company AND natura='costo'AND attivo AND movimentabile FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Scegli un conto di costo attivo e movimentabile della stessa azienda' USING ERRCODE='22023';END IF;
 -- A completed identical request is safe to retry even with its former CAS value.
 IF f.conto_generale_id=p_conto THEN RETURN ctx||jsonb_build_object('stornate',0,'aggiornate',0,'invariata',true);END IF;
 IF p_version IS NULL OR (ctx->>'version') IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'La classificazione della fattura è stata modificata: ricaricala prima di salvare' USING ERRCODE='PT409';END IF;
 IF f.conto_generale_id IS DISTINCT FROM p_atteso THEN RAISE EXCEPTION 'La fattura è stata modificata: ricaricala prima di salvare il conto' USING ERRCODE='PT409';END IF;
 IF f.conto_generale_id IS NULL AND (ctx->'conto_effettivo'->>'id')::uuid=p_conto THEN RETURN ctx||jsonb_build_object('stornate',0,'aggiornate',0,'invariata',true);END IF;
 SELECT count(*)INTO n FROM public.contabilita_scritture s WHERE s.company_id=p_company AND s.origine='fattura_ricevuta'AND s.origine_id=p_fattura AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di=s.id);
 IF n>1 THEN RAISE EXCEPTION 'Più registrazioni contabili attive: verifica prima il documento' USING ERRCODE='22023';END IF;
 IF n=1 THEN
  SELECT *INTO posting FROM public.contabilita_scritture q WHERE q.company_id=p_company AND q.origine='fattura_ricevuta'AND q.origine_id=p_fattura AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di=q.id)FOR UPDATE;
  PERFORM 1 FROM public.contabilita_esercizi e WHERE e.company_id=p_company AND e.anno=posting.esercizio FOR SHARE;
  IF EXISTS(SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id=p_company AND e.anno=posting.esercizio AND(e.chiuso_il IS NOT NULL OR e.stampato_fino_al>=posting.data_registrazione))THEN RAISE EXCEPTION 'Il periodo contabile è chiuso o stampato: chiedi al responsabile contabile una rettifica' USING ERRCODE='22023';END IF;
 END IF;
 old_account:=f.conto_generale_id;old_ai:=f.categoria_ai;old_category:=ctx->>'categoria_storica';
 before_doc:=jsonb_build_object('conto_generale_id',old_account,'categoria_ai',old_ai,'categoria_costo',old_category);
 -- One explicit account selection derives the reporting label, never a second category choice.
 SELECT name INTO changed_category FROM public.cost_categories WHERE company_id=p_company AND lower(btrim(name))=lower(btrim(c.descrizione))ORDER BY name LIMIT 1;
 changed_category:=coalesce(changed_category,c.descrizione);
 IF f.company_cost_id IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.fatture_ricevute other WHERE other.company_id=p_company AND other.company_cost_id=f.company_cost_id AND other.id<>p_fattura)THEN RAISE EXCEPTION 'Il costo è condiviso con altre fatture: verifica la ripartizione prima di cambiare il conto' USING ERRCODE='22023';END IF;
  IF NOT EXISTS(SELECT 1 FROM public.company_costs cc WHERE cc.company_id=p_company AND cc.id=f.company_cost_id)THEN RAISE EXCEPTION 'Costo collegato non coerente con la fattura' USING ERRCODE='22023';END IF;
 END IF;
 UPDATE public.fatture_ricevute SET conto_generale_id=p_conto,categoria_ai=changed_category,conto_costo_origine='manuale',updated_at=clock_timestamp() WHERE company_id=p_company AND id=p_fattura;
 IF f.company_cost_id IS NOT NULL THEN
  -- Native category/amount trigger recomputes report parts from the unchanged per-line accounts.
  UPDATE public.company_costs SET category=changed_category WHERE id=f.company_cost_id AND company_id=p_company;
 END IF;
 IF n=1 THEN
  -- Durable native reversal, limited to this received posting. Other invoices/payments are never regenerated.
  PERFORM public.contabilita_inserisci_scrittura(posting.company_id,public.contabilita_data_utile(posting.company_id,posting.data_registrazione),'Storno n. '||posting.numero||'/'||posting.esercizio,'Conto generale della fattura aggiornato',posting.documento_numero,posting.documento_data,
    (SELECT jsonb_agg(jsonb_build_object('conto_id',conto_id,'dare',avere,'avere',dare,'descrizione',descrizione)ORDER BY riga)FROM public.contabilita_righe WHERE scrittura_id=posting.id),'storno',posting.id,posting.id);
  ris:=private.fattura_conto_generale_genera(p_company,posting.esercizio,p_fattura);
  IF jsonb_array_length(coalesce(ris->'errori','[]'::jsonb))>0 OR coalesce((ris->>'fatture_ricevute')::int,0)<>1 THEN RAISE EXCEPTION 'Il conto non è stato cambiato: registrazione contabile non riuscita (%)',ris->'errori' USING ERRCODE='22023';END IF;
 END IF;
 ctx:=private.fattura_conto_generale_contesto(p_company,p_fattura,false);
 after_doc:=jsonb_build_object('conto_generale_id',p_conto,'categoria_ai',changed_category,'categoria_costo',changed_category);
 PERFORM public.log_activity(p_company,'modification','invoice_cost_account_changed',auth.uid(),'fatture_ricevute',p_fattura::text,f.numero_fattura,'Conto di costo della fattura aggiornato',NULL,before_doc,after_doc,'normal',jsonb_build_object('stornate',n),'fattura_conto_generale_salva',NULL);
 RETURN ctx||jsonb_build_object('stornate',n,'aggiornate',n,'invariata',false);
END $f$;
REVOKE ALL ON FUNCTION public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)TO authenticated;


-- A minimal predicate for an already visible cost. No header or amount is returned.
CREATE OR REPLACE FUNCTION private.fattura_conto_generale_costo_protetto(p_company uuid,p_costo uuid,p_categoria text)RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''AS $f$
DECLARE c public.company_costs;technical boolean;
BEGIN
 technical:=auth.uid()IS NULL AND(coalesce(current_setting('role',true),'')='service_role'OR(coalesce(current_setting('role',true),'')='none'AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname=session_user AND(rolsuper OR rolbypassrls))));
 SELECT *INTO c FROM public.company_costs WHERE id=p_costo AND company_id=p_company;
 IF NOT FOUND OR(NOT technical AND(auth.uid()IS NULL OR private.costo_saldo_native_read(c)IS NOT TRUE))THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501';END IF;
 RETURN EXISTS(SELECT 1 FROM public.fatture_ricevute f WHERE f.company_id=p_company AND f.company_cost_id=p_costo AND f.conto_generale_id IS NOT NULL AND(p_categoria IS NULL OR f.categoria_ai IS DISTINCT FROM p_categoria));
END $f$;
REVOKE ALL ON FUNCTION private.fattura_conto_generale_costo_protetto(uuid,uuid,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.fattura_conto_generale_costo_protetto(uuid,uuid,text)TO authenticated,service_role;
CREATE OR REPLACE FUNCTION private.fattura_conto_generale_costo_guard()RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''AS $f$
DECLARE owner_oid oid;
BEGIN
 IF NEW.category IS NOT DISTINCT FROM OLD.category AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id AND NEW.id IS NOT DISTINCT FROM OLD.id THEN RETURN NEW;END IF;
 IF(NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.id IS DISTINCT FROM OLD.id)AND private.fattura_conto_generale_costo_protetto(OLD.company_id,OLD.id,NULL)THEN RAISE EXCEPTION 'Costo collegato a un conto della fattura' USING ERRCODE='42501';END IF;
 SELECT proowner INTO owner_oid FROM pg_proc WHERE oid='public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)'::regprocedure;
 IF private.fattura_conto_generale_costo_protetto(OLD.company_id,OLD.id,CASE WHEN current_user=pg_get_userbyid(owner_oid)THEN NEW.category ELSE NULL END)THEN RAISE EXCEPTION 'La categoria deriva dal conto selezionato sulla fattura' USING ERRCODE='42501';END IF;
 NEW.updated_at:=clock_timestamp();
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.fattura_conto_generale_costo_guard()FROM PUBLIC,anon,authenticated,service_role;
DO $coa_triggers$
DECLARE spec record;t record;expected smallint[];actual smallint[];
BEGIN
 FOR spec IN SELECT *FROM(VALUES
 ('public.fatture_ricevute','fattura_conto_generale_protetto','private.fattura_conto_generale_guard()',23,ARRAY['conto_generale_id','categoria_ai','conto_costo_origine','company_id','company_cost_id']),
 ('public.company_costs','zz_fattura_conto_generale_costo_protetto','private.fattura_conto_generale_costo_guard()',19,ARRAY['category','company_id','id'])
 )v(rel,name,signature,type,columns)LOOP
  SELECT array_agg(attnum ORDER BY attnum)INTO expected FROM pg_attribute WHERE attrelid=to_regclass(spec.rel)AND attname=ANY(spec.columns)AND NOT attisdropped;
  IF cardinality(expected)<>cardinality(spec.columns)THEN RAISE EXCEPTION 'EIC_COA_CONTRACT trigger columns';END IF;
  SELECT *INTO t FROM pg_trigger WHERE tgrelid=to_regclass(spec.rel)AND tgname=spec.name;
  IF FOUND THEN
   SELECT array_agg(x ORDER BY x)INTO actual FROM unnest(t.tgattr::smallint[])x;
   IF t.tgfoid<>to_regprocedure(spec.signature)OR t.tgtype<>spec.type OR t.tgenabled<>'O'OR t.tgqual IS NOT NULL OR actual IS DISTINCT FROM expected OR t.tgnargs<>0 OR t.tgconstraint<>0 THEN RAISE EXCEPTION 'EIC_COA_CONTRACT trigger %',spec.name;END IF;
  ELSE
   IF spec.type=23 THEN CREATE TRIGGER fattura_conto_generale_protetto BEFORE INSERT OR UPDATE OF conto_generale_id,categoria_ai,conto_costo_origine,company_id,company_cost_id ON public.fatture_ricevute FOR EACH ROW EXECUTE FUNCTION private.fattura_conto_generale_guard();
   ELSE CREATE TRIGGER zz_fattura_conto_generale_costo_protetto BEFORE UPDATE OF category,company_id,id ON public.company_costs FOR EACH ROW EXECUTE FUNCTION private.fattura_conto_generale_costo_guard();END IF;
  END IF;
 END LOOP;
END $coa_triggers$;
NOTIFY pgrst,'reload schema';
COMMIT;
