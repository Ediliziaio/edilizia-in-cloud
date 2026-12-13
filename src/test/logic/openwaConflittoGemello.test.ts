// @vitest-environment node
// Il gemello del bot operativo non è un «numero collegato altrove» (07/12/2026).
// Al primo collegamento vero il controllo d'identità trovava la riga gemella
// appena creata dal trigger e metteva il numero in revoca. Questo test tiene
// ferma la correzione sull'ULTIMA definizione della funzione nelle migrazioni:
// una CREATE OR REPLACE successiva che riporta il corpo vecchio la toglierebbe
// in silenzio.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const CARTELLA = "supabase/migrations";

function ultimaDefinizione(nome: string): string {
  const file = readdirSync(CARTELLA).filter((f) => f.endsWith(".sql")).sort();
  let ultima = "";
  for (const f of file) {
    const sql = readFileSync(join(CARTELLA, f), "utf8");
    const i = sql.search(new RegExp(`FUNCTION\\s+public\\.${nome}\\s*\\(`, "i"));
    if (i >= 0 && /CREATE\s+(OR\s+REPLACE\s+)?$/i.test(sql.slice(Math.max(0, i - 30), i))) {
      ultima = sql.slice(i, sql.indexOf("$$;", i));
    }
  }
  return ultima;
}

describe("controllo d'identità del WhatsApp Locale", () => {
  it("ignora le righe gemelle del bot operativo (openwa_session_id)", () => {
    const corpo = ultimaDefinizione("company_openwa_identity_conflict");
    expect(corpo).toContain("ai_whatsapp_numbers");
    expect(corpo).toMatch(/openwa_session_id IS NULL/);
  });
  it("continua a bloccare un numero già usato su Meta o sulla piattaforma", () => {
    const corpo = ultimaDefinizione("company_openwa_identity_conflict");
    expect(corpo).toContain("public.openwa_numbers");
    expect(corpo).toMatch(/stato IS DISTINCT FROM ''removed''/);
  });
});
