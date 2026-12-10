import { expect, it } from "vitest";
import { integraRigheIngrandite } from "@/lib/planimetrie/analisiTavola";
import type { PlanText } from "@/lib/preventivi/planReading";

const riga = (text: string, x: number, y: number, confidence = 1): PlanText =>
  ({ text, bbox: [x, y, .08, .02], confidence });

it("conserva il testo originale, distingue due camere e scarta le interpretazioni incerte", () => {
  const soggiorno = riga("SOGGIORNO", .25, .37);
  const camera1 = riga("CAMERA", .65, .35), camera2 = riga("CAMERA", .74, .69);
  const a = integraRigheIngrandite([soggiorno], [
    riga("LIVING", .252, .369), camera1, camera2, riga("BAGND", .44, .52), riga("CUCINA", .15, .72, .35), riga("06", .3, .5),
  ]);
  expect(a).toEqual([soggiorno, camera1, camera2]);
});

it("mantiene decimali uguali in posizioni diverse e le loro coordinate OCR, senza attribuirli a pareti o superfici", () => {
  const prima = riga("16.50", .46, .005), seconda = riga("16.50", .46, .965);
  expect(integraRigheIngrandite([], [prima, seconda, riga("16,50", .465, .965)])).toEqual([prima, seconda]);
});
