import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMMERCIALISTA_ALLOWED_URLS, paginaApertaAlCommercialista } from "@/lib/commercialistaPagine";
import { isCompanyPathAvailable } from "@/lib/companyManagementMode";

const rotte = readFileSync("src/routes/companyRoutes.tsx", "utf8");
const FISCALITA = ["/azienda/contabilita-fiscale", "/azienda/ritenute-garanzia", "/azienda/archivio-sostitutivo"];

describe("pagine dell'azienda cliente aperte allo studio", () => {
  it("ogni rotta aperta apposta al commercialista non lo rimanda alla pagina iniziale", () => {
    const aperte = [...rotte.matchAll(/<Route path="([^"]+)" element=\{withCompanyPermissionOrCommercialista\(/g)].map((m) => `/azienda/${m[1]}`);
    expect(aperte.length).toBeGreaterThan(20);
    expect(aperte.filter((p) => !paginaApertaAlCommercialista(p))).toEqual([]);
  });

  it("la fattura ricevuta apre il suo DDT, l'ordine e il controllo del documento", () => {
    for (const p of ["/azienda/ddt/1", "/azienda/ordini-acquisto/1", "/azienda/ordini-acquisto/1/arrivo", "/azienda/controllo-documento/1", "/azienda/richieste-offerta/1"])
      expect(paginaApertaAlCommercialista(p), p).toBe(true);
  });

  it("gli indirizzi della Fiscalità, da cui si passa arrivando dal Previsionale e dalla commessa, restano aperti", () => {
    for (const p of FISCALITA) {
      expect(rotte).toContain(`<Route path="${p.replace("/azienda/", "")}"`);
      expect(paginaApertaAlCommercialista(p), p).toBe(true);
      // Vale anche per l'azienda che usa la sola contabilità: il clic la portava in Prima nota.
      expect(isCompanyPathAvailable("accounting", p), p).toBe(true);
    }
  });

  it("vendita, automazioni e impostazioni restano chiuse, e le pagine collegate non diventano voci di menu", () => {
    for (const p of ["/azienda/marketing/contatti", "/azienda/automazioni", "/azienda/impostazioni/banca", "/azienda/ddtx", "/azienda/personalex"])
      expect(paginaApertaAlCommercialista(p), p).toBe(false);
    expect(paginaApertaAlCommercialista("/azienda")).toBe(true);
    expect(paginaApertaAlCommercialista("/azienda/")).toBe(true);
    for (const p of [...FISCALITA, "/azienda/ddt", "/azienda/ordini-acquisto", "/azienda/fabbisogno-materiali"])
      expect(COMMERCIALISTA_ALLOWED_URLS.has(p), p).toBe(false);
  });
});
