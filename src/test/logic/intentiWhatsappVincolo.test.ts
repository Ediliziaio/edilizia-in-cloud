// Ogni intento che il bot scrive in whatsapp_messages.ai_intent deve essere ammesso
// dal vincolo del database (07/12/2026: «scontrino» mancava, ogni foto di scontrino
// finiva in «Ho avuto un problema»).
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

const triage = readFileSync("supabase/functions/whatsapp-ai-processor/operationalTriage.ts", "utf8");
const tipo = triage.slice(triage.indexOf("export type OperationalIntent"), triage.indexOf(";", triage.indexOf("export type OperationalIntent")));
const intenti = [...tipo.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);

const ultima = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()
  .filter((f) => readFileSync(`supabase/migrations/${f}`, "utf8").includes("whatsapp_messages_ai_intent_check")).pop()!;
const vincolo = readFileSync(`supabase/migrations/${ultima}`, "utf8");

describe("intenti del bot e vincolo ai_intent", () => {
  it("il tipo del codice ha gli intenti attesi", () => {
    expect(intenti).toContain("scontrino");
    expect(intenti.length).toBeGreaterThan(8);
  });
  it.each(intenti)("«%s» è ammesso dall'ultima migrazione del vincolo", (i) => {
    expect(vincolo).toContain(`'${i}'`);
  });
});
