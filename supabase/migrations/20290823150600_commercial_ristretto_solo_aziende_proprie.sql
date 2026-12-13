-- 20290821160000_commercial_ristretto_solo_aziende_proprie.sql
--
-- Simulazioni per ruolo (07/12/2026, Demo Azienda 2): l'operaio, l'impiegata e il
-- subappaltatore aprono l'app di campo e leggono «Non riesco a leggere dove lavori oggi».
-- campo_mia_giornata risponde 42501 «permission denied for function campo_mie_squadre».
--
-- Causa: private.commercial_rpc_restricted (20290801124900), per le chiamate SENZA azienda
-- (campo_mia_giornata, campo_miei_interventi, …), scorreva TUTTE le aziende della
-- piattaforma con le regole commerciali configurate e dava «ristretto» a chiunque non ne
-- fosse amministratore. Dal 03/12/2026 alle 01:26 una sola azienda le ha (BeMade): da
-- allora ogni utente non super admin di ogni altra azienda — titolari compresi — prende il
-- ramo invoker delle funzioni senza azienda, e circa 250 di quei rami chiamano aiuti chiusi
-- ad authenticated (campo_mie_squadre, campo_contatto_utente, rate_incassi, …): 42501.
--
-- Correzione: per un utente vero contano solo le aziende di cui fa parte — controllo già
-- presente subito sopra (membro e non amministratore di un'azienda configurata → ristretto).
-- L'ultimo giro su tutte le aziende resta solo per chi non ha un utente verificato
-- (actor NULL: il server senza x-commercial-actor), com'era. Le chiamate CON azienda o con
-- entità non cambiano. I membri non amministratori di BeMade restano ristretti.

create or replace function private.commercial_rpc_restricted(p_company uuid default null, p_entities uuid[] default '{}'::uuid[])
returns boolean
language plpgsql
stable security definer
set search_path to ''
as $function$
DECLARE actor uuid;company uuid;seen boolean:=false;configured boolean;
BEGIN
 IF coalesce(current_setting('role',true),'none') IN('none','') THEN RETURN false;END IF;
 actor:=private.commercial_verified_config_actor();
 FOR company IN SELECT DISTINCT id FROM(SELECT p_company id UNION SELECT id FROM public.companies WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_contacts WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_opportunities WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.marketing_calendars WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.appointments WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.quotes WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.orders WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.fatture_ricevute WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.company_costs WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.bank_transactions WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.ddt_ricezione WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.ddt_righe WHERE id=ANY(p_entities)) targets WHERE id IS NOT NULL LOOP
  seen:=true;IF actor IS NOT NULL AND NOT private.commercial_member(actor,company) THEN RETURN true;END IF;configured:=EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb);
  IF configured AND(actor IS NULL OR NOT private.commercial_admin(actor,company)) THEN RETURN true;END IF;
 END LOOP;
 IF seen THEN RETURN false;END IF;
 -- A nullable company search can span all memberships. Do not select the legacy
 -- definer branch merely because the currently active tenant is unconfigured.
 IF actor IS NOT NULL AND EXISTS(SELECT 1 FROM public.companies c WHERE private.commercial_member(actor,c.id) AND NOT private.commercial_admin(actor,c.id) AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=c.id) OR EXISTS(SELECT 1 FROM public.marketing_calendars k WHERE k.company_id=c.id AND k.booking_settings IS NOT NULL AND k.booking_settings<>'null'::jsonb))) THEN RETURN true;END IF;
 -- Senza un utente verificato (07/12/2026): qualunque azienda configurata basta.
 -- Un utente vero non è ristretto dalle aziende di cui non fa parte.
 IF actor IS NULL AND EXISTS(SELECT 1 FROM public.companies c WHERE EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=c.id) OR EXISTS(SELECT 1 FROM public.marketing_calendars k WHERE k.company_id=c.id AND k.booking_settings IS NOT NULL AND k.booking_settings<>'null'::jsonb)) THEN RETURN true;END IF;
 RETURN false;
END $function$;

revoke all on function private.commercial_rpc_restricted(uuid, uuid[]) from public, anon;
grant execute on function private.commercial_rpc_restricted(uuid, uuid[]) to authenticated, service_role;
