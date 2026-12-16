import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const sql=fs.readFileSync('supabase/migrations/20291215170000_admin_directory_v2.sql','utf8');
try{
await db.exec(`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql as 'select null::uuid';
create function is_super_admin(uuid) returns boolean language sql as 'select true';
create table auth.users(id uuid primary key,email varchar,last_sign_in_at timestamptz);
create table profiles(id uuid primary key,company_id uuid,email text,first_name text,last_name text,phone text,is_blocked boolean,locked_until timestamptz,failed_login_count int,block_reason text,created_at timestamptz);
create table companies(id uuid primary key,name text);
create table user_roles(user_id uuid,role text);
create table multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz);
create table company_tags(company_id uuid,tag text);
create table admin_audit_log(target_type text,target_id text,action text,created_at timestamptz);
create table user_sessions(id uuid default gen_random_uuid(),user_id uuid,company_id uuid,last_active_at timestamptz,is_active boolean,ip_address inet,device_type text,browser text,os text,started_at timestamptz,revoked_by uuid,revoke_reason text);
insert into companies values(md5('a')::uuid,'A'),(md5('b')::uuid,'B');
`);
await db.exec(sql);
for(const n of [50,1000,10000]){
await db.exec(`truncate auth.users,profiles;
insert into auth.users select md5(i::text)::uuid,i||'@example.invalid',now()-interval '2 days' from generate_series(1,${n}) i;
insert into profiles(id,first_name,last_name,company_id,phone,locked_until) select id,'Prova','Demo',md5('a')::uuid,'333 123',case when email='1@example.invalid' then now()+interval '1 hour' end from auth.users where email<>'2@example.invalid';`);
await db.exec("analyze auth.users; analyze profiles");const t=performance.now();
const query=async (args='')=>(await db.query('select * from admin_directory_v2('+args+')')).rows;
assert.equal(Number((await query())[0].totale),n-1);
assert.equal(Number((await query("p_stato=>'attivi'"))[0].totale),n-2);
assert.equal((await query("p_stato=>'bloccati'"))[0].bloccato,true);
assert.equal((await query("p_scope=>'missing'")).length,1);
assert.equal((await query("p_search=>'333123'")).length,Math.min(n-1,50));
console.log(n,Math.round(performance.now()-t),'ms / 5 queries');
}
await db.exec(`insert into multi_company_access values(md5('1')::uuid,md5('b')::uuid,'active',null),(md5('3')::uuid,md5('b')::uuid,'active',now()-interval '1 day');
insert into user_sessions(user_id,is_active,last_active_at) select md5('1')::uuid,true,now() from generate_series(1,21);`);
assert.equal((await db.query("select * from admin_directory_v2(p_company_id=>md5('b')::uuid,p_scope=>'shared')")).rows.length,1);
assert.equal((await db.query("select * from admin_directory_v2(p_company_id=>md5('b')::uuid,p_scope=>'primary')")).rows.length,0);
assert.equal((await db.query("select * from admin_directory_v2(p_search=>'%')")).rows.length,0);
assert.equal((await db.query("select * from admin_directory_v2(p_search=>'demo prova',p_limit=>100)")).rows.length,100);
const overview=(await db.query('select admin_accounts_overview_v2() o')).rows[0].o;
assert.equal(overview.companies.find(c=>c.name==='B').shared,1);
assert.equal(overview.companies.find(c=>!c.id).accounts,0);
assert.equal((await db.query("select admin_directory_detail(md5('1')::uuid,20) o")).rows[0].o.sessions.length,1);
await db.exec("create or replace function is_super_admin(uuid) returns boolean language sql as 'select false'");
await assert.rejects(db.query('select * from admin_directory_v2()'),/riservato/);
console.log("ok");
}catch(e){console.error(e.message,e.detail,e.position);process.exitCode=1}finally{await db.close()}
