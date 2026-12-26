-- «Importare contatti» (can_view_marketing_contacts.5) anche lato database.
--
-- Fino a qui l'azione la guardava solo il pulsante del wizard. Tutti gli ingressi
-- di importazione massiva passano però da public.puo_gestire_importazione:
--   - il registro delle importazioni (apertura, contatti creati, annullamento);
--   - le importazioni programmate e da URL (la coda e le sue regole);
--   - il giro del cron, che ricontrolla chi l'ha programmata col suo utente.
-- Si aggiunge quindi l'overlay lì: NULL/inherit = comportamento nativo invariato,
-- deny = importazione rifiutata (e l'importazione programmata va in pausa al
-- giro successivo), allow = solo con binding_ready, come ogni altra azione.
-- L'importazione di opportunità crea contatti: vale anche per lei.
-- Il corpo nativo resta identico; nessun privilegio nuovo.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_crm_import_allowed(_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE decision jsonb;
BEGIN
 -- Senza utente decide il controllo nativo (che senza utente nega già).
 IF auth.uid() IS NULL OR _company IS NULL THEN RETURN true;END IF;
 decision:=private.authorization_crm_context(_company,'contacts',5,'{}'::jsonb,false);
 RETURN decision IS NULL OR decision->>'allowed'='true';
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_import_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;

create or replace function public.puo_gestire_importazione(p_company_id uuid, p_oggetto text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select has_role(auth.uid(), 'super_admin'::app_role))
    or ((select has_role(auth.uid(), 'company_admin'::app_role)) and p_company_id = (select get_user_company_id(auth.uid())))
    or (
      p_company_id in (select unnest(aziende_con_permesso('can_edit_marketing_contacts')))
      and (p_oggetto = 'contatti' or p_company_id in (select unnest(aziende_con_permesso('can_edit_marketing_opportunities'))))
      and not coalesce((select solo_assegnati_attivo()), false)
    ),
    false)
  and not coalesce((select utente_bloccato()), false)
  and (select private.authorization_crm_import_allowed(p_company_id));
$$;
revoke all on function public.puo_gestire_importazione(uuid, text) from public, anon;
grant execute on function public.puo_gestire_importazione(uuid, text) to authenticated;

-- Il wizard nel browser scrive le righe una per una (regole 2/3 sul trigger) e
-- tratta il registro come facoltativo: prima di cominciare chiede qui SOLO
-- l'overlay dell'azione 5, così il diniego ferma l'importazione senza cambiare
-- chi, nativamente, poteva importare.
CREATE OR REPLACE FUNCTION public.authorization_crm_import_check(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT auth.uid() IS NOT NULL AND private.authorization_crm_import_allowed(_company) $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_import_check(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_import_check(uuid) TO authenticated;

COMMIT;
