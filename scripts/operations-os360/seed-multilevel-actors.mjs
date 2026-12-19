/** Additional identities for native, isolated, synthetic ordered-approval tests only. */
import assert from 'node:assert/strict';
import {writeFileSync,chmodSync} from 'node:fs';
import {PRIVATE,loadNativeRuntime,assertNativeIsolation,nativeSql,nativeSession} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const company='d2000000-0000-4000-a000-000000000002';assert.equal(v.companyId,company);
const q=value=>"'"+String(value).replaceAll("'","''")+"'";
const specs=[{key:'approver2',id:'d2000000-0000-4000-a000-000000001910',name:'Secondo amministratore',label:'Approvatore 2 · locale'}, {key:'approver3',id:'d2000000-0000-4000-a000-000000001911',name:'Terzo amministratore',label:'Approvatore 3 · locale'}];
let sql="BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';";
for(const a of specs){const email=`os360-${a.key}@example.invalid`;sql+=`DO $guard$ BEGIN IF EXISTS(SELECT 1 FROM public.profiles WHERE id=${q(a.id)} AND company_id IS DISTINCT FROM ${q(company)}::uuid) OR EXISTS(SELECT 1 FROM auth.users WHERE id=${q(a.id)} AND email IS DISTINCT FROM ${q(email)}) THEN RAISE EXCEPTION 'Synthetic identity collision';END IF;END $guard$;
INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,email_change,email_change_token_new,recovery_token,is_anonymous,is_sso_user)
VALUES('00000000-0000-0000-0000-000000000000',${q(a.id)},'authenticated','authenticated',${q(email)},extensions.crypt(${q(v.actorPassword)},extensions.gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','',false,false) ON CONFLICT(id)DO NOTHING;
INSERT INTO auth.identities(id,user_id,provider_id,identity_data,provider,created_at,updated_at)SELECT gen_random_uuid(),${q(a.id)},${q(a.id)},jsonb_build_object('sub',${q(a.id)},'email',${q(email)},'email_verified',true),'email',now(),now() WHERE NOT EXISTS(SELECT 1 FROM auth.identities WHERE user_id=${q(a.id)} AND provider='email');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES(${q(a.id)},${q(company)},${q(a.name)},'Locale',${q(email)},false)ON CONFLICT(id)DO NOTHING;
INSERT INTO public.user_roles(user_id,role)VALUES(${q(a.id)},'company_admin')ON CONFLICT DO NOTHING;`;
}
nativeSql(v,sql+'COMMIT;');
for(const a of specs){if(!v.actors.some(actor=>actor.id===a.id))v.actors.push({key:a.key,id:a.id,role:'company_admin',label:a.label,company_id:company,email:`os360-${a.key}@example.invalid`,route:'/azienda/marketing/automazioni/'+v.flowId});}
writeFileSync(PRIVATE,JSON.stringify(v,null,2),{mode:0o600});chmodSync(PRIVATE,0o600);
for(const a of specs){const session=await nativeSession(v,a.key);assert.equal(session.user.id,a.id);}
console.log(JSON.stringify({syntheticOnly:true,companyId:company,actors:specs.map(({key,id})=>({key,id})),nativeLoginsVerified:true}));
