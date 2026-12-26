#!/usr/bin/env node
/** Real HTTP/JWT/PostgREST verification against a disposable local database. */
import assert from "node:assert/strict";
import { verifyFieldHttp } from "./verify-field-http.mjs";
import { createRequire } from "node:module";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  openSync,
  closeSync,
  existsSync,
  rmSync,
} from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = process.argv[2];
const binary = process.env.EIC_AUTH_PGRST_BIN;
if (
  !fixture ||
  process.env.EIC_AUTH_LOCAL_TEST !== "1" ||
  !binary ||
  !existsSync(binary)
)
  throw new Error(
    "Provide the synthetic fixture and verified local PostgREST binary.",
  );
const { Client } = createRequire(import.meta.url)(
  process.env.EIC_AUTH_PG_CLIENT ||
    join(root, "scripts/fixtures/authorization-runtime/node_modules/pg"),
);
const A = "a0000000-0000-4000-8000-000000000001";
const admin = "10000000-0000-4000-8000-000000000001";
const staff = "10000000-0000-4000-8000-000000000002";
const other = "10000000-0000-4000-8000-000000000003";
const connection = {
  host: "127.0.0.1",
  port: 6546,
  user: "postgres",
  connectionTimeoutMillis: 3000,
};
const database = "authorization_http_fixture";
const control = new Client({ ...connection, database: "postgres" });
const setup = new Client({ ...connection, database });
const directory = mkdtempSync(join(tmpdir(), "eic-action-http-"));
const secret = randomBytes(48).toString("hex");
const b64 = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
const token = (sub, role = "authenticated") => {
  const data =
    b64({ alg: "HS256", typ: "JWT" }) +
    "." +
    b64({
      ...(sub ? { sub } : {}),
      role,
      exp: Math.floor(Date.now() / 1000) + 300,
    });
  return (
    data + "." + createHmac("sha256", secret).update(data).digest("base64url")
  );
};
const api = async (
  path,
  {
    subject = staff,
    role = "authenticated",
    method = "GET",
    body,
    headers = {},
    anonymous = false,
  } = {},
) => {
  const response = await fetch("http://127.0.0.1:6547/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(!anonymous
        ? { Authorization: "Bearer " + token(subject, role) }
        : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(3000),
  });
  const raw = await response.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    data = raw;
  }
  return { status: response.status, data };
};
const rpc = (name, body, options = {}) =>
  api("rpc/" + name, { method: "POST", body, ...options });
const save = (revision, actions, options = {}) =>
  rpc(
    "authorization_save_user",
    {
      _company: A,
      _target: staff,
      _expected_revision: revision,
      _legacy_patch: {},
      _action_changes: actions,
    },
    { subject: admin, ...options },
  );
const location = (command, id = null, payload = {}, options = {}) =>
  rpc(
    "authorization_manage_sede",
    { _company: A, _id: id, _command: command, _payload: payload },
    options,
  );
const allow = { decision: "allow", scope: "company" },
  deny = { decision: "deny", scope: "company" };
const checks = [];
const check = (name, condition) => {
  assert.ok(condition, name);
  checks.push(name);
};
let created = false,
  started = false,
  server,
  log;
try {
  await control.connect();
  await control.query("CREATE DATABASE " + database);
  created = true;
  await setup.connect();
  await setup.query(readFileSync(fixture, "utf8"));
  for (const [v, name] of [
    ["000100", "compatibility"],
    ["000200", "runtime"],
    ["000300", "delegation"],
    ["000400", "resource_bindings"],
    ["000500", "field_scopes"],
    ["000600", "preserve_inherited"],
    ["000700", "field_reads"],
    ["000800", "field_children"],
    ["000900", "field_assignment_batch"],
    ["001000", "field_progress_reads"],
    ["001100", "field_progress_children"],
    ["001200", "field_existing_phase_rpc"],
    ["001300", "field_existing_quantities_rpc"],
    ["001400", "field_existing_role_rpc"],
    ["001500", "field_raw_reads"],
    ["001600", "field_state_commands"],
    ["001700", "field_report_scope"],
    ["001800", "field_progress_rollup"],
    ["001900", "field_sites"],
    ["002000", "field_existing_sites"],
    ["002100", "field_report_preflight"],
    ["002200", "field_site_headers"],
    ["002300", "field_mutation_fence"],
  ])
    await setup.query(
      readFileSync(
        join(
          root,
          `supabase/migrations/20300131${v}_action_permissions_${name}.sql`,
        ),
        "utf8",
      ),
    );
  await setup.query(
    readFileSync(
      join(
        root,
        "supabase/migrations/20300131002400_action_permissions_field_atomic_photos.sql",
      ),
      "utf8",
    ),
  );
  await setup.query(
    readFileSync(
      join(
        root,
        "supabase/migrations/20300131002700_action_permissions_field_report_progress.sql",
      ),
      "utf8",
    ),
  );
  await setup.query(
    readFileSync(
      join(
        root,
        "supabase/migrations/20300131002900_action_permissions_field_progress_permissions.sql",
      ),
      "utf8",
    ),
  );
  // The actual queued sender now performs the work-report preflight before
  // uploading or inserting. Install its exact migration helpers and endpoint;
  // the existing field assignment, physical guards and HTTP checks stay real.
  // Full Giornale lifecycle/callbacks have a separate native and canonical suite.
  await setup.query(
    readFileSync(
      join(
        root,
        "supabase/migrations/20300131015100_action_permissions_work_report_catalog.sql",
      ),
      "utf8",
    ),
  );
  const workReports = readFileSync(
    join(
      root,
      "supabase/migrations/20300131015200_action_permissions_work_reports.sql",
    ),
    "utf8",
  );
  const guard = workReports.indexOf(
    "CREATE FUNCTION private.authorization_work_report_assert(",
  );
  if (guard < 0 || !workReports.startsWith("-- Giornale"))
    throw Error("Missing real work-report preflight helpers");
  await setup.query(workReports.slice(0, guard) + "\nCOMMIT;");
  const surfaces = readFileSync(
    join(
      root,
      "supabase/migrations/20300131015300_action_permissions_work_reports_surfaces.sql",
    ),
    "utf8",
  );
  const preflight = surfaces.indexOf(
    "CREATE FUNCTION public.authorization_work_report_preflight(",
  );
  if (preflight < 0 || !surfaces.slice(preflight).trimEnd().endsWith("COMMIT;"))
    throw Error("Missing real work-report preflight endpoint");
  await setup.query("BEGIN;\n" + surfaces.slice(preflight));
  await setup.query(
    "CREATE ROLE authenticator LOGIN NOINHERIT;GRANT anon,authenticated,service_role TO authenticator",
  );
  if (process.env.EIC_AUTH_BROWSER_TEST === "1") {
    const { prepareWorkspaceBrowserFixture } = await import(
      "./verify-workspace-browser.mjs"
    );
    await prepareWorkspaceBrowserFixture(setup);
    const { prepareFieldBrowserFixture } = await import(
      "./verify-field-browser.mjs"
    );
    await prepareFieldBrowserFixture(setup);
  }
  await setup.query(
    "INSERT INTO company_subscriptions VALUES($1,gen_random_uuid(),'active')",
    [A],
  );
  const config = join(directory, "postgrest.conf");
  writeFileSync(
    config,
    `db-uri = "postgresql://authenticator@127.0.0.1:6546/${database}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = 6547\ndb-pool = 3\ndb-channel-enabled = false\n`,
    { mode: 0o600 },
  );
  log = openSync(join(directory, "postgrest.log"), "w");
  server = spawn(binary, [config], { stdio: ["ignore", log, log] });
  started = true;
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null)
      throw new Error(
        "PostgREST stopped before startup: " +
          readFileSync(join(directory, "postgrest.log"), "utf8"),
      );
    try {
      const response = await api("", { anonymous: true });
      if (response.status === 200) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((done) => setTimeout(done, 50));
  }
  check("Real PostgREST startup", ready);
  const anonymous = await save(
    0,
    { "trasversale.1.2": allow },
    { anonymous: true },
  );
  check("Anonymous grant rejected", anonymous.status >= 400);
  const direct = await api("staff_permissions?user_id=eq." + staff, {
    subject: admin,
    method: "PATCH",
    body: {
      action_permissions: { version: 1, actions: { "trasversale.1.2": allow } },
    },
  });
  check("Direct metadata patch rejected", direct.status === 403);
  const workspace = await rpc(
    "authorization_user_workspace",
    { _company: A, _target: staff },
    { subject: admin },
  );
  check(
    "Administrator workspace through HTTP",
    workspace.status === 200 &&
      workspace.data.management.mode === "administrator" &&
      !("must_change_password" in workspace.data.permissions),
  );
  // Released switched off: nothing can be saved until an action is activated.
  const switchedOff = await save(0, { "trasversale.1.2": allow });
  const untouched = await setup.query(
    "SELECT action_permissions,action_permissions_revision::int AS revision FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
    [staff, A],
  );
  check(
    "A switched-off action cannot be saved over HTTP",
    switchedOff.status >= 400 &&
      switchedOff.status < 500 &&
      untouched.rows[0].action_permissions === null &&
      untouched.rows[0].revision === 0,
  );
  // Activated only inside this disposable database.
  await setup.query(
    "UPDATE private.authorization_actions SET binding_ready=true WHERE action_id IN('trasversale.1.1','trasversale.1.2','trasversale.1.3')",
  );
  const granted = await save(0, { "trasversale.1.2": allow });
  check(
    "Sparse action grant confirmed",
    granted.status === 200 &&
      granted.data.changed === true &&
      granted.data.revision === 1,
  );
  const createdSite = await location("crea", null, {
    nome: "Sede HTTP",
    tipo: "ufficio",
  });
  check(
    "Narrow grant creates a site",
    createdSite.status === 200 &&
      createdSite.data.ok === true &&
      typeof createdSite.data.sede.id === "string",
  );
  const id = createdSite.data.sede.id;
  const missing = await location(
    "aggiorna",
    "90000000-0000-4000-8000-000000000001",
    { nome: "Non esiste" },
    { subject: admin },
  );
  check(
    "Missing location is an explicit 404",
    missing.status === 404 && missing.data.code === "PT404",
  );
  await setup.query("DELETE FROM company_subscriptions WHERE company_id=$1", [
    A,
  ]);
  const quota = await location(
    "crea",
    null,
    { nome: "Sede oltre il piano", tipo: "ufficio" },
    { subject: admin },
  );
  check(
    "Plan limit is an explicit 403",
    quota.status === 403 && quota.data.message === "LIMITE_PIANO",
  );
  await setup.query(
    "INSERT INTO company_subscriptions VALUES($1,gen_random_uuid(),'active')",
    [A],
  );
  const update = await location("aggiorna", id, { nome: "Vietata" });
  check("Sibling edit remains denied", update.status === 403);
  const spoof = await location(
    "elimina",
    id,
    {},
    { headers: { "x-commercial-actor": admin } },
  );
  check("Actor header cannot override verified JWT", spoof.status === 403);
  const tenant = await location(
    "crea",
    null,
    { nome: "Azienda diversa", tipo: "ufficio" },
    { subject: other },
  );
  check("Other tenant administrator remains denied", tenant.status === 403);
  const stale = await save(0, { "trasversale.1.3": allow });
  check(
    "Stale save is an HTTP conflict",
    stale.status === 409 && stale.data.code === "PT409",
  );
  const deniedRead = await save(1, { "trasversale.1.1": deny });
  check(
    "Read denial saved independently",
    deniedRead.status === 200 && deniedRead.data.revision === 2,
  );
  const read = await api("sedi?company_id=eq." + A);
  check(
    "Native REST table read honors denial",
    read.status === 200 && Array.isArray(read.data) && read.data.length === 0,
  );
  await setup.query(
    "UPDATE user_roles SET role='company_admin' WHERE user_id=$1",
    [staff],
  );
  const promotedRead = await api("sedi?company_id=eq." + A);
  check(
    "Promotion keeps the actual administrator read despite a stored staff denial",
    promotedRead.status === 200 && promotedRead.data.length === 1,
  );
  const promotedWrite = await location("aggiorna", id, {
    nome: "Sede amministratore HTTP",
  });
  check(
    "Promotion keeps the actual administrator write",
    promotedWrite.status === 200 && promotedWrite.data.ok === true,
  );
  await setup.query(
    "UPDATE user_roles SET role='company_staff' WHERE user_id=$1",
    [staff],
  );
  const demotedRead = await api("sedi?company_id=eq." + A);
  check(
    "Returning to staff reapplies its saved scope without a login reset",
    demotedRead.status === 200 && demotedRead.data.length === 0,
  );
  const hiddenResponse = await location("crea", null, {
    nome: "Sede nascosta HTTP",
    tipo: "ufficio",
    note_interne: "riservato",
  });
  check(
    "Mutation response does not bypass read denial",
    hiddenResponse.status === 200 &&
      Object.keys(hiddenResponse.data.sede).join(",") === "id",
  );
  const facadeBody = {
    _company: A,
    _id: null,
    _command: "crea",
    _payload: { nome: "Sede service HTTP", tipo: "ufficio" },
  };
  const privateFacade = await rpc(
    "authorization_service_manage_sede",
    facadeBody,
    { subject: admin },
  );
  check(
    "Authenticated user cannot call service-only facade",
    privateFacade.status >= 400,
  );
  const service = await rpc("authorization_service_manage_sede", facadeBody, {
    subject: null,
    role: "service_role",
    headers: { "x-commercial-actor": admin },
  });
  check(
    "Verified service actor passes the same command",
    service.status === 200 && service.data.ok === true,
  );
  const noActor = await rpc("authorization_service_manage_sede", facadeBody, {
    subject: null,
    role: "service_role",
  });
  check("Service command without actor cannot write", noActor.status >= 400);
  const unchanged = await setup.query(
    "SELECT can_edit_settings,can_edit_settings_orders,can_view_settings_people FROM staff_permissions WHERE user_id=$1",
    [staff],
  );
  assert.deepEqual(unchanged.rows[0], {
    can_edit_settings: false,
    can_edit_settings_orders: false,
    can_view_settings_people: false,
  });
  checks.push("No broad settings/users grant");
  await setup.query(
    "DELETE FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
    [staff, A],
  );
  const firstGrant = await save(0, { "trasversale.1.1": allow });
  check(
    "The first isolated grant does not enable default courses or financial amounts",
    firstGrant.status === 200 &&
      firstGrant.data.permissions.can_view_formazione === false &&
      firstGrant.data.permissions.can_view_order_amounts === false,
  );
  const passwordFlag = (
    await setup.query(
      "SELECT must_change_password FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
      [staff, A],
    )
  ).rows[0];
  check(
    "Creating permission metadata does not force an existing account to change its password",
    passwordFlag.must_change_password === false,
  );
  await verifyFieldHttp(setup, rpc, check, api);
  if (process.env.EIC_AUTH_BROWSER_TEST === "1") {
    const { verifyWorkspaceBrowser } = await import(
      "./verify-workspace-browser.mjs"
    );
    const browser = await verifyWorkspaceBrowser(setup, token, root);
    const { verifyFieldBrowser } = await import("./verify-field-browser.mjs");
    const fieldBrowser = await verifyFieldBrowser(setup, token, root);
    console.log(JSON.stringify({ field_browser: fieldBrowser }));
    process.stdout.write(JSON.stringify({ workspace_browser: browser }) + "\n");
  }
  process.stdout.write(
    JSON.stringify({
      result: "PASS",
      checks: checks.length,
      names: checks,
      production_access: false,
    }) + "\n",
  );
} finally {
  if (started && server?.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([
      new Promise((done) => server.once("exit", done)),
      new Promise((done) => setTimeout(done, 2000)),
    ]);
    if (server.exitCode === null) server.kill("SIGKILL");
  }
  if (log !== undefined) closeSync(log);
  rmSync(directory, { recursive: true, force: true });
  await setup.end().catch(() => {});
  if (created)
    await control.query("DROP DATABASE " + database + " WITH (FORCE)");
  await control.end().catch(() => {});
}
