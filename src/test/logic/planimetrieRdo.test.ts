// @vitest-environment node
import {it,expect} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";

it("RDO transazionale, separazione azienda, versione e riapertura senza duplicati",async()=>{
 const db=new PGlite();
 const azienda="a0000000-0000-4000-8000-000000000001";
 const commessa="b0000000-0000-4000-8000-000000000001";
 const pianta="c0000000-0000-4000-8000-000000000001";
 try{
 await db.exec(`
 create role authenticated; create role anon; create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${azienda}'::uuid$$;
 create function get_my_company_id() returns uuid language sql as $$select current_setting('test.azienda')::uuid$$;
 create function has_permission(uuid,text) returns boolean language sql as $$select current_setting('test.permesso')='on'$$;
 create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
 create function utente_bloccato() returns boolean language sql as $$select false$$;
 create table orders(id uuid,company_id uuid);
 create table planimetrie(id uuid,company_id uuid,order_id uuid,versione_corrente integer,deleted_at timestamptz,stato text);
 create table planimetrie_versioni(planimetria_id uuid,company_id uuid,numero integer,documento jsonb);
 create table supplier_rfqs(id uuid primary key,company_id uuid,order_id uuid,titolo text,created_by uuid);
 create table supplier_rfq_items(company_id uuid,rfq_id uuid references supplier_rfqs(id),descrizione text check(descrizione<>'fallisci'),quantita numeric(14,3),unita_misura text,sku text,posizione integer);
 insert into orders values ('${commessa}','${azienda}');
 insert into planimetrie values ('${pianta}','${azienda}','${commessa}',2,null,'bozza');
 insert into planimetrie_versioni values ('${pianta}','${azienda}',2,'{"livelli":[{"fatto":{"locali":[{"id":"altro"}]},"proposte":[]},{"proposte":[{"id":"A","locali":[{"id":"bagno"},{"id":"sala"}]}]}]}');
 grant usage on schema auth to authenticated;
 grant select,update on planimetrie to authenticated;
 grant select on orders,planimetrie_versioni to authenticated;
 grant select,insert on supplier_rfqs,supplier_rfq_items to authenticated;`);
 await db.exec(readFileSync("supabase/migrations/20291213235803_planimetria_richiesta_materiali.sql","utf8"));
 await db.exec(`set role authenticated; set test.azienda='${azienda}';set test.permesso='on'`);
 const righe=[{descrizione:"Rovere",quantita:27.5,unita:"m²",sku:"R1"},{descrizione:"Colla",quantita:8,unita:"kg",sku:""}];
 const crea=(v=2,locali=["bagno","sala"],voci=righe)=>db.query<{id:string}>(
  "select planimetria_crea_rdo($1,$2,'A',$3,$4,$5) id",[pianta,v,commessa,locali,JSON.stringify(voci)]);
 const id=(await crea()).rows[0].id;
 expect((await crea(2,["sala","bagno"],[...righe].reverse())).rows[0].id).toBe(id);
 expect((await db.query("select descrizione,sku,quantita::text from supplier_rfq_items order by posizione")).rows)
   .toEqual([{descrizione:"Rovere",sku:"R1",quantita:"27.500"},{descrizione:"Colla",sku:null,quantita:"8.000"}]);
 await expect(crea(1)).rejects.toThrow(/versione/);
 await expect(crea(2,["altro"])).rejects.toThrow(/ambienti/);
 await expect(crea(2,["bagno"],[{...righe[0],quantita:-1}])).rejects.toThrow(/quantità/);
 await expect(crea(2,["bagno"],[righe[0],{...righe[1],descrizione:"fallisci"}])).rejects.toThrow();
 expect((await db.query("select id from supplier_rfqs")).rows).toEqual([{id}]);
 await db.exec("set test.permesso='off'");
 await expect(crea()).rejects.toThrow(/Acquisti/);
 await db.exec("set test.permesso='on';set test.azienda='d0000000-0000-4000-8000-000000000001'");
 await expect(crea()).rejects.toThrow(/Commessa/);
 }finally{await db.close()}
},30000);
