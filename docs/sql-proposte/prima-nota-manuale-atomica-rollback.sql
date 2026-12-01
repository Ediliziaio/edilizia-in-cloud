-- Rollback protetto del SOLO lotto nuovo. Non elimina mai ricevute o PN.
-- Dopo la prima registrazione confermata usare una correzione forward: togliere le guardie
-- renderebbe modificabile la ricevuta e aggirabile il tombstone. Il rollback in quel caso rifiuta.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
DECLARE spec record; proc oid; owner_id oid; auth_id oid; service_id oid; expected integer;
BEGIN
 LOCK TABLE public.prima_nota_entries,public.invoice_payments,public.prima_nota_cancellazioni IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE payment_payload->>'origine'='prima_nota_manuale_v1')
  OR EXISTS(SELECT 1 FROM public.prima_nota_cancellazioni WHERE snapshot->'payment_payload'->>'origine'='prima_nota_manuale_v1')
 THEN RAISE EXCEPTION 'Esistono ricevute manuali confermate: rollback non consentito, serve correzione forward' USING ERRCODE='55000'; END IF;
 auth_id:='authenticated'::regrole; service_id:='service_role'::regrole;
 FOR spec IN SELECT * FROM(VALUES
 ('public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean)','91516ddd82bd88d2cc2ef685464a146a',true,false),
 ('private.prima_nota_manuale_access(uuid)','562756d26ee2f28fdc50d5797c4595e3',true,false),
 ('private.prima_nota_manuale_archivia()','2ce2d56673665f846ea96d2e73228c12',false,false),
 ('private.prima_nota_manuale_coerenza()','5e578f844671078e10d2b44245366cab',false,false),
 ('private.prima_nota_manuale_controllo(uuid,jsonb)','dfab2e1aeb57a976b50ad75f4a460f83',true,false),
 ('private.prima_nota_manuale_dati(jsonb)','db4cac3badd07f10ea1442eea4a2cde3',true,false),
 ('private.prima_nota_manuale_guard()','632801d8288ea1083d09cb90555bfb31',false,false),
 ('private.prima_nota_manuale_incasso()','09c4976a63d1457dabb20a9ab66202c2',false,false),
 ('private.prima_nota_manuale_legacy_protetta()','e8785b5993cef52218c984cf770f9771',true,true),
 ('private.prima_nota_manuale_valida(uuid,jsonb)','550f96293d269b3d8f703410898a6fda',true,false)
 ) f(signature,fingerprint,authenticated_exec,service_exec) LOOP
  proc:=to_regprocedure(spec.signature);
  IF proc IS NULL OR(md5(pg_get_functiondef(proc)) IS DISTINCT FROM spec.fingerprint
   AND NOT(spec.signature='private.prima_nota_manuale_legacy_protetta()'
    AND md5(pg_get_functiondef(proc)) IN ('e8785b5993cef52218c984cf770f9771','2eb93a8b53abdecfb203d504f3170e0b')))
  THEN RAISE EXCEPTION 'Corpo funzione sconosciuto o assente: %',spec.signature USING ERRCODE='55000'; END IF;
  SELECT proowner INTO owner_id FROM pg_proc WHERE oid=proc;
  expected:=1+(CASE WHEN spec.authenticated_exec THEN 1 ELSE 0 END)+(CASE WHEN spec.service_exec THEN 1 ELSE 0 END);
  IF pg_get_userbyid(owner_id) IS DISTINCT FROM current_user
   OR(SELECT count(*) FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=proc)<>expected
   OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=proc
     AND(a.privilege_type<>'EXECUTE' OR a.grantor<>owner_id OR a.is_grantable
       OR NOT(a.grantee=owner_id OR(spec.authenticated_exec AND a.grantee=auth_id) OR(spec.service_exec AND a.grantee=service_id))))
  THEN RAISE EXCEPTION 'Owner/ACL cambiati per %',spec.signature USING ERRCODE='55000'; END IF;
 END LOOP;
 FOR spec IN SELECT * FROM(VALUES
 ('public.invoice_payments','prima_nota_manuale_coerenza','461d086aaff2acbc30370c88e4b735b1'),
 ('public.prima_nota_entries','b_prima_nota_manuale_archivia','fe3f74a32faaedfd6ad9db04191d9d10'),
 ('public.prima_nota_entries','b_prima_nota_manuale_guard','cccfff93944a6f9cfd6c03f9766447e6'),
 ('public.prima_nota_entries','prima_nota_manuale_coerenza','d7577eea31de372c0ff577268a610c4b'),
 ('public.prima_nota_entries','z_prima_nota_manuale_incasso','389a138423b8a6b579269a9c6274d8f3')
 ) f(relation,name,fingerprint) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=to_regclass(spec.relation) AND t.tgname=spec.name
    AND NOT t.tgisinternal AND t.tgenabled='O' AND md5(pg_get_triggerdef(t.oid,false))=spec.fingerprint)
  THEN RAISE EXCEPTION 'Trigger sconosciuto o alterato: %.%',spec.relation,spec.name USING ERRCODE='55000'; END IF;
 END LOOP;
END $guard$;
DROP TRIGGER prima_nota_manuale_coerenza ON public.invoice_payments;
DROP TRIGGER prima_nota_manuale_coerenza ON public.prima_nota_entries;
DROP TRIGGER z_prima_nota_manuale_incasso ON public.prima_nota_entries;
DROP TRIGGER b_prima_nota_manuale_archivia ON public.prima_nota_entries;
DROP TRIGGER b_prima_nota_manuale_guard ON public.prima_nota_entries;
DROP FUNCTION public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean);
DROP FUNCTION private.prima_nota_manuale_coerenza();
DROP FUNCTION private.prima_nota_manuale_incasso();
DROP FUNCTION private.prima_nota_manuale_archivia();
DROP FUNCTION private.prima_nota_manuale_guard();
DROP FUNCTION private.prima_nota_manuale_legacy_protetta();
DROP FUNCTION private.prima_nota_manuale_valida(uuid,jsonb);
DROP FUNCTION private.prima_nota_manuale_controllo(uuid,jsonb);
DROP FUNCTION private.prima_nota_manuale_dati(jsonb);
DROP FUNCTION private.prima_nota_manuale_access(uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
