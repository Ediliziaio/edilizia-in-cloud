import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect,it } from "vitest";
it("sincronizza solo le persone collegate nella stessa azienda e preserva WhatsApp",async()=>{
 const db=new PGlite();
 const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222";
 try{
 await db.exec(`create role authenticated;create role anon;create schema auth;
 create function auth.uid() returns uuid language sql as $$select null::uuid$$;
 create function auth.role() returns text language sql as $$select 'authenticated'::text$$;
 create function public.e_amministratore_di(uuid) returns boolean language sql as $$select $1='${a}'::uuid$$;
 create table profiles(id uuid,company_id uuid,phone text);
 create table employees(id uuid,company_id uuid,user_id uuid,phone text,phone_whatsapp text);
 create table hr_profili(id uuid,company_id uuid,user_id uuid,employee_id uuid,telefono text,updated_at timestamptz);
 insert into profiles values('${a}','${a}','prima');
 insert into employees values('${a}','${a}','${a}',null,'dedicato');
 insert into hr_profili values('${a}','${a}','${a}','${a}',null),('${b}','${b}','${a}',null,'altra');
 `);
 await db.exec(readFileSync("supabase/migrations/20291214151902_telefono_personale.sql","utf8"));
 const check=async (tel:string|null)=>{
 const {rows}=await db.query(`select p.phone,h.telefono,e.phone as operaio,e.phone_whatsapp from profiles p join hr_profili h on h.company_id=p.company_id join employees e on e.id=h.employee_id`);
 expect(rows).toEqual([{phone:tel,telefono:tel,operaio:tel,phone_whatsapp:"dedicato"}]);
 };
 expect((await db.query(`select telefono from hr_profili where id='${a}'`)).rows).toEqual([{telefono:"prima"}]);
 await db.exec("update profiles set phone='da utenti'");
 await check("da utenti");
 await db.exec(`update hr_profili set telefono='da HR' where id='${a}'`);
 await check("da HR");
 await db.exec("update employees set phone='da operaio'");
 await check("da operaio");
 await db.exec("update profiles set phone=null");
 await check(null);
 expect((await db.query(`select telefono from hr_profili where id='${b}'`)).rows).toEqual([{telefono:"altra"}]);
 await db.exec(`insert into profiles values('${b}','${a}','nuovo'); insert into hr_profili values('${b}','${a}','${b}',null,null)`);
 expect((await db.query(`select telefono from hr_profili where user_id='${b}'`)).rows).toEqual([{telefono:"nuovo"}]);
 }finally{await db.close()}
});
