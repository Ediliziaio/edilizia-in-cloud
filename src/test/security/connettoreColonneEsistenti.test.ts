/**
 * Il connettore Claude/ChatGPT (platform-mcp) chiede solo colonne che esistono.
 *
 * `commessaDa` chiedeva `orders.title`, colonna mai esistita: PostgREST rispondeva con un
 * errore, il codice guardava solo `data` e ogni commessa risultava «non trovata», anche
 * cercata per UUID (09/12/2026). Si sono fermati così aggiorna_fase_commessa e il legame a
 * una commessa di planimetrie e fatture in bozza.
 *
 * Il controllo legge ogni `.from("tabella")…select("colonne")` scritto in chiaro sotto
 * supabase/functions/platform-mcp e confronta le colonne semplici con
 * src/integrations/supabase/types.ts, generato dal database. Una tabella che types.ts non
 * conosce ancora (tipi non rigenerati) si salta: il controllo non deve dare falsi rossi.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RADICE = join(__dirname, "../../..");
const CARTELLA = join(RADICE, "supabase/functions/platform-mcp");

function colonnePerTabella(): Map<string, Set<string>> {
  const tipi = readFileSync(join(RADICE, "src/integrations/supabase/types.ts"), "utf8");
  const pubblico = tipi.slice(tipi.indexOf("  public: {"));
  const mappa = new Map<string, Set<string>>();
  const blocco = /\n {6}([a-z_0-9]+): \{\n {8}Row: \{\n([\s\S]*?)\n {8}\}/g;
  for (const m of pubblico.matchAll(blocco)) {
    if (mappa.has(m[1])) continue;
    mappa.set(m[1], new Set([...m[2].matchAll(/^ {10}([a-z_0-9]+)\??:/gm)].map((x) => x[1])));
  }
  return mappa;
}

function richieste(): Array<{ file: string; tabella: string; colonna: string }> {
  const fuori: Array<{ file: string; tabella: string; colonna: string }> = [];
  const chiamata = /\.from\(\s*"([a-z_0-9]+)"\s*\)((?:\s*\.[a-zA-Z]+\([^()]*(?:\([^()]*\)[^()]*)*\))*?)\s*\.select\(\s*([`"])([^`"]*)\3/g;
  for (const file of readdirSync(CARTELLA).filter((f) => f.endsWith(".ts"))) {
    const sorgente = readFileSync(join(CARTELLA, file), "utf8");
    for (const m of sorgente.matchAll(chiamata)) {
      // senza gli embed (tabella(colonne)) e con l'alias tolto (alias:colonna)
      const elenco = m[4].replace(/[a-z_0-9!]+\([^()]*\)/g, "");
      for (const pezzo of elenco.split(",")) {
        const colonna = pezzo.trim().split(":").pop()!.trim().split("::")[0];
        if (/^[a-z_0-9]+$/.test(colonna)) fuori.push({ file, tabella: m[1], colonna });
      }
    }
  }
  return fuori;
}

describe("platform-mcp: colonne richieste", () => {
  it("legge davvero le select del connettore", () => {
    expect(richieste().length).toBeGreaterThan(300);
  });

  it("ogni colonna esiste nella sua tabella", () => {
    const tipi = colonnePerTabella();
    const mancanti = richieste()
      .filter(({ tabella, colonna }) => tipi.has(tabella) && !tipi.get(tabella)!.has(colonna))
      .map(({ file, tabella, colonna }) => `${file}: ${tabella}.${colonna}`);
    expect([...new Set(mancanti)]).toEqual([]);
  });
});
