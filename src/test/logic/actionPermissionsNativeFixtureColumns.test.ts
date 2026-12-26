import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import columns from "../fixtures/authorization-staff-columns.json";

it("uses captured native permission columns in the synthetic full-history seeds", () => {
  const known = new Set(columns.map(column => column.column_name));
  for (const file of ["action-permissions-orders-chain.sql", "action-permissions-ledger-chain.sql", "action-permissions-email-chain.sql"]) {
    const sql = readFileSync(`scripts/fixtures/${file}`, "utf8");
    const inserts = [...sql.matchAll(/INSERT INTO public\.staff_permissions\(([^)]+)\)/gi)];
    expect(inserts.length).toBeGreaterThan(0);
    for (const match of inserts) for (const column of match[1].split(",").map(name => name.trim()))
      expect(known.has(column), `${file}: unknown native column ${column}`).toBe(true);
  }
});
