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
  assert.equal(
    changed.eventi.find((e) => e.tabella === "tickets" && e.azione === "update")
      .volte,
    2,
  );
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

test("delega, giornata chiusa, accesso revocato e consegna unica", async (t) => {
  const db = await database();
  t.after(() => db.close());
  const staff = uuid(1);
  const run = (sql, admin = false, who = staff) =>
    db.transaction(async (tx) => {
      await tx.exec(
        `set local role authenticated;set local test.company='${COMPANY}';set local test.admin='${admin ? "yes" : "no"}';select set_config('test.user','${who}',true)`,
      );
      return (await tx.query("select " + sql + " as x")).rows[0].x;
    });
  const config = (id, active = true) =>
    `registro_configura('${COMPANY}',true,${id ? "'" + id + "'" : "null"},${active})`;
  const read = `attivita_registro_giorno('${COMPANY}',(now() at time zone 'Europe/Rome')::date)`;
  const denied = { code: "42501" };
  await assert.rejects(run(read), denied);
  await assert.rejects(run(config(staff)), denied);
  await assert.rejects(run("registro_consegna()"), denied);
  await assert.rejects(run(config(uuid(44)), true, ACTOR), denied);
  const save = (id, active) => run(config(id, active), true, ACTOR);
  await save(staff, false);
  assert.equal((await run(read)).totale, 8);
  await assert.rejects(run(read, false, uuid(2)), denied);
  const tick = async (hour) =>
    (
      await db.query(
        `select registro_consegna(((now() at time zone 'Europe/Rome')::date+1+time '${hour}') at time zone 'Europe/Rome') n`,
      )
    ).rows[0].n;
  assert.equal(await tick("08:00"), 0);
  await save(staff, true);
  assert.equal(await tick("07:59"), 0);
  assert.equal(await tick("08:00"), 1);
  assert.equal(await tick("09:00"), 0);
  const notice = (await db.query("select * from notifications")).rows[0];
  assert.equal(notice.user_id, staff);
  assert.match(notice.body, /8 operazioni · 3 persone/);
  await db.exec(`update profiles set is_blocked=true where id='${staff}'`);
  await assert.rejects(run(read), denied);
  await save(uuid(2), true);
  const yesterday = await db.query(
    "select registro_consegna(((now() at time zone 'Europe/Rome')::date + time '08:00') at time zone 'Europe/Rome') n",
  );
  assert.equal(yesterday.rows[0].n, 1);
  assert.match(
    (
      await db.query("select body from notifications where user_id=$1", [
        uuid(2),
      ])
    ).rows[0].body,
    /2 operazioni · 1 persona\./,
  );
  await save(null);
  await assert.rejects(run(read, false, uuid(2)), denied);
});

test("progetti interni isolati per azienda, ruolo e attività visibili", async (t) => {
  const db = await database();
  t.after(() => db.close());
  const as = (admin, sql) =>
    db.transaction(async (tx) => {
      await tx.exec(
        `set local role authenticated;set local test.company='${COMPANY}';set local test.admin='${admin ? "yes" : "no"}';set local test."user"='${admin ? ACTOR : uuid(1)}';`,
      );
      return (await tx.query(sql)).rows;
    });
  const create = `select attivita_nuovo_progetto('${COMPANY}','Formazione') as id`;
  await assert.rejects(as(false, create), { code: "42501" });
  const [{ id }] = await as(true, create);
  await assert.rejects(as(true, create), { code: "23505" });
  const read = `select attivita_progetti('${COMPANY}') as projects`;
  assert.deepEqual((await as(false, read))[0].projects, []);
  await as(
    true,
    `insert into tasks(company_id,created_by,assigned_to,title,internal_project_id) values('${COMPANY}','${ACTOR}','${uuid(1)}','Prova','${id}'),('${COMPANY}','${ACTOR}','${ACTOR}','Privata','${id}')`,
  );
  assert.equal((await as(false, read))[0].projects[0].tasks.length, 1);
  assert.equal((await as(true, read))[0].projects[0].tasks.length, 2);
  await assert.rejects(
    as(
      false,
      `update tasks set internal_project_id=null where internal_project_id='${id}'`,
    ),
    { code: "42501" },
  );
  await assert.rejects(
    as(true, `select attivita_nuovo_progetto('${uuid(20)}','Altro')`),
    { code: "42501" },
  );
});
