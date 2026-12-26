-- Disposable complete-history replay ONLY. Synthetic identities. Always rollback.
-- «Non consentire» spegne davvero il modulo anche sul server (20300131040000), e toglierlo rimette tutto com'era.
BEGIN;
SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='120s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af400000-0000-4000-a000-000000000001','Switch laboratory','switch@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af400000-0000-4000-a000-000000000010','switch-admin@example.test'),('af400000-0000-4000-a000-000000000011','switch-staff@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT id,'af400000-0000-4000-a000-000000000001','Synthetic','User',email,false FROM auth.users WHERE email LIKE 'switch-%@example.test';
INSERT INTO public.user_roles(user_id,role) VALUES('af400000-0000-4000-a000-000000000010','company_admin'),('af400000-0000-4000-a000-000000000011','company_staff');
INSERT INTO private.commercial_access_serialization(company_id) VALUES('af400000-0000-4000-a000-000000000001');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati)
 VALUES('af400000-0000-4000-a000-000000000011','af400000-0000-4000-a000-000000000001',false,true);
DO $accendi$
DECLARE s text;
BEGIN
 SELECT string_agg(quote_ident(attname)||'=true',',') INTO s FROM pg_attribute WHERE attrelid='public.staff_permissions'::regclass
  AND attname ~ '^can_' AND atttypid='boolean'::regtype AND NOT attisdropped;
 EXECUTE 'UPDATE public.staff_permissions SET '||s||' WHERE user_id=''af400000-0000-4000-a000-000000000011''';
END $accendi$;
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true;
SET LOCAL request.headers='{"x-azienda-scheda":"af400000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af400000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af400000-0000-4000-a000-000000000010","role":"authenticated"}';

CREATE FUNCTION pg_temp.riga() RETURNS jsonb LANGUAGE sql AS $f$
 SELECT to_jsonb(s)-ARRAY['updated_at','action_permissions','action_permissions_revision'] FROM public.staff_permissions s
 WHERE user_id='af400000-0000-4000-a000-000000000011' $f$;
CREATE FUNCTION pg_temp.salva(_azioni text[],_decisione text,_vecchi jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE r bigint;esito jsonb;regole jsonb;
BEGIN
 SELECT action_permissions_revision INTO r FROM public.staff_permissions WHERE user_id='af400000-0000-4000-a000-000000000011';
 SELECT coalesce(jsonb_object_agg(a.action_id,jsonb_build_object('decision',_decisione,'scope',a.scope_options[1])),'{}') INTO regole
 FROM private.authorization_actions a WHERE a.action_id=ANY(_azioni);
 SET LOCAL ROLE authenticated;
 esito:=public.authorization_save_user('af400000-0000-4000-a000-000000000001','af400000-0000-4000-a000-000000000011',r,_vecchi,regole);
 RESET ROLE;RETURN esito;
END $f$;

-- 1. Modulo per modulo: tutto negato spegne i suoi interruttori, e solo quelli; tolto il divieto la riga è identica.
DO $moduli$
DECLARE prima jsonb:=pg_temp.riga();ora jsonb;m record;accesi text;altri text;n int:=0;scheda jsonb;
BEGIN
 FOR m IN SELECT legacy_view vista,array_agg(action_id) azioni,array_agg(DISTINCT lower(regexp_replace(x,'([A-Z])','_\1','g'))) chiavi
  FROM private.authorization_actions CROSS JOIN LATERAL unnest(ARRAY[legacy_view,legacy_edit]) x
  WHERE legacy_view IS NOT NULL AND x IS NOT NULL GROUP BY 1 ORDER BY 1 LOOP
  scheda:=pg_temp.salva(m.azioni,'deny');ora:=pg_temp.riga();n:=n+1;
  SELECT string_agg(k,',') INTO accesi FROM unnest(m.chiavi) k WHERE ora->>k IS DISTINCT FROM 'false';
  IF accesi IS NOT NULL THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_ACCESO % : %',m.vista,accesi;END IF;
  SELECT string_agg(key,',') INTO altri FROM jsonb_each(prima) WHERE key<>'action_permissions_sospesi' AND value IS DISTINCT FROM ora->key
   AND NOT key=ANY(m.chiavi) AND NOT(m.vista='canViewAutomazioni' AND key='can_view_marketing_automations');
  IF altri IS NOT NULL THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_DI_TROPPO % : %',m.vista,altri;END IF;
  -- La scheda dell'amministratore continua a mostrare la sua scelta.
  IF EXISTS(SELECT 1 FROM unnest(m.chiavi) k WHERE scheda->'permissions'->>k IS DISTINCT FROM 'true') THEN
   RAISE EXCEPTION 'EIC_INTERRUTTORE_SCHEDA %',m.vista;END IF;
  PERFORM pg_temp.salva(m.azioni,'inherit');
  IF pg_temp.riga() IS DISTINCT FROM prima THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_NON_TORNA %',m.vista;END IF;
 END LOOP;
 IF n<55 THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_POCHI_MODULI %',n;END IF;
END $moduli$;

-- 2. Tutto negato: resta acceso solo ciò che il catalogo dichiara di non governare. Una voce nuova qui va motivata.
DO $tutto$
DECLARE prima jsonb:=pg_temp.riga();accesi text;tutte text[];
BEGIN
 SELECT array_agg(action_id) INTO tutte FROM private.authorization_actions;
 PERFORM pg_temp.salva(tutte,'deny');
 SELECT string_agg(key,',' ORDER BY key) INTO accesi FROM jsonb_each(pg_temp.riga()) WHERE key LIKE 'can\_%' AND value='true'::jsonb;
 -- can_approve_orders: approvazione ordini, senza attività nel catalogo. can_view_messaggi_esterni: funzione tolta.
 IF accesi IS DISTINCT FROM 'can_approve_orders,can_view_messaggi_esterni' THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_SFUGGITO %',accesi;END IF;
 PERFORM pg_temp.salva(tutte,'inherit');
 IF pg_temp.riga() IS DISTINCT FROM prima THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_TUTTO_NON_TORNA';END IF;
END $tutto$;

-- 3. Le scelte fatte mentre il divieto vale non si perdono e non riaprono niente.
DO $scelte$
DECLARE prima jsonb:=pg_temp.riga();ora jsonb;ids text[]:=ARRAY['can_view_orders.1'];
BEGIN
 -- la consultazione da sola toglie visione e modifica
 PERFORM pg_temp.salva(ids,'deny');ora:=pg_temp.riga();
 IF ora->>'can_view_orders'<>'false' OR ora->>'can_edit_orders'<>'false' THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_CONSULTAZIONE';END IF;
 -- chi riaccende dalla vecchia scheda non scavalca il divieto
 SET LOCAL ROLE authenticated;
 UPDATE public.staff_permissions SET can_view_orders=true,can_edit_orders=true WHERE user_id='af400000-0000-4000-a000-000000000011';
 RESET ROLE;ora:=pg_temp.riga();
 IF ora->>'can_view_orders'<>'false' OR ora->>'can_edit_orders'<>'false' THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_SCAVALCATO';END IF;
 PERFORM pg_temp.salva(ids,'inherit');
 IF pg_temp.riga() IS DISTINCT FROM prima THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_RIACCESO_PERSO';END IF;
 -- spento dall'amministratore durante il divieto: resta spento anche dopo
 PERFORM pg_temp.salva(ids,'deny');PERFORM pg_temp.salva(NULL,'deny','{"can_view_orders":false}');PERFORM pg_temp.salva(ids,'inherit');ora:=pg_temp.riga();
 IF ora->>'can_view_orders'<>'false' OR ora->>'can_edit_orders'<>'false' THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_RIAPERTO_DA_SOLO %',ora;END IF;
 PERFORM pg_temp.salva(NULL,'deny','{"can_view_orders":true,"can_edit_orders":true}');
 -- spento a mano nello stesso momento in cui il divieto sparisce: resta spento
 PERFORM pg_temp.salva(ids,'deny');
 UPDATE public.staff_permissions SET can_edit_orders=false,action_permissions=NULL WHERE user_id='af400000-0000-4000-a000-000000000011';ora:=pg_temp.riga();
 IF ora->>'can_view_orders'<>'true' OR ora->>'can_edit_orders'<>'false' THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_SPENTO_A_MANO %',ora;END IF;
 PERFORM pg_temp.salva(NULL,'deny','{"can_edit_orders":true}');
 -- la vecchia scheda salva tutte le colonne: ciò che conferma spento resta spento
 PERFORM pg_temp.salva(ids,'deny');SET LOCAL ROLE authenticated;
 UPDATE public.staff_permissions SET can_view_orders=false,can_edit_orders=false WHERE user_id='af400000-0000-4000-a000-000000000011';
 RESET ROLE;PERFORM pg_temp.salva(ids,'inherit');ora:=pg_temp.riga();
 IF ora->>'can_view_orders'<>'false' OR ora->>'can_edit_orders'<>'false' OR ora->>'can_view_costs'<>'true' THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_VECCHIA_SCHEDA %',ora;END IF;
 PERFORM pg_temp.salva(NULL,'deny','{"can_view_orders":true,"can_edit_orders":true}');
 -- ogni interruttore ha il suo controllo: una colonna can_* nuova va aggiunta
 IF EXISTS(SELECT 1 FROM pg_attribute a WHERE attrelid='public.staff_permissions'::regclass AND attname ~ '^can_' AND atttypid='boolean'::regtype AND NOT attisdropped
  AND NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=a.attrelid AND t.tgname='zx_spento_'||a.attname)) THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_SENZA_CONTROLLO';END IF;
 -- la sola lettura messa durante il divieto resta
 PERFORM pg_temp.salva(ids,'deny');PERFORM pg_temp.salva(NULL,'deny','{"sola_lettura":true}');PERFORM pg_temp.salva(ids,'inherit');ora:=pg_temp.riga();
 IF ora->>'can_view_orders'<>'true' OR ora->>'can_edit_orders'<>'false' THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_SOLA_LETTURA %',ora;END IF;
END $scelte$;

-- 4. Un divieto non accende: chi non aveva il permesso non lo riceve togliendo il divieto.
DO $mai$
DECLARE ora jsonb;
BEGIN
 PERFORM pg_temp.salva(NULL,'deny','{"can_view_costs":false}');
 PERFORM pg_temp.salva(ARRAY['can_view_costs.1'],'deny');PERFORM pg_temp.salva(ARRAY['can_view_costs.1'],'inherit');ora:=pg_temp.riga();
 IF ora->>'can_view_costs'<>'false' THEN RAISE EXCEPTION 'EIC_INTERRUTTORE_REGALATO';END IF;
END $mai$;
ROLLBACK;
