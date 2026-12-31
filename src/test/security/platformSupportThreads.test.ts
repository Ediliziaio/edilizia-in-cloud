// @vitest-environment node
import { it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

it("isola aziende, allegati e argomenti e rifiuta risposte concorrenti",async()=>{
 const pg=new PGlite();
 try {
  await pg.exec(`create role authenticated;
create role anon;
create schema auth;
create schema storage;
create table auth.users(id uuid primary key);
create table public.companies(id uuid primary key);
create type public.app_role as enum('company_admin');
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(name text,bucket_id text);
alter table storage.objects enable row level security;
grant usage on schema storage,auth to authenticated;
grant select,insert on storage.objects to authenticated;
create publication supabase_realtime;
create function auth.uid() returns uuid language sql as $$select current_setting('mock.actor')::uuid$$;
create function public.utente_bloccato() returns boolean language sql as $$select false$$;
create function public.get_user_company_id(uuid) returns uuid language sql as $$select $1$$;
create function public.e_amministratore_di(uuid) returns boolean language sql as $$select auth.uid()=$1 and right($1::text,1) in ('1','2')$$;
create function public.has_permission(uuid,text) returns boolean language sql as $$select false$$;
create function public.admin_ha_uno_di(text[]) returns boolean language sql as $$select right(auth.uid()::text,1) in ('3','4')$$;
create function public.admin_azienda_consentita(uuid) returns boolean language sql as $$select right($1::text,1)='1'$$;
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||i)::uuid from generate_series(1,4) as i;
insert into public.companies select id from auth.users;
`);
  await pg.exec(readFileSync("supabase/migrations/20291215120000_platform_support_threads.sql","utf8"));
  await pg.exec(readFileSync("supabase/migrations/20291215130000_support_queue_performance.sql","utf8"));
  await pg.exec(`set role authenticated;
set mock.actor='00000000-0000-0000-0000-000000000001';
do $test$
declare a uuid:=auth.uid(); b uuid:='00000000-0000-0000-0000-000000000002'; x uuid; y uuid; path text;
begin
x:=public.platform_support_change(a,'create',null,null,'A','Primo');
y:=public.platform_support_change(a,'create',null,null,'B','Secondo');
path:=x::text||'/'||a::text||'/esempio.png';
insert into storage.objects(name,bucket_id) values(path,'platform-support-files');
perform public.platform_support_change(a,'reply',x,1,null,'Allegato',path);
assert (select count(*)=1 from storage.objects);
begin perform public.platform_support_change(a,'resolve',x,2);raise exception 'customer resolved';exception when insufficient_privilege then null;end;
perform set_config('mock.actor',b::text,true);
assert not exists(select 1 from public.platform_support_posts);
assert not exists(select 1 from storage.objects);
begin perform public.platform_support_change(a,'reply',x,2,null,'altro');raise exception 'tenant';exception when insufficient_privilege then null;end;
perform set_config('mock.actor','00000000-0000-0000-0000-000000000003',true);
perform public.platform_support_change(a,'claim',x,2);
perform public.platform_support_change(a,'reply',x,3,null,'Risposta');
perform set_config('mock.actor','00000000-0000-0000-0000-000000000004',true);
begin perform public.platform_support_change(a,'reply',x,3,null,'Duplicato');raise exception 'duplicato';exception when others then if sqlerrm <> 'thread_changed' then raise;end if;end;
begin perform public.platform_support_change(a,'reply',x,4,null,'Collega');raise exception 'collega';exception when others then if sqlerrm <> 'already_assigned' then raise;end if;end;
perform set_config('mock.actor','00000000-0000-0000-0000-000000000003',true);
perform public.platform_support_change(a,'resolve',x,4);
perform set_config('mock.actor',a::text,true);
perform public.platform_support_change(a,'rate',x,5,null,'5');
assert (select first_response_at is not null and resolved_at is not null from public.platform_support_threads where id=x);
assert (select rating=5 from public.platform_support_threads where id=x);
perform public.platform_support_change(a,'reply',x,6,null,'Riapri');
assert (select status='open' and version=7 from public.platform_support_threads where id=x);
assert (select status='open' and version=1 from public.platform_support_threads where id=y);
assert (select count(*)=1 from public.platform_support_posts where thread_id=y);
end $test$;
`);
 }finally{await pg.close()}
},120_000);
