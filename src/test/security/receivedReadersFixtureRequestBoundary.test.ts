// La fixture full-history simula più richieste in una sola transazione rollback.
// Usa il memo nativo esatto, non una sostituzione del motore di autorizzazione.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, expect, it } from "vitest";
let db: PGlite;
const uid="fa130000-0000-4000-a000-000000000012", company="fa130000-0000-4000-a000-000000000001";
beforeAll(async()=>{
 db=new PGlite();await db.exec(`create role authenticated;create schema auth;create function auth.uid()returns uuid language sql stable as $$select '${uid}'::uuid$$;
 create type public.app_role as enum('company_admin');create function public.has_role(uuid,public.app_role)returns boolean language sql stable as $$select false$$;
 create table profiles(id uuid,company_id uuid);create table multi_company_access(user_id uuid,status text,expires_at timestamptz,access_role text,company_id uuid);
 create table staff_permissions(user_id uuid,company_id uuid,can_view_costs boolean);
 insert into staff_permissions values('${uid}','${company}',false);
 create table company_costs(company_id uuid);insert into company_costs values('${company}');
 alter table company_costs enable row level security;grant select on company_costs to authenticated;grant usage on schema auth to authenticated;`);
 const source=readFileSync('supabase/migrations/20290801130400_aziende_con_permesso_una_volta_per_richiesta.sql','utf8');const start=source.indexOf('create or replace function public.aziende_con_permesso');await db.exec(source.slice(start,source.indexOf('$function$;',start)+12));
 await db.exec("create policy costs on company_costs for select to authenticated using(company_id=any(public.aziende_con_permesso('can_view_costs')))");
},30000);
afterAll(async()=>db?.close());
const count=async()=>Number((await db.query<{n:number}>('select count(*)::int n from company_costs')).rows[0].n);
it('riproduce il falso diniego della vecchia fixture: upgrade nello stesso memo transazionale resta invisibile',async()=>{
 await db.exec('begin;set local role authenticated');try{
 expect(await count()).toBe(0);await db.exec('reset role;update staff_permissions set can_view_costs=true;set local role authenticated');expect(await count()).toBe(0);
 }finally{await db.exec('rollback');}
});
it('rollback della sola fase readonly simula la richiesta successiva senza setter cache né grant aggiunti',async()=>{
 await db.exec('begin;savepoint prior_read;set local role authenticated');try{
 expect(await count()).toBe(0);
 await db.exec('reset role;rollback to savepoint prior_read;release savepoint prior_read;update staff_permissions set can_view_costs=true;set local role authenticated');
 expect(await count()).toBe(1);
 }finally{await db.exec('rollback');}
});
