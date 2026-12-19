import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = readFileSync("supabase/functions/company-backup/index.ts", "utf8");
describe("backup periodico senza dump monolitici", () => {
  it("avvia una sola catena prima della pulizia", () => {
    const start = source.indexOf("await avviaBackupABlocchi(aBlocchi[0].id");
    expect(start).toBeGreaterThan(-1);
    expect(start).toBeLessThan(source.indexOf("const pulizia = soloUna"));
    expect(source).not.toContain("const ripiego");
    expect(source).not.toContain('admin.rpc("admin_esporta_azienda"');
  });
});
