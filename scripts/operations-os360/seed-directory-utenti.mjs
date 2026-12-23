/** Directory utenti sintetica per il laboratorio isolato: 40 aziende e 300 persone. `--rimuovi` le toglie. */
import {loadNativeRuntime,assertNativeIsolation,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const AZ="'d3a00000-0000-4000-a000-'",UT="'d3b00000-0000-4000-a000-'";
// Trigger spenti: righe di sola lettura per la pagina, senza notifiche, crediti o cartelle.
const inizio="BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='40s';SET LOCAL session_replication_role=replica;";
const rimuovi=`DELETE FROM public.multi_company_access WHERE user_id::text LIKE 'd3b00000-%';DELETE FROM public.login_lock_resets WHERE company_id::text LIKE 'd3a00000-%';DELETE FROM public.login_attempts WHERE email LIKE 'persona\\_%@example.invalid';DELETE FROM public.user_sessions WHERE user_id::text LIKE 'd3b00000-%';DELETE FROM public.user_roles WHERE user_id::text LIKE 'd3b00000-%';
DELETE FROM public.profiles WHERE id::text LIKE 'd3b00000-%';DELETE FROM auth.sessions WHERE user_id::text LIKE 'd3b00000-%';DELETE FROM auth.users WHERE id::text LIKE 'd3b00000-%' AND email LIKE '%@example.invalid';
DELETE FROM public.company_health_scores WHERE company_id::text LIKE 'd3a00000-%';DELETE FROM public.company_tags WHERE company_id::text LIKE 'd3a00000-%';DELETE FROM public.companies WHERE id::text LIKE 'd3a00000-%';`;
const crea=`
INSERT INTO public.companies(id,name,email,status,lockout_duration_minutes,sector) SELECT (${AZ}||lpad(g::text,12,'0'))::uuid,
 CASE WHEN g=1 THEN 'Consorzio Nazionale Costruzioni Generali e Ristrutturazioni Integrate Società Cooperativa a r.l.' ELSE 'Impresa di prova '||lpad(g::text,2,'0') END,
 'impresa'||g||'@example.invalid','active',1440,(SELECT sector FROM public.companies WHERE id='d2000000-0000-4000-a000-000000000002') FROM generate_series(1,40) g;
-- Piani, stati e pagamenti diversi: senza, l'elenco clienti mostra colonne vuote.
UPDATE public.companies c SET created_at=now()-(v.g*17)*interval '1 day',
 status=(CASE WHEN v.g%10=3 THEN 'trial' WHEN v.g%13=5 THEN 'suspended' WHEN v.g%17=6 THEN 'expired' ELSE 'active' END),
 trial_ends_at=CASE WHEN v.g%10=3 THEN now()+(v.g-14)*interval '1 day' END,
 payment_method=CASE WHEN v.g%4=0 THEN 'comped' WHEN v.g%4=1 THEN 'none' ELSE 'bonifico' END,
 subscription_plan_id=CASE WHEN v.g%9=0 THEN NULL ELSE (SELECT p.id FROM public.subscription_plans p WHERE p.is_active AND p.name=(ARRAY['Starter','Pro','Enterprise','Pro — Offerta Clienti','Free'])[1+v.g%5] LIMIT 1) END
 FROM (SELECT g,(${AZ}||lpad(g::text,12,'0'))::uuid id FROM generate_series(1,40) g) v WHERE c.id=v.id;
INSERT INTO public.company_health_scores(company_id,score,health) SELECT (${AZ}||lpad(g::text,12,'0'))::uuid,(g*37)%100,CASE WHEN (g*37)%100>=60 THEN 'healthy' WHEN (g*37)%100>=30 THEN 'at_risk' ELSE 'critical' END FROM generate_series(1,36) g
 ON CONFLICT(company_id) DO UPDATE SET score=EXCLUDED.score,health=EXCLUDED.health;
INSERT INTO public.company_tags(company_id,tag) SELECT (${AZ}||lpad(g::text,12,'0'))::uuid,'Gruppo: Prova Nord' FROM generate_series(1,5) g;
INSERT INTO auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,last_sign_in_at,confirmation_token,email_change,email_change_token_new,recovery_token,is_anonymous,is_sso_user)
 SELECT '00000000-0000-0000-0000-000000000000',(${UT}||lpad(g::text,12,'0'))::uuid,'authenticated','authenticated','persona_'||g||'@example.invalid',now(),'{}','{}',now()-g*interval '1 day',now(),
 CASE WHEN g%9=0 THEN NULL ELSE now()-(g%80)*interval '1 day' END,'','','','',false,false FROM generate_series(1,300) g;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,phone,is_blocked,block_reason,blocked_at,created_at)
 SELECT (${UT}||lpad(g::text,12,'0'))::uuid,CASE WHEN g%37=0 THEN NULL ELSE (${AZ}||lpad((1+g%40)::text,12,'0'))::uuid END,
 CASE WHEN g%31=0 THEN '' WHEN g=2 THEN 'Massimiliano Alessandro Bartolomeo' ELSE (ARRAY['Anna','Bruno','Carla','Dario','Elena','Fabio','Giulia'])[1+g%7] END,
 CASE WHEN g%31=0 THEN '' WHEN g=2 THEN 'della Rovere Santacroce di Montefeltro' ELSE (ARRAY['Bianchi','Conti','De Luca','Esposito','Ferri'])[1+g%5]||' '||g END,
 'persona_'||g||'@example.invalid',CASE WHEN g%3=0 THEN NULL ELSE '+39 000 '||lpad(g::text,6,'0') END,g%25=1,CASE WHEN g%25=1 THEN 'Collaborazione terminata' END,CASE WHEN g%25=1 THEN now() END,
 now()-g*interval '1 day' FROM generate_series(1,300) g;
INSERT INTO public.multi_company_access(user_id,company_id,access_role,status) SELECT (${UT}||lpad('3',12,'0'))::uuid,(${AZ}||lpad(g::text,12,'0'))::uuid,'company_admin',CASE WHEN g=2 THEN 'suspended' ELSE 'active' END FROM generate_series(1,2) g;
-- Blocchi e tentativi nascono come quelli veri: da login_attempts, per rete.
INSERT INTO public.login_attempts(email,ip_address,success,failure_reason,created_at) SELECT 'persona_'||g||'@example.invalid','203.0.113.7',false,'invalid_credentials',now()-t*interval '1 minute'
 FROM generate_series(1,300) g,generate_series(1,5) t WHERE g%40=3 OR (g%20=4 AND t<=2);
INSERT INTO public.user_roles(user_id,role) SELECT (${UT}||lpad(g::text,12,'0'))::uuid,((ARRAY['company_admin','company_staff','worker','salesperson','customer'])[1+g%5])::public.app_role FROM generate_series(1,300) g;
INSERT INTO public.user_roles(user_id,role) SELECT (${UT}||lpad(g::text,12,'0'))::uuid,r::public.app_role FROM generate_series(5,300,25) g,unnest(ARRAY['salesperson','accountant','multi_company_user']) r;
INSERT INTO public.user_sessions(user_id,company_id,browser,os,device_type,started_at,last_active_at,is_active)
 SELECT p.id,p.company_id,CASE WHEN s=1 THEN 'Chrome' END,CASE WHEN s=1 THEN 'macOS' END,CASE WHEN s=1 THEN 'desktop' END,now()-interval '3 hours',now()-s*interval '20 minutes',true
 FROM public.profiles p,generate_series(1,2) s WHERE p.id::text LIKE 'd3b00000-%' AND p.company_id IS NOT NULL AND right(p.id::text,2)::int BETWEEN 10 AND 15 AND NOT p.is_blocked;`;
nativeSql(v,inizio+rimuovi+(process.argv.includes('--rimuovi')?'':crea)+'COMMIT;');
console.log(JSON.stringify({syntheticOnly:true,utenti:nativeSql(v,"SELECT count(*) FROM auth.users;"),aziende:nativeSql(v,"SELECT count(*) FROM public.companies;")}));
