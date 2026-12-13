-- «La riga appena creata non esiste ancora»: la causa a monte, e il guardiano.
--
-- Terzo caso in un giorno dello stesso difetto (opportunità il 02/12 mattina con
-- 20290801124000, preventivatori lo stesso pomeriggio con 20290801150000). Lo schema è
-- sempre questo:
--
--   1. il client scrive con `insert(...).select(...)`, cioè INSERT ... RETURNING;
--   2. la RETURNING passa dalle regole di SELECT (e il WITH CHECK di una regola FOR ALL
--      vale anche sull'INSERT puro);
--   3. la regola chiama una funzione STABLE SECURITY DEFINER passandole l'`id` della riga;
--   4. la funzione rilegge la riga per id e, non trovandola, risponde «non esiste, quindi
--      vietato».
--
-- La riga appena inserita dallo stesso comando NON è nello snapshot di una funzione STABLE:
-- la rilettura torna vuota e la creazione viene rifiutata con 42501, per tutti, titolari e
-- super admin compresi. Lo stesso INSERT senza RETURNING passa — ed è per questo che il
-- difetto non si vede nei test SQL scritti a mano.
--
-- Questa migrazione fa due cose.
--
-- ── 1. La correzione alla radice di private.commercial_resource_exists ───────────────────
-- `commercial_decision` comincia con:
--     IF NOT private.commercial_resource_exists(...) THEN RETURN 'resource_missing' (vietato)
-- e `commercial_resource_exists` rilegge la risorsa per id. Conseguenza misurata il
-- 02/12/2026 su Edilizia Scavolo: creare un'automazione falliva SEMPRE, con e senza
-- RETURNING, perché `commercial_flow_configuration` è una restrittiva FOR ALL il cui
-- WITH CHECK passa da `commercial_flow_visible` → `commercial_decision`.
--
-- Quel controllo serve a impedire che si passi l'id di una risorsa di un'ALTRA azienda, non
-- a pretendere che la riga sia già visibile. Quindi: se la risorsa esiste nella mia azienda
-- va bene (come prima); se esiste in un'altra azienda è vietata (come prima); se non si vede
-- da nessuna parte — riga in corso di inserimento, o id inesistente, che non dà accesso a
-- niente — si prosegue coi controlli veri (appartenenza, amministratore, modulo, grant).
--
-- Provato in transazioni annullate: creazione automazione riuscita con e senza RETURNING;
-- `commercial_resource_exists(azienda,'pipeline',pipeline_propria)` ancora true, con la
-- pipeline di un'altra azienda ancora false.
--
-- ── 2. Il guardiano ─────────────────────────────────────────────────────────────────────
-- `v_regole_che_pretendono_la_riga` elenca ogni regola di SELECT (o FOR ALL) che passa
-- l'`id` della propria riga a una funzione, cioè ogni regola che PUÒ avere questo difetto,
-- meno quelle classificate in `regole_riga_appena_creata_consentite` con un motivo scritto.
-- La vista deve restare vuota: una riga è una regola nuova da verificare — si prova
-- `insert ... returning` in una transazione annullata e, se passa, si classifica col
-- perché; se non passa, si corregge.

SET LOCAL lock_timeout = '5s';

-- ── 1 ───────────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.commercial_resource_exists(p_company uuid, p_type text, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE t text; ok boolean; altrove boolean;
BEGIN
 IF p_company IS NULL OR p_id IS NULL THEN RETURN false;END IF;
 IF p_type='report' THEN RETURN p_id=p_company AND EXISTS(SELECT 1 FROM public.companies WHERE id=p_company);END IF;
 altrove := false;
 FOREACH t IN ARRAY CASE p_type WHEN 'pipeline' THEN ARRAY['marketing_pipelines'] WHEN 'calendar' THEN ARRAY['marketing_calendars'] WHEN 'automation' THEN ARRAY['automation_flows'] WHEN 'campaign' THEN ARRAY['meta_campaigns','email_campaigns','sms_campaigns','google_ads_campaigns','ai_campaigns_v2','internal_outbound_campaigns'] ELSE ARRAY[]::text[] END LOOP
  IF to_regclass('public.'||t) IS NOT NULL AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='company_id') THEN
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1 AND company_id=$2)',t) INTO ok USING p_id,p_company;
   IF ok THEN RETURN true;END IF;
   -- La riga appena inserita nello stesso comando non è nello snapshot di questa funzione
   -- STABLE: non la si tratta come «inesistente, quindi vietata». Si vieta solo l'id che
   -- esiste davvero e appartiene a un'altra azienda.
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1)',t) INTO ok USING p_id;
   IF ok THEN altrove := true;END IF;
  END IF;
 END LOOP;
 RETURN NOT altrove;
END $function$;

-- ── 2 ───────────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.regole_riga_appena_creata_consentite (
  tabella text NOT NULL,
  regola  text NOT NULL,
  motivo  text NOT NULL,
  creato_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tabella, regola)
);
COMMENT ON TABLE public.regole_riga_appena_creata_consentite IS
 'Regole di riga che passano l''id della propria riga a una funzione e sono state VERIFICATE: non rifiutano la RETURNING del proprio INSERT. Una riga qui vale solo col motivo scritto.';

ALTER TABLE public.regole_riga_appena_creata_consentite ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS regole_riga_consentite_lettura ON public.regole_riga_appena_creata_consentite;
-- Non è un dato di nessuna azienda: è la documentazione della classificazione, e la vista
-- che la sottrae gira come chi la interroga (security_invoker). Se fosse leggibile solo dai
-- super admin, a tutti gli altri la vista mostrerebbe righe già classificate.
CREATE POLICY regole_riga_consentite_lettura ON public.regole_riga_appena_creata_consentite
  FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.regole_riga_appena_creata_consentite FROM PUBLIC, anon;
GRANT SELECT ON public.regole_riga_appena_creata_consentite TO authenticated;
GRANT ALL ON public.regole_riga_appena_creata_consentite TO service_role;

INSERT INTO public.regole_riga_appena_creata_consentite (tabella, regola, motivo) VALUES
 ('ai_campaigns_v2','commercial_definition_read','private.commercial_resource_fence parte da NOT EXISTS sulla riga di commercial_resource_policies per quell''id: un id appena creato non ne ha nessuna, quindi passa senza rileggere la riga.'),
 ('email_campaigns','commercial_definition_read','Come ai_campaigns_v2: commercial_resource_fence non rilegge la riga.'),
 ('google_ads_campaigns','commercial_definition_read','Come ai_campaigns_v2: commercial_resource_fence non rilegge la riga.'),
 ('internal_outbound_campaigns','commercial_definition_read','Come ai_campaigns_v2: commercial_resource_fence non rilegge la riga.'),
 ('meta_campaigns','commercial_definition_read','Come ai_campaigns_v2: commercial_resource_fence non rilegge la riga.'),
 ('sms_campaigns','commercial_definition_read','Come ai_campaigns_v2: commercial_resource_fence non rilegge la riga.'),
 ('automation_flows','commercial_definition_read','Come ai_campaigns_v2: commercial_resource_fence non rilegge la riga.'),
 ('marketing_calendars','commercial_calendar_access','commercial_resource_fence: l''unica rilettura è su marketing_calendars.booking_settings e un calendario appena creato non è nello snapshot, quindi la condizione resta falsa e la regola passa.'),
 ('marketing_pipelines','commercial_pipeline_access','Come marketing_calendars: commercial_resource_fence non pretende la riga.'),
 ('automation_flows','commercial_flow_configuration','Passa da commercial_decision, corretto alla radice in questa migrazione: una risorsa che non si vede da nessuna parte non è più «mancante, quindi vietata». Provato con insert ... returning su Edilizia Scavolo.'),
 ('marketing_opportunities','commercial_opportunity_access','Corretto in 20290801124000: private.commercial_actor_scope_allowed vieta solo l''opportunità che esiste e appartiene a un''altra azienda.'),
 ('profiles','permessi_profili_cantiere','profilo_solo_cliente(id) e cliente_di_una_mia_commessa(id) leggono user_roles e orders, non profiles: su un profilo nuovo tornano false e il NOT della prima rende vera la condizione.'),
 ('surveys','survey_field_read','survey_private.field_allowed(id) si valuta solo per un utente di campo, e la restrittiva survey_field_create vieta a quegli utenti di creare un sopralluogo: chi crea ha sempre NOT field_actor() vero.'),
 ('gare_companies','company_read','gare_companies non ha nessuna regola di INSERT: le righe le scrive il service role, che non passa dalle regole di riga.')
ON CONFLICT (tabella, regola) DO UPDATE SET motivo = EXCLUDED.motivo;

CREATE OR REPLACE VIEW public.v_regole_che_pretendono_la_riga
WITH (security_invoker = true) AS
WITH candidate AS (
  SELECT pol.polrelid::regclass::text AS tabella,
         pol.polname AS regola,
         pol.polpermissive AS permissiva,
         coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ' ' ||
         coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') AS espressione,
         (SELECT count(*) FROM pg_policy q
            WHERE q.polrelid = pol.polrelid AND q.polpermissive AND q.polcmd IN ('r','*')) AS permissive_select
  FROM pg_policy pol
  WHERE pol.polcmd IN ('r','*')
)
SELECT c.tabella, c.regola, c.permissiva, c.espressione
FROM candidate c
WHERE c.espressione ~ '[(,] *id[,)]'
  AND c.espressione !~ 'riga_non_nello_snapshot'
  AND (NOT c.permissiva OR c.permissive_select = 1)
  AND NOT EXISTS (SELECT 1 FROM public.regole_riga_appena_creata_consentite a
                   WHERE a.tabella = c.tabella AND a.regola = c.regola);

COMMENT ON VIEW public.v_regole_che_pretendono_la_riga IS
 'Deve restare vuota. Elenca le regole di SELECT (o FOR ALL) che passano l''id della propria riga a una funzione e non sono classificate: ognuna va provata con «insert ... returning» in una transazione annullata, poi corretta o classificata in regole_riga_appena_creata_consentite col motivo.';

REVOKE ALL ON public.v_regole_che_pretendono_la_riga FROM PUBLIC, anon;
GRANT SELECT ON public.v_regole_che_pretendono_la_riga TO authenticated, service_role;
ALTER VIEW public.v_regole_che_pretendono_la_riga SET (security_invoker = true);
