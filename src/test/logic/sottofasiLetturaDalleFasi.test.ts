// src/test/logic/sottofasiLetturaDalleFasi.test.ts
/**
 * Come l'app legge le sottofasi (12/10/2026): partendo dalle fasi della
 * commessa (o dell'azienda), con le sottofasi annidate per l'ufficio. Campo
 * usa le facade operative: le proiezioni e la paginazione sono verificate
 * eseguendo il vero SQL in actionPermissionsFieldReads e nel collaudo HTTP.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const file: string[] = [];
const cammina = (cartella: string) => {
  for (const voce of readdirSync(cartella, { withFileTypes: true })) {
    const percorso = resolve(cartella, voce.name);
    if (voce.isDirectory()) { if (voce.name !== "test" && voce.name !== "node_modules") cammina(percorso); }
    else if (/\.(ts|tsx)$/.test(voce.name)) file.push(percorso);
  }
};
cammina(resolve(process.cwd(), "src"));
const relativo = (p: string) => p.replace(`${process.cwd()}/`, "");

describe("lettura delle sottofasi", () => {
  it("nessuna lettura parte dalle sottofasi in join con la fase", () => {
    const join = /\.from\(\s*["']order_work_subphases["']\s*\)\s*\.select\([^)]*order_work_phases!inner/;
    expect(file.filter((p) => join.test(readFileSync(p, "utf8"))).map(relativo)).toEqual([]);
  });

  it("le letture annidate residue dell'ufficio partono dalle fasi", () => {
    const leggono = file.filter((p) => readFileSync(p, "utf8").includes("SOTTOFASI_NELLA_FASE}")).map(relativo).sort();
    expect(leggono).toEqual([
      "src/components/orders/AvanzamentoDaApprovare.tsx",
      "src/hooks/useSottofasi.ts",
    ]);
    for (const p of leggono) {
      expect(readFileSync(resolve(process.cwd(), p), "utf8"), p).toMatch(/\.from\(\s*["']order_work_phases["']\s*\)\s*\.select\(`[^`]*\$\{SOTTOFASI_NELLA_FASE\}`\)/);
    }
  });

  it("i tre percorsi Campo mantengono le proiezioni server senza rileggere le fasi raw", () => {
    for (const name of ["CampoAvanzamento","CampoLavoroDetail","CampoRapportino"]) {
      const pagina = readFileSync(resolve(process.cwd(), `src/pages/campo/${name}.tsx`), "utf8");
      expect(pagina,name).not.toMatch(/\.from\(\s*["']order_work_phases["']\s*\)\s*\.select\(/);
    }
  });
});
