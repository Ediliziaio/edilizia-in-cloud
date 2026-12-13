-- Consultazioni economiche e formazione: sei domini di sola lettura, 17 azioni.
--
--   can_view_cruscotto (3), can_view_controllo_gestione (3), can_view_costs (3),
--   can_view_financial_reports (3), can_view_forecast (2), can_view_formazione (3).
--
-- Stessa regola di 20290914300000: si rendono soltanto conferibili (ambito azienda, non
-- delegabili). Il «nega» di .1 lo applica l'interfaccia, che spegne il permesso nativo del
-- dominio (rotte, menu, riquadri). Le letture del database non cambiano: costi, conto
-- economico e indicatori li leggono anche commesse, tesoreria e fatturazione, e una regola
-- restrittiva le svuoterebbe (vedi «Gli importi delle fasi e delle voci» in CLAUDE.md).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_consultazioni_eligible(uuid,uuid,text)'::regprocedure
 WHERE split_part(action_id,'.',1) IN('can_view_cruscotto','can_view_controllo_gestione','can_view_costs',
  'can_view_financial_reports','can_view_forecast','can_view_formazione');
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE split_part(action_id,'.',1) IN('can_view_cruscotto',
  'can_view_controllo_gestione','can_view_costs','can_view_financial_reports','can_view_forecast','can_view_formazione')
  AND grant_check='private.authorization_consultazioni_eligible(uuid,uuid,text)'::regprocedure)<>17 THEN
  RAISE EXCEPTION 'Consultazioni economiche: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;
COMMIT;
