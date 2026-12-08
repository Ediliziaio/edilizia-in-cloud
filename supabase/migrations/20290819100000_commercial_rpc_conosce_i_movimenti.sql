-- ============================================================================
-- Il confine `commercial` non sapeva cos'è un movimento bancario (07/12/2026)
-- ----------------------------------------------------------------------------
-- `private.commercial_rpc_restricted` decide, per ogni RPC protetta, se la
-- chiamata va sull'originale (definer) o sulla copia invoker. Lo decide
-- risolvendo gli id passati alla funzione in un'azienda: conosce companies,
-- contatti, opportunità, calendari, appuntamenti, preventivi, commesse,
-- fatture ricevute e costi.
--
-- Non conosceva `bank_transactions`. Quindi per tutta la famiglia delle
-- distinte Ri.Ba./RID — che passa l'id del movimento e nient'altro — nessun
-- id si risolveva, `seen` restava falso, e si cadeva nell'ultima rete:
--
--   «se esiste anche UNA SOLA azienda con una policy commerciale e chi chiama
--    non ne è amministratore → ristretta».
--
-- Su 59 aziende una sola ha policy commerciali. Risultato: **ogni** chiamata
-- di `distinta_confronto`, `distinta_proposta`, `distinta_correggi`,
-- `distinta_disfa` e `distinta_documento_registra`, da parte di **chiunque e
-- su qualunque azienda**, finiva sulla copia invoker — che fa
-- `select * from public.bank_transactions`, tabella su cui `authenticated` non
-- ha nessun GRANT. Errore: 42501 «permission denied for table
-- bank_transactions». Provato il 07/12/2026 sul titolare di Impresa Vulcano
-- (amministratore commerciale) e sulla segreteria: 42501 per tutti e due.
--
-- Cioè: il banco di lavoro delle Ri.Ba. era inutilizzabile in produzione, e
-- non lo diceva nessun controllo, perché l'errore nasce dal CONTEGGIO delle
-- policy di un'altra azienda, non dai dati di chi chiama.
--
-- La correzione è una riga: il risolutore impara `bank_transactions`, come
-- aveva già imparato `fatture_ricevute` e `company_costs`. Da qui le distinte
-- si comportano come ogni altra RPC:
--   · azienda senza policy commerciali  → originale definer (e dentro, i
--     controlli veri: `puo_vedere_costi` e `utente_sola_lettura`, che restano);
--   · azienda CON policy e chi chiama non è amministratore → copia invoker,
--     che continua a chiudersi senza GRANT, esattamente come prima.
-- Nessun privilegio nuovo: le funzioni controllano i permessi da sé, riga per
-- riga, e quel controllo non è toccato.
-- ============================================================================

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.commercial_rpc_restricted(p_company uuid DEFAULT NULL, p_entities uuid[] DEFAULT '{}')
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid;company uuid;seen boolean:=false;configured boolean;
BEGIN
 IF coalesce(current_setting('role',true),'none') IN('none','') THEN RETURN false;END IF;
 actor:=private.commercial_verified_config_actor();
 FOR company IN SELECT DISTINCT id FROM(SELECT p_company id UNION SELECT id FROM public.companies WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_contacts WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_opportunities WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_calendars WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.appointments WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.quotes WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.orders WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.fatture_ricevute WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.company_costs WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.bank_transactions WHERE id=ANY(p_entities)) targets WHERE id IS NOT NULL LOOP
  seen:=true;IF actor IS NOT NULL AND NOT private.commercial_member(actor,company) THEN RETURN true;END IF;configured:=EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb);
  IF configured AND(actor IS NULL OR NOT private.commercial_admin(actor,company)) THEN RETURN true;END IF;
 END LOOP;
 IF seen THEN RETURN false;END IF;
 -- A nullable company search can span all memberships. Do not select the legacy
 -- definer branch merely because the currently active tenant is unconfigured.
 IF actor IS NOT NULL AND EXISTS(SELECT 1 FROM public.companies c WHERE private.commercial_member(actor,c.id) AND NOT private.commercial_admin(actor,c.id) AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=c.id) OR EXISTS(SELECT 1 FROM public.marketing_calendars k WHERE k.company_id=c.id AND k.booking_settings IS NOT NULL AND k.booking_settings<>'null'::jsonb))) THEN RETURN true;END IF;
 IF NOT seen THEN
  FOR company IN SELECT c.id FROM public.companies c WHERE EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=c.id) OR EXISTS(SELECT 1 FROM public.marketing_calendars k WHERE k.company_id=c.id AND k.booking_settings IS NOT NULL AND k.booking_settings<>'null'::jsonb) LOOP
   IF actor IS NULL OR NOT private.commercial_admin(actor,company) THEN RETURN true;END IF;
  END LOOP;
 END IF;
 RETURN false;
END $$;

REVOKE ALL ON FUNCTION private.commercial_rpc_restricted(uuid,uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.commercial_rpc_restricted(uuid,uuid[]) TO authenticated, service_role;

COMMENT ON FUNCTION private.commercial_rpc_restricted(uuid,uuid[]) IS
  'Dice se una RPC protetta deve girare come il suo chiamante (copia invoker) invece che come originale definer. Risolve gli id passati in aziende: companies, contatti, opportunità, calendari, appuntamenti, preventivi, commesse, fatture ricevute, costi e movimenti bancari. Senza i movimenti, tutta la famiglia delle distinte Ri.Ba. cadeva nella rete finale e rispondeva 42501 a chiunque (07/12/2026).';

NOTIFY pgrst, 'reload schema';
