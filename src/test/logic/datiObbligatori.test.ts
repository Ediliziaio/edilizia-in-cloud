// Il bot legge i dati prima di rispondere sulle commesse (07/12/2026).
import { describe, expect, it } from "vitest";
import { serveLeggereIDati } from "../../../supabase/functions/whatsapp-ai-processor/datiObbligatori";

describe("quando il bot deve usare uno strumento prima di rispondere", () => {
  it("domande sullo stato e sul piano di una commessa", () => {
    expect(serveLeggereIDati("Preparami un piano per finire il cantiere ORD-2026-001")).toBe(true);
    expect(serveLeggereIDati("A che punto è il cantiere di via Manzoni?")).toBe(true);
    expect(serveLeggereIDati("chi lavora sulla commessa dei Rossi?")).toBe(true);
    expect(serveLeggereIDati("ORD-2026-001 è in ritardo?")).toBe(true);
  });
  it("cambiando commessa, con i codici veri di Demo 2", () => {
    for (const codice of ["ORD-2026-015", "DEMO-2025-014", "ORD-DEM-SR05", "SIM-PR-01", "LAV-2026-001"]) {
      expect(serveLeggereIDati(`A che punto è ${codice}?`)).toBe(true);
      expect(serveLeggereIDati(`e per ${codice} quando finiamo?`)).toBe(true);
    }
  });
  it("«cosa abbiamo cambiato» sul cantiere passa dai dati (lo storico è nel gestionale)", () => {
    expect(serveLeggereIDati("cosa abbiamo già cambiato sulle date del cantiere di via Manzoni?")).toBe(true);
  });
  it("«procedi» e «applicalo»: c'è da fare qualcosa", () => {
    expect(serveLeggereIDati("ok procedi")).toBe(true);
    expect(serveLeggereIDati("applicalo")).toBe(true);
  });
  it("saluti e chiacchiere restano liberi", () => {
    expect(serveLeggereIDati("Ciao")).toBe(false);
    expect(serveLeggereIDati("grazie mille")).toBe(false);
    expect(serveLeggereIDati("")).toBe(false);
  });
});
