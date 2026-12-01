-- Rollback solo prima dell'uso. Non elimina documenti, ricevute o file.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $rollback_computo$
DECLARE presenti integer;verificate integer;
BEGIN
 SELECT count(*) FILTER(WHERE p.oid IS NOT NULL),count(*) FILTER(WHERE p.oid IS NOT NULL AND md5(p.prosrc)=e.hash
   AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND NOT p.prosecdef
   AND p.prorettype='jsonb'::regtype AND p.proconfig=ARRAY['search_path=""']
   AND p.provolatile=CASE WHEN e.stabile THEN 's'::"char" ELSE 'v'::"char" END
   AND (SELECT count(*) FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))))=2
   AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
    WHERE a.privilege_type<>'EXECUTE' OR a.is_grantable OR a.grantor<>p.proowner
     OR a.grantee NOT IN(p.proowner,(SELECT oid FROM pg_roles WHERE rolname='authenticated')))) INTO presenti,verificate
 FROM(VALUES ('private.computo_importazione_istantanea(uuid,uuid)','7941ec8469c9c54815799e425fd8daca',true),
  ('public.computo_importa_commessa_atomico(uuid,uuid,uuid,jsonb,jsonb,uuid,timestamptz)','21f70a63ab1bce408675bc2586db7c06',false))e(firma,hash,stabile) LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.firma);
 IF presenti=0 THEN RETURN; END IF;
 IF presenti<>2 OR verificate<>2 THEN RAISE EXCEPTION 'Rollback computo: override o stato parziale, nessuna modifica' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM public.computo_uploads WHERE raw_extracted_json ? '_importazione_commessa_v1') THEN
  RAISE EXCEPTION 'Importazione gia utilizzata: preservare le ricevute e le funzioni; disabilitare la nuova UI senza riattivare il salvataggio non atomico' USING ERRCODE='55000';
 END IF;
 DROP FUNCTION public.computo_importa_commessa_atomico(uuid,uuid,uuid,jsonb,jsonb,uuid,timestamptz);
 DROP FUNCTION private.computo_importazione_istantanea(uuid,uuid);
END $rollback_computo$;
COMMIT;
