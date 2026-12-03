\set ON_ERROR_STOP on
-- Solo un database locale sintetico, creato dal chiamante appositamente.
SELECT session_user AS qa_original_user \gset
\ir commercial-resource-database.sql
\ir ../../../supabase/migrations/20290801123100_commercial_resource_access.sql
\ir account-deletion-bootstrap.sql
CREATE FUNCTION public.qa_assert(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %',label; END IF; END $$;

SET ROLE service_role;
INSERT INTO companies(id) VALUES('00000000-0000-0000-0000-000000000001');
INSERT INTO auth.users VALUES
 ('00000000-0000-0000-0000-000000000010','admin@example.test'),
 ('00000000-0000-0000-0000-000000000011','worker@example.test');
INSERT INTO profiles(id,company_id,email) SELECT id,'00000000-0000-0000-0000-000000000001',email FROM auth.users;
INSERT INTO user_roles VALUES('00000000-0000-0000-0000-000000000010','company_admin'),
 ('00000000-0000-0000-0000-000000000011','call_center'),('00000000-0000-0000-0000-000000000011','company_staff');
INSERT INTO staff_permissions(user_id,company_id) VALUES('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001');
INSERT INTO marketing_contacts(company_id,first_name,call_center_id)
 VALUES('00000000-0000-0000-0000-000000000001','Synthetic contact','00000000-0000-0000-0000-000000000011');

-- Regressione riprodotta con l'identità di database reale usata da Auth.
SET SESSION AUTHORIZATION supabase_auth_admin;
DO $$BEGIN
 BEGIN
  DELETE FROM auth.users WHERE id='00000000-0000-0000-0000-000000000011';
  RAISE EXCEPTION 'The old guard unexpectedly allowed Auth deletion';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM <> 'Commercial source scope denied' THEN RAISE; END IF;
 END;
END $$;
SET SESSION AUTHORIZATION :"qa_original_user";
\ir ../../../supabase/migrations/20290808120000_account_azienda_cancellazione_atomica.sql
SET SESSION AUTHORIZATION supabase_auth_admin;
DELETE FROM auth.users WHERE id='00000000-0000-0000-0000-000000000011';
SET SESSION AUTHORIZATION :"qa_original_user";
SELECT qa_assert((SELECT call_center_id IS NULL FROM marketing_contacts),'Auth SET NULL succeeds after fix');

-- Lo stesso account sintetico serve a verificare il rollback della RPC.
INSERT INTO auth.users VALUES('00000000-0000-0000-0000-000000000011','worker@example.test');
INSERT INTO auth.sessions(user_id) VALUES('00000000-0000-0000-0000-000000000011');
INSERT INTO user_sessions VALUES('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001');
INSERT INTO employees(company_id,user_id) VALUES('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011');
CREATE FUNCTION auth.qa_reject_delete() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Synthetic Auth failure'; END $$;
CREATE TRIGGER qa_reject_delete BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION auth.qa_reject_delete();
SET ROLE service_role;
DO $$BEGIN
 BEGIN
  PERFORM public.elimina_account_azienda('00000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000010');
  RAISE EXCEPTION 'Expected the synthetic Auth failure';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Synthetic Auth failure' THEN RAISE; END IF;
 END;
END $$;
SELECT qa_assert((SELECT count(*)=1 FROM profiles WHERE email='worker@example.test'),'profile rollback');
SELECT qa_assert((SELECT count(*)=2 FROM user_roles WHERE user_id='00000000-0000-0000-0000-000000000011'),'roles rollback');
SELECT qa_assert((SELECT count(*)=1 FROM staff_permissions),'permissions rollback');
SELECT qa_assert((SELECT count(*)=1 FROM auth.sessions),'sessions rollback');
SELECT qa_assert((SELECT count(*)=1 FROM user_sessions),'app sessions rollback');
SELECT qa_assert((SELECT user_id IS NOT NULL FROM employees),'assignments rollback');
SELECT qa_assert((SELECT count(*)=0 FROM user_audit_log),'failed deletion has no success audit');
RESET ROLE;
DROP TRIGGER qa_reject_delete ON auth.users;
SET ROLE authenticated;
DO $$BEGIN
 BEGIN
  PERFORM public.elimina_account_azienda('00000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000010');
  RAISE EXCEPTION 'Authenticated caller unexpectedly allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
SET ROLE service_role;
SELECT qa_assert((public.elimina_account_azienda('00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000010')->>'success')::boolean,'atomic delete succeeds');
SELECT qa_assert((SELECT count(*)=0 FROM profiles WHERE email='worker@example.test'),'profile removed');
SELECT qa_assert((SELECT count(*)=0 FROM auth.users WHERE email='worker@example.test'),'email released');
INSERT INTO auth.users VALUES('00000000-0000-0000-0000-000000000099','worker@example.test');
SELECT qa_assert((SELECT count(*)=1 FROM auth.users WHERE email='worker@example.test'),'same email can be recreated');
SELECT qa_assert((SELECT count(*)=1 FROM user_audit_log WHERE action='user_deleted'),'successful deletion audited once');
SELECT 'PASS: original Auth failure, real Auth role, atomic rollback, denied client and same-email recreation' AS result;
