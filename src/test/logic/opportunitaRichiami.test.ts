// @vitest-environment node
import {it,expect} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {oraRoma,regolaCampo,visibili} from "@/components/opportunities/regolePopup";

it("conserva la sequenza e richiede la potenza solo quando applicabile",()=>{
 const padre={id:"p",field_type:"select",name:"Impianto esistente"};
 const figlio={id:"f",field_type:"number",name:"Potenza",anagrafica:{pipeline:"fotovoltaico",dipendeDa:padre.name,obbligatorioIn:"visita"}};
 expect(regolaCampo(figlio).pipeline).toBe("fotovoltaico");
 expect(visibili([padre,figlio],{p:"No"},"visita")).toHaveLength(1);
 expect(visibili([padre,figlio],{p:"Sì"},"visita")[1].is_required).toBe(true);
 expect(visibili([padre,figlio],{p:"Sì"},"nuovo")[1].is_required).toBe(false);
});
it("i richiami seguono la mezzanotte italiana anche in ora legale",()=>{
 expect(oraRoma(Date.parse("2026-06-30T22:15:00Z"))).toEqual(["2026-07-01","00:15"]);
 expect(oraRoma(Date.parse("2026-12-13T23:15:00Z"))).toEqual(["2026-12-14","00:15"]);
});
it("transazione del popup, conflitto, azienda errata, spostamento e chiusura",async()=>{
 const migration=readFileSync("supabase/migrations/20291213210000_esito_opportunita.sql","utf8");
 const db=new PGlite();
 try{
 await db.exec(`create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table public.profiles(id uuid,company_id uuid,first_name text,last_name text);
create table public.marketing_opportunities(id uuid,company_id uuid,contact_id uuid,deleted_at timestamptz,next_action text,next_action_date date);
create table public.call_logs(id uuid primary key,company_id uuid,contact_id uuid,user_id uuid,outcome text,notes text,started_at timestamptz,duration_sec int);
${migration}
do $$
declare c uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); id1 uuid:=gen_random_uuid(); a text;
begin
insert into profiles values(auth.uid(),c,'Elisa','Villa');
insert into marketing_opportunities values(o,c,r,null,'Preventivo',null);
a:=esito_opportunita(c,o,r,id1,'Preventivo',null,'callback','Appunto',current_date+1,'10:00',auth.uid());
assert a='Richiamare (tel) · 10:00 · Elisa Villa',a;
begin
perform esito_opportunita(c,o,r,id1,a,current_date+1,'callback','Appunto',current_date+2,'12:00',auth.uid());
assert false;
exception when unique_violation then null;end;
assert (select next_action_date from marketing_opportunities)=current_date+1;
begin
perform esito_opportunita(c,o,r,gen_random_uuid(),'old',null,'answered','',null,null,null);
assert false;
exception when raise_exception then null;end;
begin
perform esito_opportunita(gen_random_uuid(),o,r,gen_random_uuid(),a,current_date+1,'complete','',null,null,null);
assert false;
exception when raise_exception then null;end;
a:=esito_opportunita(c,o,r,gen_random_uuid(),a,current_date+1,'schedule','',current_date+2,'10:30',auth.uid());
assert (select next_action_date from marketing_opportunities)=current_date+2;
perform esito_opportunita(c,o,r,gen_random_uuid(),a,current_date+2,'complete','',null,null,null);
assert (select next_action from marketing_opportunities) is null;
assert (select count(*) from call_logs)=1;
end $$;`);
 const {rows}=await db.query("select notes from call_logs");
 expect(rows).toHaveLength(1);
 }finally{await db.close()}
},30000);
