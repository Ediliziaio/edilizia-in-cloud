#!/usr/bin/env node
/** Local PostgreSQL concurrency/ACL verification. Never connects to Supabase. */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { verifyFieldBatch } from "./verify-field-batch.mjs";
import { verifyFieldAssignment } from "./verify-field.mjs";
import { verifyInheritedTrigger } from "./verify-inherited.mjs";
import { verifyFieldStateConcurrency } from "./verify-field-state.mjs";
import { verifyFieldMutations } from "./verify-field-mutations.mjs";
import { verifyFieldPhotos } from "./verify-field-photos.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { Client } = createRequire(import.meta.url)(
  process.env.EIC_AUTH_PG_CLIENT ||
    resolve(root, "scripts/fixtures/authorization-runtime/node_modules/pg"),
);
const fixture = process.argv[2];
if (!fixture || process.env.EIC_AUTH_LOCAL_TEST !== "1")
  throw new Error("Provide the synthetic fixture and EIC_AUTH_LOCAL_TEST=1.");
const connection = {
  host: "127.0.0.1",
  port: 6546,
  user: "postgres",
  database: "authorization_fixture",
  connectionTimeoutMillis: 3000,
};
const control = new Client({ ...connection, database: "postgres" });
await control.connect();
const clients = [];
let checks = 0;
let created = false;
const make = async () => {
  const c = new Client(connection);
  await c.connect();
  clients.push(c);
  await c.query("SET statement_timeout=8000");
  return c;
};
const A = "a0000000-0000-4000-8000-000000000001";
const admin = "10000000-0000-4000-8000-000000000001";
const staff = "10000000-0000-4000-8000-000000000002";
const otherAdmin = "10000000-0000-4000-8000-000000000006";
const begin = async (c, actor) => {
  await c.query("BEGIN");
  await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [actor]);
  await c.query("SET LOCAL ROLE authenticated");
};
const save = (c, rev, patch) =>
  c.query(
    "SELECT public.authorization_save_user($1,$2,$3,$4::jsonb,$5::jsonb)",
    [A, staff, rev, JSON.stringify(patch), "{}"],
  );
const lock = (c) =>
  c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('authorization-company:'||$1,0))",
    [A],
  );
const waitForLock = async (c, pid) => {
  for (let i = 0; i < 100; i++) {
    const { rows } = await c.query(
      "SELECT wait_event FROM pg_stat_activity WHERE pid=$1",
      [pid],
    );
    if (rows[0]?.wait_event === "advisory") return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(
    "The competing transaction never reached the expected advisory lock.",
  );
};
try {
  assert.match(
    (await control.query("SHOW server_version")).rows[0].server_version,
    /^17\./,
  );
  await control.query("CREATE DATABASE authorization_fixture");
  created = true;
  const setup = await make();
  await setup.query(readFileSync(fixture, "utf8"));
  const inheritedPrivateUsage = (
    await setup.query(
      "SELECT has_schema_privilege('authenticated','private','USAGE') AS allowed",
    )
  ).rows[0].allowed;
  for (const [v, name] of [
    ["010000", "compatibility"],
    ["020000", "runtime"],
    ["030000", "delegation"],
    ["040000", "resource_bindings"],
    ["050000", "field_scopes"],
    ["060000", "preserve_inherited"],
    ["070000", "field_reads"],
    ["080000", "field_children"],
    ["090000", "field_assignment_batch"],
    ["100000", "field_progress_reads"],
    ["110000", "field_progress_children"],
    ["120000", "field_existing_phase_rpc"],
    ["130000", "field_existing_quantities_rpc"],
    ["140000", "field_existing_role_rpc"],
    ["150000", "field_raw_reads"],
    ["160000", "field_state_commands"],
    ["170000", "field_report_scope"],
    ["180000", "field_progress_rollup"],
    ["190000", "field_sites"],
    ["200000", "field_existing_sites"],
    ["210000", "field_report_preflight"],
    ["220000", "field_site_headers"],
    ["230000", "field_mutation_fence"],
  ])
    await setup.query(
      readFileSync(
        resolve(
          root,
          `supabase/migrations/20290911${v}_action_permissions_${name}.sql`,
        ),
        "utf8",
      ),
    );
  await setup.query(
    readFileSync(
      resolve(
        root,
        "supabase/migrations/20290912010000_action_permissions_field_atomic_photos.sql",
      ),
      "utf8",
    ),
  );
  await setup.query(
    readFileSync(
      resolve(
        root,
        "supabase/migrations/20290912040000_action_permissions_field_report_progress.sql",
      ),
      "utf8",
    ),
  );
  await setup.query(
    readFileSync(
      resolve(
        root,
        "supabase/migrations/20290912060000_action_permissions_field_progress_permissions.sql",
      ),
      "utf8",
    ),
  );
  checks += await verifyFieldAssignment(setup);
  const fieldBatch = await verifyFieldBatch(setup);
  checks += fieldBatch.checks;
  console.log(
    JSON.stringify({ field_batch: fieldBatch, production_access: false }),
  );
  checks += await verifyInheritedTrigger(setup);
  checks += await verifyFieldPhotos(setup, make);
  checks += await verifyFieldStateConcurrency(setup, make);
  const fieldMutations = await verifyFieldMutations(setup);
  checks += fieldMutations.checks;
  console.log(
    JSON.stringify({
      field_mutations: fieldMutations,
      production_access: false,
    }),
  );
  await setup.query("INSERT INTO profiles(id,company_id) VALUES($1,$2);", [
    otherAdmin,
    A,
  ]);
  await setup.query(
    "INSERT INTO user_roles(user_id,role) VALUES($1,'company_admin')",
    [otherAdmin],
  );
  const first = await make(),
    second = await make();
  const pid = Number(
    (await second.query("SELECT pg_backend_pid() AS pid")).rows[0].pid,
  );

  // Revoking authority while the request waits must invalidate the save.
  await begin(first, admin);
  await lock(first);
  await begin(second, otherAdmin);
  const pending = save(second, 0, { can_view_billing: true }).then(
    () => ({ ok: true }),
    (error) => ({ ok: false, error }),
  );
  await waitForLock(control, pid);
  await setup.query(
    "DELETE FROM user_roles WHERE user_id=$1 AND role='company_admin'",
    [otherAdmin],
  );
  await first.query("COMMIT");
  const denied = await pending;
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, "42501");
  checks++;
  await second.query("ROLLBACK");
  assert.equal(
    (
      await setup.query(
        "SELECT can_view_billing FROM staff_permissions WHERE user_id=$1",
        [staff],
      )
    ).rows[0].can_view_billing,
    false,
  );
  checks++;

  // Two editors using one revision must never overwrite each other silently.
  await setup.query(
    "INSERT INTO user_roles(user_id,role) VALUES($1,'company_admin')",
    [otherAdmin],
  );
  await begin(first, admin);
  await lock(first);
  await begin(second, otherAdmin);
  const stale = save(second, 0, { can_view_billing: false }).then(
    () => ({ ok: true }),
    (error) => ({ ok: false, error }),
  );
  await waitForLock(control, pid);
  await save(first, 0, { can_view_billing: true });
  await first.query("COMMIT");
  const conflict = await stale;
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, "PT409");
  checks++;
  await second.query("ROLLBACK");
  assert.equal(
    (
      await setup.query(
        "SELECT can_view_billing FROM staff_permissions WHERE user_id=$1",
        [staff],
      )
    ).rows[0].can_view_billing,
    true,
  );
  checks++;
  assert.equal(
    Number(
      (await setup.query("SELECT count(*) FROM authorization_permission_audit"))
        .rows[0].count,
    ),
    1,
  );
  checks++;

  // Direct API metadata changes remain forbidden to a company administrator.
  await begin(first, admin);
  await assert.rejects(
    first.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
      [JSON.stringify({ version: 1, actions: {} }), staff],
    ),
    (e) => e.code === "42501",
  );
  checks++;
  await first.query("ROLLBACK");
  const privileges = await setup.query(
    "SELECT has_function_privilege('anon','public.authorization_save_user(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') AS anonymous,has_schema_privilege('authenticated','private','USAGE') AS private_schema,has_function_privilege('authenticated','public.authorization_save_user(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') AS authenticated",
  );
  assert.deepEqual(privileges.rows[0], {
    anonymous: false,
    private_schema: inheritedPrivateUsage,
    authenticated: true,
  });
  checks++;

  assert.deepEqual(
    (
      await setup.query(
        "SELECT has_table_privilege('authenticated','private.authorization_actions','SELECT') AS catalog,has_function_privilege('authenticated','private.authorization_build_snapshot(uuid,uuid)','EXECUTE') AS snapshot",
      )
    ).rows[0],
    { catalog: false, snapshot: false },
  );
  checks++;

  // Two simultaneous creates on a free plan cannot both pass the count.
  await begin(first, admin);
  await first.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('authorization-sedi:'||$1,0))",
    [A],
  );
  await begin(second, otherAdmin);
  const createSede = (c, name) =>
    c.query(
      "SELECT public.authorization_manage_sede($1,NULL,'crea',$2::jsonb)",
      [A, JSON.stringify({ nome: name, tipo: "ufficio" })],
    );
  const secondCreate = createSede(second, "Seconda sede concorrente").then(
    () => ({ ok: true }),
    (error) => ({ ok: false, error }),
  );
  await waitForLock(control, pid);
  await createSede(first, "Prima sede concorrente");
  await first.query("COMMIT");
  const planDenied = await secondCreate;
  assert.equal(planDenied.ok, false);
  assert.equal(planDenied.error.message, "LIMITE_PIANO");
  checks++;
  await second.query("ROLLBACK");
  const sites = await setup.query(
    "SELECT count(*)::int AS count,count(*) FILTER(WHERE attiva AND principale)::int AS primary_count FROM sedi WHERE company_id=$1",
    [A],
  );
  assert.deepEqual(sites.rows[0], { count: 1, primary_count: 1 });
  checks++;

  // Recheck the real actor after a command waits, rather than authorizing
  // from a stale service-key precheck made by an edge before the lock.
  await setup.query(
    "UPDATE staff_permissions SET can_edit_settings_orders=true WHERE user_id=$1",
    [staff],
  );
  await begin(first, admin);
  await first.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('authorization-sedi:'||$1,0))",
    [A],
  );
  await begin(second, staff);
  const revokedCreate = createSede(second, "Sede dopo revoca").then(
    () => ({ ok: true }),
    (error) => ({ ok: false, error }),
  );
  await waitForLock(control, pid);
  await setup.query(
    "UPDATE staff_permissions SET can_edit_settings_orders=false WHERE user_id=$1",
    [staff],
  );
  await first.query("COMMIT");
  const revocation = await revokedCreate;
  assert.equal(revocation.ok, false);
  assert.equal(revocation.error.code, "42501");
  checks++;
  await second.query("ROLLBACK");
  assert.equal(
    (await setup.query("SELECT count(*)::int AS n FROM sedi")).rows[0].n,
    1,
  );
  checks++;

  // SQL-layer execution with native RLS, not just a JavaScript decision.
  await setup.query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [
      JSON.stringify({
        version: 1,
        actions: { "trasversale.1.1": { decision: "deny", scope: "company" } },
      }),
      staff,
    ],
  );
  await begin(first, staff);
  assert.equal(
    (await first.query("SELECT count(*)::int AS n FROM sedi")).rows[0].n,
    0,
  );
  checks++;
  await first.query("COMMIT");

  // Compare actual RLS plans with synthetic rows and the exact old policies.
  // No remote benchmark, concurrent load or tight timing assertion is used.
  await setup.query(
    "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1",
    [staff],
  );
  await setup.query(
    "INSERT INTO sedi(company_id,nome,tipo) SELECT $1,'Sede sintetica '||g,'ufficio' FROM generate_series(1,200) g",
    [A],
  );
  const plan = async () => {
    await begin(first, staff);
    const result = await first.query(
      "EXPLAIN (ANALYZE,FORMAT JSON) SELECT id,nome FROM public.sedi",
    );
    await first.query("COMMIT");
    return result.rows[0]["QUERY PLAN"][0];
  };
  await plan();
  const overlayPlan = await plan();
  const initPlans = [];
  const visit = (p) => {
    if (p["Parent Relationship"] === "InitPlan") initPlans.push(p);
    for (const child of p.Plans || []) visit(child);
  };
  visit(overlayPlan.Plan);
  assert.ok(initPlans.length > 0);
  assert.ok(initPlans.every((p) => p["Actual Loops"] <= 1));
  checks++;
  for (const name of [
    "authorization_sedi_select",
    "authorization_sedi_insert",
    "authorization_sedi_update",
    "authorization_sedi_delete",
    "authorization_sedi_explicit_read",
  ])
    await setup.query(`DROP POLICY ${name} ON public.sedi`);
  await plan();
  const legacyPlan = await plan();
  assert.equal(overlayPlan.Plan["Actual Rows"], legacyPlan.Plan["Actual Rows"]);
  checks++;
  process.stdout.write(
    JSON.stringify({
      postgres: "17",
      checks,
      result: "PASS",
      production_access: false,
      rls_plan: {
        rows: overlayPlan.Plan["Actual Rows"],
        legacy_ms: legacyPlan["Execution Time"],
        overlay_ms: overlayPlan["Execution Time"],
        initplans: initPlans.length,
        max_initplan_loops: Math.max(
          ...initPlans.map((p) => p["Actual Loops"]),
        ),
      },
    }) + "\n",
  );
} finally {
  await Promise.allSettled(clients.map((c) => c.end()));
  if (created)
    await control.query("DROP DATABASE authorization_fixture WITH (FORCE)");
  await control.end();
}
