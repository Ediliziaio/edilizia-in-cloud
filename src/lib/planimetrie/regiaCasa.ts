import type { Telecamera3D, PiantaPer3D } from "./tred";
export const movimenti = {
  destra: "Panoramica a destra",
  sinistra: "Panoramica a sinistra",
  zoom: "Zoom sul dettaglio",
};
export type Movimento = keyof typeof movimenti;
export type ScenaCasa = {
  arredoId?: string;
  id: string;
  piano: string;
  locale: string;
  nome: string;
  pianta: PiantaPer3D;
  movimento: Movimento;
};
export type FormatoCasa = "16:9" | "9:16";
export const massimoScene = 5;
export const durataCasa = (n: number) => (n === 1 ? 5 : n * 3);

// Rotazione sul posto. Nessun attraversamento di pareti fra locali diversi.
export function cameraVideo(
  c: Telecamera3D,
  movimento: Movimento,
  t: number,
): Telecamera3D {
  const u = Math.max(0, Math.min(1, t));
  const k = u * u * (3 - 2 * u);
  if (movimento === "zoom") return { ...c, fov: c.fov * (1 - 0.18 * k) };
  const angolo = ((movimento === "destra" ? 1 : -1) * (k - 0.5) * Math.PI) / 7;
  const [x, , z] = c.posizione,
    dx = c.guarda[0] - x,
    dz = c.guarda[2] - z;
  return {
    ...c,
    guarda: [
      x + dx * Math.cos(angolo) - dz * Math.sin(angolo),
      c.guarda[1],
      z + dz * Math.cos(angolo) + dx * Math.sin(angolo),
    ],
  };
}

export function istruzioniVideo(
  scene: Pick<ScenaCasa, "movimento">[],
  formato: FormatoCasa,
) {
  if (!scene.length || scene.length > massimoScene)
    throw Error("Scegli da una a cinque scene.");
  const durata = durataCasa(scene.length);
  const azioni = {
    destra: "pan right",
    sinistra: "pan left",
    zoom: "slow optical zoom in",
  };
  return [
    `Architectural film, ${formato}, ${durata}s. Use the reference images in this exact order.`,
    ...scene.map(
      (s, i) =>
        `${(i * durata) / scene.length}-${((i + 1) * durata) / scene.length}s @Image${i + 1}: ${azioni[s.movimento]} from a fixed camera position.`,
    ),
    "Cut cleanly between rooms. Never travel through walls. Match geometry, furniture, fixtures, finishes, colors and daylight. Keep vertical lines straight. No new openings, people, text or logos.",
  ].join("\n");
}
