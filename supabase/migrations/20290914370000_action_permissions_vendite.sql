-- Vendite: clienti (.1-.4), preventivi (.1-.9), opportunità (.1-.8), attività commerciali
-- (.1-.5): 26 azioni.
--
-- Come 20290914350000 e 20290914360000: conferibili (ambito azienda, non delegabili) e il
-- «nega» applicato con trigger BEFORE zz_authorization_vendite separati, che guardano CHI
-- AGISCE (authorization_request_actor): anche dentro le RPC definer; servizi, cron e
-- automazioni senza utente passano, l'amministratore pure. Regole di riga, recinto
-- commerciale, permessi nativi e ACL restano come sono. Le .1 (consultazioni) e le azioni di
-- sola lettura (preventivi.9, opportunità.8) le applica l'interfaccia. La .1 negata nega
-- tutto il dominio.
--
-- Clienti (profiles con il solo ruolo customer; il proprio profilo no):
--   .3 anagrafica, contatti, cantiere, venditore, portale; .4 archiviare (deleted_at) e
--   cancellare. .2 «Creare» non passa di qui: i clienti li crea la edge create-customer
--   con il service role, che chiede authorization_vendite_negata.
-- Preventivi (quotes, quote_items):
--   nuovo → .2 (.7 se è la revisione di un altro); inviato → .4; firma richiesta (token,
--   modo, firma digitale) → .5; accettato o firmato → .6; convertito → .8; ogni altra
--   modifica, cestino e cancellazione → .3. Le righe di un preventivo creato da chi scrive
--   negli ultimi 10 minuti sono la sua creazione (.2), le altre .3. Restano libere le colonne
--   che scrivono il sistema e la pagina pubblica (visto, scaduto, rifiutato dal cliente, AI,
--   PDF).
-- Opportunità (marketing_opportunities, note e campi):
--   nuova → .2; fase, pipeline, vinta/persa → .4; assegnatario, seguace, call center → .5;
--   abbandonata → .6; cestino e cancellazione → .7; ogni altra modifica dei dati → .3.
--   Le colonne di sistema (attività, tracciamento ads, notifiche) restano libere.
-- Attività commerciali (tasks legati a un contatto o a un'opportunità, senza commessa):
--   nuova → .2; assegnatario → .4; completata o riaperta → .5; altro e cancellazione → .3.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_vendite_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_vendite_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_vendite_eligible(uuid,uuid,text)'::regprocedure
 WHERE split_part(action_id,'.',1) IN('can_view_customers','can_view_preventivi','can_view_marketing_opportunities','can_view_marketing_activities');
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions
  WHERE grant_check='private.authorization_vendite_eligible(uuid,uuid,text)'::regprocedure)<>26 THEN
  RAISE EXCEPTION 'Vendite: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

CREATE OR REPLACE FUNCTION private.authorization_vendite_assert(_company uuid,_domain text,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_azione_assert(_company,_domain,_action,true,
  'Questa operazione '||CASE _domain WHEN 'can_view_customers' THEN 'sui clienti'
   WHEN 'can_view_preventivi' THEN 'sui preventivi' WHEN 'can_view_marketing_opportunities' THEN 'sulle opportunità'
   ELSE 'sulle attività commerciali' END||' non ti è consentita.');
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_vendite_assert(uuid,text,int) FROM PUBLIC,anon,authenticated,service_role;

-- Per le edge function col service role (create-customer): utente e azienda li ha già
-- verificati la funzione. Solo i quattro domini delle vendite.
CREATE OR REPLACE FUNCTION public.authorization_vendite_negata(_user uuid,_company uuid,_domain text,_action int)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _domain IN('can_view_customers','can_view_preventivi','can_view_marketing_opportunities','can_view_marketing_activities')
 AND private.authorization_azione_negata(_user,_company,_domain,_action,true); $fn$;
REVOKE ALL ON FUNCTION public.authorization_vendite_negata(uuid,uuid,text,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_vendite_negata(uuid,uuid,text,int) TO service_role;

-- Un profilo è un cliente se ha il solo ruolo customer (come public.profilo_solo_cliente).
CREATE OR REPLACE FUNCTION private.authorization_profilo_cliente(_profilo uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=_profilo AND r.role::text='customer')
 AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=_profilo AND r.role::text<>'customer'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_profilo_cliente(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Preventivo creato da chi scrive negli ultimi 10 minuti (le sue righe sono la creazione).
CREATE OR REPLACE FUNCTION private.authorization_preventivo_appena_creato(_quote uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT EXISTS(SELECT 1 FROM public.quotes q WHERE q.id=_quote AND q.created_by=_actor
 AND q.created_at>now()-interval '10 minutes'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_preventivo_appena_creato(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.authorization_vendite_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 riga jsonb:=to_jsonb(coalesce(NEW,OLD));
 prima jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END;
 io uuid;cambiate text[]:='{}';dominio text;azioni int[]:='{}';a int;azienda uuid;
 stato_nuovo text;stato_vecchio text;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 io:=private.authorization_request_actor();
 IF io IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='UPDATE' THEN cambiate:=private.authorization_colonne_cambiate(riga,prima);END IF;
 stato_nuovo:=riga->>'status';stato_vecchio:=prima->>'status';
 CASE TG_TABLE_NAME
  WHEN 'profiles' THEN
   dominio:='can_view_customers';
   IF (riga->>'id')::uuid=io OR NOT private.authorization_profilo_cliente((riga->>'id')::uuid) THEN RETURN coalesce(NEW,OLD);END IF;
   IF TG_OP='INSERT' THEN azioni:=ARRAY[2];
   ELSIF TG_OP='DELETE' OR 'deleted_at'=ANY(cambiate) THEN azioni:=ARRAY[4];
   ELSIF cambiate && ARRAY['company_id','first_name','last_name','email','phone','address','fiscal_code','site_address','notes',
     'salesperson_id','area','portal_disabled','is_business','business_name','city','postal_code','province','country',
     'site_city','site_postal_code','site_province','customer_type','vat_number','address_lat','address_lng','site_lat','site_lng',
     'marketing_contact_id','preferred_briefing_channel','winback_opt_out'] THEN azioni:=ARRAY[3];
   END IF;
  WHEN 'quotes' THEN
   dominio:='can_view_preventivi';
   IF TG_OP='INSERT' THEN azioni:=ARRAY[CASE WHEN riga->>'parent_quote_id' IS NOT NULL THEN 7 ELSE 2 END];
   ELSIF TG_OP='DELETE' THEN azioni:=ARRAY[3];
   ELSE
    IF 'status'=ANY(cambiate) THEN
     IF stato_nuovo IN('inviata','inviato') AND coalesce(stato_vecchio,'') NOT IN('visto') THEN azioni:=azioni||4;
     ELSIF stato_nuovo IN('accettata','accettato') THEN azioni:=azioni||6;
     ELSIF stato_nuovo IN('convertita','convertito') THEN azioni:=azioni||8;
     ELSIF stato_nuovo='bozza' THEN azioni:=azioni||3;
     END IF;
    END IF;
    IF 'sent_at'=ANY(cambiate) AND riga->>'sent_at' IS NOT NULL THEN azioni:=azioni||4;END IF;
    IF cambiate && ARRAY['signature_token','firma_modo','firma_digitale_abilitata'] THEN azioni:=azioni||5;END IF;
    IF cambiate && ARRAY['contratto_firmato'] OR ('signed_at'=ANY(cambiate) AND riga->>'signed_at' IS NOT NULL) THEN azioni:=azioni||6;END IF;
    IF cambiate && ARRAY['company_id','contact_id','customer_id','client_name','client_email','client_phone','client_company','client_address',
      'client_fiscal_code','client_vat_number','client_tipo','client_codice_univoco','title','description','notes','internal_notes',
      'terms_and_conditions','validity_days','subtotal','vat_amount','total','discount_percent','discount_amount','opportunity_id',
      'assigned_to','template_id','tipo_lavoro','indirizzo_lavori','piano_installazione','km_cantiere','custom_field_values',
      'sede_id','salesperson_id','sconto_richiesto_pct','payment_method','payment_phases','bonus_lines','prezzo_manuale',
      'prezzo_manuale_iva_pct','prezzo_manuale_iva_mista','condizioni_testo','cronoprogramma','ritenuta_garanzia','variante_id',
      'financing_table_id','financing_amount','financing_num_installments','deleted_at','render_url','render_session_id',
      'pdf_mostra_prezzi_per_riga','pdf_mostra_solo_totale','pdf_mostra_sconti','pdf_mostra_immagini','pdf_includi_schede_tecniche',
      'pdf_mostra_misure','pdf_mostra_attributi','pdf_mostra_note_cliente','pdf_mostra_condizioni','pdf_watermark_text',
      'commercial_pipeline_id','commercial_calendar_id','commercial_opportunity_id'] THEN azioni:=azioni||3;END IF;
   END IF;
  WHEN 'quote_items' THEN
   dominio:='can_view_preventivi';
   azioni:=ARRAY[CASE WHEN private.authorization_preventivo_appena_creato((riga->>'quote_id')::uuid,io) THEN 2 ELSE 3 END];
   SELECT q.company_id INTO azienda FROM public.quotes q WHERE q.id=(riga->>'quote_id')::uuid;
  WHEN 'marketing_opportunities' THEN
   dominio:='can_view_marketing_opportunities';
   IF TG_OP='INSERT' THEN azioni:=ARRAY[2];
   ELSIF TG_OP='DELETE' OR 'deleted_at'=ANY(cambiate) THEN azioni:=ARRAY[7];
   ELSE
    IF cambiate && ARRAY['stage_id','pipeline_id'] OR ('status'=ANY(cambiate) AND coalesce(stato_nuovo,'')<>'abandoned') THEN azioni:=azioni||4;END IF;
    IF 'status'=ANY(cambiate) AND stato_nuovo='abandoned' THEN azioni:=azioni||6;END IF;
    IF cambiate && ARRAY['assigned_to','follower_id','call_center_id'] THEN azioni:=azioni||5;END IF;
    IF cambiate && ARRAY['company_id','contact_id','name','value','source','company_name','notes','tags','probability','expected_close_date',
      'loss_reason','loss_notes','next_action','next_action_date','lost_reason_category','competitor_won','lost_reason',
      'fv_progetto_id','tipo_opportunita','product_line_id','package_id'] THEN azioni:=azioni||3;END IF;
   END IF;
  WHEN 'marketing_opportunity_notes','marketing_opportunity_field_values' THEN
   dominio:='can_view_marketing_opportunities';azioni:=ARRAY[3];
   IF NOT riga ? 'company_id' THEN
    SELECT o.company_id INTO azienda FROM public.marketing_opportunities o WHERE o.id=(riga->>'opportunity_id')::uuid;END IF;
  WHEN 'tasks' THEN
   dominio:='can_view_marketing_activities';
   -- Commerciale: legata a un contatto o a un'opportunità, senza commessa (com'è o com'era).
   IF NOT ((riga->>'order_id' IS NULL AND (riga->>'contact_id' IS NOT NULL OR riga->>'opportunity_id' IS NOT NULL
      OR riga->>'commercial_opportunity_id' IS NOT NULL))
    OR (prima IS NOT NULL AND prima->>'order_id' IS NULL AND (prima->>'contact_id' IS NOT NULL OR prima->>'opportunity_id' IS NOT NULL
      OR prima->>'commercial_opportunity_id' IS NOT NULL))) THEN RETURN coalesce(NEW,OLD);END IF;
   IF TG_OP='INSERT' THEN azioni:=ARRAY[2];
   ELSIF TG_OP='DELETE' THEN azioni:=ARRAY[3];
   ELSE
    IF 'assigned_to'=ANY(cambiate) THEN azioni:=azioni||4;END IF;
    IF 'status'=ANY(cambiate) AND (stato_nuovo IN('completed','done','completata') OR stato_vecchio IN('completed','done','completata'))
     OR 'completed_at'=ANY(cambiate) THEN azioni:=azioni||5;END IF;
    IF cambiate && ARRAY['company_id','title','notes','priority','due_date','category','contact_id','opportunity_id','order_id',
      'is_recurring','recurrence_rule','recurrence_end_date','estimated_hours','commercial_opportunity_id'] THEN azioni:=azioni||3;END IF;
   END IF;
 END CASE;
 azienda:=coalesce(azienda,(riga->>'company_id')::uuid);
 FOREACH a IN ARRAY azioni LOOP
  PERFORM private.authorization_vendite_assert(azienda,dominio,a);
  IF prima IS NOT NULL AND prima ? 'company_id' AND (prima->>'company_id')::uuid IS DISTINCT FROM azienda THEN
   PERFORM private.authorization_vendite_assert((prima->>'company_id')::uuid,dominio,a);END IF;
 END LOOP;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_vendite_guard() FROM PUBLIC,anon,authenticated,service_role;

DO $trg$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['profiles','quotes','quote_items','marketing_opportunities','marketing_opportunity_notes',
  'marketing_opportunity_field_values','tasks'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN RAISE EXCEPTION 'Tabella delle vendite assente: %',t;END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_vendite ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_authorization_vendite BEFORE INSERT OR UPDATE OR DELETE ON public.%I
   FOR EACH ROW EXECUTE FUNCTION private.authorization_vendite_guard()',t);
 END LOOP;
END $trg$;
COMMIT;
