import { createServer, loadConfigFromFile, mergeConfig } from "vite";
import { randomBytes } from "node:crypto";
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
const apis = await Promise.all(
  sessions.map((session) =>
    localBackend({
      access: session.access_token,
      session,
      origin,
      localPool,
      team,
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
  const name = path.split("/rest/v1/rpc/")[1];
  if (
    [
      "attivita_registro_giorno",
      "registro_accesso",
      "registro_configura",
    ].includes(name) &&
    req.method === "POST"
  ) {
    let body = "";
    for await (const part of req) {
      body += part;
      if (body.length > 2048) throw Error("Richiesta troppo grande");
    }
    const p = JSON.parse(body);
    const args =
      name === "registro_configura"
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
  if (
    req.method === "GET" &&
    [
      "ufficio_membri",
      "appointments",
      "hr_festivita",
      "hr_richieste",
      "order_campo_assignments",
      "orders_visibili",
      "employees_visibili",
      "orders",
      "v_orders_operativi",
    ].includes(path.replace("/rest/v1/", ""))
  )
    return answer([]);
  const person = team[i];
  const single = req.headers.accept?.includes("object+json");
  if (path === "/rest/v1/rpc/get_internal_chat_profiles") return answer(team);
  if (path === "/rest/v1/hr_profili") {
    const row = {
      id: uuid(20 + i),
      user_id: actor,
      company_id: COMPANY,
      nome: person.first_name,
      cognome: person.last_name,
      attivo: true,
      ore_giornaliere: 8,
      ferie_residue: 12,
      permessi_residui_ore: 4,
    };
    return answer(single ? row : [row]);
  }
  if (path === "/rest/v1/hr_timbrature") {
    const rows = punches.get(actor) || [];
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
if(!demoIndex){const b=document.createElement("button");b.style="margin-left:10px;text-decoration:underline";b.textContent="Simula le 08:00";b.onclick=async()=>{const r=await fetch("/__os360/simula",{method:"POST",headers});b.textContent=await r.json()?"Report consegnato":"Nessun nuovo report"};bar.append(b)}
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
