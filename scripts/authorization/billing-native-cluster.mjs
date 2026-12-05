#!/usr/bin/env node
/** PN command tests in their own local PostgreSQL17 cluster and port. */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const mode = process.argv[2] || "read";
const testFile = { historical:"actionPermissionsBillingHistorical.test.ts", read: "actionPermissionsBillingRead.test.ts", grants: "actionPermissionsBillingGrants.test.ts", commands: "actionPermissionsBillingCommands.test.ts", edit: "actionPermissionsBillingEdit.test.ts", emit: "actionPermissionsBillingEmit.test.ts", delete: "actionPermissionsBillingDelete.test.ts", artifacts: "actionPermissionsBillingArtifacts.test.ts", storage: "actionPermissionsBillingStorage.test.ts", sources: "actionPermissionsBillingSources.test.ts", attachments: "actionPermissionsBillingAttachments.test.ts" }[mode];
if (!testFile) throw Error("Choose read, grants or commands for the isolated billing tests.");
const directory = mkdtempSync(join(tmpdir(), "eic-billing-"));
const binaries = process.env.EIC_QA_PG_BIN || "/opt/homebrew/opt/postgresql@17/bin";
const port = "6557";
const run = (bin, args, extra = {}) => {
  const result = spawnSync(bin, args, { encoding: "utf8", timeout: 90_000, env: process.env, ...extra });
  if (result.status !== 0) throw Error(`${bin}: ${result.error?.message || result.stderr || result.stdout}`);
  return result;
};
let started = false;
try {
  run(join(binaries, "initdb"), ["-D", join(directory, "data"), "-U", "postgres", "--no-locale", "-E", "UTF8", "--auth-local=trust", "--auth-host=trust"]);
  run(join(binaries, "pg_ctl"), ["-D", join(directory, "data"), "-l", join(directory, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -k ${directory}`, "-w", "start"]);
  started = true;
  const result = run(process.execPath, [join(root, "node_modules/vitest/vitest.mjs"), "run",
    `src/test/logic/${testFile}`,
    "--maxWorkers=1", "--config", join(root, "scripts/authorization/billing.vitest.config.mjs"),
    "--configLoader=native", "--cache=false"], {
    cwd: root, env: { ...process.env, EIC_AUTH_LOCAL_TEST: "1", ["EIC_AUTH_LEDGER_GROUPS_PG"]: "1", EIC_AUTH_LEDGER_PG_PORT: port },
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
} catch (error) {
  try { process.stderr.write(readFileSync(join(directory, "server.log"), "utf8")); } catch {}
  throw error;
} finally {
  if (started) run(join(binaries, "pg_ctl"), ["-D", join(directory, "data"), "-m", "fast", "-w", "stop"]);
}
