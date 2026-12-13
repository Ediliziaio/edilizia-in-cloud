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
test("documenti, passaggi distinti, registro per periodo e menzioni limitate", async (t) => {
  const db = await database();
  t.after(() => db.close());
  await db.exec(
    `set test.company='${COMPANY}'; set test.admin='yes';set test."user"='${ACTOR}'`,
  );
  const first = async (sql, params = []) =>
    (await db.query(sql, params)).rows[0];
  const { id } = await first(
    "select id from tasks where assigned_to=$1 limit 1",
    [ACTOR],
  );
  for (const kind of [
    "quotes",
    "tickets",
    "ddt_ricezione",
    "purchase_orders",
    "invoices",
    "campo_rapportini",
  ]) {
    const { docs } = await first("select attivita_fonti($1,$2) docs", [
      COMPANY,
      kind,
    ]);
    assert.ok(Array.isArray(docs));
  }
  const { docs } = await first(
    "select attivita_fonti($1,'quotes',null,'PRE-103') docs",
    [COMPANY],
  );
  assert.equal(docs.length, 1);
  await db.query(
    "update tasks set source_kind='quotes',source_id=$1,status='completata' where id=$2",
    [docs[0].id, id],
  );
  await db.query("update tasks set status='in_corso' where id=$1", [id]);
  assert.deepEqual(
    (
      await db.query(
        "select next_status from task_transitions where task_id=$1 order by id",
        [id],
      )
    ).rows.map((r) => r.next_status),
    ["completata", "in_corso"],
  );
  await assert.rejects(
    db.query("update tasks set source_id=$1 where id=$2", [uuid(999), id]),
  );
  await db.exec(`set test."user"='${uuid(1)}'`);
  const mention =
    "insert into task_comments(task_id,user_id,content,mention_user_id) values ($1,$2,'test privato',$3)";
  await assert.rejects(db.query(mention, [id, uuid(1), uuid(2)]));
  await db.query(mention, [id, uuid(1), ACTOR]);
  assert.equal(
    (await first("select user_id from notifications where type='task_mention'"))
      .user_id,
    ACTOR,
  );
  await db.exec(`set test."user"='${ACTOR}'`);
  const { report } = await first(
    "select attivita_registro_periodo($1,current_date-6,current_date+1) report",
    [COMPANY],
  );
  assert.ok(
    report.eventi.some(
      (r) => r.tabella === "task_comments" && r.record_id === id,
    ),
  );
  assert.ok(!JSON.stringify(report).includes("test privato"));
  await assert.rejects(
    db.query(
      "select attivita_registro_periodo($1,current_date,current_date-1)",
      [COMPANY],
    ),
  );
});

test("report facoltativo del lunedì, senza duplicati", async (t) => {
  const db = await database();
  t.after(() => db.close());
  await db.exec(
    `set test.company='${COMPANY}'; set test.admin='yes';set test."user"='${ACTOR}'`,
  );
  const r = await db.query(
    "select registro_periodicita($1,true,$2,false,true) x",
    [COMPANY, uuid(1)],
  );
  assert.equal(r.rows[0].x.scelta.settimanale, true);
  for (const [time, n] of [
    ["07:59", 0],
    ["08:00", 1],
    ["09:00", 0],
  ]) {
    assert.equal(
      (
        await db.query("select registro_consegna($1) n", [
          "2026-12-14 " + time + "+01",
        ])
      ).rows[0].n,
      n,
    );
  }
  assert.match(
    (
      await db.query(
        "select action_url from notifications where type='registro_settimana'",
      )
    ).rows[0].action_url,
    /periodo=7&giorno=2026-12-13/,
  );
});

import {writeTask} from "../operations-os360-local/task-writes.mjs";
test("modulo con documento, scadenza, conflitto di versione e riapertura",async t=>{
 const db=await database();t.after(()=>db.close());
 await db.transaction(async tx=>{
 await tx.exec(`set local role authenticated;set local test.company='${COMPANY}'; set local test.admin='yes';set local test."user"='${ACTOR}'`)
 const doc=(await tx.query("select id from quotes where company_id=$1 limit 1",[COMPANY])).rows[0]
 const [task]=await writeTask(tx,"POST",new URLSearchParams(),{title:"Controllare offerta",assigned_to:ACTOR,company_id:COMPANY,created_by:ACTOR,status:"da_fare",source_kind:"quotes",source_id:doc.id,planned_start:"2026-12-10",due_date:"2026-12-14",estimated_hours:6})
 assert.equal(task.source_id,doc.id)
 const modify=(row,status)=>writeTask(tx,"PATCH",new URLSearchParams({id:"eq."+row.id,updated_at:"eq."+new Date(row.updated_at).toISOString()}),{status,actual_hours:2})
 const [done]=await modify(task,"completata")
 assert.equal(done.status,"completata")
 assert.equal((await modify(task,"in_attesa")).length,0)
 const [again]=await modify(done,"in_corso")
 assert.equal(again.status,"in_corso")
 await assert.rejects(writeTask(tx,"POST",new URLSearchParams(),{title:"No",company_id:crypto.randomUUID()}),/Azienda/)
 })
})

test("timer unico, giornata, spostamento atomico e preventivo accettato",async t=>{
 const db=await database();t.after(()=>db.close());
 await db.exec(`set test.company='${COMPANY}'; set test.admin='yes';set test."user"='${ACTOR}'`)
 const first=async(sql,params=[])=>(await db.query(sql,params)).rows[0]
 const [a,b]=(await db.query("select id,updated_at::text version from tasks where assigned_to=$1",[ACTOR])).rows
 const timer=async(id,cmd,version=null)=>(await first("select attivita_timer($1,$2,$3,$4) x",[COMPANY,id,cmd,version])).x
 const running=await timer(a.id,"start")
 await assert.rejects(timer(b.id,"start"))
 await timer(a.id,"pause",running.id)
 const second=await timer(a.id,"start",running.id)
 await assert.rejects(timer(a.id,"finish",running.id))
 assert.equal((await timer(a.id,"finish",second.id)).finished,true)
 const plan=async(action,input)=>(await first("select attivita_piano($1,$2,$3) x",[COMPANY,action,JSON.stringify(input)])).x
 const change={...a,start:"2026-12-10",end:"2026-12-14"}
 await assert.rejects(plan("move",[change,{...change,id:b.id,version:"2000-01-01"}]))
 assert.equal((await first("select planned_start from tasks where id=$1",[a.id])).planned_start,null)
 await assert.rejects(plan("move",[{...change,start:"2026-12-15"}]))
 await plan("move",[change])
 const day=(await first("select (now() at time zone 'Europe/Rome')::date::text d")).d
 assert.equal((await plan("day",{person:ACTOR,day})).sessions.length,2)
 const rules=[{title:"Controllo ordine",owner:uuid(1),days:2}]
 await first("select attivita_regole($1,'save',$2)",[COMPANY,JSON.stringify(rules)])
 const q=await first("select id from quotes limit 1")
 await db.query("update quotes set status='accettato' where id=$1",[q.id])
 await db.query("update quotes set status='firmato' where id=$1",[q.id])
 assert.equal((await first("select count(*)::int n from tasks where source_id=$1",[q.id])).n,1)
 await db.exec("set test.admin='no'")
 await assert.rejects(first("select attivita_regole($1,'read')",[COMPANY]))
 await assert.rejects(timer(uuid(999),"start"))
})

test("risposte nella stessa attività, destinatari e coda esterna",async t=>{
 const db=await database();t.after(()=>db.close())
 await db.exec(`set test.company='${COMPANY}'; set test.admin='yes';set test."user"='${ACTOR}'`)
 const [a,b]=(await db.query("select id,created_by from tasks where assigned_to=$1",[ACTOR])).rows
 const parent=crypto.randomUUID()
 await db.query("insert into task_comments(id,task_id,user_id,content) values ($1,$2,$3,'Nota')",[parent,a.id,ACTOR])
 const reply=(task,to)=>db.query("insert into task_comments(task_id,user_id,content,reply_to,notify_ids) values ($1,$2,'Risposta',$3,array[$4::uuid])",[task,ACTOR,parent,to])
 await assert.rejects(reply(b.id,a.created_by))
 await assert.rejects(reply(a.id,crypto.randomUUID()))
 await reply(a.id,a.created_by)
 assert.equal((await db.query("select count(*)::int n from notifications where type='task_mention' and user_id=$1",[a.created_by])).rows[0].n,1)
 await db.query("select attivita_regole($1,'save',$2)",[COMPANY,JSON.stringify([{title:"Verifica",owner:uuid(1),days:1}])])
 await db.exec("set test.admin='no';update quotes set status='accettato' where id=(select id from quotes limit 1);set test.admin='yes'")
 const rules=async action=>(await db.query("select attivita_regole($1,$2) r",[COMPANY,action])).rows[0].r
 assert.equal((await rules("read")).pending,1)
 await db.exec("set test.admin='no';update quotes set status='bozza' where status='accettato';set test.admin='yes'")
 assert.equal((await rules("read")).pending,0)
 await db.exec("set test.admin='no';update quotes set status='accettato' where id=(select id from quotes limit 1);set test.admin='yes'")
 assert.equal((await rules("run")).created,1)
 assert.equal((await rules("run")).created,0)
})
