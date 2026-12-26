#!/usr/bin/env node
/** Release gate: a visible catalog is not proof of server enforcement. */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => JSON.parse(readFileSync(resolve(root, p), "utf8"));
const catalog = read("shared/authorization/catalog-data.json");
const registry = read("shared/authorization/resource-contracts.json");
if (registry.version !== 1 || !Array.isArray(registry.contracts))
  throw new Error("Invalid contract registry.");
const known = new Set(catalog.map((action) => action.id));
const covered = new Set();
for (const contract of registry.contracts) {
  if (
    !contract.actions?.length ||
    !contract.surfaces?.length ||
    !contract.checks?.length
  )
    throw new Error(`Incomplete contract: ${contract.id}`);
  for (const file of [
    contract.migration,
    ...contract.surfaces,
    ...contract.checks,
  ])
    if (!existsSync(resolve(root, file)))
      throw new Error(`Missing surface or check: ${file}`);
  for (const action of contract.actions) {
    if (!known.has(action) || covered.has(action))
      throw new Error(`Unknown or duplicate action contract: ${action}`);
    covered.add(action);
  }
}
const pending = catalog.filter((action) => !covered.has(action.id));
process.stdout.write(
  JSON.stringify({
    catalog: known.size,
    contracts: registry.contracts.length,
    covered: covered.size,
    pending: pending.length,
    release_ready: pending.length === 0,
  }) + "\n",
);
if (process.argv.includes("--release") && pending.length) {
  process.stderr.write(
    "Release blocked: finish and verify the remaining server/UI contracts before publishing the complete permission editor.\n",
  );
  process.exitCode = 1;
}
