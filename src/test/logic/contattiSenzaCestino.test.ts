import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * La pagina Contatti leggeva anche i contatti nel cestino (collaudo 23/11/2026: in Demo 2
 * 297 «contatti» di cui 121 cestinati, tra cui copie di contatti veri di altre aziende).
 * L'elenco e il contatore in testa passano entrambi dal filtro sul cestino.
 */
const sorgente = readFileSync(resolve(__dirname, "../../pages/azienda/marketing/MarketingContacts.tsx"), "utf8");

describe("contatti: mai quelli nel cestino", () => {
  it("la sorgente dell'elenco filtra deleted_at", () => {
    const inizio = sorgente.indexOf("const sorgenteContatti");
    const corpo = sorgente.slice(inizio, sorgente.indexOf("}, [companyId, regoleDeiGruppiAttivi]);", inizio));
    expect(corpo).toContain('.from("marketing_contacts")');
    expect(corpo).toContain('.is("deleted_at", null)');
  });
  it("anche il contatore in testa alla pagina, che è la funzione del database", () => {
    expect(sorgente).toContain('.rpc("marketing_contatti_contattabilita"');
    const cartella = resolve(__dirname, "../../../supabase/migrations");
    const ultima = readdirSync(cartella).sort()
      .map((f) => readFileSync(resolve(cartella, f), "utf8"))
      .filter((sql) => sql.includes("FUNCTION public.marketing_contatti_contattabilita("))
      .at(-1) ?? "";
    expect(ultima).toContain("c.deleted_at IS NULL");
  });
  it("le pagine hanno un ordine fisso: a parità di data decide l'id", () => {
    // Importazioni da migliaia di righe con la stessa data: senza, una pagina ripete e salta contatti.
    const pagine = [...sorgente.matchAll(/\.order\((?:sortField|"created_at"), \{[^}]*\}\)([\s\S]{0,420}?)\.range\(/g)].map((m) => m[1]);
    expect(pagine).toHaveLength(3);
    for (const p of pagine) expect(p).toContain('.order("id")');
  });
});
