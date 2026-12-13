// `companies` non ha address/city/postal_code/province/zip: chiederle fa fallire TUTTA la lettura con un
// 400, e chi la usa per l'intestazione va avanti in silenzio col solo nome (o con «Azienda»). L'08/12/2026
// succedeva in nove punti: rendiconto investitori, dossier, DDT, fattura, email della fattura, pagina di
// firma del preventivo, brief e bot della pubblicità, meteo delle automazioni.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { intestazioneDa } from "../../../supabase/functions/_shared/datiSocietari";

function colonneVere(): Set<string> {
  const tipi = readFileSync("src/integrations/supabase/types.ts", "utf8");
  const inizio = tipi.indexOf("      companies: {");
  const row = tipi.slice(tipi.indexOf("Row: {", inizio), tipi.indexOf("Insert: {", inizio));
  return new Set([...row.matchAll(/^\s{10}(\w+)\??:/gm)].map((m) => m[1]));
}

function sorgenti(dir: string, out: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome);
    if (nome === "node_modules" || nome === "test" || nome === "__tests__") continue;
    if (statSync(p).isDirectory()) sorgenti(p, out);
    else if (/\.(ts|tsx)$/.test(nome) && !nome.endsWith("types.ts") && !/\.test\.tsx?$/.test(nome)) out.push(p);
  }
  return out;
}

describe("letture di companies", () => {
  it("nessun select chiede colonne che companies non ha", () => {
    const vere = colonneVere();
    expect(vere.size).toBeGreaterThan(50);
    const sbagliate: string[] = [];
    for (const file of [...sorgenti("src"), ...sorgenti("supabase/functions")]) {
      const testo = readFileSync(file, "utf8");
      if (!/from\(\s*["'`]companies/.test(testo)) continue;
      for (const m of testo.matchAll(/\.from\(\s*["'`]companies["'`]\s*\)([\s\S]{0,400}?)\.select\(\s*(["'`])([\s\S]*?)\2/g)) {
        if (/\.from\(/.test(m[1])) continue;
        const colonne = m[3]
          .replace(/[\w!]+\s*\([^)]*\)/g, "") // le tabelle collegate hanno colonne loro
          .split(",")
          .map((c) => c.trim().replace(/^\w+:/, "").split("::")[0])
          .filter((c) => /^\w+$/.test(c));
        for (const c of colonne) {
          if (!vere.has(c)) sbagliate.push(`${file}:${testo.slice(0, m.index).split("\n").length} → ${c}`);
        }
      }
    }
    expect(sbagliate).toEqual([]);
  }, 30_000);
});

describe("intestazione dei documenti", () => {
  it("prende la sede intera da companies quando c'è", () => {
    const i = intestazioneDa(
      { name: "Rossi", legal_address: "Via Roma 1", legal_city: "Milano", legal_postal_code: "20100", legal_province: "MI", vat_number: "12345678901", phone: "02 1", logo_url: "a.png" },
      { ragione_sociale: "Rossi S.r.l.", indirizzo_via: "Via Altra", indirizzo_comune: "Torino", indirizzo_cap: "10100", logo_url: "b.png" },
    );
    expect(i).toMatchObject({ via: "Via Roma 1", citta: "Milano", cap: "20100", provincia: "MI", partitaIva: "12345678901", telefono: "02 1", logo: "b.png" });
    expect(i.sede).toBe("Via Roma 1, 20100 Milano (MI)");
  });

  it("senza sede in companies usa quella dell'anagrafica, mai metà e metà", () => {
    const i = intestazioneDa(
      { name: "Rossi", legal_province: "MI" },
      { ragione_sociale: "Rossi S.r.l.", indirizzo_via: "Corso Francia", indirizzo_numero_civico: "5", indirizzo_comune: "Torino", indirizzo_cap: "10100", indirizzo_provincia: "TO", telefono: "011 2" },
    );
    expect(i).toMatchObject({ nome: "Rossi S.r.l.", via: "Corso Francia 5", citta: "Torino", cap: "10100", provincia: "TO", telefono: "011 2" });
  });

  it("senza dati resta il nome di riserva", () => {
    expect(intestazioneDa(null, null, "Azienda")).toMatchObject({ nome: "Azienda", partitaIva: null, sede: null, logo: null });
  });
});
