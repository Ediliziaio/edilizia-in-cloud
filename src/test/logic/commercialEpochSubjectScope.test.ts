import {afterAll,beforeAll,beforeEach,expect,it} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {isOtherStaffPermissionRevision} from '@/lib/commercial/revision';
let db:PGlite;
const C='10000000-0000-4000-a000-000000000001',D='10000000-0000-4000-a000-000000000002',U='10000000-0000-4000-a000-000000000003',V='10000000-0000-4000-a000-000000000004';
beforeAll(async()=>{
 db=new PGlite();await db.exec(`
 create schema private;
 create table public.companies(id uuid primary key);
 create table public.profiles(id uuid primary key,company_id uuid);
 create table public.multi_company_access(user_id uuid,company_id uuid);
 create table public.staff_permissions(user_id uuid primary key,company_id uuid,allowed boolean default true);
 create table public.teams(id uuid primary key,company_id uuid);
 create table public.commercial_access_revisions(company_id uuid primary key references public.companies(id),revision bigint not null default 0,updated_at timestamptz not null default now());
 `);
 // Replay the real shared UUID dependency, then the actual additive migration.
 const original=readFileSync('supabase/migrations/20290801123100_commercial_resource_access.sql','utf8');
 const uuid=original.match(/CREATE FUNCTION private\.commercial_uuid\(p_value text\)[\s\S]*?END \$\$;/)![0];await db.exec(uuid);
 await db.exec('begin;'+readFileSync(process.env.COMMERCIAL_EPOCH_SCOPE_MIGRATION??'supabase/migrations/20290808140000_commercial_epoch_subject_scope.sql','utf8')+'commit;');
 await db.exec(`create trigger commercial_membership_epoch after insert or update or delete on public.staff_permissions for each row execute function private.commercial_epoch_changed();
 create trigger commercial_membership_epoch after insert or update or delete on public.teams for each row execute function private.commercial_epoch_changed();`);
},60000);
afterAll(async()=>db?.close());
beforeEach(async()=>{await db.exec(`truncate public.commercial_access_revisions,public.staff_permissions,public.teams,public.profiles,public.multi_company_access,public.companies cascade;
 insert into public.companies values('${C}'),('${D}');insert into public.profiles values('${U}','${C}'),('${V}','${C}');`);});
async function revision(company=C){return (await db.query<{revision:number;affected_user_id:string|null;affected_revision:number|null;company_id:string}>('select * from public.commercial_access_revisions where company_id=$1',[company])).rows[0];}
const insertStaff=()=>db.exec(`insert into public.staff_permissions(user_id,company_id)values('${U}','${C}')`);
it('keeps staff INSERT and DELETE global; scopes only an UPDATE with immutable target',async()=>{
 await insertStaff();expect(await revision()).toMatchObject({revision:1,affected_user_id:null,affected_revision:null});
 await db.exec(`update public.staff_permissions set allowed=false where user_id='${U}'`);expect(await revision()).toMatchObject({revision:2,affected_user_id:U,affected_revision:2});
 await db.exec(`delete from public.staff_permissions where user_id='${U}'`);expect(await revision()).toMatchObject({revision:3,affected_user_id:null,affected_revision:null});
});
it('clears scope when the staff user_id changes',async()=>{
 await insertStaff();await db.exec(`update public.staff_permissions set allowed=false where user_id='${U}';update public.staff_permissions set user_id='${V}' where user_id='${U}'`);
 expect(await revision()).toMatchObject({revision:3,affected_user_id:null,affected_revision:null});
});
it('clears scope for both affected companies when company_id changes',async()=>{
 await insertStaff();await db.exec(`update public.staff_permissions set allowed=false where user_id='${U}';update public.staff_permissions set company_id='${D}' where user_id='${U}'`);
 expect(await revision()).toMatchObject({revision:3,affected_user_id:null,affected_revision:null});expect(await revision(D)).toMatchObject({revision:1,affected_user_id:null,affected_revision:null});
});
it('a global writer increment cannot reuse the previous other-user scope',async()=>{
 await insertStaff();await db.exec(`update public.staff_permissions set allowed=false where user_id='${U}'`);const scoped=await revision();
 expect(isOtherStaffPermissionRevision(scoped,{companyId:C,userId:V,revision:1},C,V)).toBe(true);
 // Exactly the existing resource-policy/feature writer contract: only increment revision.
 await db.exec(`update public.commercial_access_revisions set revision=revision+1,updated_at=now() where company_id='${C}'`);const global=await revision();
 expect(global).toMatchObject({revision:3,affected_user_id:U,affected_revision:2});expect(isOtherStaffPermissionRevision(global,{companyId:C,userId:V,revision:2},C,V)).toBe(false);
});
it('two missed staff revisions and team updates retain the global fence',async()=>{
 await insertStaff();await db.exec(`update public.staff_permissions set allowed=false where user_id='${U}';update public.staff_permissions set allowed=true where user_id='${U}'`);
 expect(isOtherStaffPermissionRevision(await revision(),{companyId:C,userId:V,revision:1},C,V)).toBe(false);
 await db.exec(`insert into public.teams(id,company_id)values('${V}','${C}')`);expect(await revision()).toMatchObject({revision:4,affected_user_id:null,affected_revision:null});
});
it('does not scope an unrelated company reached through multi-company membership',async()=>{
 await db.exec(`insert into public.multi_company_access values('${U}','${D}')`);await insertStaff();await db.exec(`update public.staff_permissions set allowed=false where user_id='${U}'`);
 expect(await revision()).toMatchObject({revision:2,affected_user_id:U,affected_revision:2});expect(await revision(D)).toMatchObject({revision:2,affected_user_id:null,affected_revision:null});
});
