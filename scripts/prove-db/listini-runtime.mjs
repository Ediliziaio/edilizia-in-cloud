// Laboratorio usa e getta. Solo Docker locale, senza porte pubblicate.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import {
  docker,
  assertNativeIsolation,
  nativeToken,
  nativeRequest,
  nativeSql,
  nativeSession,
} from "../../dev/operations-os360-local/native-runtime.mjs";

export async function sessioni(container) {
  assert.match(container, /^eic-history-[a-f0-9]{10}$/);
  const local = {
    databaseContainer: container,
    database: "postgres",
    ports: { rest: 3002, auth: 9999 },
  };
  assertNativeIsolation(local);
  assert.equal(
    nativeSql(
      local,
      "select current_setting('cron.launch_active_jobs')",
    ).trim(),
    "off",
  );
  assert.equal(
    nativeSql(
      local,
      "select count(*) from supabase_migrations.schema_migrations where version in ('20291213110000','20291213111000')",
    ).trim(),
    "2",
  );
  mkdirSync("node_modules/.cache", { recursive: true });
  const path = "node_modules/.cache/" + container + "-listini.json";
  const secret = () => randomBytes(40).toString("base64url");
  if (!existsSync(path))
    writeFileSync(
      path,
      JSON.stringify({
        jwtSecret: secret(),
        actorPassword: secret(),
        dbPassword: secret(),
      }),
      { mode: 0o600, flag: "wx" },
    );
  const v = { ...JSON.parse(readFileSync(path, "utf8")), ...local, actors: [] };
  for (const s of [v.jwtSecret, v.actorPassword, v.dbPassword])
    assert.match(s, /^[A-Za-z0-9_-]{54}$/);
  const id = docker(["inspect", "-f", "{{.Id}}", container]).trim();
  function start(kind, image, env) {
    const name = container + "-" + kind;
    if (
      docker([
        "ps",
        "--filter",
        "name=^/" + name + "$",
        "--format",
        "{{.Names}}",
      ]).trim() === name
    ) {
      assert.equal(
        docker(["inspect", "-f", "{{.HostConfig.NetworkMode}}", name]).trim(),
        "container:" + id,
      );
      return;
    }
    const args = [
      "run",
      "--rm",
      "--pull=never",
      "-d",
      "--network",
      "container:" + container,
      "--name",
      name,
    ];
    for (const [k, val] of Object.entries(env)) args.push("-e", k + "=" + val);
    try {
      docker([...args, image]);
    } catch {
      throw Error("Avvio fallito " + kind);
    }
  }
  // Auth usa il proprio schema ufficiale su un DB separato del solo laboratorio.
  if (
    nativeSql(
      local,
      "select count(*) from pg_database where datname='listini_auth'",
    ).trim() === "0"
  ) {
    nativeSql(
      local,
      "create database listini_auth owner supabase_auth_admin template template0;",
    );
    nativeSql(
      { ...local, database: "listini_auth" },
      "create schema auth authorization supabase_auth_admin;",
    );
  }
  try {
    nativeSql(
      local,
      `alter role authenticator password '${v.dbPassword}';alter role supabase_auth_admin password '${v.dbPassword}';`,
    );
  } catch {
    throw Error("Inizializzazione ruoli locali fallita");
  }
  start("auth", "public.ecr.aws/supabase/gotrue:v2.197.0", {
    API_EXTERNAL_URL: "http://127.0.0.1:9999",
    GOTRUE_API_HOST: "127.0.0.1",
    GOTRUE_API_PORT: "9999",
    PORT: "9999",
    GOTRUE_DB_DRIVER: "postgres",
    GOTRUE_DB_DATABASE_URL: `postgresql://supabase_auth_admin:${v.dbPassword}@127.0.0.1:5432/listini_auth`,
    GOTRUE_SITE_URL: "http://127.0.0.1",
    GOTRUE_DISABLE_SIGNUP: "true",
    GOTRUE_EXTERNAL_EMAIL_ENABLED: "true",
    GOTRUE_MAILER_AUTOCONFIRM: "true",
    GOTRUE_JWT_SECRET: v.jwtSecret,
    GOTRUE_JWT_AUD: "authenticated",
    GOTRUE_JWT_ADMIN_ROLES: "service_role",
    GOTRUE_LOG_LEVEL: "warn",
  });
  start("rest", "postgrest/postgrest:v14.5", {
    PGRST_DB_URI: `postgresql://authenticator:${v.dbPassword}@127.0.0.1:5432/postgres`,
    PGRST_DB_SCHEMAS: "public",
    PGRST_DB_ANON_ROLE: "anon",
    PGRST_DB_EXTRA_SEARCH_PATH: "public,extensions",
    PGRST_JWT_SECRET: v.jwtSecret,
    PGRST_SERVER_HOST: "127.0.0.1",
    PGRST_SERVER_PORT: "3002",
    PGRST_DB_MAX_ROWS: "1000",
  });
  for (let i = 0; i < 10; i++) {
    if (
      (await nativeRequest(v, 9999, "/health").catch(() => null))?.status ===
      200
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const actors = [];
  for (const key of ["admin", "altra"]) {
    const email = randomUUID() + "@example.invalid";
    const r = await nativeRequest(
      v,
      9999,
      "/admin/users",
      "POST",
      {
        email,
        password: v.actorPassword,
        email_confirm: true,
        role: "authenticated",
      },
      {
        "Content-Type": "application/json",
        Authorization: "Bearer " + nativeToken(v, "service_role"),
      },
    );
    assert.equal(r.status, 200, "Creazione utente sintetico " + r.status);
    const user = JSON.parse(r.body.toString());
    assert.match(user.id, /^[a-f0-9-]{36}$/);
    v.actors.push({ key, id: user.id, email });
    const session = await nativeSession(v, key);
    actors.push({
      id: user.id,
      company: randomUUID(),
      token: session.access_token,
    });
  }
  const cliente = randomUUID();
  const seed = [...actors, { id: cliente, company: actors[0].company }];
  nativeSql(
    local,
    `begin;set local session_replication_role=replica;
    insert into public.companies(id,name,email,status,payment_method,billing_mode) values
    ${actors.map((a) => `('${a.company}','Listini QA','${a.company}@example.invalid','active','comped','native')`).join(",")};
    insert into auth.users(id,email) values ${seed.map((a) => `('${a.id}','${a.id}@example.invalid')`).join(",")};
    insert into public.profiles(id,company_id,first_name,last_name,email) values
    ${seed.map((a) => `('${a.id}','${a.company}','QA','Listino','${a.id}@example.invalid')`).join(",")};
    update public.profiles set customer_type='appaltatore' where id='${cliente}';
    insert into public.user_roles(user_id,role) values ${actors.map((a) => `('${a.id}','company_admin')`).join(",")};
    insert into public.anagrafica_azienda(company_id,ragione_sociale,partita_iva,codice_fiscale,indirizzo_via,indirizzo_cap,indirizzo_comune,indirizzo_provincia)
    values('${actors[0].company}','QA Demo','00000000000','00000000000','Via Test 1','00100','Roma','RM');commit;`,
  );
  async function request(path, method = "GET", body, actor = 0, headers = {}) {
    return nativeRequest(v, 3002, path, method, body, {
      ...headers,
      "Content-Type": "application/json",
      Authorization: "Bearer " + actors[actor].token,
    });
  }
  let prova;
  for (let i = 0; i < 15; i++) {
    prova = await request("/profiles?select=id&id=eq." + cliente);
    if (prova.status !== 503) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (prova.status !== 200) {
    const e = JSON.parse(prova.body);
    throw Error(
      "Profili " + prova.status + " " + e.code + " " + e.message?.slice(0, 115),
    );
  }
  assert.equal(JSON.parse(prova.body)[0]?.id, cliente);
  console.log("OK GoTrue, due sessioni e PostgREST isolati");
  return { request, cliente, c: actors[0].company, user: actors[0].id };
}
