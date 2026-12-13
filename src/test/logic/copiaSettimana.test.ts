import { describe, expect, it } from "vitest";
import { copiaSettimana, lunediDi, type Giornata, type Intervento } from "@/lib/programmazione/giornata";

const int = (p: Partial<Intervento>): Intervento => ({ id: "x", orderId: null, titolo: "Lavoro", codice: null, indirizzo: null, faseId: null, note: null, persone: ["p1"], capoId: "p1", mezzi: ["m1"], inizio: "07:30", fine: "16:30", ...p } as Intervento);

describe("copia della settimana", () => {
  it("trova il lunedì anche partendo dalla domenica", () => {
    expect(lunediDi("2026-12-21")).toBe("2026-12-21");
    expect(lunediDi("2026-12-26")).toBe("2026-12-21");
    expect(lunediDi("2026-12-27")).toBe("2026-12-21");
  });
  it("sposta ogni giorno di 7 giorni, tiene persone e orari, salta vuoti, già preparati e commesse finite", () => {
    const sorgenti: Giornata[] = [
      { giorno: "2026-12-21", interventi: [int({ id: "a", orderId: "o1" }), int({ id: "b", orderId: "o2" })] },
      { giorno: "2026-12-22", interventi: [int({ id: "c", orderId: "o1" })] },
      { giorno: "2026-12-23", interventi: [] },
      { giorno: "2026-12-24", interventi: [int({ id: "d" })] },
    ];
    const out = copiaSettimana(sorgenti, 1, { salta: new Set(["2026-12-29"]), ancoraAperta: (o) => o !== "o2" });
    expect(out.map((g) => g.giorno)).toEqual(["2026-12-28", "2026-12-31"]);
    expect(out[0].interventi).toHaveLength(1);
    expect(out[0].interventi[0]).toMatchObject({ orderId: "o1", persone: ["p1"], capoId: "p1", mezzi: ["m1"], inizio: "07:30" });
    expect(out[0].interventi[0].id).not.toBe("a");
    expect(copiaSettimana(sorgenti, 2)[0].giorno).toBe("2027-01-04");
  });
});
