import { valido, direzione } from "./trattoCamera";
import { puntoNelPoligono } from "../../../shared/planimetrie/geometria";
import {
  massimoScene,
  movimenti,
  type ScenaCasa,
  type FormatoCasa,
} from "./regiaCasa";

export function soggettiScena(s: ScenaCasa) {
  const stanza = s.pianta.locali.find((l) => l.id === s.locale);
  if (!stanza) return [];
  return s.pianta.elementi.filter((e) =>
    e.localeId
      ? e.localeId === s.locale
      : puntoNelPoligono(e.centro, stanza.contorno),
  );
}

export function serializzaVideo(scene: ScenaCasa[], formato: FormatoCasa) {
  return JSON.stringify({
    formato,
    scene: scene.map(({ id, movimento, arredoId, tratto }) => ({
      id,
      movimento,
      arredoId,
      tratto,
    })),
  });
}

export function recuperaVideo(
  testo: string,
  stanze: ScenaCasa[],
): { scene: ScenaCasa[]; formato: FormatoCasa } | null {
  try {
    const b = JSON.parse(testo);
    if (
      !Array.isArray(b.scene) ||
      !b.scene.length ||
      b.scene.length > massimoScene ||
      !["16:9", "9:16"].includes(b.formato)
    )
      return null;
    const scene: ScenaCasa[] = [];
    for (const voce of b.scene) {
      const s = stanze.find((l) => l.id === voce.id);
      if (
        !s ||
        typeof voce.movimento !== "string" ||
        !Object.hasOwn(movimenti, voce.movimento)
      )
        return null;
      if (
        voce.arredoId !== undefined &&
        !soggettiScena(s).some((e) => e.id === voce.arredoId)
      )
        return null;
      if (
        voce.tratto !== undefined &&
        (!valido(voce.tratto) || direzione(voce.tratto) !== voce.movimento)
      )
        return null;
      scene.push({
        ...s,
        ...(voce.tratto ? { tratto: voce.tratto } : {}),
        movimento: voce.movimento,
        arredoId: voce.arredoId,
      });
    }
    return { scene, formato: b.formato };
  } catch {
    return null;
  }
}
