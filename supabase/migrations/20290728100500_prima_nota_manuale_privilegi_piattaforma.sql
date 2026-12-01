-- FORWARD FIX PROPOSTO: sola RPC pubblica, nessun cambiamento ai corpi/owner o ai dati.
-- Ordine: dopo20290728100000(base), prima20290728101000(attivazione).
-- Le default privileges di supabase_admin sullo schema public aggiungono EXECUTE a postgres.
-- Base revoca PUBLIC/anon/authenticated/service_role; il grant non-owner postgres resta.
-- In produzione ownerpostgres con ACL pulite: no-op assoluto, nessuna REVOKE/DDL.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $normalizza$
DECLARE
 p oid:=to_regprocedure('public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean)');
 owner_id oid; auth_id oid:='authenticated'::regrole; postgres_id oid:='postgres'::regrole;
 extra_postgres integer:=0; expected integer; definition_before text;
BEGIN
 IF p IS NULL OR md5(pg_get_functiondef(p)) IS DISTINCT FROM '91516ddd82bd88d2cc2ef685464a146a'
 THEN RAISE EXCEPTION 'Corpo RPC manuale sconosciuto o assente: nessuna normalizzazione' USING ERRCODE='55000'; END IF;
 SELECT proowner INTO owner_id FROM pg_proc WHERE oid=p;
 IF pg_get_userbyid(owner_id) IS DISTINCT FROM current_user
 THEN RAISE EXCEPTION 'Owner RPC diverso dall''operatore: nessuna normalizzazione' USING ERRCODE='55000'; END IF;
 -- Accetta l'unico grant infrastrutturale documentato, non qualsiasi ruolo privilegiato.
 IF pg_get_userbyid(owner_id)='supabase_admin' THEN
  SELECT count(*) INTO extra_postgres FROM pg_proc f
   CROSS JOIN LATERAL aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
   WHERE f.oid=p AND a.grantee=postgres_id AND a.grantee<>f.proowner;
 END IF;
 expected:=2+extra_postgres; -- Solo owner e authenticated, piu l'eventuale grant riconosciuto.
 IF extra_postgres>1
  OR(SELECT count(*) FROM pg_proc f CROSS JOIN LATERAL aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE f.oid=p)<>expected
  OR EXISTS(SELECT 1 FROM pg_proc f CROSS JOIN LATERAL aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
   WHERE f.oid=p AND(a.privilege_type<>'EXECUTE' OR a.grantor<>owner_id OR a.is_grantable
    OR NOT(a.grantee=owner_id OR a.grantee=auth_id OR(extra_postgres=1 AND a.grantee=postgres_id))))
 THEN RAISE EXCEPTION 'ACL RPC manuale non previste: nessuna normalizzazione' USING ERRCODE='55000'; END IF;
 definition_before:=pg_get_functiondef(p);
 IF extra_postgres=1 THEN
  REVOKE EXECUTE ON FUNCTION public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean) FROM postgres;
 END IF;
 -- Postcondizioni identiche a prescindere dal ruolo che ha eseguito la prima installazione.
 IF pg_get_functiondef(p) IS DISTINCT FROM definition_before
  OR(SELECT proowner FROM pg_proc WHERE oid=p) IS DISTINCT FROM owner_id
  OR(SELECT count(*) FROM pg_proc f CROSS JOIN LATERAL aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE f.oid=p)<>2
  OR EXISTS(SELECT 1 FROM pg_proc f CROSS JOIN LATERAL aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
   WHERE f.oid=p AND(a.privilege_type<>'EXECUTE' OR a.grantor<>owner_id OR a.is_grantable OR a.grantee NOT IN(owner_id,auth_id)))
 THEN RAISE EXCEPTION 'Normalizzazione RPC non conforme: rollback totale' USING ERRCODE='55000'; END IF;
END $normalizza$;
COMMIT;
