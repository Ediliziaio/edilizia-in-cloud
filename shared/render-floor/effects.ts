import type { EffettoVisivoPavimento, TipoPavimento } from "./types.ts";

export const effectPalette: Record<
  EffettoVisivoPavimento,
  { label: string; hex: string }
> = {
  legno: { label: "Legno", hex: "#c49a63" },
  marmo: { label: "Marmo", hex: "#ece8e1" },
  pietra: { label: "Pietra", hex: "#a39a8a" },
  cemento: { label: "Cemento", hex: "#b0b0b0" },
  resina: { label: "Resina", hex: "#c5c0b4" },
  cotto: { label: "Cotto", hex: "#b85a35" },
  tessile: { label: "Tessile", hex: "#c3b5a3" },
  terrazzo: { label: "Terrazzo", hex: "#d6d0c5" },
  travertino_vena: { label: "Travertino venato", hex: "#d0b38e" },
  travertino_falda: { label: "Travertino in falda", hex: "#dcc6ac" },
  ardesia: { label: "Ardesia", hex: "#49484b" },
  ceppo: { label: "Ceppo di Gré", hex: "#92918e" },
  cementina: { label: "Cementina decorata", hex: "#b5b6b3" },
  graniglia_fine: { label: "Graniglia fine", hex: "#ddd1ba" },
  graniglia_grossa: { label: "Graniglia grossa", hex: "#cbb69f" },
  calcare: { label: "Calcare", hex: "#d8b796" },
  ossidato: { label: "Metallo ossidato", hex: "#9d4e2d" },
  metallo: { label: "Metallo spazzolato", hex: "#aaa8a6" },
  neutro: { label: "Neutro", hex: "#e8e0cf" },
};
export const variableFloors: TipoPavimento[] = [
  "gres_porcellanato",
  "ceramica",
  "vinile_lvt",
  "laminato",
];
export const effectNames = Object.fromEntries(
  Object.entries(effectPalette).map(([k, v]) => [k, v.label]),
) as Record<EffettoVisivoPavimento, string>;
export function isEffect(value: unknown): value is EffettoVisivoPavimento {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(effectPalette, value)
  );
}
export function automaticTone(effect: EffettoVisivoPavimento) {
  const { label, hex } = effectPalette[effect];
  return {
    colore_nome: label,
    colore_hex: hex,
    essenza_legno: undefined as undefined,
    colore_ral: undefined as undefined,
    effetto_visivo: effect,
  };
}
const oldDefaults: Record<string, string> = {
  "Gres cemento grigio chiaro": "cemento",
  "Ceramica avorio": "neutro",
  "Marmo bianco venato": "marmo",
  "Rovere naturale": "legno",
  "Rovere miele": "legno",
  "Rovere sbiancato": "legno",
  Noce: "legno",
  Teak: "legno",
  Wenge: "legno",
  "Frassino bianco": "legno",
  "Cotto naturale": "cotto",
  "Pietra grigio beige": "pietra",
  "Resina grigio caldo": "resina",
  "Terrazzo veneziano chiaro": "terrazzo",
  "Moquette grigio talpa": "tessile",
};
export function isManualTone(name?: string) {
  return Boolean(
    name &&
    !Object.hasOwn(oldDefaults, name) &&
    !Object.values(effectPalette).some((sample) => sample.label === name),
  );
}
export function staleTone(name: unknown, effect: EffettoVisivoPavimento) {
  return (
    typeof name === "string" &&
    Object.hasOwn(oldDefaults, name) &&
    oldDefaults[name] !== effect
  );
}
