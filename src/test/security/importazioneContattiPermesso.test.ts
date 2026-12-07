import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// «Importare contatti» (can_view_marketing_contacts.5) vale su ogni ingresso di
// importazione massiva, non solo sul pulsante. Queste guardie tengono ferme le
// prese: una CREATE OR REPLACE successiva che riporta il corpo vecchio di
// puo_gestire_importazione, o un ingresso nuovo che dimentica il controllo,
// riaprirebbero l'importazione in silenzio.
const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const migrations = readdirSync(join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();

function lastDefinition(name: string) {
  const pattern = new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*\\(`, "i");
  const file = [...migrations].reverse().find((f) => pattern.test(read(`supabase/migrations/${f}`)));
  if (!file) throw new Error(`Nessuna definizione di ${name}`);
  const text = read(`supabase/migrations/${file}`);
  const start = text.search(pattern);
  return { file, body: text.slice(start, text.indexOf("$$;", text.indexOf("$$", start) + 2) + 3) };
}

describe("importare contatti: ogni ingresso chiede l'azione 5", () => {
  it("l'ultima puo_gestire_importazione passa dall'overlay (registro, programmate, cron, annulla)", () => {
    const { file, body } = lastDefinition("puo_gestire_importazione");
    expect(body, file).toContain("private.authorization_crm_import_allowed(p_company_id)");
  });

  it("wizard contatti e opportunità chiedono il server prima di scrivere", () => {
    for (const path of ["src/lib/marketing/importaContatti.ts", "src/lib/marketing/importaOpportunita.ts"]) {
      const text = read(path);
      const check = text.indexOf("importazioneConsentita(ctx.db, ctx.companyId)");
      expect(check, path).toBeGreaterThan(0);
      for (const write of ["apriRegistro(", "creaImportazioneProgrammata(", '.from("marketing_contacts")']) {
        const at = text.indexOf(write, text.indexOf("export async function importa"));
        if (at > 0) expect(check, `${path}: ${write}`).toBeLessThan(at);
      }
    }
  });

  it("i lead storici di Meta non partono senza il permesso", () => {
    const text = read("supabase/functions/meta-api-proxy/index.ts");
    const branch = text.slice(text.indexOf('case "backfill-leads"'));
    const check = branch.indexOf('rpc("authorization_crm_import_check"');
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(branch.indexOf("graph.facebook.com") > 0 ? branch.indexOf("graph.facebook.com") : branch.indexOf("fetch("));
  });
});
