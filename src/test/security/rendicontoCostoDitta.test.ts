import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20291215120000_rendiconto_costo_listino_ditta.sql", "utf8");

describe("costo della ditta nel rendiconto", () => {
  it("legge il listino della ditta alla data della riga, nella stessa azienda", () => {
    expect(sql).toContain("c.subappaltatore_id = new.subappaltatore_id");
    expect(sql).toContain("c.company_id = new.company_id");
    expect(sql).toContain("c.valid_from <= new.data");
    expect(sql).toContain("c.valid_to is null or c.valid_to >= new.data");
  });
  it("non converte unità diverse e non è eseguibile dai client", () => {
    expect(sql).toContain("private.unita_normale(new.unita_misura) = private.unita_normale(");
    expect(sql).toContain("revoke all on function private.rendiconto_costo_listino_ditta() from public, anon, authenticated");
  });
});
