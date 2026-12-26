#!/usr/bin/env node
/** PN command tests in their own local PostgreSQL17 cluster and port. */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const mode = process.argv[2] || "commands";
const testFile = {
  commands: "actionPermissionsLedgerCommands.test.ts",
  sources: "actionPermissionsLedgerSourceReads.test.ts",
  groups: "actionPermissionsLedgerGroups.test.ts",
  callbacks: "actionPermissionsLedgerGroupCallbacks.test.ts",
  storage: "actionPermissionsLedgerStorage.test.ts",
  links: "actionPermissionsLedgerLinks.test.ts",
  grants: "actionPermissionsLedgerGrants.test.ts",
}[mode];
if (!testFile) throw Error("Choose commands, sources, groups, callbacks, storage, links or grants for the isolated ledger tests.");
const directory = mkdtempSync(join(tmpdir(), "eic-ledger-commands-"));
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
    "--maxWorkers=1", "--config", join(root, "scripts/authorization/ledger.vitest.config.mjs"),
    "--configLoader=native", "--cache=false"], {
    cwd: root, env: { ...process.env, EIC_AUTH_LOCAL_TEST: "1", [mode === "sources" ? "EIC_AUTH_LEDGER_SOURCE_PG" : mode === "commands" ? "EIC_AUTH_LEDGER_PG" : "EIC_AUTH_LEDGER_GROUPS_PG"]: "1", EIC_AUTH_LEDGER_PG_PORT: port },
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
} catch (error) {
  try { process.stderr.write(readFileSync(join(directory, "server.log"), "utf8")); } catch {}
  throw error;
} finally {
  if (started) run(join(binaries, "pg_ctl"), ["-D", join(directory, "data"), "-m", "fast", "-w", "stop"]);
}
