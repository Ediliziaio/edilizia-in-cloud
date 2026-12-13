-- Le due correzioni di oggi su `private.commercial_resource_exists` si sono annullate a
-- vicenda. Questa le tiene insieme.
--
-- · `20290801150100` (ore 13:55): una risorsa che non si vede DA NESSUNA PARTE non è
--   «mancante, quindi vietata» — è la riga in corso di inserimento. Una funzione STABLE non
--   vede la riga inserita dallo stesso comando, e `commercial_decision` comincia proprio da
--   qui: senza questa tolleranza, creare un'automazione falliva sempre, anche senza
--   RETURNING, perché `commercial_flow_configuration` è una restrittiva FOR ALL.
-- · `20290801180000` (ore 15:40): via `information_schema.columns` e la EXECUTE dinamica,
--   che non entra mai in un piano. Su BeMade S.r.l. (25.610 opportunità) erano 9,5 s per
--   leggere la tabella, oltre lo statement_timeout: 18 risposte HTTP 500 sulla pagina
--   Opportunità fra le 15:26 e le 15:37.
--
-- La seconda, riscrivendo la funzione da capo con query statiche, ha riportato il
-- `RETURN false` finale — e la creazione delle automazioni si è rotta di nuovo. Verificato
-- in produzione alle 17:58: «new row violates row-level security policy
-- "commercial_flow_configuration" for table "automation_flows"».
--
-- Qui restano le query statiche (stesse tabelle, stesso ordine, nessuna EXECUTE, nessun
-- information_schema) e torna la tolleranza, scritta in modo da non costare niente sulla
-- strada calda: la seconda interrogazione parte solo quando la prima ha già detto di no,
-- cioè mai per una pipeline che appartiene davvero all'azienda che la sta leggendo.
--
-- La regola resta quella di sempre: risorsa mia → sì; risorsa che esiste ed è di un'ALTRA
-- azienda → no; risorsa che non esiste da nessuna parte (in corso di inserimento, o id
-- inventato, che non dà accesso a niente) → si prosegue coi controlli veri (appartenenza,
-- amministratore, modulo, grant).

SET LOCAL lock_timeout = '5s';

create or replace function private.commercial_resource_exists(p_company uuid, p_type text, p_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $fn$
BEGIN
  IF p_company IS NULL OR p_id IS NULL THEN RETURN false; END IF;
  IF p_type='report' THEN
    RETURN p_id=p_company AND EXISTS(SELECT 1 FROM public.companies WHERE id=p_company);
  END IF;
  IF p_type='pipeline' THEN
    IF EXISTS(SELECT 1 FROM public.marketing_pipelines WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.marketing_pipelines WHERE id=p_id);
  END IF;
  IF p_type='calendar' THEN
    IF EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id=p_id);
  END IF;
  IF p_type='automation' THEN
    IF EXISTS(SELECT 1 FROM public.automation_flows WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.automation_flows WHERE id=p_id);
  END IF;
  IF p_type='campaign' THEN
    IF EXISTS(SELECT 1 FROM public.meta_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.email_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.sms_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.google_ads_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.ai_campaigns_v2 WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.internal_outbound_campaigns WHERE id=p_id AND company_id=p_company)
    THEN RETURN true; END IF;
    RETURN NOT (EXISTS(SELECT 1 FROM public.meta_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.email_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.sms_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.google_ads_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.ai_campaigns_v2 WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.internal_outbound_campaigns WHERE id=p_id));
  END IF;
  RETURN false;
END
$fn$;
