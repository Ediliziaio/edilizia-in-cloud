import { createServer, loadConfigFromFile, mergeConfig } from "vite";
import { randomBytes, randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { localBackend } from "../operations-os360-local/backend.mjs";
import {
  user,
  COMPANY,
  uuid,
  profile,
} from "../operations-os360-local/fixture.mjs";
const port = Number(process.env.REGISTRO_PORT || 8196),
  origin = "http://127.0.0.1:" + port;
const db = await database();
const access = randomBytes(32).toString("hex");
const session = {
  access_token: access,
  token_type: "bearer",
  refresh_token: randomBytes(32).toString("hex"),
  expires_in: 86400,
  expires_at: Math.floor(Date.now() / 1000) + 86400,
  user,
};
const localPool = {
  connect: async () => ({
    query: async (sql, params) => db.query(sql, params),
    release() {},
  }),
  end: () => db.close(),
};

const sessions = [
  session,
  ...[1, 2].map((n) => ({
    ...session,
    access_token: randomBytes(32).toString("hex"),
    user: { ...user, id: uuid(n) },
  })),
];
const team = sessions.map(({ user }, i) => ({
  ...profile,
  id: user.id,
  first_name: ["Paolo", "Giulia", "Luca"][i],
  last_name: ["Conti", "Riva", "Serra"][i],
  roles: [i === 0 ? "company_admin" : "company_staff"],
}));
const projects = [
  "C-018 · Via Roma 18",
  "C-024 · Villa Sole",
  "C-031 · Le Betulle",
].map((order_code, i) => ({
  id: uuid(200 + i),
  company_id: COMPANY,
  order_code,
  description: order_code.split(" · ")[1],
  deleted_at: null,
  status: "in_corso",
}));
const apis = await Promise.all(
  sessions.map((session) =>
    localBackend({
      access: session.access_token,
      session,
      origin,
      localPool,
      team,
      projects,
    }),
  ),
);
const api = apis[0];
const punches = new Map();
await db.exec(`begin;
  update profiles set first_name='Paolo',last_name='Conti' where id='${user.id}';
  update user_action_log set user_id='${user.id}' where user_id='${uuid(3)}';
  delete from user_roles where user_id='${uuid(3)}';
  delete from profiles where id='${uuid(3)}';
  insert into registro_deleghe(company_id,destinatario,giornaliero,configurato_da) values('${COMPANY}','${uuid(1)}',true,'${user.id}');
  select set_config('test.user','${user.id}',true);
  set local timezone='Europe/Rome';
  insert into tasks(company_id,title,notes,status,priority,category,assigned_to,created_by,due_date)
  values ('${COMPANY}','Controllare le misure · Via Roma 18','Verificare il vano prima della posa','da_fare','alta','altro','${uuid(2)}','${user.id}',current_date),
  ('${COMPANY}','Organizzare la squadra di posa','Confermare la disponibilità con Luca','in_corso','normale','altro','${uuid(1)}','${user.id}',current_date+1);
  commit;`);
// Area condivisa di laboratorio. Le attività senza commessa rimangono personali.
const comments = [];
const projectTasks = [
  [
    "Verificare misure dei vani",
    0,
    2,
    "in_revisione",
    "alta",
    0,
    "Controllare le tolleranze prima della posa.",
  ],
  [
    "Confermare la squadra di posa",
    0,
    1,
    "in_corso",
    "alta",
    0,
    "Luca è disponibile dalle 8. Confermare il secondo posatore.",
  ],
  [
    "Approvare ordine dei profili",
    0,
    0,
    "completata",
    "normale",
    -2,
    "Conferma ricevuta dal fornitore.",
  ],
  [
    "Consegna dei serramenti",
    0,
    2,
    "da_fare",
    "normale",
    2,
    "Accesso dal cortile interno.",
  ],
  [
    "Raccogliere foto del sopralluogo",
    1,
    1,
    "da_fare",
    "urgente",
    -1,
    "Servono le immagini del lato sud.",
  ],
  [
    "Verificare guarnizioni",
    1,
    2,
    "in_corso",
    "alta",
    1,
    "Portare due campioni.",
  ],
  [
    "Preparare offerta integrativa",
    1,
    0,
    "in_attesa",
    "alta",
    3,
    "Attesa misure definitive.",
  ],
  [
    "Fissare sopralluogo",
    1,
    1,
    "completata",
    "normale",
    -3,
    "Confermato con il cliente.",
  ],
  [
    "Validare capitolato facciata",
    2,
    0,
    "in_revisione",
    "alta",
    1,
    "Confrontare con PRE-104.",
  ],
  [
    "Prenotare ponteggio",
    2,
    1,
    "da_fare",
    "normale",
    4,
    "Verificare disponibilità per due settimane.",
  ],
  [
    "Controllo materiali in deposito",
    2,
    2,
    "completata",
    "bassa",
    -1,
    "Inventario aggiornato.",
  ],
  [
    "Preparare verbale di avvio",
    2,
    1,
    "in_corso",
    "alta",
    1,
    "Allegare il cronoprogramma.",
  ],
];
await db.transaction(async (tx) => {
  await tx.exec(`set local timezone='Europe/Rome';
 create policy area_demo on tasks for select to authenticated using(company_id=get_effective_company_id() and order_id is not null and not utente_bloccato());
 create or replace view public.tasks_personali_e_aree with(security_invoker=true) as select * from tasks where assigned_to=auth.uid() or order_id is not null;
 create policy edit_admin_demo on tasks for update to authenticated using(company_id=get_effective_company_id() and e_amministratore_di(company_id));
 select set_config('test.user','${user.id}',true);`);
  for (const p of projects)
    await tx.query(
      "insert into orders(id,company_id,order_code,description) values ($1,$2,$3,$4)",
      [p.id, COMPANY, p.order_code, p.description],
    );
  for (const [
    index,
    [title, project, assignee, status, priority, due, notes],
  ] of projectTasks.entries()) {
    await tx.query(
      "insert into tasks(id,company_id,title,notes,status,priority,category,assigned_to,created_by,due_date,order_id) values ($1,$2,$3,$4,$5,$6,'ordini',$7,$8,current_date+$9::integer,$10)",
      [
        uuid(300 + index),
        COMPANY,
        title,
        notes,
        status,
        priority,
        team[assignee].id,
        user.id,
        due,
        projects[project].id,
      ],
    );
  }
  await tx.exec(`set local test.admin='yes';set local test.company='${COMPANY}';
    insert into task_projects(id,company_id,name) values('${uuid(500)}','${COMPANY}','Organizzazione interna');
    insert into tasks(id,company_id,internal_project_id,title,status,priority,category,assigned_to,created_by,due_date)
    values ('${uuid(501)}','${COMPANY}','${uuid(500)}','Aggiornare elenco dei fornitori','in_corso','alta','altro','${team[1].id}','${user.id}',current_date),
      ('${uuid(502)}','${COMPANY}','${uuid(500)}','Pianificare formazione in sede','da_fare','normale','altro','${team[2].id}','${user.id}',current_date+1);
 update tasks set planned_start=due_date-2,estimated_hours=6,actual_hours=1 where id in ('${uuid(501)}','${uuid(502)}','${uuid(301)}');
 update tasks set source_kind='quotes',source_id=(select id from quotes where quote_number like '%103%') where id='${uuid(501)}';
 insert into task_checklist_items values ('${uuid(550)}','${uuid(501)}');`);
});
const checklist = [
  {
    id: uuid(550),
    task_id: uuid(501),
    title: "Verificare i recapiti",
    is_completed: false,
    position: 0,
    assigned_to: team[1].id,
    due_date: null,
  },
];
comments.push({
  id: uuid(600),
  task_id: uuid(301),
  user_id: team[2].id,
  content: "Ho verificato le misure. Possiamo entrare dal cortile alle 8.",
  created_at: new Date().toISOString(),
});
await db.query("insert into task_comments(id,user_id,task_id,content) values ($1,$2,$3,$4)",[comments[0].id,comments[0].user_id,comments[0].task_id,comments[0].content])
await db.query("insert into task_dependencies(task_id,depends_on_id) values ($1,$2)",[uuid(302),uuid(301)])
const demoDay = "2026-12-11";
const employees = team.map((u, j) => ({
  id: uuid(700 + j),
  user_id: u.id,
  first_name: u.first_name,
  last_name: u.last_name,
  is_active: true,
  ore_settimana: 40,
}));
const hrProfiles = team.map((u, j) => ({
  id: uuid(20 + j),
  employee_id: employees[j].id,
  user_id: u.id,
  company_id: COMPANY,
  nome: u.first_name,
  cognome: u.last_name,
  attivo: true,
  ore_giornaliere: 8,
  orario_inizio: "08:00",
  orario_fine: "17:00",
  orario_tipo: "standard",
  giorni_lavorativi: ["Lun", "Mar", "Mer", "Gio", "Ven"],
  ferie_residue: 12,
  permessi_residui_ore: 4,
}));
for (const [j, u] of team.entries()) {
  punches.set(
    u.id,
    ["entrata", "pausa_inizio", "pausa_fine", "uscita"].map((tipo, k) => {
      const ora_evento = ["08:00", "12:00", "13:00", "17:00"][k];
      return {
        id: uuid(800 + j * 4 + k),
        company_id: COMPANY,
        profilo_id: hrProfiles[j].id,
        tipo,
        ora_evento,
        data_evento: demoDay,
        timestamp: demoDay + "T" + ora_evento + ":00+01:00",
      };
    }),
  );
}
for (const [idx, at, table, label] of [
  [1, "08:15", "quotes", "Offerta Villa Sole"],
  [1, "09:42", "tasks", "Verifica misure con il cliente"],
  [1, "11:10", "purchase_orders", "Ordine profili in alluminio"],
  [1, "14:25", "tasks", "Organizzare la posa"],
  [1, "16:32", "tickets", "Conferma consegna"],
  [2, "08:22", "campo_rapportini", "Via Roma 18 · rilievo"],
  [2, "16:48", "campo_rapportini", "Villa Sole · posa serramenti"],
]) {
  await db.query(
    "insert into user_action_log(company_id,user_id,tabella,azione,etichetta,created_at) values ($1,$2,$3,'insert',$4,$5)",
    [COMPANY, team[idx].id, table, label, demoDay + "T" + at + ":00+01:00"],
  );
}
const attachments = new Map(),
  storage = new Map();
let queue = Promise.resolve();
async function request(req, res) {
  if (
    req.headers.host !== new URL(origin).host ||
    (req.headers.origin && req.headers.origin !== origin)
  ) {
    res.writeHead(403);
    res.end();
    return;
  }
  const path = new URL(req.url, origin).pathname.replace("/__os360/", "/");
  const i = sessions.findIndex(
    (s) => req.headers.authorization === "Bearer " + s.access_token,
  );
  const answer = (value, status = 200) => {
    res.writeHead(status, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify(value));
  };
  if (i < 0) return api(req, res);
  const actor = sessions[i].user.id;
  if (
    path === "/rest/v1/notifications" &&
    ["HEAD", "GET"].includes(req.method)
  ) {
    const { rows } = await db.query(
      "select * from notifications where user_id=$1 order by created_at desc",
      [actor],
    );
    res.setHeader(
      "content-range",
      rows.length ? "0-" + (rows.length - 1) + "/" + rows.length : "*/0",
    );
    return answer(rows);
  }
  if (path === "/simula" && i === 0 && req.method === "POST") {
    const result = await db.query(
      "select registro_consegna(((now() at time zone 'Europe/Rome')::date + time '08:00') at time zone 'Europe/Rome') as n",
    );
    return answer(result.rows[0].n);
  }
  if(path==="/simula-preventivo"&&i===0&&req.method==="POST"){
 await db.transaction(async tx=>{await tx.exec(`set local test.admin='yes';set local test.company='${COMPANY}';select set_config('test.user','${actor}',true)`);await tx.query("insert into quotes(company_id,title,status) values($1,'Preventivo di collaudo','accettato')",[COMPANY])});return answer(true)
 }
 const name = path.split("/rest/v1/rpc/")[1];
  if (
    [
      "attivita_fonti","attivita_timer","attivita_piano","attivita_regole",
      "attivita_registro_periodo",
      "attivita_progetti",
      "attivita_nuovo_progetto",
      "attivita_registro_giorno",
      "registro_accesso",
      "registro_configura",
      "registro_periodicita",
    ].includes(name) &&
    req.method === "POST"
  ) {
    let body = "";
    for await (const part of req) {
      body += part;
      if (body.length > 25000) throw Error("Richiesta troppo grande");
    }
    const p = JSON.parse(body);
    const args =
      name==="attivita_timer"?[p.p_company,p.p_task,p.p_command,p.p_session]:
      name==="attivita_piano"?[p.p_company,p.p_action,JSON.stringify(p.p_data)]:
      name==="attivita_regole"?[p.p_company,p.p_action,JSON.stringify(p.p_steps??null)]:
      name === "attivita_fonti"
        ? [p.p_company, p.p_kind, p.p_id, p.p_search]
        : name === "attivita_registro_periodo"
          ? [
              p.p_company,
              p.p_day,
              p.p_end,
              p.p_person,
              p.p_area,
              p.p_search,
              p.p_offset,
            ]
          : name === "attivita_nuovo_progetto"
            ? [p.p_company, p.p_name]
            : name === "attivita_progetti"
              ? [p.p_company]
              : name === "registro_periodicita"
                ? [
                    p.p_company,
                    p.p_salva,
                    p.p_destinatario,
                    p.p_giornaliero,
                    p.p_settimanale,
                  ]
                : name === "registro_configura"
                  ? [p.p_company, p.p_salva, p.p_destinatario, p.p_giornaliero]
                  : name === "registro_accesso"
                    ? [p.p_company]
                    : [
                        p.p_company,
                        p.p_day,
                        p.p_person,
                        p.p_area,
                        p.p_search,
                        p.p_offset,
                      ];
    const value = await db.transaction(async (tx) => {
      await tx.exec(
        `set local role authenticated;set local test.company='${COMPANY}';set local test.admin='${i === 0 ? "yes" : "no"}';select set_config('test.user','${actor}',true)`,
      );
      return (
        await tx.query(
          "select public." +
            name +
            "(" +
            args.map((_, j) => "$" + (j + 1)).join(",") +
            ") as x",
          args,
        )
      ).rows[0].x;
    });
    return answer(value);
  }
  const params = new URL(req.url, origin).searchParams;
  if (path === "/rest/v1/profiles" && params.get("id")?.startsWith("in."))
    return answer(team.filter((p) => params.get("id").includes(p.id)));
  if (path === "/rest/v1/orders_visibili") {
    if (params.get("deleted_at") === "not.is.null") return answer([]);
    const rows = projects.filter(
      (p) => !params.get("id") || params.get("id").includes(p.id),
    );
    return answer(
      req.headers.accept?.includes("object+json") ? (rows[0] ?? null) : rows,
    );
  }
  if (path === "/rest/v1/task_transitions" && req.method === "GET") {
    const taskId = params.get("task_id")?.slice(3);
    return answer(
      (
        await db.query(
          "select h.* from task_transitions h join tasks t on h.task_id=t.id where t.id=$1 and t.company_id=$2 and ($3::boolean or t.assigned_to=$4 or t.order_id is not null) order by h.id desc limit 25",
          [taskId, COMPANY, i === 0, actor],
        )
      ).rows,
    );
  }
  if (path === "/rest/v1/task_checklist_items") {
    let data = {};
    if (["PATCH", "POST"].includes(req.method)) {
      let raw = "";
      for await (const part of req) {
        raw += part;
        if (raw.length > 4096) return answer({}, 400);
      }
      data = JSON.parse(raw);
    }
    const target = checklist.find((row) => "eq." + row.id === params.get("id"));
    const task =
      req.method === "POST"
        ? data.task_id
        : req.method === "GET"
          ? params.get("task_id")?.slice(3)
          : target?.task_id;
    const owner = (
      await db.query(
        "select assigned_to,order_id from tasks where company_id=$1 and id=$2",
        [COMPANY, task],
      )
    ).rows[0];
    if (
      !owner ||
      (i !== 0 &&
        owner.assigned_to !== actor &&
        !(req.method === "GET" && owner.order_id))
    )
      return answer({}, 403);
    if (req.method === "GET")
      return answer(checklist.filter((row) => row.task_id === task));
    if (
      req.method === "POST" &&
      typeof data.title === "string" &&
      data.title.trim()
    ) {
      const row = {
        id: randomUUID(),
        task_id: task,
        title: data.title.trim(),
        position: data.position,
        is_completed: false,
        assigned_to: null,
        due_date: null,
      };
      await checklistEvent(
        "insert into task_checklist_items values ($1,$2)",
        row.id,
      );
      checklist.push(row);
      return answer([row]);
    }
    async function checklistEvent(sql, id) {
      await db.transaction(async (tx) => {
        await tx.query("select set_config('test.user',$1,true)", [actor]);
        await tx.query(sql, [id, task]);
      });
    }
    if (!target) return answer({}, 404);
    if (req.method === "DELETE") {
      await checklistEvent(
        "delete from task_checklist_items where id=$1 and task_id=$2",
        target.id,
      );
      checklist.splice(checklist.indexOf(target), 1);
    } else if (req.method === "PATCH") {
      if (data.assigned_to && !team.some((p) => p.id === data.assigned_to))
        return answer({}, 400);
      await checklistEvent(
        "update task_checklist_items set task_id=$2 where id=$1",
        target.id,
      );
      for (const k of ["assigned_to", "is_completed", "due_date"])
        if (k in data) target[k] = data[k];
    } else return answer({}, 400);
    return answer([target]);
  }
  if (path === "/rest/v1/task_comments") {
    let data = {};
    if (req.method === "POST") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 8192) return answer({}, 400);
      }
      data = JSON.parse(raw);
    }
    const target = comments.find((c) => "eq." + c.id === params.get("id"));
    const id =
      req.method === "POST"
        ? data.task_id
        : req.method === "DELETE"
          ? target?.task_id
          : params.get("task_id")?.slice(3);
    const ok = await db.query(
      "select id from tasks where id=$1 and company_id=$2 and ($3::boolean or assigned_to=$4 or order_id is not null)",
      [id, COMPANY, i === 0, actor],
    );
    if (!ok.rows.length) return answer({}, 403);
    if (req.method === "GET")
      return answer(comments.filter((c) => c.task_id === id));
    if (
      req.method === "POST" &&
      data.user_id === actor &&
      data.content?.trim() &&
      data.content.length <= 1000
    ) {
      const cid=randomUUID()
      await db.transaction(async (tx) => {
        await tx.query("select set_config('test.user',$1,true),set_config('test.company',$2,true)", [actor,COMPANY]);
        await tx.query("insert into task_comments(id,task_id,user_id,content,mention_user_id,reply_to,notify_ids) values ($1,$2,$3,$4,$5,$6,$7::uuid[])",[cid,id,actor,data.content,data.mention_user_id??null,data.reply_to??null,data.notify_ids??[]]);
      });
      comments.push({
        id:cid,reply_to:data.reply_to??null,notify_ids:data.notify_ids??[],
        user_id: actor,
        content: data.content,
        task_id: id,
        created_at: new Date().toISOString(),
      });
      return answer(null);
    }
    if (req.method === "DELETE" && target?.user_id === actor) {
      await db.transaction(async tx=>{await tx.query("select set_config('test.user',$1,true)",[actor]);await tx.query("delete from task_comments where id=$1",[target.id])})
      comments.splice(comments.indexOf(target), 1);
      return answer(null);
    }
    return answer({}, 403);
  }
  if (
    req.method === "GET" &&
    [
      "ufficio_membri",
      "appointments","call_logs","human_call_logs",
      "hr_festivita",
      "hr_richieste",
      "order_campo_assignments",
      "orders_visibili",
      "employees_visibili",
      "v_orders_operativi",
    ].includes(path.replace("/rest/v1/", ""))
  )
    return answer([]);
  const person = team[i];
  const single = req.headers.accept?.includes("object+json");
  if (path === "/rest/v1/rpc/get_internal_chat_profiles") return answer(team);
  if (path === "/rest/v1/hr_profili") {
    const who = params.get("user_id");
    const rows = hrProfiles.filter(
      (r) =>
        (i === 0 || r.user_id === actor) &&
        (!who || who === "not.is.null" || who === "eq." + r.user_id),
    );
    return answer(single ? (rows[0] ?? null) : rows);
  }
  const profileIndex = hrProfiles.findIndex(
    (x) => params.get("profilo_id") === "eq." + x.id,
  );
  if (path === "/rest/v1/hr_giornate") {
    if (i !== 0 && profileIndex !== i) return answer({}, 403);
    const d = params.get("data");
    const record =
      d === "eq." + demoDay && profileIndex >= 0
        ? {
            ore_previste: 8,
            ore_lavorate: 8,
            ore_straordinario: 0,
            anomalia: false,
          }
        : null;
    return answer(single ? record : record ? [record] : []);
  }
  if (i === 0 && path === "/rest/v1/employees") return answer(employees);
  if (i === 0 && path === "/rest/v1/rpc/hr_registro_leggi_ore") {
    let raw = "";
    for await (const part of req) raw += part;
    const args = JSON.parse(raw);
    return answer({
      company_id: COMPANY,
      records:
        args.p_da <= demoDay && args.p_a >= demoDay
          ? [3, 5].map((ore, k) => ({
              id: uuid(900 + k),
              order_id: projects[k].id,
              data_lavoro: demoDay,
              stato: "inviato",
              updated_at: demoDay + "T17:00:00Z",
              presenze: [{ employee_id: employees[2].id, ore }],
              attivita: k ? "Posa serramenti" : "Rilievo misure",
            }))
          : [],
    });
  }
  if (
    path === "/rest/v1/task_attachments" ||
    path.startsWith("/storage/v1/object/")
  ) {
    const prefix = "/storage/v1/object/";
    const object = path.startsWith(prefix);
    const filePath = decodeURIComponent(path.slice(prefix.length)).replace(
      /^(authenticated\/)?task-attachments\//,
      "",
    );
    let data = {};
    if (!object && req.method === "POST") {
      let raw = "";
      for await (const part of req) {
        raw += part;
        if (raw.length > 8192) return answer({}, 413);
      }
      data = JSON.parse(raw);
    }
    const existing = attachments.get(params.get("id")?.slice(3));
    const task = object
      ? filePath.split("/")[1]
      : data.task_id || existing?.task_id || params.get("task_id")?.slice(3);
    const owner = (
      await db.query(
        "select assigned_to,order_id from tasks where company_id=$1 and id=$2",
        [COMPANY, task],
      )
    ).rows[0];
    if (
      !owner ||
      (i !== 0 &&
        owner.assigned_to !== actor &&
        !(req.method === "GET" && owner.order_id))
    )
      return answer({}, 403);
    if (object) {
      if (!filePath.startsWith(COMPANY + "/" + task + "/"))
        return answer({}, 403);
      if (req.method === "GET") {
        const file = storage.get(filePath);
        if (!file) return answer({}, 404);
        res.writeHead(200, {
          "content-type": "application/octet-stream",
          "cache-control": "no-store",
        });
        return res.end(file);
      }
      if (req.method !== "POST") return answer({}, 405);
      const parts = [];
      let n = 0;
      for await (const part of req) {
        n += part.length;
        if (n > 21 * 1024 * 1024) return answer({}, 413);
        parts.push(part);
      }
      const form = await new Response(Buffer.concat(parts), {
        headers: { "content-type": req.headers["content-type"] },
      }).formData();
      const file = [...form.values()].find((x) => typeof x !== "string");
      if (!file || storage.has(filePath) || storage.size >= 12)
        return answer({}, 400);
      storage.set(filePath, Buffer.from(await file.arrayBuffer()));
      return answer({ Key: "task-attachments/" + filePath, Id: randomUUID() });
    }
    if (req.method === "GET")
      return answer(
        [...attachments.values()].filter((r) => r.task_id === task),
      );
    if (req.method === "DELETE" && existing) {
      await db.transaction(async (tx) => {
        await tx.query("select set_config('test.user',$1,true)", [actor]);
        await tx.query("delete from task_attachments where id=$1", [
          existing.id,
        ]);
      });
      attachments.delete(existing.id);
      storage.delete(existing.storage_path);
      return answer(null);
    }
    if (
      req.method !== "POST" ||
      data.company_id !== COMPANY ||
      data.uploaded_by !== actor ||
      !data.storage_path?.startsWith(COMPANY + "/" + task + "/") ||
      !storage.has(data.storage_path)
    )
      return answer({}, 403);
    const row = {
      ...data,
      id: randomUUID(),
      created_at: new Date().toISOString(),
    };
    await db.transaction(async (tx) => {
      await tx.query("select set_config('test.user',$1,true)", [actor]);
      await tx.query(
        "insert into task_attachments(id,task_id) values ($1,$2)",
        [row.id, task],
      );
    });
    attachments.set(row.id, row);
    return answer(null);
  }
  if (path === "/rest/v1/hr_timbrature") {
    const rows =
      punches.get(
        i === 0 && profileIndex >= 0 && req.method === "GET"
          ? team[profileIndex].id
          : actor,
      ) || [];
    if (req.method === "GET") {
      const d = new URL(req.url, origin).searchParams.get("data_evento");
      return answer(
        rows.filter(
          (r) => !d?.startsWith("eq.") || d === "eq." + r.data_evento,
        ),
      );
    }
    if (req.method !== "POST") return answer({}, 405);
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 4096) throw Error("Richiesta troppo grande");
    }
    const p = JSON.parse(raw);
    if (p.company_id !== COMPANY || p.profilo_id !== uuid(20 + i))
      return answer({}, 403);
    const date = new Date();
    const row = {
      ...p,
      id: uuid(100 + rows.length),
      timestamp: date.toISOString(),
      data_evento: date.toLocaleDateString("sv-SE", {
        timeZone: "Europe/Rome",
      }),
      ora_evento: date.toLocaleTimeString("it-IT", { timeZone: "Europe/Rome" }),
    };
    punches.set(actor, [...rows, row]);
    return answer(single ? row : [row]);
  }
  if (i > 0) {
    if (path === "/auth/v1/user") return answer(sessions[i].user);
    if (path === "/rest/v1/user_roles")
      return answer([{ user_id: actor, role: "company_staff" }]);
    if (path === "/rest/v1/profiles") return answer(single ? person : [person]);
    if (
      ![
        "companies",
        "commercial_access_revisions",
        "tasks",
        "orders",
        "v_orders_operativi",
        "tasks_personali_e_aree",
        "rpc/log_activity",
        "rpc/set_active_company",
        "rpc/attivita_elenco_pagina",
      ].includes(path.replace("/rest/v1/", ""))
    )
      return answer(single ? null : []);
  }
  if (path.includes("tasks")) {
    const end = res.end.bind(res);
    res.end = (body, ...args) => {
      if (res.statusCode >= 400) console.warn(path, String(body).slice(0, 200));
      return end(body, ...args);
    };
  }
  return apis[i](req, res);
}
const plugin = {
  name: "registro-local",
  enforce: "pre",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.headers.host !== new URL(origin).host) {
        res.writeHead(403);
        res.end();
        return;
      }
      // Le proiezioni protette del client riscrivono i percorsi a partire dalla radice.
      if (req.url.startsWith("/rest/v1/")) req.url = "/__os360" + req.url;
      if (!req.url.startsWith("/__os360/")) return next();
      queue = queue
        .then(() => request(req, res))
        .catch((err) => {
          console.error(err.message);
          res.writeHead(400);
          res.end("{}");
        });
    });
  },
  transformIndexHtml: {
    order: "pre",
    handler(html) {
      const bootstrap = `const demoIndex=Number(sessionStorage.demoIndex)||0;const demoSession=${JSON.stringify(sessions)}[demoIndex];localStorage.setItem("sb-127-auth-token",JSON.stringify(demoSession));sessionStorage.setItem("company_choice_made","1");document.addEventListener("DOMContentLoaded",()=>{const bar=document.createElement("div");bar.style.cssText="position:fixed;bottom:0;left:0;right:0;text-align:center;background:#172554;color:white;font:12px system-ui;padding:6px;z-index:45";bar.textContent="Demo Azienda 2 · Dati sintetici · ";
const select=document.createElement("select");select.style="color:#172554;background:white";select.setAttribute("aria-label","Profilo demo");["Paolo · Titolare","Giulia · Responsabile","Luca · Collaboratore"].forEach((label,i)=>select.add(new Option(label,i)));select.value=demoIndex;select.onchange=()=>{sessionStorage.demoIndex=select.value;location.href=select.value==="1"?"/azienda/attivita?tab=registro&riepilogo=persone":"/azienda/attivita"};bar.append(select);
const headers={Authorization:"Bearer "+demoSession.access_token};
if(!demoIndex){const b=document.createElement("button");b.style="margin-left:10px;text-decoration:underline";b.textContent="Simula le 08:00";b.onclick=async()=>{const r=await fetch("/__os360/simula",{method:"POST",headers});b.textContent=await r.json()?"Report consegnato":"Nessun nuovo report"};bar.append(b);const q=document.createElement("button");q.style="margin-left:10px;text-decoration:underline";q.textContent="Simula preventivo accettato";q.onclick=async()=>{const r=await fetch("/__os360/simula-preventivo",{method:"POST",headers});if(r.ok)location.reload()};bar.append(q)}
fetch("/__os360/rest/v1/notifications",{headers}).then(r=>r.json()).then(list=>{if(list.length){const a=document.createElement("a");a.style="margin-left:10px;text-decoration:underline";a.href=list[0].action_url;a.textContent=list[0].title+" · "+list[0].body;bar.append(a)}});document.body.append(bar);document.body.style.paddingBottom="36px"});`;
      return html
        .replace(
          /<link\b[^>]*rel=["'](?:preconnect|dns-prefetch)["'][^>]*>/gi,
          "",
        )
        .replace(
          "<head>",
          `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self' ws://127.0.0.1:${port}; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; frame-src 'none'; form-action 'self'; base-uri 'self'; object-src 'none'"><script>${bootstrap}</script>`,
        );
    },
  },
};
const { config } = await loadConfigFromFile({
  command: "serve",
  mode: "development",
});
config.server = { proxy: {} };
config.plugins = config.plugins
  .flat(Infinity)
  .filter(
    (p) =>
      p &&
      [
        "prebuilt-browser-assets",
        "prebuilt-browser-package-imports",
        "direct-named-vendor-imports",
        "vite:react-swc:resolve-runtime",
        "vite:react-swc",
        "vite:react-virtual-preamble",
      ].includes(p.name),
  );
const server = await createServer(
  mergeConfig(config, {
    configFile: false,
    optimizeDeps: { entries: ["index.html"] },
    plugins: [plugin],
    cacheDir: "work/registro-demo/vite-" + port,
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(origin + "/__os360"),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY":
        JSON.stringify("demo-locale"),
    },
    server: {
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem}",
          "**/.git/**",
          "**/work/operations-os360/**",
        ],
      },
      host: "127.0.0.1",
      port,
      strictPort: true,
      cors: false,
      headers: { "Cache-Control": "no-store" },
    },
  }),
);
await server.listen();
console.log(origin + "/azienda/attivita?tab=registro");
