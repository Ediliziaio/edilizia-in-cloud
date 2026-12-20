// Eseguire solo nella replica nativa con le aziende sintetiche OS360.
import assert from "node:assert/strict";
import { loadNativeRuntime, nativeSession, assertNativeIsolation, nativeSql } from "../dev/operations-os360-local/native-runtime.mjs";

const v = loadNativeRuntime();
assertNativeIsolation(v);
const id = n => "d2000000-0000-4000-a000-" + String(n).padStart(12, "0");
assert.equal(nativeSql(v, "select count(*) from orders where id='"+id(20)+"' and order_code='OS360-LOCAL-A'").trim(),"1");
const editors = new Set(["admin","staff","multi_company"]);
assert.equal(v.actors.length,9);
for (const actor of v.actors) {
  const session = await nativeSession(v,actor.key);
  const claims = JSON.parse(Buffer.from(session.access_token.split(".")[1],"base64url"));
  assert.equal(claims.sub,actor.id);
  assert.match(claims.session_id,/^[0-9a-f-]{36}$/);
  const jwt = JSON.stringify({sub:claims.sub,role:"authenticated",session_id:claims.session_id});
  const admin = actor.key==="admin";
  const result = nativeSql(v,`
    begin;
    set local role authenticated;
    set local request.jwt.claims='${jwt}';
    select count(*) from commessa_operai_assegnabili('${id(20)}','${id(2)}');
    select count(*) from commessa_operai_assegnabili('${id(21)}','${id(2)}');
    select count(*) from subappaltatori_sicurezza where id='${id(253)}';
    with u as (update subappaltatori_sicurezza set ragione_sociale='QA rollback' where id='${id(253)}' returning id) select count(*) from u;
    with d as (delete from subappaltatori_sicurezza where id='${id(253)}' returning id) select count(*) from d;
    do $$ begin
      insert into subappaltatori_sicurezza(company_id,ragione_sociale) values ('${id(2)}','QA temporanea');
      if not ${admin} then raise exception 'Inserimento non autorizzato'; end if;
    exception when insufficient_privilege then
      if ${admin} then raise; end if;
    end $$;
    rollback;
  `).trim().split("\n").map(Number);
  const canWrite = Number(admin);
  assert.deepEqual(result,[editors.has(actor.key)?2:0,0,canWrite,canWrite,canWrite],actor.key);
  console.log("PASS",actor.key);
}
