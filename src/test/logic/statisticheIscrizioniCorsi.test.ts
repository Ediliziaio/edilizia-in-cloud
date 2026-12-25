import { describe, expect, it } from "vitest";
import { statisticheIscrizioni } from "@/lib/formazione/statisticheIscrizioni";

const OGGI = "2026-12-22";
const riga = (courseId: string, progressPercent: number, dueAt: string | null = null) => ({ courseId, progressPercent, dueAt, status: "assegnato" as const });

describe("riepiloghi dalle iscrizioni effettive", () => {
  it("senza iscrizioni mostra zero anche per corsi con vecchi contatori dimostrativi", () => {
    const courses = [{ id: "sicurezza", enrolled: 38, completion: 76 }, { id: "procedure", enrolled: 12, completion: 58 }];
    const result = statisticheIscrizioni(courses.map(c => c.id), [], OGGI);
    expect(result.get("sicurezza")).toEqual({ assegnati: 0, finiti: 0, inRitardo: 0 });
    expect(result.get("procedure")).toEqual({ assegnati: 0, finiti: 0, inRitardo: 0 });
    expect(courses[0]).toEqual({ id: "sicurezza", enrolled: 38, completion: 76 });
  });
  it("distingue persone e corsi, conta chi ha finito e chi è in ritardo e ignora corsi esterni alla vista", () => {
    const result = statisticheIscrizioni(["a", "b", "vuoto"], [
      riga("a", 100, "2026-12-01"),
      riga("a", 50, "2026-12-21"),
      riga("a", 0, OGGI),
      riga("b", 33),
      riga("esterno", 100),
    ], OGGI);
    expect([...result]).toEqual([
      ["a", { assegnati: 3, finiti: 1, inRitardo: 1 }],
      ["b", { assegnati: 1, finiti: 0, inRitardo: 0 }],
      ["vuoto", { assegnati: 0, finiti: 0, inRitardo: 0 }],
    ]);
  });
});
