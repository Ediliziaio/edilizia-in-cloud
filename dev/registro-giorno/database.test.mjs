import { test } from "node:test";
import assert from "node:assert/strict";
import { database, readDay } from "./database.mjs";
import { COMPANY, ACTOR, uuid } from "../operations-os360-local/fixture.mjs";

test("registro del giorno con trigger e autorizzazioni della fixture", async (t) => {
  const db = await database();
  t.after(() => db.close());
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome",
  }).format(new Date());
  const params = [COMPANY, today, null, "", "", 0];
  const day = await readDay(db, params);
  assert.equal(day.totale, 8);
  assert.equal(day.persone.length, 3);
  assert.equal(day.modifiche, 1);
  assert.equal(day.creazioni, 7);
  assert.equal(day.eventi.filter((e) => e.user_id === ACTOR).length, 0);
  assert.equal(
    (await readDay(db, [COMPANY, today, uuid(1), "commerciale", "BETULLE", 0]))
      .totale,
    2,
  );
  assert.equal(
    (await readDay(db, [COMPANY, today, uuid(2), "commerciale", "", 0])).totale,
    0,
  );
  await assert.rejects(readDay(db, params, false), { code: "42501" });
  await assert.rejects(readDay(db, [uuid(20), ...params.slice(1)]), {
    code: "42501",
  });
  await assert.rejects(readDay(db, [COMPANY, today, null, "", "", -1]), {
    code: "22023",
  });
  await db.exec(`select set_config('test.user','${ACTOR}',false);`);
  await db.exec(`insert into hr_cedolini(company_id,title) values('${COMPANY}','Riservato');
    update tasks set updated_at=clock_timestamp();`);
  await db.exec(`begin; insert into tickets(company_id,title) values('${COMPANY}','Annullato'); rollback;
    insert into tickets(company_id,title) values('${uuid(20)}','Altra azienda');`);
  assert.equal((await readDay(db, params)).totale, 8);
  await db.exec(`insert into tickets(company_id,title) values('${COMPANY}','Verifica');
    update tickets set status='aperto' where title='Verifica';
    update tickets set status='in_corso' where title='Verifica';`);
  const changed = await readDay(db, params);
  assert.equal(changed.totale, 10);
  assert.equal(changed.modifiche, 2);
  assert.ok(
    changed.eventi.every((e) => !("valori" in e) && !("company_id" in e)),
  );
  await db.exec(`insert into user_action_log(company_id,user_id,tabella,azione,created_at)
    select '${COMPANY}','${ACTOR}','tasks','insert','2026-03-29 01:00+00' from generate_series(1,43);
    insert into user_action_log(company_id,user_id,tabella,azione,created_at)
    select '${COMPANY}','${ACTOR}','tasks','insert',ts::timestamptz from unnest(array['2026-03-28 22:59:59+00','2026-03-28 23:00+00','2026-03-29 21:59:59+00','2026-03-29 22:00+00']) ts;`);
  const page = (offset) =>
    readDay(db, [COMPANY, "2026-03-29", null, "", "", offset]);
  const first = await page(0),
    second = await page(40);
  assert.equal(first.totale, 45);
  assert.equal(first.riepilogo[0].operazioni[0].numero, 45);
  assert.equal(first.eventi.length, 40);
  assert.equal(
    new Set([...first.eventi, ...second.eventi].map((e) => e.id)).size,
    45,
  );
});
