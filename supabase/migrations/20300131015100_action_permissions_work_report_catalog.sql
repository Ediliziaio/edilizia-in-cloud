-- Distinct existing commands: accounting cancellation is not workflow rejection,
-- and office correction is not editing one's own draft. Registration alone does
-- not enable a binding, grant a capability or rewrite any user's permissions.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
INSERT INTO private.authorization_actions
 (action_id,resource,label,area,legacy_view,legacy_edit,mutation,read_only_blocked)
VALUES
 ('can_view_giornale_lavori.8','Giornale Lavori','Annullare rapportino nei limiti dello stato',
  'Persone e formazione','canViewGiornaleLavori','canEditGiornaleLavori',true,true),
 ('can_view_giornale_lavori.9','Giornale Lavori','Correggere rapportino d’ufficio autorizzato',
  'Persone e formazione','canViewGiornaleLavori','canEditGiornaleLavori',true,true)
ON CONFLICT (action_id) DO NOTHING;
COMMIT;
