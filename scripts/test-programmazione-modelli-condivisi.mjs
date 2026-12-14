import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const a = "a0000000-0000-4000-a000-000000000001";
const b = "b0000000-0000-4000-a000-000000000001";
const rpc = async (azienda, nome=null, testo=null, elimina=null) =>
  (await db.query("select public.programmazione_modelli_condivisi($1,$2,$3,$4) as lista",[azienda,nome,testo,elimina])).rows[0].lista;
try {
  for (const path of [
    "src/test/fixtures/programmazioneIncarichi.sql",
    "supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql",
    "src/test/fixtures/programmazioneIncarichiSeed.sql",
    "supabase/migrations/20291213235801_programmazione_operativa.sql",
    "supabase/migrations/20291214200001_programmazione_modelli_condivisi.sql"
  ]) await db.exec(readFileSync(path,"utf8"));
  await db.exec(`reset role; insert into public.companies(id) values('${b}') on conflict do nothing;
    insert into private.programmazione_opzioni(company_id,origine,vista,disponibile,attiva)
    values ('${a}','manuale','note',true,true), ('${b}','manuale','note',true,true);
    set role authenticated;set test.company='${a}';`);
  const [m] = await rpc(a,"Posa","Squadra A");
  assert.equal(m.testo,"Squadra A");
  await assert.rejects(rpc(b),{code:"42501"});
  await assert.rejects(rpc(a,"posa","Test"),{code:"23505"});
  await db.exec(`set test.company='${b}'`);
  assert.deepEqual(await rpc(b,null,null,m.id),[]);
  await db.exec(`set test.company='${a}';set test.actor='a0000000-0000-4000-a000-000000000003'`);
  assert.deepEqual(await rpc(a),[m]);
  await assert.rejects(rpc(a,"Altro","X"),{code:"42501"});
  await assert.rejects(rpc(a,null,null,m.id),{code:"42501"});
  await db.exec("set test.readonly='true'");
  await assert.rejects(rpc(a),{code:"42501"});
  await db.exec("set test.readonly='false';set test.actor='a0000000-0000-4000-a000-000000000002'");
  assert.deepEqual(await rpc(a,null,null,m.id),[]);
  console.log("OK modelli aziendali, permessi, duplicati e isolamento");
} finally { await db.close(); }
