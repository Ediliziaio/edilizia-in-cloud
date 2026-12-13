import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { testoSdi } from "../../../supabase/functions/_shared/generateXML";

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

/**
 * 10/12/2026: nell'editor della fattura il «Nome prodotto» è la prima riga della descrizione e il campo
 * «Descrizione» le righe dopo (`riga.descrizione.split("\n")`). L'anteprima e il PDF le attaccavano in una riga
 * sola («CARICO A NOVIGLIO … BORNASCO BILICO 10 ORE»): l'HTML riduce l'a capo a uno spazio.
 */
describe("descrizione della riga: l'a capo resta nel documento", () => {
  it("lo stile condiviso da anteprima e PDF nativo conserva gli a capo", () => {
    const stile = read("supabase/functions/_shared/documentoFiscaleVista.ts");
    const regola = stile.match(/\.fd-voci \.fd-descrizione \{([^}]*)\}/)?.[1] ?? "";
    expect(regola).toContain("white-space: pre-line");
    expect(regola).toContain("overflow-wrap: anywhere");
  });

  it("anteprima e PDF nativo scrivono la descrizione intera, con gli a capo, dentro .fd-descrizione", () => {
    expect(read("src/components/fatturazione/PreviewFattura.tsx")).toMatch(/fd-descrizione[\s\S]{0,80}r\.descrizione/);
    expect(read("supabase/functions/generate-native-pdf/documentoHtml.ts")).toContain("esc(r.descrizione)");
  });

  it("l'XML per lo SDI resta su una riga sola: lì l'a capo non è ammesso e diventa uno spazio", () => {
    expect(testoSdi("CARICO A NOVIGLIO\nBILICO 10 ORE", 1000)).toBe("CARICO A NOVIGLIO BILICO 10 ORE");
  });
});
