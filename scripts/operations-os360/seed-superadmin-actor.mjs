/** Superadmin sintetico, solo per il laboratorio nativo isolato (rete none, 127.0.0.1:8086). */
import assert from 'node:assert/strict';
import {writeFileSync,chmodSync} from 'node:fs';
import {PRIVATE,loadNativeRuntime,assertNativeIsolation,nativeSql,nativeSession} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const q=value=>"'"+String(value).replaceAll("'","''")+"'";
const a={key:'superadmin',id:'d2000000-0000-4000-a000-000000001920',email:'os360-superadmin@example.invalid',label:'Superadmin · locale'};
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';
DO $guard$ BEGIN IF EXISTS(SELECT 1 FROM auth.users WHERE id=${q(a.id)} AND email IS DISTINCT FROM ${q(a.email)}) THEN RAISE EXCEPTION 'Synthetic identity collision';END IF;END $guard$;
INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,email_change,email_change_token_new,recovery_token,is_anonymous,is_sso_user)
VALUES('00000000-0000-0000-0000-000000000000',${q(a.id)},'authenticated','authenticated',${q(a.email)},extensions.crypt(${q(v.actorPassword)},extensions.gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','',false,false) ON CONFLICT(id)DO NOTHING;
INSERT INTO auth.identities(id,user_id,provider_id,identity_data,provider,created_at,updated_at)SELECT gen_random_uuid(),${q(a.id)},${q(a.id)},jsonb_build_object('sub',${q(a.id)},'email',${q(a.email)},'email_verified',true),'email',now(),now() WHERE NOT EXISTS(SELECT 1 FROM auth.identities WHERE user_id=${q(a.id)} AND provider='email');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES(${q(a.id)},NULL,'Superadmin','Locale',${q(a.email)},false)ON CONFLICT(id)DO NOTHING;
INSERT INTO public.user_roles(user_id,role)VALUES(${q(a.id)},'super_admin')ON CONFLICT DO NOTHING;
COMMIT;`);
if(!v.actors.some(x=>x.id===a.id))v.actors.push({key:a.key,id:a.id,role:'super_admin',label:a.label,company_id:null,email:a.email,route:'/admin'});
writeFileSync(PRIVATE,JSON.stringify(v,null,2),{mode:0o600});chmodSync(PRIVATE,0o600);
const session=await nativeSession(v,a.key);assert.equal(session.user.id,a.id);
console.log(JSON.stringify({syntheticOnly:true,actor:a.key,nativeLoginVerified:true}));
