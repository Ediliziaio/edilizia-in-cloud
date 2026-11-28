import { type Punto, trattiSimboloValidi } from "./modello.ts";

export interface AutoRaster {
  /** Riquadro nella stessa immagine da 0 a 1000 letta dal modello. */
  box: [number, number, number, number];
  lato: "sinistra" | "destra" | "alto" | "basso";
  tratti: Punto[][];
}

export function validaAutoRaster(raw: unknown): AutoRaster[] {
  if (!Array.isArray(raw) || raw.length > 16) return [];
  return raw.filter((v): v is AutoRaster =>
    v != null && typeof v === "object" &&
    Array.isArray(v.box) && v.box.length === 4 &&
    v.box.every((n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000) &&
    v.box[2] > v.box[0] && v.box[3] > v.box[1] &&
    ["sinistra", "destra", "alto", "basso"].includes(v.lato) && trattiSimboloValidi(v.tratti)
  );
}
