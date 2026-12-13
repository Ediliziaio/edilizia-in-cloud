-- Impostazioni commesse (.1-.6), integrazioni (.1-.6), persone (.1-.7): 19 azioni.
-- (can_view_settings_orders.7, codici QR, è già in 20290912080000.)
--
-- Si rendono conferibili (ambito azienda, non delegabili) e il «nega» si applica nel database
-- con trigger BEFORE zz_authorization_* separati: regole di riga, permessi nativi, ACL e
-- dispatcher restano come sono. Il trigger guarda CHI AGISCE (authorization_request_actor:
-- l'utente del token, anche dentro le RPC definer che salvano le impostazioni), non
-- current_user: cron e servizi senza utente non hanno regole che li fermino, l'amministratore
-- nemmeno (authorization_azione_negata).
--
-- Cascata dalla .1 (una .1 negata nega tutto il dominio) solo dove la .1 è la consultazione:
-- integrazioni e persone. Nelle impostazioni commesse la .1 è «Configurare stati», un'azione
-- come le altre.
--
-- Dove una tabella è condivisa fra più azioni si guarda cosa cambia:
--  * hr_profili: .7 per inserimento, cancellazione e colonne dell'organigramma (responsabile,
--    mansione, reparto, posizione, sede, responsabilità). I saldi ferie che aggiorna
--    l'approvazione di una richiesta (.3) no.
--  * hr_personale_registro: tipo 'documento' → .5, 'giornata_hr' → .2.
--  * Righe che riguardano chi scrive (la propria timbratura, la propria richiesta, il proprio
--    documento, la propria casella email, il proprio collegamento a Claude/ChatGPT) non si
--    fermano; una richiesta o un'assenza propria si ferma se ne cambia lo stato.
-- Non coperti di proposito: companies (colonne di molte aree), sal_records (dati, non
-- impostazioni), hr_giornate (le scrive anche l'approvazione delle richieste), hr_sedi
-- (trasversale.2, 20290912070000), le preferenze personali del calendario.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_impostazioni_persone_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_impostazioni_persone_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_impostazioni_persone_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id IN('can_view_settings_orders.1','can_view_settings_orders.2','can_view_settings_orders.3',
  'can_view_settings_orders.4','can_view_settings_orders.5','can_view_settings_orders.6')
  OR split_part(action_id,'.',1) IN('can_view_settings_integrations','can_view_persone');
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions
  WHERE grant_check='private.authorization_impostazioni_persone_eligible(uuid,uuid,text)'::regprocedure)<>19 THEN
  RAISE EXCEPTION 'Impostazioni e persone: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

CREATE FUNCTION private.authorization_impostazioni_persone_assert(_company uuid,_domain text,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_azione_assert(_company,_domain,_action,_domain<>'can_view_settings_orders',
  'Questa operazione '||CASE _domain WHEN 'can_view_settings_orders' THEN 'sulle impostazioni delle commesse'
   WHEN 'can_view_settings_integrations' THEN 'sulle integrazioni' ELSE 'sul personale' END||' non ti è consentita.');
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_impostazioni_persone_assert(uuid,text,int) FROM PUBLIC,anon,authenticated,service_role;

-- La persona HR è chi scrive?
CREATE FUNCTION private.authorization_hr_profilo_proprio(_profilo uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _profilo IS NOT NULL AND _actor IS NOT NULL
 AND EXISTS(SELECT 1 FROM public.hr_profili p WHERE p.id=_profilo AND p.user_id=_actor); $fn$;
REVOKE ALL ON FUNCTION private.authorization_hr_profilo_proprio(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_hr_dipendente_proprio(_employee uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _employee IS NOT NULL AND _actor IS NOT NULL
 AND EXISTS(SELECT 1 FROM public.hr_profili p WHERE p.employee_id=_employee AND p.user_id=_actor); $fn$;
REVOKE ALL ON FUNCTION private.authorization_hr_dipendente_proprio(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Impostazioni e integrazioni: dominio e azione negli argomenti del trigger.
CREATE FUNCTION private.authorization_impostazioni_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE riga jsonb:=to_jsonb(coalesce(NEW,OLD));io uuid;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 io:=private.authorization_request_actor();
 IF io IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 -- Collegamenti personali: la propria casella, il proprio connettore.
 IF TG_TABLE_NAME IN('email_oauth_connections','mcp_oauth_grants') AND (riga->>'user_id')::uuid=io THEN RETURN coalesce(NEW,OLD);END IF;
 PERFORM private.authorization_impostazioni_persone_assert((riga->>'company_id')::uuid,TG_ARGV[0],TG_ARGV[1]::int);
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
  PERFORM private.authorization_impostazioni_persone_assert(OLD.company_id,TG_ARGV[0],TG_ARGV[1]::int);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_impostazioni_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_personale_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 D constant text:='can_view_persone';
 riga jsonb:=to_jsonb(coalesce(NEW,OLD));
 prima jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END;
 io uuid;azienda uuid:=(riga->>'company_id')::uuid;azione int;proprio boolean:=false;cambiate text[];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 io:=private.authorization_request_actor();
 IF io IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 cambiate:=CASE WHEN TG_OP='UPDATE' THEN private.authorization_colonne_cambiate(to_jsonb(NEW),to_jsonb(OLD)) ELSE '{}' END;
 CASE TG_TABLE_NAME
  WHEN 'hr_timbrature' THEN azione:=2;proprio:=private.authorization_hr_profilo_proprio((riga->>'profilo_id')::uuid,io);
  WHEN 'hr_personale_registro' THEN
   azione:=CASE riga->>'tipo' WHEN 'documento' THEN 5 WHEN 'giornata_hr' THEN 2 END;
   IF azione IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
   proprio:=private.authorization_hr_profilo_proprio((riga->>'profilo_id')::uuid,io);
  WHEN 'hr_richieste' THEN azione:=3;
   proprio:=((riga->>'user_id')::uuid=io OR private.authorization_hr_profilo_proprio((riga->>'profilo_id')::uuid,io))
    AND NOT 'stato'=ANY(cambiate);
  WHEN 'hr_assenze' THEN azione:=3;
   proprio:=private.authorization_hr_dipendente_proprio((riga->>'employee_id')::uuid,io) AND NOT 'status'=ANY(cambiate);
  WHEN 'hr_assenze_eventi' THEN azione:=3;proprio:=private.authorization_hr_profilo_proprio((riga->>'hr_profilo_id')::uuid,io);
  WHEN 'hr_documenti' THEN azione:=5;proprio:=private.authorization_hr_profilo_proprio((riga->>'hr_profilo_id')::uuid,io);
  WHEN 'hr_profili' THEN
   IF TG_OP='UPDATE' AND NOT cambiate && ARRAY['responsabile_id','mansione','mansione_id','reparto',
    'posizione_organigramma','sede_id','responsabilita','company_id'] THEN RETURN NEW;END IF;
   azione:=7;
  WHEN 'hr_festivita' THEN azione:=3;
  WHEN 'hr_candidati','hr_candidati_colloqui','hr_candidatura_forms','hr_selezione_fasi' THEN azione:=6;
  ELSE azione:=7;  -- hr_mansioni, company_uffici, ufficio_membri
 END CASE;
 IF proprio THEN RETURN coalesce(NEW,OLD);END IF;
 PERFORM private.authorization_impostazioni_persone_assert(azienda,D,azione);
 IF prima IS NOT NULL AND (prima->>'company_id')::uuid IS DISTINCT FROM azienda THEN
  PERFORM private.authorization_impostazioni_persone_assert((prima->>'company_id')::uuid,D,azione);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_personale_guard() FROM PUBLIC,anon,authenticated,service_role;

DO $trg$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM(VALUES
  ('order_statuses','can_view_settings_orders',1),('order_task_template','can_view_settings_orders',1),
  ('work_phase_templates','can_view_settings_orders',2),('work_phase_template_phases','can_view_settings_orders',2),
  ('work_phase_template_subphases','can_view_settings_orders',2),('company_fasi_settings','can_view_settings_orders',2),
  ('payment_plan_templates','can_view_settings_orders',3),('payment_plan_template_rows','can_view_settings_orders',3),
  ('company_pagamenti_settings','can_view_settings_orders',3),
  ('order_document_folders','can_view_settings_orders',4),('commesse_generali_documenti','can_view_settings_orders',4),
  ('commesse_generali_documenti_voci','can_view_settings_orders',4),('company_commesse_generali_settings','can_view_settings_orders',4),
  ('campo_regole_azienda','can_view_settings_orders',5),('campo_avvisi_azienda','can_view_settings_orders',5),
  ('rapportino_voci_modello','can_view_settings_orders',5),('rapportino_voci_impostazioni','can_view_settings_orders',5),
  ('external_teams','can_view_settings_orders',6),('company_calendar_links','can_view_settings_orders',6),
  ('integrations','can_view_settings_integrations',2),('meta_assets','can_view_settings_integrations',2),
  ('meta_lead_forms','can_view_settings_integrations',2),('integration_field_mappings','can_view_settings_integrations',2),
  ('email_oauth_connections','can_view_settings_integrations',2),
  ('webhooks','can_view_settings_integrations',3),
  ('api_keys','can_view_settings_integrations',4),('mcp_oauth_grants','can_view_settings_integrations',4),
  ('virtual_phone_numbers','can_view_settings_integrations',5),('company_telephony_compliance','can_view_settings_integrations',5),
  ('fea_configurazione','can_view_settings_integrations',6)
 )v(tabella,dominio,azione) LOOP
  IF to_regclass('public.'||r.tabella) IS NULL THEN RAISE EXCEPTION 'Tabella delle impostazioni assente: %',r.tabella;END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_impostazioni ON public.%I',r.tabella);
  EXECUTE format('CREATE TRIGGER zz_authorization_impostazioni BEFORE INSERT OR UPDATE OR DELETE ON public.%I
   FOR EACH ROW EXECUTE FUNCTION private.authorization_impostazioni_guard(%L,%L)',r.tabella,r.dominio,r.azione);
 END LOOP;
 FOR r IN SELECT unnest(ARRAY['hr_timbrature','hr_personale_registro','hr_richieste','hr_assenze','hr_assenze_eventi',
  'hr_documenti','hr_profili','hr_festivita','hr_candidati','hr_candidati_colloqui','hr_candidatura_forms',
  'hr_selezione_fasi','hr_mansioni','company_uffici','ufficio_membri']) AS tabella LOOP
  IF to_regclass('public.'||r.tabella) IS NULL THEN RAISE EXCEPTION 'Tabella del personale assente: %',r.tabella;END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_personale ON public.%I',r.tabella);
  EXECUTE format('CREATE TRIGGER zz_authorization_personale BEFORE INSERT OR UPDATE OR DELETE ON public.%I
   FOR EACH ROW EXECUTE FUNCTION private.authorization_personale_guard()',r.tabella);
 END LOOP;
END $trg$;
COMMIT;
