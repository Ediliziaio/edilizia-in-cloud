// @vitest-environment node
import { readdirSync } from "node:fs";
import { expect, it } from "vitest";

it("le migrazioni hanno una sola versione per file anche dopo l'integrazione dei rami", () => {
  const versioni = new Map<string, string[]>();
  for (const nome of readdirSync("supabase/migrations")) {
    const versione = /^(\d+)_.*\.sql$/.exec(nome)?.[1];
    if (versione) versioni.set(versione, [...(versioni.get(versione) ?? []), nome]);
  }
  expect(versioni.size).toBeGreaterThan(0);
  expect([...versioni.values()].filter(nomi => nomi.length > 1)).toEqual([]);
});
