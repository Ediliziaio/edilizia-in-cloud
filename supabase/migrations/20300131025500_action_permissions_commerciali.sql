-- Sei domini nel perimetro commerciale: Sopralluoghi (6), Calendario lavori (5),
-- Appuntamenti marketing (5), Automazioni (6), Agente AI marketing (4), Attività
-- della squadra (2, sola lettura).
--
-- Il recinto commerciale (commercial_* e a_commercial_scope_guard) NON si tocca:
-- qui si aggiungono soltanto trigger zz_ propri, sulle scritture del browser
-- (current_user='authenticated'), che applicano il «nega» dopo i controlli nativi.
-- Le funzioni del database (SECURITY DEFINER) e le edge function (service role)
-- non passano di qui: lavorano per chi ha già superato i loro controlli.
-- La .1 «Consultare» negata ferma tutte le scritture del dominio; le letture le
-- spegne l'interfaccia (usePermissions), come per i cruscotti.
--
-- Sopralluoghi (surveys e figlie):
--   nuovo → .2; tecnico, data, appuntamento collegato, assegnatari → .4;
--   contenuto del rilievo (aree, elementi, foto, intestazione, note, firma) → .5;
--   esito (completato, rivisto, firmato, convertito, annullato, archiviato) → .6;
--   ogni altra modifica e la cancellazione → .3. Il registro attività è libero.
-- Appuntamenti (una tabella, tre domini secondo il tipo):
--   sopralluogo, sopralluogo_preventivo, rilievo_tecnico, misura → Sopralluoghi
--     (nuovo o spostato .4, annullato .3);
--   inizio_lavori, fine_lavori → Calendario lavori (.2 nuovo, .3 sposta, .4
--     assegna, .5 annulla);
--   ogni altro tipo → Appuntamenti marketing (.2 nuovo, .3 modifica, .4 assegna a
--     un altro, .5 annulla o cancella).
-- Calendario lavori sulle commesse: date di lavoro e consegna (orders.work_*,
--   expected_date). Prima volta → .2, spostate → .3, tolte → .5. «Assegnare
--   persone» (.4) si fa nella Programmazione delle commesse, con funzioni definer:
--   qui vale solo sugli appuntamenti di inizio e fine lavori.
-- Automazioni: flusso nuovo (o pubblicato da subito) → .2 (+.4); attivare,
--   sospendere, archiviare, fermare un iscritto → .4; ogni altra modifica, nodi,
--   collegamenti, versioni, cartelle, cestino → .3. Nodi e collegamenti di un
--   flusso creato da chi scrive negli ultimi 10 minuti sono la sua creazione (.2).
--   .5 «Consultare esecuzioni» la toglie l'interfaccia; .6 «Ritentare» non ha
--   oggi alcuna scrittura dal browser.
-- Agente AI marketing: agente nuovo, configurazione, cancellazione, base di
--   conoscenza, numero collegato → .2; cambio di stato (attivo, pausa) → .3.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_commerciali_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_commerciali_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_commerciali_eligible(uuid,uuid,text)'::regprocedure
 WHERE split_part(action_id,'.',1) IN('can_view_sopralluoghi','can_view_calendar','can_view_marketing_appointments',
  'can_view_automazioni','can_view_marketing_ai_agent','can_view_team_tasks');
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE split_part(action_id,'.',1) IN('can_view_sopralluoghi',
  'can_view_calendar','can_view_marketing_appointments','can_view_automazioni','can_view_marketing_ai_agent',
  'can_view_team_tasks') AND grant_check IS NOT NULL)<>28 THEN
  RAISE EXCEPTION 'Domini commerciali: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Il nome del dominio nel messaggio: chi lo legge deve capire cosa gli manca.
CREATE FUNCTION private.authorization_commerciali_assert(_company uuid,_domain text,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_azione_assert(_company,_domain,_action,true,
  'Questa operazione '||CASE _domain WHEN 'can_view_sopralluoghi' THEN 'sui sopralluoghi'
   WHEN 'can_view_calendar' THEN 'sul calendario lavori' WHEN 'can_view_marketing_appointments' THEN 'sugli appuntamenti'
   WHEN 'can_view_automazioni' THEN 'sulle automazioni' ELSE 'sugli agenti AI' END||' non ti è consentita.');
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_commerciali_assert(uuid,text,int) FROM PUBLIC,anon,authenticated,service_role;

-- Le colonne cambiate da un UPDATE, tranne quelle che si aggiornano da sole.
CREATE FUNCTION private.authorization_colonne_cambiate(_new jsonb,_old jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$ SELECT coalesce(array_agg(k),'{}') FROM jsonb_object_keys(_new)k
 WHERE _new->k IS DISTINCT FROM _old->k AND k NOT IN('updated_at','updated_by'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_colonne_cambiate(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- ── Sopralluoghi ────────────────────────────────────────────────────────────
CREATE FUNCTION private.authorization_sopralluoghi_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 D constant text:='can_view_sopralluoghi';
 azienda uuid;
 cambiate text[];
 resto text[];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='surveys' THEN
  azienda:=coalesce(NEW.company_id,OLD.company_id);
  IF TG_OP='INSERT' THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,2);
   IF NEW.technician_id IS NOT NULL THEN PERFORM private.authorization_commerciali_assert(azienda,D,4);END IF;
   RETURN NEW;END IF;
  IF TG_OP='DELETE' THEN PERFORM private.authorization_commerciali_assert(azienda,D,3);RETURN OLD;END IF;
  cambiate:=private.authorization_colonne_cambiate(to_jsonb(NEW),to_jsonb(OLD));
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN PERFORM private.authorization_commerciali_assert(OLD.company_id,D,3);END IF;
  IF cambiate && ARRAY['technician_id','scheduled_at','appointment_id'] THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,4);END IF;
  IF 'status'=ANY(cambiate) THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,
    CASE WHEN NEW.status IN('completed','reviewed','signed','converted','cancelled','archived') THEN 6 ELSE 3 END);END IF;
  resto:=ARRAY(SELECT k FROM unnest(cambiate)k WHERE k NOT IN('technician_id','scheduled_at','appointment_id','status',
   'started_at','completed_at','reviewed_at','field_review_note','signed_at'));
  IF EXISTS(SELECT 1 FROM unnest(resto)k WHERE k IN('header_data','notes') OR k LIKE 'client_signature%') THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,5);END IF;
  IF EXISTS(SELECT 1 FROM unnest(resto)k WHERE NOT(k IN('header_data','notes') OR k LIKE 'client_signature%')) THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,3);END IF;
  RETURN NEW;
 END IF;
 SELECT s.company_id INTO azienda FROM public.surveys s WHERE s.id=coalesce(NEW.survey_id,OLD.survey_id);
 IF azienda IS NULL THEN RETURN coalesce(NEW,OLD);END IF;  -- niente sopralluogo visibile: decidono le regole di riga
 PERFORM private.authorization_commerciali_assert(azienda,D,CASE WHEN TG_TABLE_NAME='survey_assignees' THEN 4 ELSE 5 END);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sopralluoghi_guard() FROM PUBLIC,anon,authenticated,service_role;

DO $trg$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['surveys','survey_areas','survey_elements','survey_media','survey_assignees'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_sopralluoghi ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_authorization_sopralluoghi BEFORE INSERT OR UPDATE OR DELETE ON public.%I
   FOR EACH ROW WHEN (current_user=''authenticated'') EXECUTE FUNCTION private.authorization_sopralluoghi_guard()',t);
 END LOOP;
END $trg$;

-- ── Appuntamenti ────────────────────────────────────────────────────────────
CREATE FUNCTION private.authorization_appuntamento_annullato(_status text,_cancelled_at timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$ SELECT _cancelled_at IS NOT NULL OR lower(coalesce(_status,'')) IN('annullato','cancelled','canceled','cancellato','disdetto'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_appuntamento_annullato(text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_appuntamenti_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 azienda uuid:=coalesce(NEW.company_id,OLD.company_id);
 tipo text:=coalesce(NEW.appointment_type,OLD.appointment_type);
 io uuid:=private.authorization_request_actor();
 D text;
 cambiate text[];
 annulla boolean;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 D:=CASE WHEN tipo IN('sopralluogo','sopralluogo_preventivo','rilievo_tecnico','misura') THEN 'can_view_sopralluoghi'
  WHEN tipo IN('inizio_lavori','fine_lavori') THEN 'can_view_calendar' ELSE 'can_view_marketing_appointments' END;
 IF TG_OP='INSERT' THEN
  IF D='can_view_sopralluoghi' THEN PERFORM private.authorization_commerciali_assert(azienda,D,4);RETURN NEW;END IF;
  PERFORM private.authorization_commerciali_assert(azienda,D,2);
  IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM io THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,4);END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='DELETE' THEN
  PERFORM private.authorization_commerciali_assert(azienda,D,CASE WHEN D='can_view_sopralluoghi' THEN 3 ELSE 5 END);
  RETURN OLD;END IF;
 cambiate:=private.authorization_colonne_cambiate(to_jsonb(NEW),to_jsonb(OLD));
 IF cardinality(cambiate)=0 THEN RETURN NEW;END IF;
 IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN PERFORM private.authorization_commerciali_assert(OLD.company_id,D,3);END IF;
 annulla:=private.authorization_appuntamento_annullato(NEW.status,NEW.cancelled_at)
  AND NOT private.authorization_appuntamento_annullato(OLD.status,OLD.cancelled_at);
 IF D='can_view_sopralluoghi' THEN
  PERFORM private.authorization_commerciali_assert(azienda,D,CASE WHEN annulla THEN 3 ELSE 4 END);RETURN NEW;END IF;
 IF annulla THEN PERFORM private.authorization_commerciali_assert(azienda,D,5);END IF;
 IF 'assigned_to'=ANY(cambiate) THEN PERFORM private.authorization_commerciali_assert(azienda,D,4);END IF;
 IF EXISTS(SELECT 1 FROM unnest(cambiate)k WHERE k NOT IN('assigned_to','status','cancelled_at','cancelled_by','cancelled_reason'))
  OR ('status'=ANY(cambiate) AND NOT annulla) THEN
  PERFORM private.authorization_commerciali_assert(azienda,D,3);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_appuntamenti_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_appuntamenti ON public.appointments;
CREATE TRIGGER zz_authorization_appuntamenti BEFORE INSERT OR UPDATE OR DELETE ON public.appointments
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_appuntamenti_guard();

-- ── Calendario lavori: le date di lavoro sulle commesse ─────────────────────
CREATE FUNCTION private.authorization_calendario_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 prima jsonb:=jsonb_build_object('a',OLD.work_start_date,'b',OLD.work_end_date,'c',OLD.work_start_time,'d',OLD.work_end_time,'e',OLD.expected_date);
 dopo jsonb:=jsonb_build_object('a',NEW.work_start_date,'b',NEW.work_end_date,'c',NEW.work_start_time,'d',NEW.work_end_time,'e',NEW.expected_date);
 vuoto_prima boolean;vuoto_dopo boolean;
BEGIN
 IF pg_trigger_depth()>1 OR prima=dopo THEN RETURN NEW;END IF;
 vuoto_prima:=NOT EXISTS(SELECT 1 FROM jsonb_each(prima)e WHERE e.value<>'null'::jsonb);
 vuoto_dopo:=NOT EXISTS(SELECT 1 FROM jsonb_each(dopo)e WHERE e.value<>'null'::jsonb);
 PERFORM private.authorization_commerciali_assert(NEW.company_id,'can_view_calendar',
  CASE WHEN vuoto_prima THEN 2 WHEN vuoto_dopo THEN 5 ELSE 3 END);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_calendario_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_calendario ON public.orders;
CREATE TRIGGER zz_authorization_calendario BEFORE UPDATE OF work_start_date,work_end_date,work_start_time,work_end_time,expected_date
 ON public.orders FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_calendario_guard();

-- ── Automazioni ─────────────────────────────────────────────────────────────
-- Il flusso è nato adesso, da chi scrive: nodi e collegamenti sono la sua creazione.
CREATE FUNCTION private.authorization_flusso_appena_creato(_flow uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT EXISTS(SELECT 1 FROM public.automation_flows f WHERE f.id=_flow AND f.created_by=_actor
 AND f.created_at>now()-interval '10 minutes'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_flusso_appena_creato(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_automazioni_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 D constant text:='can_view_automazioni';
 azienda uuid:=coalesce(NEW.company_id,OLD.company_id);
 io uuid:=private.authorization_request_actor();
 cambiate text[];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='automation_flows' THEN
  IF TG_OP='INSERT' THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,2);
   IF NEW.status='published' THEN PERFORM private.authorization_commerciali_assert(azienda,D,4);END IF;
   RETURN NEW;END IF;
  IF TG_OP='DELETE' THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,
    CASE WHEN OLD.created_by=io AND OLD.created_at>now()-interval '10 minutes' THEN 2 ELSE 3 END);
   RETURN OLD;END IF;
  cambiate:=private.authorization_colonne_cambiate(to_jsonb(NEW),to_jsonb(OLD));
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN PERFORM private.authorization_commerciali_assert(OLD.company_id,D,3);END IF;
  IF 'status'=ANY(cambiate) THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,
    CASE WHEN OLD.created_by=io AND OLD.created_at>now()-interval '10 minutes' AND NEW.status='draft' THEN 2 ELSE 4 END);END IF;
  IF EXISTS(SELECT 1 FROM unnest(cambiate)k WHERE k NOT IN('status','version','published_at')) THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,
    CASE WHEN OLD.created_by=io AND OLD.created_at>now()-interval '10 minutes' THEN 2 ELSE 3 END);END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='automation_enrollments' THEN
  IF TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,4);END IF;
  RETURN coalesce(NEW,OLD);
 END IF;
 IF TG_TABLE_NAME IN('automation_nodes','automation_connections','automation_flow_versions')
  THEN
  -- IF annidato: automation_folders non ha flow_id, e un AND nella stessa espressione leggerebbe comunque il campo.
  IF private.authorization_flusso_appena_creato(coalesce(NEW.flow_id,OLD.flow_id),io) THEN
   PERFORM private.authorization_commerciali_assert(azienda,D,2);
   RETURN coalesce(NEW,OLD);END IF;
 END IF;
 PERFORM private.authorization_commerciali_assert(azienda,D,3);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_automazioni_guard() FROM PUBLIC,anon,authenticated,service_role;

DO $trg$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['automation_flows','automation_nodes','automation_connections','automation_flow_versions','automation_folders'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_automazioni ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_authorization_automazioni BEFORE INSERT OR UPDATE OR DELETE ON public.%I
   FOR EACH ROW WHEN (current_user=''authenticated'') EXECUTE FUNCTION private.authorization_automazioni_guard()',t);
 END LOOP;
END $trg$;
-- Sugli iscritti solo il cambio di stato (fermare, sospendere): iscrivere passa da enroll_entities_in_flow (definer).
DROP TRIGGER IF EXISTS zz_authorization_automazioni ON public.automation_enrollments;
CREATE TRIGGER zz_authorization_automazioni BEFORE UPDATE OF status ON public.automation_enrollments
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_automazioni_guard();

-- ── Agente AI marketing ─────────────────────────────────────────────────────
CREATE FUNCTION private.authorization_agenti_ai_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 D constant text:='can_view_marketing_ai_agent';
 azienda uuid:=coalesce(NEW.company_id,OLD.company_id);
 cambiate text[];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='ai_agents_v2' AND TG_OP='UPDATE' THEN
  cambiate:=private.authorization_colonne_cambiate(to_jsonb(NEW),to_jsonb(OLD));
  IF 'stato'=ANY(cambiate) THEN PERFORM private.authorization_commerciali_assert(azienda,D,3);END IF;
  IF EXISTS(SELECT 1 FROM unnest(cambiate)k WHERE k<>'stato') THEN PERFORM private.authorization_commerciali_assert(azienda,D,2);END IF;
  RETURN NEW;
 END IF;
 -- IF annidato: ai_knowledge_base_v2 non ha la colonna stato.
 IF TG_TABLE_NAME='ai_agents_v2' AND TG_OP='INSERT' THEN
  IF NEW.stato='attivo' THEN PERFORM private.authorization_commerciali_assert(azienda,D,3);END IF;
 END IF;
 PERFORM private.authorization_commerciali_assert(azienda,D,2);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_agenti_ai_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_agenti_ai ON public.ai_agents_v2;
CREATE TRIGGER zz_authorization_agenti_ai BEFORE INSERT OR UPDATE OR DELETE ON public.ai_agents_v2
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_agenti_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_agenti_ai ON public.ai_knowledge_base_v2;
CREATE TRIGGER zz_authorization_agenti_ai BEFORE INSERT OR UPDATE OR DELETE ON public.ai_knowledge_base_v2
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_agenti_ai_guard();
-- Sui numeri di telefono solo il collegamento a un agente: il numero in sé è delle Impostazioni.
DROP TRIGGER IF EXISTS zz_authorization_agenti_ai ON public.ai_phone_numbers_v2;
CREATE TRIGGER zz_authorization_agenti_ai BEFORE UPDATE OF agent_id ON public.ai_phone_numbers_v2
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_agenti_ai_guard();
COMMIT;
