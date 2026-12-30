import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("commenti vincolati a visibilità, versione, autore e permesso di modifica",async()=>{
 const db=new PGlite();
 const id="00000000-0000-4000-a000-000000000001";
 try {
  await db.exec(`
   create role anon;
   create role authenticated;
   create schema auth;
   grant usage on schema auth to authenticated;
   create function auth.uid() returns uuid language sql as $$select '${id}'::uuid$$;
   create function get_my_company_id() returns uuid language sql as $$select current_setting('app.azienda')::uuid$$;
   create function utente_sola_lettura(uuid) returns boolean language sql as $$select current_setting('app.lettura')::boolean$$;
   create function commercial_ancestor_access(uuid,jsonb,text) returns boolean language sql as $$select true$$;
   create table planimetrie(id uuid primary key,company_id uuid,versione_corrente integer,deleted_at timestamp);
   grant select on planimetrie to authenticated;
   insert into planimetrie values ('${id}','${id}',1,null);
  `);
  const sql=readFileSync("supabase/migrations/20300202112000_planimetrie_commenti_realtime.sql","utf8");
  await db.exec(sql);
  await db.exec(sql);
  const scrivi=(n:number)=>db.exec(`insert into planimetrie_commenti(planimetria_id,versione,contesto,testo) values ('${id}',${n},'Piano 1','Misurare')`);
  await db.exec(`set role authenticated; set app.azienda='${id}';set app.lettura=false`);
  await scrivi(1);
  expect((await db.query("select autore from planimetrie_commenti")).rows).toEqual([{autore:id}]);
  await expect(scrivi(2)).rejects.toThrow(/row-level/);
  await expect(db.exec("update planimetrie_commenti set testo='Altro'")).rejects.toThrow(/permission/);
  await db.exec("set app.lettura=true");
  await expect(scrivi(1)).rejects.toThrow(/row-level/);
  await db.exec("set app.lettura=false;set app.azienda='00000000-0000-4000-a000-000000000002'");
  expect((await db.query("select * from planimetrie_commenti")).rows).toHaveLength(0);
  await expect(scrivi(1)).rejects.toThrow(/row-level/);
 } finally {await db.close();}
},60000);
