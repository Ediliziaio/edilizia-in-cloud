// Bagni generati a caso, di cui si conoscono le misure esatte: pianta, prospetti e preventivo devono dare quelle.
import { describe, expect, it } from "vitest";
import { leggiRispostaAI } from "../../../supabase/functions/planimetria-genera/rispostaAI";
import { costruisciPiani } from "../../../supabase/functions/planimetria-genera/costruisci";
import { controllaPlanimetria } from "../../../shared/planimetrie/controllo";
import { prospettiDelLocale } from "@/lib/planimetrie/prospettoInterno";
import { disegnoProspetto } from "@/lib/planimetrie/disegnoProspettoInterno";
import { schedeMestiere } from "@/lib/planimetrie/schedeMestiere";
import { datiBagnoDalRilievo, misureDelLocale, mqRivestimento } from "@/lib/bagni/catenaSopralluogo";

type P = [number, number];
type Vano = { lato: number; da: number; larghezza: number; altezza: number; davanzale: number };
interface Caso { seme: number; contorno: P[]; altezza: number; piastrelle: number; porta: Vano; finestra: Vano | null; wc: { lato: number; centro: number } | null }

/** Sempre gli stessi casi a ogni giro: un rosso si rifà col suo seme. */
const casuale = (seme: number) => () => { seme = (seme + 0x6d2b79f5) | 0; let t = Math.imul(seme ^ (seme >>> 15), 1 | seme); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const lung = (c: P[], i: number) => { const [a, b] = [c[i], c[(i + 1) % c.length]]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
const lungo = (c: P[], i: number, d: number): P => { const [a, b] = [c[i], c[(i + 1) % c.length]], l = lung(c, i); return [a[0] + (b[0] - a[0]) * d / l, a[1] + (b[1] - a[1]) * d / l]; };

function genera(seme: number): Caso {
  const r = casuale(seme * 7919), fra = (a: number, b: number) => Math.round(a + r() * (b - a));
  const L = fra(150, 380), D = fra(170, 420);
  const taglio = () => r() < 0.4 ? [fra(8, Math.min(140, L - 100)), fra(8, Math.min(150, D / 2 - 20))] : null;
  const [as, ad, bd, bs] = [taglio(), taglio(), taglio(), taglio()];
  // Due tagli che si toccano darebbero un contorno incrociato: non è un bagno, se ne fa un altro.
  const largo = (a: number[] | null, b: number[] | null) => !a || !b || a[0] + b[0] <= L - 60, lungo_ = (a: number[] | null, b: number[] | null) => !a || !b || a[1] + b[1] <= D - 60;
  if (![[as, ad], [bs, bd], [as, bd], [ad, bs]].every(([a, b]) => largo(a, b)) || ![[as, bs], [ad, bd]].every(([a, b]) => lungo_(a, b))) return genera(seme + 100_003);
  let c: P[] = [
    ...(as ? [[0, as[1]], [as[0], as[1]], [as[0], 0]] : [[0, 0]]), ...(ad ? [[L - ad[0], 0], [L - ad[0], ad[1]], [L, ad[1]]] : [[L, 0]]),
    ...(bd ? [[L, D - bd[1]], [L - bd[0], D - bd[1]], [L - bd[0], D]] : [[L, D]]), ...(bs ? [[bs[0], D], [bs[0], D - bs[1]], [0, D - bs[1]]] : [[0, D]]),
  ] as P[];
  if (r() < 0.5) c = c.map(([x, y]) => [L - x, y] as P).reverse();
  for (let k = fra(0, 3); k > 0; k--) { const alto = Math.max(...c.map((p) => p[1])); c = c.map(([x, y]) => [alto - y, x] as P); }
  const altezza = fra(240, 310), piastrelle = [120, 200, 210, 220, 240][fra(0, 4)];
  const lati = c.map((_, i) => i).filter((i) => lung(c, i) >= 90).sort(() => r() - 0.5);
  const vano = (lato: number, max: number, min: number, h: number, davanzale: number): Vano => { const l = lung(c, lato), larghezza = fra(min, Math.min(max, l - 10)); return { lato, larghezza, da: r() < 0.3 ? 5 : fra(5, l - larghezza - 5), altezza: h, davanzale }; };
  const porta = vano(lati[0], 90, 65, 210, 0);
  const finestra = lati[1] !== undefined && r() < 0.8 ? vano(lati[1], 120, 50, fra(50, 120), fra(80, 115)) : null;
  const wc = lati[2] !== undefined ? { lato: lati[2], centro: fra(25, lung(c, lati[2]) - 25) } : null;
  return { seme, contorno: c, altezza, piastrelle, porta, finestra, wc };
}

const area = (c: P[]) => Math.abs(c.reduce((s, p, i) => { const q = c[(i + 1) % c.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2 / 1e4;
const m = (p: P): P => [p[0] / 100, p[1] / 100];

/** Tutto ciò che non torna in un bagno, a parole. */
function difetti(k: Caso): string[] {
  const { contorno: c } = k, fuori: string[] = [];
  const no = (cosa: string, vero: number, uscito: number, tolleranza: number) => { if (!(Math.abs(vero - uscito) <= tolleranza)) fuori.push(`${cosa}: vero ${Math.round(vero * 100) / 100}, uscito ${uscito}`); };
  const ap = (tipo: string, v: Vano) => ({ tipo, da: m(lungo(c, v.lato, v.da)), a: m(lungo(c, v.lato, v.da + v.larghezza)), altezza_m: v.altezza / 100, davanzale_m: v.davanzale / 100 });
  let elementi: unknown[] = [];
  if (k.wc) {
    const [a, b] = [c[k.wc.lato], c[(k.wc.lato + 1) % c.length]], orizzontale = a[1] === b[1], [x, y] = lungo(c, k.wc.lato, k.wc.centro);
    // contorno in senso orario sul foglio: l'interno sta a destra di chi lo percorre
    const segno = area(c) * c.reduce((s, p, i) => { const q = c[(i + 1) % c.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) > 0 ? 1 : -1;
    const dentro = orizzontale ? Math.sign(b[0] - a[0]) * segno : -Math.sign(b[1] - a[1]) * segno;
    const r = orizzontale ? [x - 18, Math.min(y, y + 55 * dentro), x + 18, Math.max(y, y + 55 * dentro)] : [Math.min(x, x + 55 * dentro), y - 18, Math.max(x, x + 55 * dentro), y + 18];
    elementi = [{ tipo: "wc", riquadro: r.map((v) => v / 100), lato_muro: orizzontale ? (dentro > 0 ? "alto" : "basso") : dentro > 0 ? "sinistra" : "destra" }];
  }
  const g = costruisciPiani(leggiRispostaAI({
    sistema: "metri", leggibile: true, altezza_m: k.altezza / 100, quote: [], avvisi: [], elementi,
    locali: [{ nome: "Bagno", destinazione: "bagno", contorno: c.map(m), misure_lette: true, altezza_rivestimento_m: k.piastrelle / 100 }],
    aperture: [ap("porta", k.porta), ...(k.finestra ? [ap("finestra", k.finestra)] : [])],
  }, "metri"), { ingresso: "schizzo" });
  const fatto = g.planimetria.livelli[0].fatto, locale = fatto.locali[0];
  if (!locale) return ["nessun locale"];
  for (const e of controllaPlanimetria(g.planimetria)) fuori.push(`controllo: ${JSON.stringify(e).slice(0, 160)}`);
  if (locale.origine !== "da_documento") fuori.push(`misure segnate «${locale.origine}»`);

  const mis = misureDelLocale(g.planimetria, { localeId: locale.id })!;
  const perimetro = c.reduce((s, _, i) => s + lung(c, i), 0) / 100;
  no("superficie", area(c), mis.superficieMq, 0.06); no("perimetro", perimetro, mis.perimetroMl, 0.05); no("altezza", k.altezza / 100, mis.altezzaM, 0.005);
  no("altezza piastrelle", k.piastrelle, mis.rivestimentoAltezzaCm ?? NaN, 0.5);

  const pr = prospettiDelLocale(locale, fatto);
  const usciti = pr.map((p) => p.parete.lunghezza).sort((a, b) => a - b), veri = c.map((_, i) => lung(c, i)).sort((a, b) => a - b);
  if (usciti.length !== veri.length) fuori.push(`pareti: vere ${veri.length}, uscite ${usciti.length}`); else veri.forEach((v, i) => no("parete", v, usciti[i], 1));
  for (const p of pr) {
    no(`altezza parete ${p.parete.lettera}`, k.altezza, p.parete.altezza, 0.5);
    if (/NaN|undefined|Infinity/.test(JSON.stringify(disegnoProspetto(p))) || JSON.stringify(disegnoProspetto(p)).includes("null")) fuori.push(`disegno ${p.parete.lettera} con numeri vuoti`);
  }
  for (const [tipo, v] of [["porta", k.porta], ["finestra", k.finestra]] as const) {
    if (!v) continue;
    const dove = pr.flatMap((p) => p.aperture.filter((a) => a.tipo === tipo).map((a) => ({ p, a })));
    if (dove.length !== 1) { fuori.push(`${tipo}: su ${dove.length} pareti`); continue; }
    const { p, a } = dove[0], l = lung(c, v.lato);
    no(`${tipo} larghezza`, v.larghezza, a.u2 - a.u1, 1); no(`${tipo} parete`, l, p.parete.lunghezza, 1);
    if (Math.min(Math.abs(a.u1 - v.da), Math.abs(a.u1 - (l - v.da - v.larghezza))) > 1.5) fuori.push(`${tipo} distanza: vera ${v.da} o ${l - v.da - v.larghezza}, uscita ${a.u1}`);
    no(`${tipo} davanzale`, v.davanzale, a.z1, 0.5); no(`${tipo} altezza`, v.altezza, a.z2 - a.z1, 0.5);
  }
  if (k.wc) {
    const w = pr.flatMap((p) => p.elementi.filter((e) => e.tipo === "wc").map((e) => ({ p, e }))), l = lung(c, k.wc.lato);
    if (!w.some(({ p, e }) => Math.abs(p.parete.lunghezza - l) <= 1 && [k.wc!.centro, l - k.wc!.centro].some((u) => Math.abs((e.u1 + e.u2) / 2 - u) <= 2))) fuori.push(`wc: vero a ${k.wc.centro} su una parete da ${l}, uscito ${w.map(({ p, e }) => `${(e.u1 + e.u2) / 2} su ${p.parete.lunghezza}`).join(" / ") || "da nessuna parte"}`);
  }

  const h = Math.min(k.piastrelle, k.altezza);
  const sotto = (v: Vano | null) => v ? v.larghezza * Math.max(0, Math.min(h, v.davanzale + v.altezza) - v.davanzale) / 1e4 : 0;
  const netto = perimetro * h / 100 - sotto(k.porta) - sotto(k.finestra);
  const schede = schedeMestiere(locale, fatto).rivestimentoNettoMq, dati = datiBagnoDalRilievo({ survey: {}, area: { name: "Bagno", area_data: {} } }, mis);
  no("piastrelle nelle schede", netto, schede, 0.12);
  no("piastrelle nel preventivo", netto, mqRivestimento(dati.perimetro_ml!, dati.altezza_rivestimento_m!, mis.aperture, mis.zoneRivestimento).nettoMq, 0.12);
  no("superficie nel preventivo", area(c), dati.immobile_superficie_mq!, 0.06);
  return fuori;
}

describe("bagni a caso con le misure note", () => {
  const quanti = Number(process.env.BAGNI ?? 200);
  it(`${quanti} bagni: pianta, prospetti, schede e preventivo danno le misure vere`, () => {
    const rotti = Array.from({ length: quanti }, (_, i) => genera(i + 1)).flatMap((k) => { let d: string[]; try { d = difetti(k); } catch (e) { d = [`eccezione: ${(e as Error).message}`]; } return d.length ? [{ seme: k.seme, d, k }] : []; });
    if (process.env.BAGNI) {
      const conta: Record<string, number> = {}; rotti.forEach((x) => new Set(x.d.map((t) => t.split(":")[0])).forEach((t) => { conta[t] = (conta[t] ?? 0) + 1; }));
      console.log(JSON.stringify({ quanti, rotti: rotti.length, conta }), "\n" + rotti.slice(0, 12).map((x) => `#${x.seme} ${JSON.stringify(x.k.contorno)} p${JSON.stringify(x.k.porta)} f${JSON.stringify(x.k.finestra)}\n   ${x.d.join("\n   ")}`).join("\n"));
    }
    expect(rotti.map((x) => `#${x.seme} ${x.d[0]}`)).toEqual([]);
  }, 60_000);
});
