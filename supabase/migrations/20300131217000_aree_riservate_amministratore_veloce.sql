-- Letture veloci per gli amministratori delle aziende con aree riservate o calendario di prenotazione (29/12/2026).
--
-- Basta un calendario di prenotazione perché ogni riga letta passi dal controllo completo: per ognuna si
-- ricostruisce tutta la catena commessa → preventivo → opportunità. Le scadenze impiegavano 3-4 secondi e a volte
-- superavano gli 8 (errore). Ma a un amministratore quel controllo non nasconde nessuna area riservata.
--
-- Ora per lui si guarda solo che i documenti collegati alla riga esistano e siano della stessa azienda. Se
-- qualcosa non torna, o la riga ha riferimenti particolari, decide il controllo completo, come prima. Chi non è
-- amministratore non cambia.
-- Unica differenza: un difetto più in alto nella catena (la commessa è a posto, ma il suo preventivo è stato
-- eliminato) non nasconde più la riga all'amministratore, come già succede in tutte le aziende senza aree riservate.
-- Non tocca regole né tabelle: solo funzioni. Idempotente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- La stessa risposta per ogni riga: si calcola una volta per richiesta, come commercial_member.
CREATE OR REPLACE FUNCTION private.commercial_admin_nota(p_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE k text; v text; ok boolean;
BEGIN
 IF auth.uid() IS NULL OR p_company IS NULL THEN RETURN false; END IF;
 k:='commercial.a'||replace(auth.uid()::text,'-','')||replace(p_company::text,'-','');
 v:=current_setting(k,true);
 IF v='t' THEN RETURN true; ELSIF v='f' THEN RETURN false; END IF;
 ok:=coalesce(private.commercial_admin(auth.uid(),p_company),false);
 PERFORM set_config(k,CASE WHEN ok THEN 't' ELSE 'f' END,true);
 RETURN ok;
END $f$;
REVOKE ALL ON FUNCTION private.commercial_admin_nota(uuid) FROM PUBLIC, anon, authenticated;

-- Vero solo se è tutto semplice e in ordine. Falso non vuol dire «vietata»: vuol dire «decida il controllo completo».
CREATE OR REPLACE FUNCTION private.commercial_riga_semplice_in_ordine(p_company uuid, p_row jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE campo text; v text; rid uuid; trovata boolean;
BEGIN
 IF p_row->>'company_id' IS DISTINCT FROM p_company::text
  OR p_row->>'commercial_unresolved'='true' OR p_row?'pipeline_id'
  OR p_row->>'entity_type' IN ('opportunity','marketing_opportunity','appointment')
  OR p_row->'metadata'->>'appointment_id' IS NOT NULL
  OR p_row->'metadata'->'_commercial_scope' IS NOT NULL OR p_row->'payload'->'_commercial_scope' IS NOT NULL
  OR p_row->'context_json'->'_commercial_scope' IS NOT NULL THEN RETURN false; END IF;
 FOREACH campo IN ARRAY ARRAY['document_id','section_id','quote_section_id','survey_section_id','commercial_pipeline_id'] LOOP
  IF nullif(p_row->>campo,'') IS NOT NULL THEN RETURN false; END IF;
 END LOOP;
 FOREACH campo IN ARRAY ARRAY['order_id','invoice_id','quote_id','opportunity_id','commercial_opportunity_id','appointment_id',
   'task_id','survey_id','contact_id','matched_contact_id','calendar_id','commercial_calendar_id'] LOOP
  v:=nullif(p_row->>campo,'');
  CONTINUE WHEN v IS NULL;
  IF v !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN false; END IF;
  rid:=v::uuid;
  CASE campo
   WHEN 'order_id' THEN trovata:=EXISTS(SELECT 1 FROM public.orders x WHERE x.id=rid AND x.company_id=p_company);
   WHEN 'invoice_id' THEN trovata:=EXISTS(SELECT 1 FROM public.invoices x WHERE x.id=rid AND x.company_id=p_company);
   WHEN 'quote_id' THEN trovata:=EXISTS(SELECT 1 FROM public.quotes x WHERE x.id=rid AND x.company_id=p_company);
   WHEN 'opportunity_id','commercial_opportunity_id' THEN
    trovata:=EXISTS(SELECT 1 FROM public.marketing_opportunities x WHERE x.id=rid AND x.company_id=p_company AND x.deleted_at IS NULL);
   WHEN 'appointment_id' THEN trovata:=EXISTS(SELECT 1 FROM public.appointments x WHERE x.id=rid AND x.company_id=p_company);
   WHEN 'task_id' THEN trovata:=EXISTS(SELECT 1 FROM public.tasks x WHERE x.id=rid AND x.company_id=p_company);
   WHEN 'survey_id' THEN trovata:=EXISTS(SELECT 1 FROM public.surveys x WHERE x.id=rid AND x.company_id=p_company);
   WHEN 'contact_id','matched_contact_id' THEN
    trovata:=EXISTS(SELECT 1 FROM public.marketing_contacts x WHERE x.id=rid AND x.company_id=p_company AND x.deleted_at IS NULL);
   ELSE trovata:=EXISTS(SELECT 1 FROM public.marketing_calendars x WHERE x.id=rid AND x.company_id=p_company);
  END CASE;
  IF NOT trovata THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $f$;
REVOKE ALL ON FUNCTION private.commercial_riga_semplice_in_ordine(uuid,jsonb) FROM PUBLIC, anon, authenticated;

-- La strada breve si innesta nel testo attuale della funzione, subito prima del controllo completo.
DO $m$
DECLARE def text; nuova text;
 punto constant text:=E'\n RETURN private.commercial_ancestor_allowed(auth.uid(),p_company_id,p_row,p_action)';
BEGIN
 def:=pg_get_functiondef('public.commercial_ancestor_access(uuid,jsonb,text)'::regprocedure);
 IF position('private.commercial_riga_semplice_in_ordine(' IN def)>0 THEN RETURN; END IF;
 IF (length(def)-length(replace(def,punto,'')))<>length(punto) THEN
  RAISE EXCEPTION 'commercial_ancestor_access: punto da correggere non trovato una volta sola' USING errcode='55000'; END IF;
 nuova:=replace(def,punto,E'\n IF p_company_id IS NOT NULL AND p_action IN (''view'',''view_opportunities'',''create'',''edit'',''delete'',''assign'',''move'',''export'',''view_values'',''view_stats'',''manage_automations'',''configure'')\n  AND private.commercial_admin_nota(p_company_id) AND private.commercial_riga_semplice_in_ordine(p_company_id,p_row) THEN RETURN true; END IF;'||punto);
 EXECUTE nuova;
END $m$;
