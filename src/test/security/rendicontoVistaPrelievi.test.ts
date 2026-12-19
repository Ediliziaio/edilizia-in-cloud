import { it,expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
it("rilegge prelievo e consumo conservando invoker e mascheramento", async () => {
 const db=new PGlite();
 try {
  await db.exec("create table appalto_rendiconto_righe(id int, costo_interno int, prelievo_stock_id int, consumo_id int); insert into appalto_rendiconto_righe values(1,99,2,3); create view appalto_rendiconto_righe_visibili with(security_invoker=true) as select r.id,null::int costo_interno from appalto_rendiconto_righe r;");
  const sql=await readFile("supabase/migrations/20291214214716_rendiconto_vista_prelievi.sql","utf8");
  await db.exec(sql);
  await db.exec(sql);
  expect((await db.query("select * from appalto_rendiconto_righe_visibili")).rows).toEqual([{id:1,costo_interno:null,prelievo_stock_id:2,consumo_id:3}]);
  expect((await db.query("select reloptions from pg_class where relname='appalto_rendiconto_righe_visibili'")).rows[0]).toEqual({reloptions:["security_invoker=true"]});
 } finally { await db.close(); }
},30000);
