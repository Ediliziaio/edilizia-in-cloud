import { describe, expect, it } from "vitest";
import { contrattoCessato, profiloAttivoAllaData } from "@/lib/personale/statoContratto";

const oggi = new Date("2026-12-10T14:56:00Z");
describe("scadenza contratto del personale", () => {
  it.each([null, undefined, "", "2026-12-24", "2026-12-10"])("non cessa prima della fine del contratto: %s", (data) => {
    expect(contrattoCessato(data, oggi)).toBe(false);
    expect(profiloAttivoAllaData({ attivo: true, data_cessazione: data }, oggi)).toBe(true);
  });
  it("cessa dopo l'ultimo giorno", () => {
    expect(profiloAttivoAllaData({ attivo: true, data_cessazione: "2026-12-09" }, oggi)).toBe(false);
  });
  it("preserva la disattivazione manuale anche con scadenza futura", () => {
    expect(profiloAttivoAllaData({ attivo: false, data_cessazione: "2026-12-24" }, oggi)).toBe(false);
    expect(profiloAttivoAllaData({ attivo: false }, oggi)).toBe(false);
  });
  it("consente di riattivare un profilo erroneamente cessato", () => {
    expect(profiloAttivoAllaData({ attivo: true, data_cessazione: "2026-12-24" }, oggi)).toBe(true);
  });
  it("cessa a mezzanotte italiana, anche se in UTC è ancora il giorno precedente", () => {
    expect(contrattoCessato("2026-12-24", new Date("2026-12-24T22:59:59Z"))).toBe(false);
    expect(contrattoCessato("2026-12-24", new Date("2026-12-24T23:00:00Z"))).toBe(true);
    expect(contrattoCessato("2026-06-24", new Date("2026-06-24T22:00:00Z"))).toBe(true);
  });
  it("gestisce cambio anno e rinnovo", () => {
    const now = new Date("2027-01-01T10:00:00Z");
    expect(contrattoCessato("2026-12-31", now)).toBe(true);
    expect(contrattoCessato("2027-12-31", now)).toBe(false);
  });
});
