// @vitest-environment node
import {it,expect} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
it("visita unica, annullamento atomico e firma ripetibile",async()=>{
 const db=new PGlite();
 const [az,p,i,r]=[1,2,3,4].map(n=>"'00000000-0000-0000-0000-00000000000"+n+"'");
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql as 'select gen_random_uuid()';
 create type ticket_status as enum ('programmato','in_lavorazione','risolto','chiuso','annullato','da_fatturare','preventivo_rifiutato');
 create table staff_permissions(company_id uuid,user_id uuid);
 create table piani_manutenzione(id uuid primary key,company_id uuid,impianto_id uuid,attivo boolean,prossima_scadenza date,titolo text);
 create table impianti_cliente(id uuid,company_id uuid,customer_id uuid,attivo boolean);
 create table tickets(id uuid primary key default gen_random_uuid(),company_id uuid,customer_id uuid,subject text,tipo text,status ticket_status,priority text,assigned_to uuid,impianto_id uuid,data_intervento_prevista timestamptz,data_intervento_effettiva timestamptz,updated_at timestamptz);
 create table rapportini_intervento(id uuid,company_id uuid,ticket_id uuid,stato text,firma_tecnico_url text,impianto_id uuid,materiali_usati jsonb,firmato_tecnico_at timestamptz,note_chiusura text,ore_lavoro_effettive numeric,coordinatore_gps jsonb,stato_chiusura text);
 insert into piani_manutenzione values(${p},${az},${i},true,current_date,'Filtro');
 insert into impianti_cliente values(${i},${az},gen_random_uuid(),true);
 alter table piani_manutenzione add column ultima_esecuzione date, add column frequenza_tipo text, add column frequenza_giorni integer default 1,add column tecnico_preferito uuid;
 create table esecuzioni_manutenzione(id uuid primary key,piano_id uuid,tecnico_id uuid,data_esecuzione date,esito text,note text);
 alter table esecuzioni_manutenzione add constraint offline check(false);`);
 const originale=readFileSync("supabase/migrations/20290502081800_piano_manutenzione_impianto.sql","utf8");
 const start=originale.indexOf("CREATE OR REPLACE FUNCTION public.manutenzione_registra_esecuzione(");
 await db.exec(originale.slice(start,originale.indexOf("$$;",start)+3));
 await db.exec(readFileSync("supabase/migrations/20291215230101_visite_assistenza.sql","utf8"));
 await db.exec(readFileSync("supabase/migrations/20291215230102_cadenza_manutenzioni.sql","utf8"));
 const plan=`select pianifica_visita(${az},${p},now()+interval '1 day',null,current_date) as id`;
 const res=await db.query<{id:string}>(plan);
 expect((await db.query(plan)).rows).toEqual(res.rows);
 const ticket="'"+res.rows[0].id+"'";
 await db.exec(`insert into rapportini_intervento(id,company_id,ticket_id,stato) values(${r},${az},${ticket},'bozza')`);
 const firma=`select firma_visita(${az},${ticket},${r},true,${p},'{"firma_tecnico_url":"firma"}')`;
 await expect(db.query(firma)).rejects.toThrow("offline");
 const stato="select status,stato from tickets cross join rapportini_intervento";
 expect((await db.query(stato)).rows).toEqual([{status:"programmato",stato:"bozza"}]);
 await db.exec("alter table esecuzioni_manutenzione drop constraint offline");
 await db.query(firma);await db.query(firma);
 expect((await db.query(stato)).rows).toEqual([{status:"risolto",stato:"firmato"}]);
 expect((await db.query("select prossima_scadenza-ultima_esecuzione as giorni from piani_manutenzione")).rows).toEqual([{giorni:1}]);
 for(const [tipo,data,attesa] of [["mensile","2028-01-31","2028-02-29"],["trimestrale","2027-11-30","2028-02-29"],["semestrale","2027-08-31","2028-02-29"],["annuale","2028-02-29","2029-02-28"]]){
   await db.exec(`update piani_manutenzione set ultima_esecuzione=null,frequenza_giorni=null,frequenza_tipo='${tipo}';
   select manutenzione_registra_esecuzione(${p},${i},gen_random_uuid(),'${data}')`);
   expect((await db.query("select prossima_scadenza::text as data from piani_manutenzione")).rows).toEqual([{data:attesa}]);
 }
 }finally{await db.close()}
},120_000);
