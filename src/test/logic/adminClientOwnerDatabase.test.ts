import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
it('isolates owners, preserves companies/tasks, rejects stale saves and records only effective changes', async () => {
 const db=new PGlite();
 const admin='00000000-0000-0000-0000-000000000001', other='00000000-0000-0000-0000-000000000002', outsider='00000000-0000-0000-0000-000000000003', company='00000000-0000-0000-0000-000000000010';
 try {
 await db.exec(`create role anon; create role authenticated; create schema auth;
 create type public.app_role as enum('super_admin');
 create table auth.users(id uuid primary key); insert into auth.users values('${admin}'),('${other}'),('${outsider}');
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
 create function public.has_role(uuid,public.app_role) returns boolean language sql stable as $$ select $1 in ('${admin}'::uuid,'${other}'::uuid) $$;
 grant usage on schema auth to authenticated;
 create table companies(id uuid primary key,deleted_at timestamptz,name text); insert into companies values('${company}',null,'Originale');
 create table cs_tasks(id int, assigned_to uuid); insert into cs_tasks values(1,'${outsider}');`);
 const sql=readFileSync('supabase/migrations/20290901620000_superadmin_client_owner.sql','utf8'); await db.exec(sql); await db.exec(sql);
 expect((await db.query('select * from admin_client_owners')).rows).toHaveLength(0);
 await db.exec(`set role authenticated; set test.uid='${outsider}'`);
 expect((await db.query('select * from admin_client_owners')).rows).toHaveLength(0);
 await expect(db.query(`select admin_client_owner_save('${company}','${admin}',0)`)).rejects.toThrow('Accesso negato');
 await db.exec(`set test.uid='${admin}'`);
 await expect(db.query(`insert into admin_client_owners(company_id) values('${company}')`)).rejects.toThrow('permission denied');
 await expect(db.query(`select admin_client_owner_save('${company}','${outsider}',0)`)).rejects.toThrow('team');
 expect((await db.query(`select admin_client_owner_save('${company}','${admin}',0) revision`)).rows).toEqual([{revision:1}]);
 await expect(db.query(`select admin_client_owner_save('${company}','${other}',0)`)).rejects.toThrow('altro operatore');
 expect((await db.query(`select admin_client_owner_save('${company}','${admin}',1) revision`)).rows).toEqual([{revision:1}]);
 expect((await db.query(`select admin_client_owner_save('${company}','${other}',1) revision`)).rows).toEqual([{revision:2}]);
 expect((await db.query(`select admin_client_owner_save('${company}',null,2) revision`)).rows).toEqual([{revision:3}]);
 await db.exec('reset role');
 expect((await db.query('select * from admin_client_owner_audit')).rows).toHaveLength(3);
 expect((await db.query('select name,deleted_at from companies')).rows).toEqual([{name:'Originale',deleted_at:null}]);
 expect((await db.query('select assigned_to from cs_tasks')).rows).toEqual([{assigned_to:outsider}]);
 await db.exec(`set role authenticated; set test.uid='${outsider}'`);
 expect((await db.query('select * from admin_client_owners')).rows).toHaveLength(0);
 await expect(db.query('select * from admin_client_owner_audit')).rejects.toThrow('permission denied');
 await db.exec(`reset role;update companies set deleted_at=now();set role authenticated;set test.uid='${admin}'`);
 await expect(db.query(`select admin_client_owner_save('${company}','${admin}',3)`)).rejects.toThrow('non disponibile');
 } finally {await db.close();}
},60_000);
