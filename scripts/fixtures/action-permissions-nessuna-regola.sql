-- Disposable complete-history replay ONLY. Synthetic identities and data. Always rollback.
--
-- «Nessuna regola = tutto come prima», sullo schema vero. I trigger zz_authorization_* del
-- «nega» girano BEFORE su ogni scrittura: se uno avesse un difetto su una tabella reale
-- (colonna che non c'è, cast sbagliato, funzione mancante), fermerebbe le scritture di tutti,
-- titolari compresi, anche senza nessuna regola salvata. I test pglite usano tabelle
-- ricostruite; qui si usano quelle vere.
--
-- Per ogni tabella con un trigger zz_authorization_*: si lasciano accesi solo i trigger del «nega»
-- (zz_authorization_* e authorization_*; gli altri trigger utente si spengono, i vincoli restano), e una dipendente con tutti i permessi nativi e
-- nessuna regola, poi un servizio senza utente, inseriscono una riga, cambiano ogni colonna una alla volta e la
-- cancellano. Un errore d'integrità (classe 23: NOT NULL, CHECK, chiave esterna, unicità)
-- arriva DOPO i trigger BEFORE ed è ammesso; qualunque altro errore è un difetto del trigger.
BEGIN;
SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='120s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af390000-0000-4000-a000-000000000001','No-rule laboratory','no-rule@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af390000-0000-4000-a000-000000000010','no-rule-staff@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af390000-0000-4000-a000-000000000010','af390000-0000-4000-a000-000000000001','Synthetic','Staff','no-rule-staff@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af390000-0000-4000-a000-000000000010','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati)
 VALUES('af390000-0000-4000-a000-000000000010','af390000-0000-4000-a000-000000000001',false,true);
-- La dipendente ha tutti i permessi nativi (ogni can_* acceso, non in sola lettura) e nessuna
-- regola per azione: chi oggi è autorizzato deve poter fare esattamente quello che fa oggi.
DO $permessi_nativi$
DECLARE c text;
BEGIN
 FOR c IN SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='staff_permissions'
  AND data_type='boolean' AND column_name LIKE 'can\_%' LOOP
  EXECUTE format('UPDATE public.staff_permissions SET %I=true WHERE user_id=''af390000-0000-4000-a000-000000000010''',c);
 END LOOP;
 UPDATE public.staff_permissions SET sola_lettura=false WHERE user_id='af390000-0000-4000-a000-000000000010';
END $permessi_nativi$;
SET LOCAL session_replication_role=origin;

CREATE TEMP TABLE nessuna_regola_esiti(tabella text,attore text,operazione text,sqlstate text,messaggio text) ON COMMIT DROP;
CREATE TEMP TABLE nessuna_regola_copertura(tabella text,attore text,operazione text) ON COMMIT DROP;

-- Valore sintetico per tipo: n=0 il primo, n=1 un altro. NULL = tipo non gestito.
CREATE FUNCTION pg_temp.valore(_tipo oid,_colonna text,n int) RETURNS text LANGUAGE plpgsql STABLE AS $v$
DECLARE base oid:=_tipo;t text;etichetta text;
BEGIN
 SELECT CASE WHEN typtype='d' THEN typbasetype ELSE oid END INTO base FROM pg_type WHERE oid=_tipo;
 IF EXISTS(SELECT 1 FROM pg_type WHERE oid=base AND typtype='e') THEN
  SELECT enumlabel INTO etichetta FROM pg_enum WHERE enumtypid=base ORDER BY enumsortorder OFFSET least(n,(SELECT count(*)-1 FROM pg_enum WHERE enumtypid=base)) LIMIT 1;
  RETURN quote_literal(etichetta)||'::'||_tipo::regtype::text;END IF;
 IF EXISTS(SELECT 1 FROM pg_type WHERE oid=base AND typcategory='A') THEN RETURN '''{}''::'||_tipo::regtype::text;END IF;
 t:=format_type(base,NULL);
 IF _colonna='company_id' AND t='uuid' THEN RETURN '''af390000-0000-4000-a000-000000000001''::uuid';END IF;
 RETURN CASE
  WHEN t='uuid' THEN 'gen_random_uuid()'
  WHEN t IN('text','character varying','character','citext','name') THEN quote_literal(CASE n WHEN 0 THEN 'x' ELSE 'y' END)
  WHEN t IN('integer','bigint','smallint','numeric','real','double precision') THEN n::text
  WHEN t='boolean' THEN CASE n WHEN 0 THEN 'false' ELSE 'true' END
  WHEN t='date' THEN 'current_date+'||n
  WHEN t LIKE 'timestamp%' THEN 'now()+interval '''||n||' hour'''
  WHEN t LIKE 'time%' THEN '''0'||n||':00''::time'
  WHEN t IN('jsonb','json') THEN CASE n WHEN 0 THEN '''{}''' ELSE '''{"a":1}''' END||'::'||t
  WHEN t='interval' THEN ''''||n||' hour''::interval'
  WHEN t='inet' THEN '''127.0.0.'||(n+1)||''''
  WHEN t='bytea' THEN '''\x0'||n||'''::bytea'
  ELSE NULL END;
END $v$;

DO $nessuna_regola$
DECLARE tab record;col record;attore record;cols text[];vals text[];ok boolean;riga text;v text;ss text;msg text;
 chiave text;inserita boolean;ruolo text;
BEGIN
 FOR tab IN SELECT DISTINCT c.oid,c.relname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND t.tgname LIKE 'zz\_authorization\_%' AND NOT t.tgisinternal ORDER BY c.relname LOOP
  EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER',tab.relname);
  -- Molti trigger hanno WHEN (current_user='authenticated'): senza il ruolo vero non scattano e la prova
  -- direbbe OK senza averli eseguiti. Permessi di tabella e righe si aprono: qui si provano solo i trigger.
  EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY',tab.relname);
  EXECUTE format('GRANT ALL ON public.%I TO authenticated,service_role',tab.relname);
  -- Restano accesi tutti i trigger del «nega»: quelli di riga zz_authorization_* e quelli che li
  -- accompagnano (authorization_*, es. il contesto per istruzione dei QR).
  FOR col IN SELECT tgname FROM pg_trigger WHERE tgrelid=tab.oid AND NOT tgisinternal
   AND (tgname LIKE 'zz\_authorization\_%' OR tgname LIKE 'authorization\_%') LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER %I',tab.relname,col.tgname);END LOOP;
  -- Colonne scrivibili: niente generate, niente identity ALWAYS, niente sistema.
  cols:='{}';vals:='{}';
  FOR col IN SELECT a.attname,a.atttypid,a.attnotnull,a.atthasdef FROM pg_attribute a
   WHERE a.attrelid=tab.oid AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated='' AND a.attidentity<>'a' ORDER BY a.attnum LOOP
   v:=pg_temp.valore(col.atttypid,col.attname,0);
   IF v IS NOT NULL AND(col.attnotnull AND NOT col.atthasdef OR col.attname IN('company_id','user_id','created_by'))THEN
    cols:=cols||quote_ident(col.attname);
    vals:=vals||CASE WHEN col.attname IN('user_id','created_by')AND format_type(col.atttypid,NULL)='uuid'
     THEN '''af390000-0000-4000-a000-000000000010''::uuid' ELSE v END;END IF;
  END LOOP;
  chiave:=(SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
   WHERE i.indrelid=tab.oid AND i.indisprimary AND i.indnkeyatts=1);
  FOR attore IN SELECT * FROM(VALUES('dipendente','{"sub":"af390000-0000-4000-a000-000000000010","role":"authenticated"}','af390000-0000-4000-a000-000000000010'),
   ('servizio','{"role":"service_role"}',''))x(nome,claims,sub) LOOP
   ruolo:=CASE attore.nome WHEN 'servizio' THEN 'service_role' ELSE 'authenticated' END;
   PERFORM set_config('request.jwt.claims',attore.claims,true);
   PERFORM set_config('request.jwt.claim.sub',attore.sub,true);
   PERFORM set_config('request.jwt.claim.role',CASE attore.nome WHEN 'servizio' THEN 'service_role' ELSE 'authenticated' END,true);
   -- 1. Inserimento con i trigger del «nega» accesi.
   inserita:=false;riga:=NULL;
   BEGIN
    EXECUTE format('SET LOCAL ROLE %I',ruolo);
    EXECUTE format('INSERT INTO public.%I(%s) VALUES(%s) RETURNING %s',tab.relname,array_to_string(cols,','),array_to_string(vals,','),
     coalesce(quote_ident(chiave)||'::text','NULL::text')) INTO riga;
    RESET ROLE;
    inserita:=true;INSERT INTO nessuna_regola_copertura VALUES(tab.relname,attore.nome,'insert');
   EXCEPTION WHEN integrity_constraint_violation THEN INSERT INTO nessuna_regola_copertura VALUES(tab.relname,attore.nome,'insert-fino-ai-vincoli');
    WHEN OTHERS THEN GET STACKED DIAGNOSTICS ss=RETURNED_SQLSTATE,msg=MESSAGE_TEXT;
     INSERT INTO nessuna_regola_esiti VALUES(tab.relname,attore.nome,'insert',ss,msg);
   END;
   -- Se il vincolo ha fermato l'inserimento, la riga per modifiche e cancellazione nasce coi trigger spenti.
   IF NOT inserita AND chiave IS NOT NULL THEN
    BEGIN
     EXECUTE 'SET LOCAL session_replication_role=replica';
     EXECUTE format('INSERT INTO public.%I(%s) VALUES(%s) RETURNING %I::text',tab.relname,array_to_string(cols,','),array_to_string(vals,','),chiave) INTO riga;
     EXECUTE 'SET LOCAL session_replication_role=origin';
    EXCEPTION WHEN OTHERS THEN EXECUTE 'SET LOCAL session_replication_role=origin';riga:=NULL;END;
   END IF;
   IF riga IS NULL OR chiave IS NULL THEN CONTINUE;END IF;
   -- 2. Ogni colonna cambiata da sola, poi un aggiornamento che non cambia niente.
   FOR col IN SELECT a.attname,a.atttypid FROM pg_attribute a
    WHERE a.attrelid=tab.oid AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated='' AND a.attidentity<>'a' AND a.attname<>chiave ORDER BY a.attnum LOOP
    v:=pg_temp.valore(col.atttypid,col.attname,1);
    IF v IS NULL THEN CONTINUE;END IF;
    BEGIN
     EXECUTE format('SET LOCAL ROLE %I',ruolo);
     EXECUTE format('UPDATE public.%I SET %I=%s WHERE %I::text=$1',tab.relname,col.attname,v,chiave) USING riga;
     RESET ROLE;
     INSERT INTO nessuna_regola_copertura VALUES(tab.relname,attore.nome,'update '||col.attname);
    EXCEPTION WHEN integrity_constraint_violation THEN NULL;
     WHEN OTHERS THEN GET STACKED DIAGNOSTICS ss=RETURNED_SQLSTATE,msg=MESSAGE_TEXT;
      INSERT INTO nessuna_regola_esiti VALUES(tab.relname,attore.nome,'update '||col.attname,ss,msg);
    END;
   END LOOP;
   -- 3. Cancellazione.
   BEGIN
    EXECUTE format('SET LOCAL ROLE %I',ruolo);
    EXECUTE format('DELETE FROM public.%I WHERE %I::text=$1',tab.relname,chiave) USING riga;
    RESET ROLE;
    INSERT INTO nessuna_regola_copertura VALUES(tab.relname,attore.nome,'delete');
   EXCEPTION WHEN integrity_constraint_violation THEN NULL;
    WHEN OTHERS THEN GET STACKED DIAGNOSTICS ss=RETURNED_SQLSTATE,msg=MESSAGE_TEXT;
     INSERT INTO nessuna_regola_esiti VALUES(tab.relname,attore.nome,'delete',ss,msg);
   END;
  END LOOP;
 END LOOP;
END $nessuna_regola$;

DO $nessuna_regola_esito$
DECLARE tabelle int;difetti text;senza_scritture text;
BEGIN
 SELECT count(DISTINCT c.relname) INTO tabelle FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  WHERE t.tgname LIKE 'zz\_authorization\_%' AND c.relnamespace='public'::regnamespace;
 -- Eccezione voluta: una bozza email non passa da una persona a un'altra. L'app non lo fa mai.
 DELETE FROM nessuna_regola_esiti WHERE tabella='email_outbox' AND operazione='update user_id' AND messaggio='Email draft identity cannot change';
 SELECT string_agg(format('%s(%s×%s) %s',tabella,n,sqlstate,left(messaggio,70)),' | ' ORDER BY tabella)
  INTO difetti FROM(SELECT tabella,sqlstate,min(messaggio) messaggio,count(*) n FROM nessuna_regola_esiti GROUP BY 1,2)d;
 IF difetti IS NOT NULL THEN RAISE EXCEPTION 'EIC_NESSUNA_REGOLA_BLOCCA: %',left(difetti,1500);END IF;
 -- Ogni tabella deve aver fatto girare il trigger almeno sull'inserimento, per entrambi gli attori.
 SELECT string_agg(DISTINCT c.relname,',') INTO senza_scritture FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  WHERE t.tgname LIKE 'zz\_authorization\_%' AND c.relnamespace='public'::regnamespace
   AND (SELECT count(DISTINCT attore) FROM nessuna_regola_copertura k WHERE k.tabella=c.relname AND k.operazione LIKE 'insert%')<2;
 IF senza_scritture IS NOT NULL THEN RAISE EXCEPTION 'EIC_NESSUNA_REGOLA_NON_PROVATA: %',senza_scritture;END IF;
 IF tabelle<30 THEN RAISE EXCEPTION 'EIC_NESSUNA_REGOLA_TROPPO_POCHE: %',tabelle;END IF;
 RAISE NOTICE 'EIC_NESSUNA_REGOLA_OK tabelle=% modifiche=% cancellazioni=%',tabelle,
  (SELECT count(*) FROM nessuna_regola_copertura WHERE operazione LIKE 'update %'),
  (SELECT count(*) FROM nessuna_regola_copertura WHERE operazione='delete');
END $nessuna_regola_esito$;
ROLLBACK;
