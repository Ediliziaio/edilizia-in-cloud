import { it, expect } from "vitest";
import { cameraVideo, type ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import {
  direzione,
  valido,
  type PuntoRegia,
} from "@/lib/planimetrie/trattoCamera";
import { serializzaVideo, recuperaVideo } from "@/lib/planimetrie/bozzaVideo";
import type { Telecamera3D } from "@/lib/planimetrie/tred";
const t: PuntoRegia[] = [
  [0.2, 0.5],
  [0.5, 0.2],
  [0.8, 0.5],
];
const c: Telecamera3D = {
  posizione: [0, 1.6, 0],
  guarda: [0, 1.6, -1],
  fov: 60,
};
it.each([16 / 9, 9 / 16])(
  "segue la curva con posizione fissa in formato %s",
  (a) => {
    const frame = (k: number) => cameraVideo(c, direzione(t), k, t, a);
    expect(frame(0).guarda[0]).toBeLessThan(0);
    expect(frame(0.5).guarda[1]).toBeGreaterThan(1.6);
    expect(frame(1).guarda[0]).toBeGreaterThan(0);
    expect(frame(0.5).posizione).toEqual(c.posizione);
  },
);
it("scarta tocchi, punti esterni, percorsi eccessivi e valori non numerici", () => {
  for (const v of [
    [],
    [
      [0, 0],
      [0, 0.01],
    ],
    [
      [0, 0],
      [2, 1],
    ],
    [
      [0, 0],
      [1, NaN],
    ],
    Array(260).fill([0, 1]),
  ])
    expect(valido(v)).toBe(false);
});
it("conserva la regia senza salvare il modello e rifiuta bozze incoerenti", () => {
  const scena = { id: "a", tratto: t, movimento: direzione(t) } as ScenaCasa;
  const json = serializzaVideo([scena], "16:9");
  expect(recuperaVideo(json, [scena])?.scene[0].tratto).toEqual(t);
  expect(recuperaVideo(json.replace("destra", "sinistra"), [scena])).toBeNull();
});
