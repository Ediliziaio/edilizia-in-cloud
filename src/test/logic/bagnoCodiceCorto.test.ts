// Il codice del progetto Bagni da WhatsApp in copertina finiva sopra la data (07/12/2026).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20290821120000_bagno_whatsapp_codice_corto.sql", "utf8");
describe("codice corto del progetto Bagni", () => {
  it("BGN-WA- + 8 caratteri, e si ferma se il testo è cambiato", () => {
    expect(sql).toContain("'''BGN-WA-''||upper(left(v_project::text,8))'");
    expect(sql).toMatch(/RAISE EXCEPTION/);
  });
});
