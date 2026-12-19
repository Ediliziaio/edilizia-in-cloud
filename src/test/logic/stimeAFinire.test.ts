import { describe, expect, it } from "vitest";
import { ultimeStime } from "@/hooks/useStimeAFinire";

describe("ultimeStime: vale l'ultima stima per voce", () => {
  it("prende la più recente anche se le righe arrivano in disordine", () => {
    const r = ultimeStime([
      { voce: "materiali", importo: 1000, creato_il: "2026-12-18T10:00:00Z" },
      { voce: "materiali", importo: "2500.50", creato_il: "2026-12-19T09:00:00Z" },
      { voce: "manodopera", importo: 800, creato_il: "2026-12-17T08:00:00Z" },
    ]);
    expect(r.stime).toEqual({ materiali: 2500.5, manodopera: 800 });
    expect(r.quando.materiali).toBe("2026-12-19T09:00:00Z");
  });

  it("una stima tolta (importo vuoto) fa tornare la voce senza stima, anche se prima ce n'era una", () => {
    const r = ultimeStime([
      { voce: "subappalti", importo: null, creato_il: "2026-12-19T11:00:00Z" },
      { voce: "subappalti", importo: 4000, creato_il: "2026-12-18T11:00:00Z" },
    ]);
    expect(r.stime).toEqual({});
    expect(r.quando.subappalti).toBe("2026-12-19T11:00:00Z");
  });

  it("zero è una stima vera, non una stima tolta", () => {
    expect(ultimeStime([{ voce: "noleggi", importo: 0, creato_il: "2026-12-19T11:00:00Z" }]).stime).toEqual({ noleggi: 0 });
  });
});
