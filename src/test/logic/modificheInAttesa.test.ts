import { beforeEach, describe, expect, it } from "vitest";
import { chiaveModifiche, leggiModifiche, modificheDaTenere, noteRiprese, scriviModifiche } from "@/lib/surveys/modificheInAttesa";
import type { SurveyAreaRow } from "@/types/surveys";

const area = { id: "a1", name: "Cucina", area_data: { piano: "1", muro: "forati" } } as unknown as SurveyAreaRow;
const server = { header: { citofono: "Rossi", piano: 2 }, notes: "Vecchie", areas: [area] };
const chiave = chiaveModifiche("u1", "s1");
beforeEach(() => localStorage.clear());

describe("modifiche del rilievo in attesa", () => {
  it("tiene solo i campi cambiati, e niente quando è tutto salvato", () => {
    expect(modificheDaTenere({ header: { ...server.header }, notes: "Vecchie", areas: new Map() }, server)).toBeNull();
    const m = modificheDaTenere({
      header: { citofono: "Bianchi", piano: 2 }, notes: "Nuove",
      areas: new Map([["a1", { area_data: { piano: "2", muro: "forati" } }], ["tolta", { name: "X" }]]) as Map<string, Partial<SurveyAreaRow>>,
    }, server);
    expect(m).toEqual({ header: { citofono: "Bianchi" }, notes: "Nuove", notesPrima: "Vecchie", areas: { a1: { area_data: { piano: "2" } } } });
  });
  it("si rileggono dopo la chiusura dell'app, scadono dopo sette giorni, si tolgono a salvataggio fatto", () => {
    const m = { header: { citofono: "Bianchi" }, notes: "Nuove", notesPrima: "Vecchie", areas: {} };
    expect(scriviModifiche(chiave, m)).toBe(true);
    expect(leggiModifiche(chiave)).toEqual(m);
    expect(leggiModifiche(chiaveModifiche("u2", "s1"))).toBeNull();
    expect(leggiModifiche(chiave, Date.now() + 8 * 24 * 3600 * 1000)).toBeNull();
    scriviModifiche(chiave, m); scriviModifiche(chiave, null);
    expect(localStorage.length).toBe(0);
  });
  it("le note di un collega non si perdono", () => {
    const m = { header: {}, notes: "Mie", notesPrima: "Vecchie", areas: {} };
    expect(noteRiprese(m, "Vecchie")).toBe("Mie");
    expect(noteRiprese(m, "Del collega")).toBe("Del collega\n\nMie");
    expect(noteRiprese({ ...m, notes: undefined }, "Vecchie")).toBe("Vecchie");
  });
});
