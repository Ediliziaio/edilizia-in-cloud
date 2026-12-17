import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { areeCommercialista, voceCommercialistaAccesa } from "@/lib/commercialista/menuAzienda";
import { AREE_STUDIO, doveSonoStudio, VOCI_IN_ALTO } from "@/lib/commercialista/menuStudio";
import { macroAreas } from "@/lib/sidebarConfig";

const permessi = readFileSync("src/components/layouts/CompanyLayout.tsx", "utf8").match(/COMMERCIALISTA_ALLOWED_URLS = new Set\(\[([\s\S]*?)\]\)/)![1].match(/"\/azienda[^"]*"/g)!.map((x) => x.slice(1, -1));

describe("menu del commercialista dentro l'azienda", () => {
  it.each([true, false])("non perde nessuna voce che il menu del gestionale gli dava (contabilità in casa: %s)", (generale) => {
    const nuove = new Set(areeCommercialista(generale).flatMap((a) => a.items.map((v) => v.url)));
    const prima = macroAreas.filter((a) => ["area_controllo_gestione", "area_cantieri", "area_finanza", "area_persone"].includes(a.id)).flatMap((a) => a.items.map((v) => v.url)).filter((u) => permessi.includes(u));
    expect(prima.length).toBeGreaterThan(5);
    expect(prima.filter((u) => !nuove.has(u))).toEqual([]);
  });
  it("ogni voce compare una volta sola e conserva il permesso dell'originale", () => {
    const voci = areeCommercialista(true).flatMap((a) => a.items);
    expect(new Set(voci.map((v) => v.url)).size).toBe(voci.length);
    const fatture = macroAreas.flatMap((a) => a.items).find((v) => v.url === "/azienda/documenti")!;
    expect(voci.filter((v) => v.url.startsWith("/azienda/documenti?")).every((v) => v.permissionKey === fatture.permissionKey)).toBe(true);
  });
  it.each([
    ["/azienda/documenti", "?commercialistaMode=1", "/azienda/documenti"],
    ["/azienda/documenti", "?tab=sdi&commercialistaMode=1", "/azienda/documenti?tab=sdi"],
    ["/azienda/documenti/fatture-ricevute", "", "/azienda/documenti/fatture-ricevute"],
    ["/azienda/documenti/123", "", "/azienda/documenti"],
    ["/azienda/contabilita-generale", "?vista=iva&iva=registri", "/azienda/contabilita-generale?vista=iva&iva=registri"],
  ])("%s%s accende una voce sola", (path, search, attesa) => {
    expect(voceCommercialistaAccesa(areeCommercialista(true), path, search)?.url).toBe(attesa);
  });
  it("fuori dal menu non accende niente", () => expect(voceCommercialistaAccesa(areeCommercialista(true), "/azienda/altro", "")).toBeNull());
});

describe("menu dello studio", () => {
  it("la scheda sta sotto l'elenco e il cruscotto non si accende ovunque", () => {
    expect(doveSonoStudio("/commercialista/")?.voce.label).toBe("Cruscotto");
    expect(doveSonoStudio("/commercialista/clienti/abc")?.voce.label).toBe("Elenco clienti");
    expect(doveSonoStudio("/commercialista/ignota")).toBeNull();
  });
  it("ogni voce ha la sua pagina in App.tsx", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    for (const v of [...VOCI_IN_ALTO, ...AREE_STUDIO.flatMap((a) => a.voci)].filter((x) => x.to !== "/commercialista")) expect(app).toContain(`path="${v.to.split("/").pop()}"`);
  });
});
