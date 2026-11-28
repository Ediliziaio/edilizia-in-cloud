import type { Apertura, Finiture, Muro, Punto } from "./modello.ts";
import { eAmbienteInterno } from "./modello.ts";

export const MATERIALI_BATTISCOPA = {
  laccato_bianco: { nome: "Laccato bianco", colore: "#f3f1ec", altezza: 7, spessore: 1.2 },
  rovere: { nome: "Rovere naturale", colore: "#c6a781", altezza: 7, spessore: 1.3 },
  gres: { nome: "Gres porcellanato", colore: "#bbb5aa", altezza: 8, spessore: 1 },
  pietra: { nome: "Pietra naturale", colore: "#c8b393", altezza: 8, spessore: 1.5 },
} as const;
export type MaterialeBattiscopa = keyof typeof MATERIALI_BATTISCOPA;
export interface ProfiloBattiscopa { materiale: MaterialeBattiscopa; altezza: number; spessore: number; posa?: "filomuro" }
export const MISURE_BATTISCOPA = { altezza: { min: 2, max: 30 }, spessore: { min: .3, max: 4 } } as const;

export function profiloBattiscopaValido(v: unknown): v is ProfiloBattiscopa {
  if (!v || typeof v !== "object") return false;
  const { materiale, altezza, spessore, posa } = v as Partial<ProfiloBattiscopa>;
  return (posa === undefined || posa === "filomuro") && !!materiale && Object.hasOwn(MATERIALI_BATTISCOPA, materiale)
    && typeof altezza === "number" && altezza >= MISURE_BATTISCOPA.altezza.min && altezza <= MISURE_BATTISCOPA.altezza.max
    && typeof spessore === "number" && spessore >= MISURE_BATTISCOPA.spessore.min && spessore <= MISURE_BATTISCOPA.spessore.max;
}

export function profiloBattiscopa(materiale: MaterialeBattiscopa): ProfiloBattiscopa {
  const { altezza, spessore } = MATERIALI_BATTISCOPA[materiale];
  return { materiale, altezza, spessore };
}

type Ambiente = { destinazione: string; aperto?: boolean; finiture?: Finiture };

export function materialeBattiscopaPavimento(pavimento: string, legno: MaterialeBattiscopa = "rovere"): MaterialeBattiscopa {
  if (/travertino|marmo|pietra/i.test(pavimento)) return "pietra";
  if (/gres|piastrell|ceramic|cement|cotto/i.test(pavimento)) return "gres";
  return /rovere|parquet|legno|noce|doghe/i.test(pavimento) ? legno : "laccato_bianco";
}

/** Il profilo implicito dei progetti precedenti conserva le sue misure 7 × 1,2 cm. */
export function battiscopaEffettivo(locale: Ambiente): ProfiloBattiscopa | null {
  if (!eAmbienteInterno(locale)) return null;
  const f = locale.finiture;
  if (f?.battiscopa !== undefined) return f.battiscopa;
  if (f?.rivestimento) return null;
  const pavimento = f?.pavimento || (["bagno", "lavanderia", "cucina"].includes(locale.destinazione) ? "gres" : "");
  return { materiale: materialeBattiscopaPavimento(pavimento, "laccato_bianco"), altezza: 7, spessore: 1.2 };
}

export interface SegmentoBattiscopa { a: Punto; b: Punto; normale: Punto; muroId: string }
type Parete = Pick<Muro, "id" | "p1" | "p2" | "spessore"> & Partial<Pick<Muro, "stato">>;
type Vano = Pick<Apertura, "muroId" | "offset" | "larghezza" | "davanzale"> & Partial<Pick<Apertura, "stato">>;

/** Tratti al filo interno, in cm, con il verso della normale rivolto nella stanza.
 * Interseca le pareti con ogni lato del locale e sottrae i vani effettivi a filo pavimento. */
export function segmentiBattiscopa(locale: Ambiente & {contorno: readonly Punto[]}, muri: readonly Parete[], aperture: readonly Vano[]): SegmentoBattiscopa[] {
  if (!battiscopaEffettivo(locale) || locale.contorno.length < 3) return [];
  const punti = locale.contorno;
  const areaDoppia = punti.reduce((somma, a, i) => {
    const b = punti[(i + 1) % punti.length];
    return somma + a.x * b.y - b.x * a.y;
  }, 0);
  const segmenti: SegmentoBattiscopa[] = [];
  for (let i = 0; i < punti.length; i++) {
    const a = punti[i], b = punti[(i + 1) % punti.length];
    const lung = Math.hypot(b.x - a.x, b.y - a.y);
    if (lung < .1) continue;
    const dx = (b.x - a.x) / lung, dy = (b.y - a.y) / lung;
    const normale = { x: -dy * Math.sign(areaDoppia), y: dx * Math.sign(areaDoppia) };
    const proietta = (p: Punto) => (p.x - a.x) * dx + (p.y - a.y) * dy;
    const punto = (s: number) => ({ x: a.x + dx * s, y: a.y + dy * s });
    const tratti: { inizio: number; fine: number; muro: Parete; distanza: number; normale: Punto }[] = [];
    const vuoti: { inizio: number; fine: number; muroId: string }[] = [];
    for (const muro of muri) {
      if (muro.stato === "da_demolire") continue;
      const mx = muro.p2.x - muro.p1.x, my = muro.p2.y - muro.p1.y;
      const lm = Math.hypot(mx, my);
      if (!lm) continue;
      const cos = (mx * dx + my * dy) / lm;
      if (Math.abs(cos) < .98) continue;
      const s = proietta(muro.p1), e = proietta(muro.p2);
      const inizio = Math.max(0, Math.min(s, e)), fine = Math.min(lung, Math.max(s, e));
      if (fine <= inizio) continue;
      const distanzaFaccia = (t: number) => {
        const p = punto(t);
        return Math.abs(Math.abs((p.x - muro.p1.x) * my - (p.y - muro.p1.y) * mx) / lm - muro.spessore / 2);
      };
      const distanza = Math.max(distanzaFaccia(inizio), distanzaFaccia(fine));
      if (distanza > 3) continue;
      const verso = Math.sign(-my * normale.x + mx * normale.y);
      tratti.push({ inizio, fine, muro, distanza, normale: { x: -my / lm * verso, y: mx / lm * verso } });
      for (const v of aperture) {
        if (v.muroId !== muro.id || v.stato === "da_demolire" || v.davanzale > 0) continue;
        const da = s + v.offset * cos, a = da + v.larghezza * cos;
        vuoti.push({ inizio: Math.min(da, a), fine: Math.max(da, a), muroId: muro.id });
      }
    }
    const tagli = [...new Set([...tratti, ...vuoti].flatMap(t => [t.inizio, t.fine]))].sort((a,b) => a-b);
    for (let j = 1; j < tagli.length; j++) {
      const da = tagli[j - 1], a = tagli[j], centro = (da + a) / 2;
      const supporto = tratti.filter(t => centro >= t.inizio && centro <= t.fine).sort((u,v) => u.distanza - v.distanza)[0];
      if (!supporto || vuoti.some(v => v.muroId === supporto.muro.id && centro > v.inizio && centro < v.fine)) continue;
      // Nei rilievi il poligono può discostarsi di pochi millimetri dal filo muro.
      // Proietta sulla faccia reale per evitare profili flottanti o nascosti dentro l’intonaco.
      const alFilo = (s: number) => {
        const p = punto(s), n = supporto.normale, m = supporto.muro;
        const distacco = m.spessore / 2 - (p.x - m.p1.x) * n.x - (p.y - m.p1.y) * n.y;
        return { x: p.x + distacco * n.x, y: p.y + distacco * n.y };
      };
      segmenti.push({ a: alFilo(da), b: alFilo(a), normale: supporto.normale, muroId: supporto.muro.id });
    }
  }
  return segmenti;
}
