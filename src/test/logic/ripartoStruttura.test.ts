import { expect, it } from "vitest";
import { ripartisciStruttura } from "@/lib/controlloGestione/ripartoStruttura";
const base = [
  { id: "A", nome: "A", fatturato: 3000, ore: 20, diretti: 50 },
  { id: "B", nome: "B", fatturato: 1000, ore: 80, diretti: 150 },
];
it.each([
  ["uniforme", 500],
  ["fatturato", 750],
  ["ore", 200],
  ["diretti", 250],
] as const)("riparto %s, totale invariato", (criterio, quota) => {
  const r = ripartisciStruttura(1000, base, criterio)!;
  expect(r[0].quota).toBe(quota);
  expect(r[1].quota).toBe(1000 - quota);
});
it("gestisce note di credito, centesimi e basi mancanti", () => {
  expect(
    ripartisciStruttura(10.01, [...base].reverse(), "uniforme")?.map(
      (r) => r.quota,
    ),
  ).toEqual([5, 5.01]);
  expect(
    ripartisciStruttura(
      100,
      [{ ...base[0], fatturato: -20 }, base[1]],
      "fatturato",
    )?.map((r) => r.quota),
  ).toEqual([0, 100]);
  expect(ripartisciStruttura(10, [{ ...base[0], ore: 0 }], "ore")).toBeNull();
  expect(ripartisciStruttura(10, [base[0], base[0]], "uniforme")).toBeNull();
  expect(ripartisciStruttura(0, base, "uniforme")).toBeNull();
});
