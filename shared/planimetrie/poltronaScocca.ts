import type { ModelloArredo } from "./modelliArredo.ts";

/** Ingombro della mesh originale Poly Haven, in cm, arrotondato al millimetro. */
export const MISURE_POLTRONA_SCOCCA = { larghezza: 82, profondita: 98.7, altezza: 102.3 };

export const POLTRONA_SCOCCA = {
  id: "poltrona-scocca",
  nome: "Poltrona con scocca in legno",
  descrizione: "Telaio in legno e cuscini in pelle. Modern Arm Chair 01 di Vibrant Nordic · Poly Haven · CC0.",
  render: "the original Modern Arm Chair 01 timber frame and leather cushions, retaining their source proportions, UVs and PBR maps",
  schedaModello: "https://polyhaven.com/a/modern_arm_chair_01",
  anteprima: "planimetrie/modelli/anteprime/poltrona-scocca.webp",
  misure: MISURE_POLTRONA_SCOCCA,
} satisfies ModelloArredo;
