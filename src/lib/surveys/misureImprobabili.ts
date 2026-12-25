/**
 * Misure che non tornano: quasi sempre un'unità sbagliata (1200 scritto dove si lavora in centimetri).
 * È un avviso per chi sta rilevando: non blocca il salvataggio e non tocca il valore scritto.
 */
import type { DimensionUnit, ElementTypeDefinition } from "@/types/surveys";
import { flattenWindowFields, isWindowSurvey, windowSurveySections } from "./windowSurvey";

export type MisuraImprobabile = {
  key: string;
  label: string;
  /** Frase da tradurre, con i suoi dati. */
  frase: string;
  dati: Record<string, string | number>;
};

const MM: Partial<Record<DimensionUnit, number>> = { mm: 1, cm: 10, m: 1000 };
/** Luce di un vano o di un serramento: sotto i 15 cm e sopra i 7 metri è quasi certamente un errore. */
const MIN = 150;
const MAX = { larghezza: 7000, altezza: 4000 };
const numero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });

export function misuraImprobabile(
  campo: { key: string; label: string; unit?: DimensionUnit },
  valore: unknown,
): MisuraImprobabile | null {
  const asse = /^(larghezza|altezza)(_foro|_vano|_luce)?$/.exec(campo.key)?.[1] as keyof typeof MAX | undefined;
  const fattore = campo.unit ? MM[campo.unit] : undefined;
  if (!asse || !fattore || typeof valore !== "number" || !Number.isFinite(valore)) return null;
  const base = { key: campo.key, label: campo.label };
  if (valore <= 0) return { ...base, frase: "La misura deve essere maggiore di zero.", dati: {} };
  const mm = valore * fattore;
  if (mm >= MIN && mm <= MAX[asse]) return null;
  const metri = mm / 1000;
  const giusta = [10, 100, 1000, 0.1, 0.01, 0.001].map((k) => valore * k).find((v) => v * fattore >= 400 && v * fattore <= 3000);
  const dati = { valore: numero(valore), unita: campo.unit!, metri: numero(metri) };
  return giusta === undefined
    ? { ...base, frase: "{valore} {unita} sono {metri} metri: controlla la misura.", dati }
    : { ...base, frase: "{valore} {unita} sono {metri} metri: forse volevi {giusta} {unita}?", dati: { ...dati, giusta: numero(giusta) } };
}

/** Solo per finestre, porte e simili: in un tetto o in una facciata dodici metri sono normali. */
export function misureImprobabili(type: ElementTypeDefinition | undefined, values: Record<string, unknown>): MisuraImprobabile[] {
  if (!type || !isWindowSurvey(type)) return [];
  const viste = new Set<string>();
  return windowSurveySections(type).flatMap((s) => flattenWindowFields(s.fields)).flatMap((f) => {
    if (viste.has(f.key)) return [];
    viste.add(f.key);
    const m = misuraImprobabile(f, values[f.key]);
    return m ? [m] : [];
  });
}
