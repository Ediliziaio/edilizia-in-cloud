-- Rilascio autorizzato: Due funzioni nuove, nessuna tabella né dato applicativo modificato dalla DDL.
-- Reapply solo su corpo/attributi/owner/ACL esatti; override o installazione parziale rifiutati.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
DO $install_computo$
DECLARE presenti integer;verificate integer;
BEGIN
 SELECT count(*) FILTER(WHERE p.oid IS NOT NULL),count(*) FILTER(WHERE p.oid IS NOT NULL AND md5(p.prosrc)=e.hash
   AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND NOT p.prosecdef
   AND p.prorettype='jsonb'::regtype AND p.proconfig=ARRAY['search_path=""']
   AND p.provolatile=CASE WHEN e.stabile THEN 's'::"char" ELSE 'v'::"char" END
   AND (SELECT count(*) FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))))=2
   AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
    WHERE a.privilege_type<>'EXECUTE' OR a.is_grantable OR a.grantor<>p.proowner
     OR a.grantee NOT IN(p.proowner,(SELECT oid FROM pg_roles WHERE rolname='authenticated')))) INTO presenti,verificate
 FROM(VALUES ('private.computo_importazione_istantanea(uuid,uuid)','7941ec8469c9c54815799e425fd8daca',true),
  ('public.computo_importa_commessa_atomico(uuid,uuid,uuid,jsonb,jsonb,uuid,timestamptz)','21f70a63ab1bce408675bc2586db7c06',false))e(firma,hash,stabile) LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.firma);
 IF presenti=2 AND verificate=2 THEN RETURN; END IF;
 IF presenti<>0 THEN RAISE EXCEPTION 'Importazione computo: funzioni preesistenti non corrispondenti, rilascio annullato' USING ERRCODE='55000'; END IF;
 EXECUTE $ddl_computo$
CREATE OR REPLACE FUNCTION private.computo_importazione_istantanea(p_upload uuid,p_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT coalesce(jsonb_agg(jsonb_build_object('voce',to_jsonb(vd)-'id','misure',(
  SELECT coalesce(jsonb_agg(to_jsonb(md) ORDER BY md.ordine),'[]') FROM(
   SELECT m.ordine, m.descrizione, m.parti_uguali, m.lunghezza, m.larghezza, m.altezza_peso, m.quantita, m.formula, m.planimetria_id, m.planimetria_versione, m.planimetria_chiavi FROM public.computo_voci_misure m WHERE m.voce_id=vd.id AND m.company_id=p_company ORDER BY m.ordine,m.id
  )md)) ORDER BY vd.ordine,vd.id),'[]')
 FROM(SELECT v.id,v.ordine, v.numero_ordine, v.codice_voce, v.codice_tariffa, v.codice_prezzario, v.descrizione_breve, v.descrizione_estesa, v.unita_misura, v.quantita, v.prezzo_unitario_computo, v.importo_computo, v.capitolo_nome, v.super_categoria, v.categoria, v.sotto_categoria, v.is_sicurezza, v.is_detrazione, v.a_corpo, v.is_included, v.warnings, v.confidence FROM public.computo_voci_estratte v
  WHERE v.computo_upload_id=p_upload AND v.company_id=p_company ORDER BY v.ordine,v.id)vd;
$fn$;
REVOKE ALL ON FUNCTION private.computo_importazione_istantanea(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.computo_importazione_istantanea(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.computo_importa_commessa_atomico(
 p_order uuid,p_company uuid,p_request uuid,p_testata jsonb,p_righe jsonb,
 p_sostituisce uuid DEFAULT NULL,p_versione_sostituita timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE
 righe jsonb; testata_firma jsonb; file_firma jsonb; impronta_fatti text; impronta text; intento text; richiesta jsonb;
 corrente public.computo_uploads; vecchio public.computo_uploads; nuovo_id uuid; riusato boolean:=false;
 n_misure integer; salvate integer; candidati integer; totale numeric;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
  OR public.utente_sola_lettura(p_company) OR NOT coalesce(public.user_can_access_company(p_company),false)
  OR NOT coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company),false)
  OR NOT coalesce(public.puo_modificare_commessa(p_order),false)
  OR NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=p_order AND o.company_id=p_company)
 THEN RAISE EXCEPTION 'Non hai il permesso di importare il computo in questa commessa' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR jsonb_typeof(p_testata) IS DISTINCT FROM 'object'
  OR jsonb_typeof(p_righe) IS DISTINCT FROM 'array' OR jsonb_array_length(p_righe) NOT BETWEEN 1 AND 10000
  OR octet_length(p_righe::text)>16777216 OR octet_length(p_testata::text)>1048576
 THEN RAISE EXCEPTION 'Dati di importazione non validi o oltre i limiti' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_righe) r WHERE jsonb_typeof(r) IS DISTINCT FROM 'object'
  OR jsonb_typeof(r->'voce') IS DISTINCT FROM 'object' OR jsonb_typeof(r->'misure') IS DISTINCT FROM 'array')
 THEN RAISE EXCEPTION 'Ogni voce deve avere campi e righe di misura verificabili' USING ERRCODE='22023'; END IF;
 SELECT sum(jsonb_array_length(r->'misure')) INTO n_misure FROM jsonb_array_elements(p_righe)r;
 IF n_misure>50000 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_righe)r CROSS JOIN LATERAL jsonb_array_elements(r->'misure')m WHERE jsonb_typeof(m) IS DISTINCT FROM 'object')
 THEN RAISE EXCEPTION 'Righe di misura non valide o troppo numerose' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_righe)r CROSS JOIN LATERAL jsonb_array_elements(r->'misure')m
   CROSS JOIN LATERAL jsonb_each_text(m)e WHERE e.key IN('parti_uguali','lunghezza','larghezza','altezza_peso','quantita')
   AND e.value IN('NaN','Infinity','-Infinity'))
 THEN RAISE EXCEPTION 'Valore di misura non valido: serve un numero finito' USING ERRCODE='22023'; END IF;
 -- Cast al modello esistente; tenant, id, prezzi commerciali e colonne arbitrarie non vengono dal client.
 SELECT jsonb_agg(jsonb_build_object('voce',to_jsonb(v),'misure',(
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.ordine),'[]')
   FROM jsonb_to_recordset(r.val->'misure') AS m(ordine integer, descrizione text, parti_uguali numeric(16,4), lunghezza numeric(16,4), larghezza numeric(16,4), altezza_peso numeric(16,4), quantita numeric(18,4), formula text, planimetria_id uuid, planimetria_versione integer, planimetria_chiavi text[]))) ORDER BY r.pos)
 INTO righe FROM jsonb_array_elements(p_righe) WITH ORDINALITY r(val,pos)
 CROSS JOIN LATERAL jsonb_to_record(r.val->'voce') AS v(ordine integer, numero_ordine text, codice_voce text, codice_tariffa text, codice_prezzario text, descrizione_breve text, descrizione_estesa text, unita_misura text, quantita numeric(14,4), prezzo_unitario_computo numeric(12,4), importo_computo numeric(14,2), capitolo_nome text, super_categoria text, categoria text, sotto_categoria text, is_sicurezza boolean, is_detrazione boolean, a_corpo boolean, is_included boolean, warnings text[], confidence numeric(4,3));
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(righe) WITH ORDINALITY r(val,pos)
   WHERE (r.val->'voce'->>'ordine')::integer IS DISTINCT FROM r.pos-1
    OR length(btrim(coalesce(r.val->'voce'->>'descrizione_breve',''))) NOT BETWEEN 1 AND 2000
    OR coalesce(r.val->'voce'->>'quantita','0') IN('NaN','Infinity','-Infinity')
    OR coalesce(r.val->'voce'->>'prezzo_unitario_computo','0') IN('NaN','Infinity','-Infinity')
    OR coalesce(r.val->'voce'->>'importo_computo','0') IN('NaN','Infinity','-Infinity')
    OR(r.val->'voce'->>'quantita')::numeric<0
    OR(r.val->'voce'->>'confidence')::numeric NOT BETWEEN 0 AND 1
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(r.val->'misure') WITH ORDINALITY m(val,pos)
      WHERE(m.val->>'ordine')::integer IS DISTINCT FROM m.pos-1
       OR EXISTS(SELECT 1 FROM jsonb_each_text(m.val) e WHERE e.key IN('parti_uguali','lunghezza','larghezza','altezza_peso','quantita') AND e.value IN('NaN','Infinity','-Infinity'))))
 THEN RAISE EXCEPTION 'Voce, ordine o numero non valido: nessuna importazione salvata' USING ERRCODE='22023'; END IF;
 IF coalesce(p_testata->>'file_type','') NOT IN('pdf','xlsx','xls','xpwe','image')
  OR coalesce(p_testata->>'extraction_method','') NOT IN('pdf_text','pdf_vision','xlsx_parse','xpwe_parse')
  OR length(coalesce(p_testata->>'file_name','')) NOT BETWEEN 1 AND 500
  OR coalesce((p_testata->>'file_size')::bigint,-1)<0
  OR coalesce(p_testata->>'totale_dichiarato','0') IN('NaN','Infinity','-Infinity')
  OR jsonb_typeof(p_testata->'file') IS DISTINCT FROM 'array'
  OR jsonb_typeof(p_testata->'provenienze') IS DISTINCT FROM 'array'
  OR jsonb_array_length(p_testata->'provenienze')<>jsonb_array_length(righe)
 THEN RAISE EXCEPTION 'Testata o provenienza del computo non valida' USING ERRCODE='22023'; END IF;
 IF nullif(p_testata->>'storage_path','') IS NOT NULL AND(p_testata->>'storage_path' NOT LIKE p_company::text||'/%' OR p_testata->>'storage_path'~'(^|/)\.\.(/|$)')
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_testata->'file')f WHERE jsonb_typeof(f)<>'object'
   OR(nullif(f->>'percorso','') IS NOT NULL AND(f->>'percorso' NOT LIKE p_company::text||'/%' OR f->>'percorso'~'(^|/)\.\.(/|$)')))
 THEN RAISE EXCEPTION 'File non appartenente a questa azienda' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_testata->'provenienze') WITH ORDINALITY f(val,pos)
  WHERE(f.val->>'ordine')::integer IS DISTINCT FROM f.pos-1 OR jsonb_typeof(f.val)<>'object')
 THEN RAISE EXCEPTION 'Locator delle fonti non coerente con le voci' USING ERRCODE='22023'; END IF;
 -- I collegamenti dichiarati sono dati: non conferiscono accesso a planimetrie estranee.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(righe)r CROSS JOIN LATERAL jsonb_array_elements(r->'misure')m
   WHERE nullif(m->>'planimetria_id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.planimetrie p
     WHERE p.id=(m->>'planimetria_id')::uuid AND p.company_id=p_company AND p.order_id=p_order AND p.deleted_at IS NULL))
 THEN RAISE EXCEPTION 'Planimetria non appartenente a questa commessa' USING ERRCODE='42501'; END IF;
 IF p_testata->'variante' IS NOT NULL AND p_testata->'variante'<>'null'::jsonb AND NOT EXISTS(SELECT 1 FROM public.planimetrie p
    WHERE p.id=(p_testata->'variante'->>'planimetriaId')::uuid AND p.company_id=p_company AND p.order_id=p_order AND p.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'Fonte della variante non appartenente a questa commessa' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_testata->'file')f WHERE
    coalesce(f->>'sha256','')!~'^[a-f0-9]{64}$' OR coalesce((f->>'dimensione')::bigint,-1)<0 OR length(coalesce(f->>'nome','')) NOT BETWEEN 1 AND 500)
 THEN RAISE EXCEPTION 'File originale senza impronta SHA256 verificabile' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('nome',f->>'nome','dimensione',(f->>'dimensione')::bigint,'sha256',f->>'sha256') ORDER BY pos),'[]')
  INTO file_firma FROM jsonb_array_elements(p_testata->'file')WITH ORDINALITY t(f,pos);
 testata_firma:=jsonb_build_object('totale_dichiarato',(p_testata->>'totale_dichiarato')::numeric(14,2),
  'origine',coalesce(nullif(p_testata->>'origine',''),'genera-materiali'),'variante',p_testata->'variante','provenienze',p_testata->'provenienze');
 impronta_fatti:=md5(jsonb_build_object('versione',1,'righe',righe,'testata',testata_firma)::text);
 impronta:=md5(jsonb_build_object('fatti',impronta_fatti,'originali',file_firma)::text);
 intento:=md5(jsonb_build_object('impronta',impronta,'sostituisce',p_sostituisce,'versione',p_versione_sostituita)::text);
 richiesta:=jsonb_build_object('impronta',intento,'autore',auth.uid());
 -- La commessa e il perimetro di serializzazione, anche al primo invio senza testata esistente.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company::text||':'||p_order::text,2811));
 SELECT * INTO corrente FROM public.computo_uploads u WHERE u.company_id=p_company AND u.order_id=p_order
  AND(u.id=p_request OR(u.raw_extracted_json->'_importazione_commessa_v1'->'richieste') ? p_request::text)
  ORDER BY u.id LIMIT 1 FOR UPDATE;
 IF FOUND THEN
  IF corrente.raw_extracted_json->'_importazione_commessa_v1'->'richieste'->p_request::text IS DISTINCT FROM richiesta
  THEN RAISE EXCEPTION 'Richiesta gia utilizzata con dati o autore diversi' USING ERRCODE='PT409'; END IF;
  IF private.computo_importazione_istantanea(corrente.id,p_company) IS DISTINCT FROM righe
   OR corrente.extraction_status NOT IN('completed','review')
  THEN RAISE EXCEPTION 'Il computo della richiesta e cambiato o incompleto: verifica la revisione' USING ERRCODE='PT409'; END IF;
  RETURN jsonb_build_object('id',corrente.id,'riusato',true,'righe',jsonb_array_length(righe),'misure',n_misure,'impronta',impronta);
 END IF;
 IF p_sostituisce IS NOT NULL THEN
  SELECT * INTO vecchio FROM public.computo_uploads u WHERE u.id=p_sostituisce AND u.company_id=p_company AND u.order_id=p_order FOR UPDATE;
  IF NOT FOUND OR p_versione_sostituita IS NULL OR vecchio.updated_at IS DISTINCT FROM p_versione_sostituita OR vecchio.stato='archiviato'
  THEN RAISE EXCEPTION 'Il computo da sostituire e cambiato: aggiorna prima di importare' USING ERRCODE='PT409'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.computo_uploads u WHERE u.company_id=p_company AND u.order_id=p_order AND u.stato<>'archiviato'
   AND u.raw_extracted_json->'_importazione_commessa_v1'->>'impronta_fatti'=impronta_fatti
   AND u.raw_extracted_json->'_importazione_commessa_v1'->>'impronta' IS DISTINCT FROM impronta
   AND u.id IS DISTINCT FROM p_sostituisce)
 THEN RAISE EXCEPTION 'Stesse voci con un originale diverso: confronta e carica come revisione esplicita' USING ERRCODE='PT409'; END IF;
 -- FNV storico e soltanto un indice: mai riusare prima della verifica integrale dei figli e dei metadati.
 SELECT count(*) INTO candidati FROM public.computo_uploads u WHERE u.company_id=p_company AND u.order_id=p_order AND u.stato<>'archiviato'
  AND(u.raw_extracted_json->'_importazione_commessa_v1'->>'impronta'=impronta
   OR(u.id IS DISTINCT FROM p_sostituisce AND NOT(u.raw_extracted_json ? '_importazione_commessa_v1') AND nullif(p_testata->>'impronta_legacy','') IS NOT NULL
      AND u.raw_extracted_json->>'impronta'=p_testata->>'impronta_legacy'));
 IF candidati>1 THEN RAISE EXCEPTION 'Piu computi candidati alla stessa importazione: verifica i duplicati prima del riuso' USING ERRCODE='PT409'; END IF;
 SELECT * INTO corrente FROM public.computo_uploads u WHERE u.company_id=p_company AND u.order_id=p_order AND u.stato<>'archiviato'
  AND(u.raw_extracted_json->'_importazione_commessa_v1'->>'impronta'=impronta
   OR(u.id IS DISTINCT FROM p_sostituisce AND NOT(u.raw_extracted_json ? '_importazione_commessa_v1') AND nullif(p_testata->>'impronta_legacy','') IS NOT NULL
      AND u.raw_extracted_json->>'impronta'=p_testata->>'impronta_legacy'))
  LIMIT 1 FOR UPDATE;
 IF FOUND THEN
  IF private.computo_importazione_istantanea(corrente.id,p_company) IS DISTINCT FROM righe OR corrente.extraction_status NOT IN('completed','review')
  THEN RAISE EXCEPTION 'Computo gia presente ma modificato o incompleto: verifica prima del riuso' USING ERRCODE='PT409'; END IF;
  IF NOT(corrente.raw_extracted_json ? '_importazione_commessa_v1') AND EXISTS(
    SELECT 1 FROM jsonb_array_elements(corrente.raw_extracted_json->'file')f WHERE coalesce(f->>'sha256','')!~'^[a-f0-9]{64}$')
  THEN RAISE EXCEPTION 'Documento preesistente senza impronta dell originale: confronta e carica come revisione' USING ERRCODE='PT409'; END IF;
  IF NOT(corrente.raw_extracted_json ? '_importazione_commessa_v1') AND(
    corrente.totale_dichiarato IS DISTINCT FROM(p_testata->>'totale_dichiarato')::numeric(14,2)
    OR corrente.raw_extracted_json->>'origine' IS DISTINCT FROM testata_firma->>'origine'
    OR coalesce(corrente.raw_extracted_json->'variante','null') IS DISTINCT FROM coalesce(p_testata->'variante','null')
    OR(SELECT coalesce(jsonb_agg(f-'percorso' ORDER BY pos),'[]') FROM jsonb_array_elements(corrente.raw_extracted_json->'file')WITH ORDINALITY t(f,pos))
      IS DISTINCT FROM(SELECT coalesce(jsonb_agg(f-'percorso' ORDER BY pos),'[]') FROM jsonb_array_elements(p_testata->'file')WITH ORDINALITY t(f,pos)))
  THEN RAISE EXCEPTION 'Candidato storico con metadati diversi: verifica prima del riuso' USING ERRCODE='PT409'; END IF;
  nuovo_id:=corrente.id;riusato:=true;
  UPDATE public.computo_uploads SET raw_extracted_json=raw_extracted_json||jsonb_build_object('_importazione_commessa_v1',
   coalesce(raw_extracted_json->'_importazione_commessa_v1',jsonb_build_object('versione',1,'impronta',impronta,'impronta_fatti',impronta_fatti,'originali',file_firma,'provenienze',p_testata->'provenienze',
    'revisione_di',p_sostituisce,'versione_precedente',p_versione_sostituita,
    'righe',jsonb_array_length(righe),'misure',n_misure))||jsonb_build_object('richieste',
     coalesce(raw_extracted_json->'_importazione_commessa_v1'->'richieste','{}')||jsonb_build_object(p_request::text,richiesta))),updated_at=clock_timestamp()
   WHERE id=nuovo_id AND company_id=p_company;
  GET DIAGNOSTICS salvate=ROW_COUNT;
  IF salvate<>1 THEN RAISE EXCEPTION 'Non puoi registrare il riuso del computo' USING ERRCODE='42501'; END IF;
 ELSE
  nuovo_id:=p_request;
  SELECT round(coalesce(sum((r->'voce'->>'importo_computo')::numeric * CASE WHEN(r->'voce'->>'is_detrazione')::boolean THEN -1 ELSE 1 END),0),2)
   INTO totale FROM jsonb_array_elements(righe)r;
  INSERT INTO public.computo_uploads(id,company_id,order_id,uploaded_by,titolo,file_name,file_type,file_size,storage_path,
   extraction_status,extraction_method,stato,totale_dichiarato,totale_calcolato,raw_extracted_json)
  VALUES(nuovo_id,p_company,p_order,auth.uid(),p_testata->>'titolo',p_testata->>'file_name',p_testata->>'file_type',
   (p_testata->>'file_size')::bigint,coalesce(p_testata->>'storage_path',''),'validating',p_testata->>'extraction_method','bozza',
   (p_testata->>'totale_dichiarato')::numeric(14,2),totale,
   jsonb_build_object('impronta',p_testata->>'impronta_client','origine',testata_firma->>'origine','file',p_testata->'file','variante',p_testata->'variante',
    '_importazione_commessa_v1',jsonb_build_object('versione',1,'impronta',impronta,'impronta_fatti',impronta_fatti,'originali',file_firma,'provenienze',p_testata->'provenienze',
    'revisione_di',p_sostituisce,'versione_precedente',p_versione_sostituita,
     'righe',jsonb_array_length(righe),'misure',n_misure,'richieste',jsonb_build_object(p_request::text,richiesta))));
  INSERT INTO public.computo_voci_estratte(computo_upload_id,company_id,ordine, numero_ordine, codice_voce, codice_tariffa, codice_prezzario, descrizione_breve, descrizione_estesa, unita_misura, quantita, prezzo_unitario_computo, importo_computo, capitolo_nome, super_categoria, categoria, sotto_categoria, is_sicurezza, is_detrazione, a_corpo, is_included, warnings, confidence)
   SELECT nuovo_id,p_company,v.ordine, v.numero_ordine, v.codice_voce, v.codice_tariffa, v.codice_prezzario, v.descrizione_breve, v.descrizione_estesa, v.unita_misura, v.quantita, v.prezzo_unitario_computo, v.importo_computo, v.capitolo_nome, v.super_categoria, v.categoria, v.sotto_categoria, v.is_sicurezza, v.is_detrazione, v.a_corpo, v.is_included, v.warnings, v.confidence FROM jsonb_array_elements(righe)r
   CROSS JOIN LATERAL jsonb_to_record(r->'voce')AS v(ordine integer, numero_ordine text, codice_voce text, codice_tariffa text, codice_prezzario text, descrizione_breve text, descrizione_estesa text, unita_misura text, quantita numeric(14,4), prezzo_unitario_computo numeric(12,4), importo_computo numeric(14,2), capitolo_nome text, super_categoria text, categoria text, sotto_categoria text, is_sicurezza boolean, is_detrazione boolean, a_corpo boolean, is_included boolean, warnings text[], confidence numeric(4,3));
  GET DIAGNOSTICS salvate=ROW_COUNT;
  IF salvate<>jsonb_array_length(righe) THEN RAISE EXCEPTION 'Numero voci incompleto' USING ERRCODE='55000'; END IF;
  INSERT INTO public.computo_voci_misure(company_id,voce_id,ordine, descrizione, parti_uguali, lunghezza, larghezza, altezza_peso, quantita, formula, planimetria_id, planimetria_versione, planimetria_chiavi)
   SELECT p_company,v.id,m.ordine, m.descrizione, m.parti_uguali, m.lunghezza, m.larghezza, m.altezza_peso, m.quantita, m.formula, m.planimetria_id, m.planimetria_versione, m.planimetria_chiavi FROM jsonb_array_elements(righe)r
   JOIN public.computo_voci_estratte v ON v.computo_upload_id=nuovo_id AND v.company_id=p_company AND v.ordine=(r->'voce'->>'ordine')::integer
   CROSS JOIN LATERAL jsonb_to_recordset(r->'misure')AS m(ordine integer, descrizione text, parti_uguali numeric(16,4), lunghezza numeric(16,4), larghezza numeric(16,4), altezza_peso numeric(16,4), quantita numeric(18,4), formula text, planimetria_id uuid, planimetria_versione integer, planimetria_chiavi text[]);
  GET DIAGNOSTICS salvate=ROW_COUNT;
  IF salvate<>n_misure THEN RAISE EXCEPTION 'Numero misure incompleto' USING ERRCODE='55000'; END IF;
  IF private.computo_importazione_istantanea(nuovo_id,p_company) IS DISTINCT FROM righe
  THEN RAISE EXCEPTION 'Verifica finale righe o misure fallita' USING ERRCODE='55000'; END IF;
  UPDATE public.computo_uploads SET extraction_status='completed',extraction_completed_at=clock_timestamp(),updated_at=clock_timestamp()
   WHERE id=nuovo_id AND company_id=p_company;
  GET DIAGNOSTICS salvate=ROW_COUNT;
  IF salvate<>1 THEN RAISE EXCEPTION 'Impossibile completare il computo' USING ERRCODE='42501'; END IF;
 END IF;
 IF vecchio.id IS NOT NULL AND vecchio.id<>nuovo_id AND vecchio.stato<>'bozza' THEN
  -- I trigger contrattuali nativi restano attivi: mai GUC di sblocco o cancellazione di documenti.
  UPDATE public.computo_uploads SET stato='archiviato',updated_at=clock_timestamp()
   WHERE id=vecchio.id AND company_id=p_company AND updated_at=p_versione_sostituita;
  GET DIAGNOSTICS salvate=ROW_COUNT;
  IF salvate<>1 THEN RAISE EXCEPTION 'Archiviazione non autorizzata o concorrente: importazione annullata' USING ERRCODE='PT409'; END IF;
 END IF;
 RETURN jsonb_build_object('id',nuovo_id,'riusato',riusato,'righe',jsonb_array_length(righe),'misure',n_misure,'impronta',impronta);
END $fn$;
REVOKE ALL ON FUNCTION public.computo_importa_commessa_atomico(uuid,uuid,uuid,jsonb,jsonb,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.computo_importa_commessa_atomico(uuid,uuid,uuid,jsonb,jsonb,uuid,timestamptz) TO authenticated;
DO $acl_install$ BEGIN
 IF current_user<>'postgres' AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres') THEN
  REVOKE ALL ON FUNCTION private.computo_importazione_istantanea(uuid,uuid) FROM postgres;
  REVOKE ALL ON FUNCTION public.computo_importa_commessa_atomico(uuid,uuid,uuid,jsonb,jsonb,uuid,timestamptz) FROM postgres;
 END IF;
END $acl_install$;
$ddl_computo$;
END $install_computo$;
COMMIT;
