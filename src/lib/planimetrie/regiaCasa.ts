import {
  azione,
  geometria,
  fotografia,
  stabilita,
  type Fase,
  type Regia,
} from "../../../shared/planimetrie/regiaSeedance";
import { lungo } from "./trattoCamera";
import { inquadra, type PuntoRegia } from "./trattoCamera";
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
  tratto?: PuntoRegia[];
};
export type FormatoCasa = "16:9" | "9:16";
export const massimoScene = 5;
export const durataCasa = (n: number) => (n === 1 ? 5 : n * 3);

// Rotazione sul posto. Nessun attraversamento di pareti fra locali diversi.
export function cameraVideo(
  c: Telecamera3D,
  movimento: Movimento,
  t: number,
  tratto?: PuntoRegia[],
  aspect = 16 / 9,
): Telecamera3D {
  const u = Math.max(0, Math.min(1, t));
  const k = u * u * (3 - 2 * u);
  if (tratto) return inquadra(c, tratto, k, aspect);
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

export function fasiTratto(
  t: PuntoRegia[] | undefined,
  formato: FormatoCasa,
): Fase[] | undefined {
  if (!t) return;
  const meta = lungo(t, 0.5, formato === "16:9" ? 16 / 9 : 9 / 16);
  function fase(a: PuntoRegia, b: PuntoRegia): Fase {
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    return {
      x: Math.abs(dx) < 0.02 ? "fermo" : dx > 0 ? "destra" : "sinistra",
      y: Math.abs(dy) < 0.02 ? "fermo" : dy > 0 ? "giu" : "su",
    };
  }
  return [fase(t[0], meta), fase(meta, t[t.length - 1])];
}
export function regiaPilota(scene: ScenaCasa[], formato: FormatoCasa): Regia {
  if (scene.length === 1)
    return { taglio: false, fasi: fasiTratto(scene[0].tratto, formato) };
  return {
    taglio:
      scene.length === 2 &&
      (scene[0].piano !== scene[1].piano ||
        scene[0].locale !== scene[1].locale),
  };
}
export function istruzioniVideo(
  scene: Pick<ScenaCasa, "movimento" | "tratto">[],
  formato: FormatoCasa,
) {
  if (!scene.length || scene.length > massimoScene)
    throw Error("Scegli da una a cinque scene.");
  const durata = durataCasa(scene.length);
  return [
    `Architectural film, ${formato}, ${durata}s. Use each numbered image as the starting composition and spatial guide for its shot. Replace the schematic appearance with a filmed interior from the first instant.`,
    ...scene.map(
      (s, i) =>
        `${(i * durata) / scene.length}-${((i + 1) * durata) / scene.length}s @Image${i + 1}: ${azione(s.movimento, fasiTratto(s.tratto, formato))} from a fixed camera position.`,
    ),
    scene.length === 1
      ? "One continuous take, no cuts."
      : "Cut cleanly between shots. Never travel through walls.",
    geometria,
    fotografia,
    stabilita,
  ].join("\n");
}

/** Inizia dagli ambienti principali, poi evita di mostrare due volte la stessa destinazione. */
export function tourAutomatico(stanze: ScenaCasa[], selezione: ScenaCasa[]) {
  const categoria = (s: ScenaCasa) => s.pianta.locali.find(l => l.id === s.locale)?.destinazione ?? "";
  const ordine = ["soggiorno", "cucina", "camera", "bagno", "studio", "ingresso"];
  const risultato = [...selezione];
  const restanti = stanze.filter(s => !selezione.some(t => t.id === s.id));
  const peso = (s: ScenaCasa) => {
    const indice = ordine.indexOf(categoria(s));
    return (indice < 0 ? ordine.length : indice)
      + (risultato.some(t => categoria(t) === categoria(s)) ? 10 : 0);
  };
  while (risultato.length < massimoScene && restanti.length) {
    restanti.sort((a, b) => peso(a) - peso(b));
    const s = restanti.shift()!;
    risultato.push({ ...s, movimento: risultato.length % 2 ? "sinistra" : "destra" });
  }
  return risultato;
}
