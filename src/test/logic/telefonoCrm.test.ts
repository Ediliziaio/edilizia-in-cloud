import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { linkNaviga, mezzore, numeroDaChiamare, orePrese, quandoAzione, titoloTrattativa } from "@/lib/crm/telefono";

describe("clienti e trattative sul telefono", () => {
  it("compone solo un numero vero", () => {
    expect(numeroDaChiamare("+39 333 12-34.567")).toBe("+393331234567");
    expect(numeroDaChiamare("da chiedere")).toBeNull();
    expect(numeroDaChiamare(null)).toBeNull();
  });

  it("naviga solo con una via o un punto, mai con la sola città", () => {
    expect(linkNaviga({ citta: "Verona" })).toBeNull();
    expect(decodeURIComponent(linkNaviga({ via: "Via Roma 1", cap: "37121", citta: "Verona", provincia: "VR" })!)).toContain("destination=Via Roma 1, 37121 Verona, VR");
    expect(decodeURIComponent(linkNaviga({ via: "Via Roma 1", lat: 45.4, lng: 10.9 })!)).toContain("destination=45.400000,10.900000");
  });

  it("dice quando va fatta la prossima azione", () => {
    expect(["2026-12-24", "2026-12-25", "2026-12-26", "2027-01-02", null].map((g) => quandoAzione(g, "2026-12-25"))).toEqual(["ritardo", "oggi", "domani", "dopo", null]);
  });

  it("non ripete il cliente nel titolo", () => {
    expect(titoloTrattativa("Infissi — Mario Rossi", "Mario Rossi")).toBe("Infissi");
    expect(titoloTrattativa("Bagno — piano terra", "Mario Rossi")).toBe("Bagno — piano terra");
  });

  it("segna le mezz'ore già prese", () => {
    expect([...orePrese([{ inizio: "09:15", fine: "10:15" }, { inizio: null, fine: null }])]).toEqual(["09:00", "09:30", "10:00"]);
    expect([...orePrese([{ inizio: "11:00", fine: null }])]).toEqual(["11:00"]);
    expect(mezzore("07:15")[0]).toBe("07:15");
    expect(mezzore("09:00")).toHaveLength(24);
  });

  it("le schermate nuove si aprono solo dal telefono e solo dal calendario", () => {
    const finestra = readFileSync("src/components/marketing/MarketingAppointmentDialog.tsx", "utf8");
    expect(finestra).toContain("const semplice = telefono && schermateTelefono &&");
    expect(finestra).toContain("const telefono = useIsMobile();");
    const elenco = readFileSync("src/components/opportunities/OpportunityListView.tsx", "utf8");
    expect(elenco).toMatch(/\{isMobile && \(\s*<TrattativeTelefono/);
    expect(elenco).toContain("{isMobile && moveOpp && <CambiaFaseTelefono");
  });
});
