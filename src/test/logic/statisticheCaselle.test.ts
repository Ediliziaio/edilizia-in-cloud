import { describe, it, expect } from "vitest";
import { ordinaCaselle, riassuntoCaselle, casellaARischio } from "@/components/admin/outreach/campagne/statisticheCaselle";
import type { StatisticheCasella } from "@/components/admin/outreach/campagne/useCampagneOutreach";

const c = (email: string, inviati: number, risposte: number, rimbalzi: number, stato = "warming"): StatisticheCasella =>
  ({ id: email, email, stato, inviati, programmati: 0, risposte, rimbalzi });

describe("caselle nelle statistiche", () => {
  const elenco = [c("a", 400, 4, 9), c("b", 110, 5, 6), c("c", 3, 0, 1, "paused"), c("d", 200, 12, 2)];

  it("rimbalzi per tasso, e le caselle con pochi invii in fondo", () => {
    expect(ordinaCaselle(elenco, "rimbalzi").map((x) => x.email)).toEqual(["b", "a", "d", "c"]);
  });

  it("risposte per tasso, inviati per numero", () => {
    expect(ordinaCaselle(elenco, "risposte").map((x) => x.email)).toEqual(["d", "b", "a", "c"]);
    expect(ordinaCaselle(elenco, "inviati").map((x) => x.email)).toEqual(["a", "d", "b", "c"]);
  });

  it("a rischio solo oltre il 3% e da 20 invii in su", () => {
    expect(casellaARischio(c("x", 110, 0, 6))).toBe(true);
    expect(casellaARischio(c("x", 3, 0, 1))).toBe(false);
    expect(casellaARischio(c("x", 400, 0, 9))).toBe(false);
  });

  it("riassume stati e rischio in una riga", () => {
    expect(riassuntoCaselle(elenco)).toBe("3 in riscaldamento · 1 in pausa · 1 oltre il 3% di rimbalzi");
  });
});
