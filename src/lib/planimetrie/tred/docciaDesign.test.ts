import { describe, expect, it } from "vitest";
import { costruisciElemento } from "./elementi";
import { CostruttoreMesh } from "./costruttore";
import type { AttaccoDoccia3D } from "./doccia";

function doccia(l = .8, p = .8, modello?: string, r = 0, attaccoDoccia?: AttaccoDoccia3D, h = 2.05) {
  const mesh = new Map<string, CostruttoreMesh>(), centro = { x: 2.3, z: -1.4 };
  costruisciElemento("doccia", centro, r, { l, p, h, modello, attaccoDoccia }, materiale => {
    if (!mesh.has(materiale)) mesh.set(materiale, new CostruttoreMesh());
    return mesh.get(materiale)!;
  });
  const locale = (m: CostruttoreMesh) => Array.from({ length: m.posizioni.length / 3 }, (_, i) => {
    const x = m.posizioni[i * 3] - centro.x, z = m.posizioni[i * 3 + 2] - centro.z;
    return [x * Math.cos(r) + z * Math.sin(r), m.posizioni[i * 3 + 1], -x * Math.sin(r) + z * Math.cos(r)];
  });
  return { mesh, locale };
}

/** Intersezione verticale con le facce: distingue un invaso vero da una lastra piena. */
function quotaSuperiore(m: CostruttoreMesh, punti: number[][], x: number, z: number) {
  const quote: number[] = [];
  for (let i = 0; i < m.indici.length; i += 3) {
    const [a, b, c] = m.indici.slice(i, i + 3).map(k => punti[k]);
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-12) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
    const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det, w = 1 - u - v;
    if (Math.min(u, v, w) >= -1e-8) quote.push(u * a[1] + v * b[1] + w * c[1]);
  }
  return Math.max(...quote);
}

describe("doccia nativa con piatto, cristalli e gruppo doccia", () => {
  it.each([undefined, "walk_in", "spa"])("ha invaso inclinato e griglia forata nel modello %s", modello => {
    const { mesh, locale } = doccia(1.2, .9, modello);
    const ceramica = mesh.get("ceramica")!, punti = locale(ceramica);
    const aperta = !!modello, quota = aperta ? .038 : .065;
    const xScarico = 0, zScarico = aperta ? -.9 * .32 : 0;
    expect(quotaSuperiore(ceramica, punti, -.595, 0)).toBeCloseTo(quota, 3);
    expect(quotaSuperiore(ceramica, punti, xScarico + .07, zScarico)).toBeLessThan(quota - .01);
    expect(quotaSuperiore(ceramica, punti, xScarico, zScarico)).toBeLessThan(quota * .46);
    const griglia = mesh.get("metallo")!;
    expect(quotaSuperiore(griglia, locale(griglia), xScarico, zScarico)).toBeCloseTo(quota * .53 + .004, 5);
    expect(mesh.get("guarnizione")!.indici.length).toBeGreaterThan(0);
    expect(mesh.has("inox")).toBe(false);
  });

  for (const modello of [undefined, "walk_in", "spa"]) for (const [l, p, h] of [[.8, .8, 2.05], [1.4, .9, 2.1], [.7, 1.2, 2], [.32, .35, .45]]) {
    it.each([0, Math.PI / 2, Math.PI, 3 * Math.PI / 2, Math.PI * .37])("mantiene ingombri e mesh valide %s / " + [modello, l, p].join(" / "), r => {
      const { mesh, locale } = doccia(l, p, modello, r, undefined, h);
      for (const m of mesh.values()) {
        expect(m.posizioni.every(Number.isFinite)).toBe(true);
        expect(m.normali.length).toBe(m.posizioni.length);
        expect(m.indici.length % 3).toBe(0);
        expect(m.indici.every(i => Number.isInteger(i) && i >= 0 && i < m.posizioni.length / 3)).toBe(true);
        for (const [x, y, z] of locale(m)) {
          expect(Math.abs(x)).toBeLessThanOrEqual(l / 2 + 1e-6);
          expect(Math.abs(z)).toBeLessThanOrEqual(p / 2 + 1e-6);
          expect(y).toBeGreaterThanOrEqual(-1e-7);
          expect(y).toBeLessThanOrEqual(h + 1e-6);
        }
        for (let i = 0; i < m.normali.length; i += 3)
          expect(Math.hypot(...m.normali.slice(i, i + 3))).toBeCloseTo(1, 5);
      }
    });
  }

  it.each(["retro", "sinistra", "fronte", "destra"] as const)("collega il gruppo doccia alla parete sul lato %s con rosoni, doccetta e flessibile", lato => {
    const l = .8, p = .9, distanza = .075, laterale = lato === "sinistra" || lato === "destra";
    const segno = lato === "fronte" || lato === "destra" ? -1 : 1;
    const { mesh, locale } = doccia(l, p, "walk_in", .73, { lato, distanza, scarto: .10, pendenza: 0 });
    const gruppo = mesh.get("inox")!, punti = locale(gruppo);
    const profondita = laterale ? l : p;
    const d = punti.map(q => (laterale ? q[0] : q[2]) * segno);
    expect(Math.min(...d)).toBeCloseTo(-profondita / 2 - distanza - .002, 5);
    expect(Math.max(...punti.map(q => q[1]))).toBeLessThanOrEqual(2.05);
    // La colonna non è l'unico tubo: gruppi cromati raccordati su più quote.
    expect(new Set(punti.map(q => q[1].toFixed(4))).size).toBeGreaterThan(50);
    const flessibile = punti.filter(q => q[1] < 2.05 * .487 - .08 && q[1] > .15);
    expect(flessibile.length).toBeGreaterThan(80);
  });

  it.each(["retro", "sinistra", "fronte", "destra"] as const)("mantiene rubinetteria e flessibile dentro i lati anche con attacco decentrato e doccia minima: %s", lato => {
    const l = .32, p = .35, laterale = lato === "sinistra" || lato === "destra", ampiezza = laterale ? p : l;
    const profondita = laterale ? l : p, segno = lato === "fronte" || lato === "destra" ? -1 : 1;
    for (const offset of [-1, 0, 1]) {
      const { mesh, locale } = doccia(l, p, undefined, Math.PI * .37,
        { lato, distanza: .08, scarto: offset * .19 * ampiezza, pendenza: .02 }, .45);
      const punti = locale(mesh.get("inox")!);
      const us = punti.map(q => laterale ? q[2] : q[0]);
      expect(Math.max(...us)).toBeLessThanOrEqual(ampiezza / 2 + 1e-6);
      expect(Math.min(...us)).toBeGreaterThanOrEqual(-ampiezza / 2 - 1e-6);
      const ds = punti.map(q => (laterale ? q[0] : q[2]) * segno);
      expect(Math.max(...ds)).toBeLessThanOrEqual(profondita / 2 + 1e-6);
      expect(Math.min(...ds)).toBeGreaterThanOrEqual(-profondita / 2 - .08 - .02 * ampiezza - .003);
      expect(Math.min(...punti.map(q => q[1]))).toBeGreaterThan(.038);
    }
  });
});
