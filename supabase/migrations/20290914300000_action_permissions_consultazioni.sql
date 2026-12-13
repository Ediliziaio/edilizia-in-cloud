-- Cruscotti e consultazioni: nove domini di sola lettura, 21 azioni.
--
--   can_view_dashboard, can_view_marketing_dashboard, can_view_marketing_reports,
--   can_view_sales_os, can_view_callcenter_dashboard, can_view_users,
--   can_view_all_team_calendar, can_view_margins, can_view_bank_balances.
--
-- Qui si rendono soltanto conferibili (ambito azienda, non delegabili). Il «nega»
-- di .1 lo applica l'interfaccia: usePermissions spegne il permesso nativo del
-- dominio, e con lui rotte, menu e riquadri. Le letture del database non cambiano:
-- questi dati li usano anche altre pagine (commesse, tesoreria, calendari), e una
-- regola restrittiva le svuoterebbe tutte.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_consultazioni_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_consultazioni_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_consultazioni_eligible(uuid,uuid,text)'::regprocedure
 WHERE split_part(action_id,'.',1) IN('can_view_dashboard','can_view_marketing_dashboard','can_view_marketing_reports',
  'can_view_sales_os','can_view_callcenter_dashboard','can_view_users','can_view_all_team_calendar',
  'can_view_margins','can_view_bank_balances');
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE split_part(action_id,'.',1) IN('can_view_dashboard',
  'can_view_marketing_dashboard','can_view_marketing_reports','can_view_sales_os','can_view_callcenter_dashboard',
  'can_view_users','can_view_all_team_calendar','can_view_margins','can_view_bank_balances') AND grant_check IS NOT NULL)<>21 THEN
  RAISE EXCEPTION 'Consultazioni: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;
COMMIT;
