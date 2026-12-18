import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import es from "@/lib/campo/lingua/dizionari/es";
import esAR from "@/lib/campo/lingua/dizionari/esAR";
import esPE from "@/lib/campo/lingua/dizionari/esPE";

const leggi = (f: string) => readFileSync(`${process.cwd()}/${f}`, "utf8");

/** Correzioni dell'08/12/2026 rimaste fuori dalla versione online e riportate il 18/12/2026. */
describe("spagnolo argentino e peruviano", () => {
  it.each([["esAR", esAR], ["esPE", esPE]] as const)("%s: le frasi proprie vincono sullo spagnolo generico", (nome, dizionario) => {
    const righe = leggi(`src/lib/campo/lingua/dizionari/${nome}.ts`).split("\n");
    let controllate = 0;
    for (const riga of righe) {
      const m = /^ {2}("(?:[^"\\]|\\.)*"): ("(?:[^"\\]|\\.)*"),$/.exec(riga);
      if (!m) continue;
      controllate++;
      expect((dizionario as Record<string, string>)[JSON.parse(m[1])]).toBe(JSON.parse(m[2]));
    }
    expect(controllate).toBeGreaterThan(100);
    expect(Object.keys(dizionario).length).toBeGreaterThanOrEqual(Object.keys(es).length);
  });
});

describe("letture legate alla propria azienda", () => {
  it("i testi dell'email del documento sono quelli dell'azienda del documento", () => {
    const f = leggi("src/pages/azienda/fatturazione/editor/EditorSendEmailDialog.tsx");
    const lettura = f.slice(f.indexOf('.from("anagrafica_azienda")'), f.indexOf('.from("anagrafica_azienda")') + 220);
    expect(lettura).toContain('.eq("company_id", state.company_id!)');
    expect(lettura).not.toContain(".limit(1)");
  });
  it("storni, prove di gara e segnalazioni di sicurezza filtrano per azienda", () => {
    expect(leggi("src/components/fatturazione/CollegamentiFattura.tsx")).toMatch(/note_credito_storni"\)\.select\([^)]*\)\.eq\("company_id", companyId\)/);
    expect(leggi("src/modules/gare-appalti/dossier/CompanyAssets.tsx")).toMatch(/gare_asset_extractions'\)\.select\([^)]*\)\.eq\('company_id',api\.companyId\)/);
    expect(leggi("src/pages/campo/CampoSegnalaSicurezza.tsx")).toContain('.eq("company_id", companyId!)');
  });
});
