-- Contatti CRM: registrazione delle sei azioni con comandi veri (1,2,3,4,5,7).
-- Le funzioni di idoneità e di delega c'erano (20290914021000) ma nessuna riga
-- del catalogo le usava: un «consenti» non si sarebbe potuto salvare, né
-- delegare. Qui solo il collegamento; binding_ready resta al rilascio.
-- La 6 (esportare) ha la sua strada e non è toccata.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
UPDATE private.authorization_actions
   SET scope_options=ARRAY['legacy','company','branch','assigned','own'],
       grant_check='private.authorization_crm_grant_eligible(uuid,uuid,text)'::regprocedure,
       delegable=true,
       delegation_check='private.authorization_crm_contacts_capacity(uuid,text)'::regprocedure
 WHERE action_id IN('can_view_marketing_contacts.1','can_view_marketing_contacts.2','can_view_marketing_contacts.3',
                    'can_view_marketing_contacts.4','can_view_marketing_contacts.5','can_view_marketing_contacts.7');
DO $check$BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_marketing_contacts.%' AND delegation_check IS NOT NULL)<>6
 THEN RAISE EXCEPTION 'CRM contacts registration incomplete';END IF;
END $check$;
COMMIT;
