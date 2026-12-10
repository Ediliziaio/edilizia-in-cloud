import { expect, it } from "vitest";
import { costruisciElemento } from "./elementi";
import { CostruttoreMesh } from "./costruttore";
import { costruisciScena } from "./scena";
import type { PiantaPer3D } from "./tipi";
import type { Elemento } from "../../../../shared/planimetrie/modello.ts";
import { bloccoModelliInquadrati, modelliInquadratiPerRender } from "../../../../shared/render-planimetria/prompt.ts";

it("i raccordi raggiungono la muratura e cambiano lato se davanti trovano una finestra", () => {
  const p: PiantaPer3D = {
    locali: [], aperture: [],
    muri: [
      { id: "dietro", a: { x: -5, y: -5 }, b: { x: 200, y: -5 }, spessore: 10, altezza: 260, stato: "esistente" },
      { id: "sinistra", a: { x: -5, y: -5 }, b: { x: -5, y: 200 }, spessore: 10, altezza: 260, stato: "esistente" },
    ],
    elementi: [{ id: "doccia", tipo: "doccia", centro: { x: 47, y: 45 }, larghezza: 80, profondita: 80, altezza: 205, rotazione: 0 }],
  };
  const doccia = () => costruisciScena(p).mesh.find(m => m.id === "elemento:doccia:inox");
  expect(Math.min(...doccia()!.posizioni.filter((_, i) => i % 3 === 2))).toBeCloseTo(-.002, 5);
  p.aperture.push({ id: "f1", muroId: "dietro", tipo: "finestra", posizione: 53, larghezza: 90, altezza: 145, davanzale: 88, stato: "esistente" });
  expect(Math.min(...doccia()!.posizioni.filter((_, i) => i % 3 === 0))).toBeCloseTo(-.002, 5);
  p.aperture.push({ ...p.aperture[0], id: "f2", muroId: "sinistra" });
  const senzaSupporto = costruisciScena(p);
  expect(senzaSupporto.mesh.some(m => m.id === "elemento:doccia:inox")).toBe(false);
  expect(senzaSupporto.avvisi).toContainEqual(expect.stringContaining("parete piena per il fissaggio"));
  p.elementi[0].id = "e19";
  p.locali.push({ id: "b2", nome: "Bagno 2", destinazione: "bagno", altezza: 260, contorno: [{ x: 0, y: 0 }, { x: 195, y: 0 }, { x: 195, y: 195 }, { x: 0, y: 195 }] });
  const avviso = costruisciScena(p).avvisi.find(s => s.includes("fissaggio"));
  expect(avviso).toContain("Bagno 2");
  expect(avviso).not.toContain("e19");
});

it.each(["wc", "bidet"] as const)("il %s è riconoscibile con vaschetta aperta e conserva centro e ingombro dopo la rotazione", (tipo) => {
  const ceramica = new CostruttoreMesh(), altri = new CostruttoreMesh();
  costruisciElemento(tipo, { x: 1.3, z: 2.6 }, 3 * Math.PI / 2, { l: .38, p: .55, h: .4 }, (m) => m === "ceramica" ? ceramica : altri);
  const assi = [0, 1, 2].map((k) => ceramica.posizioni.filter((_, i) => i % 3 === k));
  expect(Math.min(...assi[0])).toBeCloseTo(1.3 - .55 / 2);
  expect(Math.max(...assi[0])).toBeCloseTo(1.3 + .55 / 2);
  expect(Math.min(...assi[2])).toBeCloseTo(2.6 - .38 / 2);
  expect(Math.max(...assi[2])).toBeCloseTo(2.6 + .38 / 2);
  expect(Math.max(...assi[1])).toBeCloseTo(tipo === "wc" ? .78 : .4);
  // La vaschetta usa un profilo curvo, non il precedente blocco pieno.
  expect(new Set(assi[0].map((x) => x.toFixed(4))).size).toBeGreaterThan(12);
});

it("mantiene il vuoto sotto il WC sospeso e la cassetta solo nel modello a vista", () => {
  const quote = (modello: string) => {
    const c = new CostruttoreMesh(), altri = new CostruttoreMesh();
    costruisciElemento("wc", { x: 0, z: 0 }, 0, { l: .38, p: .55, h: .4, modello }, m => m === "ceramica" ? c : altri);
    const y = c.posizioni.filter((_, i) => i % 3 === 1);
    return [Math.min(...y), Math.max(...y)];
  };
  const [base, sommità] = quote("sospeso");
  expect(base).toBeGreaterThan(.14);
  expect(sommità).toBeCloseTo(.4);
  expect(quote("filo_muro")[0]).toBeCloseTo(0);
  expect(quote("filo_muro")[1]).toBeCloseTo(sommità);
  expect(quote("cassetta_vista")[1]).toBeCloseTo(.78);
});

it("descrive nel prompt il modello salvato solo se è visibile e non demolito", () => {
  const wc: Elemento = {
    id: "wc", tipo: "wc", modello: "sospeso", posizione: { x: 50, y: 70 }, rotazione: 90,
    larghezza: 38, profondita: 55, colore: "#f1eee7", stato: "esistente", origine: "rilevata",
  };
  const elementi: Elemento[] = [
    wc,
    { ...wc, id: "fuori-vista", tipo: "lavabo", modello: "appoggio" },
    { ...wc, id: "demolito", modello: "cassetta_vista", stato: "da_demolire" },
  ];
  const visibili = modelliInquadratiPerRender(elementi, ["wc", "demolito", "inesistente"]);
  expect(visibili).toHaveLength(1);
  expect(bloccoModelliInquadrati(visibili)).toContain("wall-hung ceramic WC with visible floor clearance below the bowl");
  expect(visibili[0]).toContain("38 cm × 55 cm");
  expect(visibili[0]).toContain("#f1eee7");
  expect(bloccoModelliInquadrati(modelliInquadratiPerRender(elementi, []))).toBe("");
});

it("il render riceve le misure salvate di cucina e letto visibili, anche con il modello di base", () => {
  const cucina: Elemento = { id: "cu", tipo: "cucina", posizione: { x: 10, y: 20 }, rotazione: 90,
    larghezza: 300, profondita: 63.5, altezza: 92, origine: "rilevata" };
  const letto: Elemento = { ...cucina, id: "letto", tipo: "letto_matrimoniale", larghezza: 180, profondita: 210, altezza: 54 };
  const righe = modelliInquadratiPerRender([cucina, letto, { ...letto, id: "altro", stato: "da_demolire" }], ["cu", "letto", "altro"]);
  expect(righe).toHaveLength(2);
  expect(righe[0]).toContain("300 cm × 63.5 cm, worktop height 92 cm");
  expect(righe[1]).toContain("180 cm × 210 cm, mattress top at 54 cm above the floor, headboard 100 cm high");
});

it.each([undefined, "sospeso_soft"])("il sedile del WC %s lascia a vista la vaschetta", (modello) => {
  const sedile = new CostruttoreMesh(), resto = new CostruttoreMesh();
  costruisciElemento("wc", { x: 0, z: 0 }, 0, { l: .38, p: .55, h: .4, modello },
    materiale => materiale === "ceramica_smalto" ? sedile : resto);
  expect(sedile.indici.length).toBeGreaterThan(0);
  // Il raggio verticale passante dal centro della vaschetta non deve incontrare il sedile.
  const zCentro = .55 * .06;
  for (let i = 0; i < sedile.indici.length; i += 3) {
    const vertici = sedile.indici.slice(i, i + 3).map(k => [sedile.posizioni[k * 3], sedile.posizioni[k * 3 + 2] - zCentro]);
    const prodotti = vertici.map(([x, z], j) => {
      const [u, v] = vertici[(j + 1) % 3];
      return x * v - u * z;
    });
    expect(prodotti.every(v => v >= -1e-9) || prodotti.every(v => v <= 1e-9)).toBe(false);
  }
});

function sanitarioNativo(tipo: "wc" | "bidet" | "lavabo", modello: string | undefined, r = 0,
  misure = { l: .38, p: .55, h: .4 }) {
  const centro = { x: 1.3, z: -2.6 }, parti = new Map<string, CostruttoreMesh>();
  costruisciElemento(tipo, centro, r, { ...misure, modello }, materiale => {
    if (!parti.has(materiale)) parti.set(materiale, new CostruttoreMesh());
    return parti.get(materiale)!;
  });
  const puntiLocali = (m: CostruttoreMesh) => Array.from({ length: m.posizioni.length / 3 }, (_, i) => {
    const dx = m.posizioni[i * 3] - centro.x, dz = m.posizioni[i * 3 + 2] - centro.z;
    return [dx * Math.cos(r) + dz * Math.sin(r), m.posizioni[i * 3 + 1], -dx * Math.sin(r) + dz * Math.cos(r)];
  });
  return { parti, puntiLocali };
}

/** Ray test verticale sulla geometria effettiva, indipendente dalla tessellazione. */
function intersezioniVerticali(m: CostruttoreMesh, punti: number[][], x: number, z: number): number[] {
  const quote: number[] = [];
  for (let i = 0; i < m.indici.length; i += 3) {
    const [a, b, c] = m.indici.slice(i, i + 3).map(k => punti[k]);
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-12) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
    const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det, w = 1 - u - v;
    if (Math.min(u, v, w) >= -1e-8) quote.push(u * a[1] + v * b[1] + w * c[1]);
  }
  return quote;
}

const modelliSanitari = [
  { tipo: "wc", modello: "sospeso_soft" }, { tipo: "wc", modello: "sospeso" },
  { tipo: "wc", modello: "filo_muro" }, { tipo: "wc", modello: "cassetta_vista" },
  { tipo: "bidet", modello: "sospeso_soft" }, { tipo: "bidet", modello: "sospeso" }, { tipo: "bidet", modello: "filo_muro" },
  { tipo: "lavabo", modello: "incasso_rovere" }, { tipo: "lavabo", modello: "incasso" },
  { tipo: "lavabo", modello: "appoggio" }, { tipo: "lavabo", modello: "sospeso" },
] as const;

for (const { tipo, modello } of modelliSanitari) {
  it.each([0, Math.PI / 2, Math.PI, 3 * Math.PI / 2, Math.PI * .37])(`${tipo} ${modello}: ingombri salvati, triangoli e normali coerenti dopo rotazione %s`, r => {
    const misure = tipo === "lavabo" ? { l: .8, p: .5, h: .85 } : { l: .38, p: .55, h: .4 };
    const { parti, puntiLocali } = sanitarioNativo(tipo, modello, r, misure);
    for (const [materiale, m] of parti) {
      expect(m.posizioni.every(Number.isFinite), materiale).toBe(true);
      expect(m.normali.length, materiale).toBe(m.posizioni.length);
      expect(m.indici.every(k => Number.isInteger(k) && k >= 0 && k < m.posizioni.length / 3), materiale).toBe(true);
      const punti = puntiLocali(m);
      expect(punti.every(([x, y, z]) => Math.abs(x) <= misure.l / 2 + 1e-7 && Math.abs(z) <= misure.p / 2 + 1e-7 && y >= -1e-8), materiale).toBe(true);
      const errori: string[] = [];
      for (let i = 0; i < m.normali.length; i += 3) if (Math.abs(Math.hypot(...m.normali.slice(i, i + 3)) - 1) > 1e-6) errori.push(`normale ${i / 3}`);
      for (let i = 0; i < m.indici.length; i += 3) {
        const [a, b, c] = m.indici.slice(i, i + 3).map(k => m.posizioni.slice(k * 3, k * 3 + 3));
        const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        if (Math.hypot(...n) < 1e-12) errori.push(`triangolo degenere ${i / 3}`);
        const nn = m.normali.slice(m.indici[i] * 3, m.indici[i] * 3 + 3);
        if (n.reduce((somma, x, k) => somma + x * nn[k], 0) <= 0) errori.push(`normale invertita ${i / 3}`);
      }
      expect(errori, materiale).toEqual([]);
    }
  });
}

it.each(["sospeso", "sospeso_soft", "filo_muro", "cassetta_vista"])("WC %s: sedile chiuso topologicamente ma apertura libera, conca sotto il bordo", modello => {
  const { parti, puntiLocali } = sanitarioNativo("wc", modello, .71);
  const sedile = parti.get("ceramica_smalto")!, ceramica = parti.get(modello === "sospeso_soft" ? "ceramica_satinata" : "ceramica")!;
  for (const [x, z] of [[0, .035], [-.04, .055], [.04, .055]]) {
    expect(intersezioniVerticali(sedile, puntiLocali(sedile), x, z)).toEqual([]);
    const quote = intersezioniVerticali(ceramica, puntiLocali(ceramica), x, z);
    expect(Math.max(...quote)).toBeLessThan(.4 * .9);
    expect(Math.max(...quote)).toBeGreaterThan(.4 * .5);
  }
  // Tutti gli spigoli della pelle ceramica e del sedile appartengono a due facce.
  for (const m of [sedile, ceramica]) {
    const spigoli = new Map<string, number>();
    const punto = (k: number) => m.posizioni.slice(k * 3, k * 3 + 3).map(v => Math.round(v * 1e7)).join(",");
    for (let i = 0; i < m.indici.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const key = [punto(m.indici[i + a]), punto(m.indici[i + b])].sort().join("|");
      spigoli.set(key, (spigoli.get(key) ?? 0) + 1);
    }
    expect([...spigoli.values()].every(n => n === 2)).toBe(true);
  }
});

it.each(["sospeso", "sospeso_soft", "filo_muro"])("bidet %s: piletta sul fondo, miscelatore sul ponte e invaso libero", modello => {
  const { parti, puntiLocali } = sanitarioNativo("bidet", modello, 1.13);
  const metallo = parti.get("metallo")!, ceramica = parti.get(modello === "sospeso_soft" ? "ceramica_satinata" : "ceramica")!;
  const quota = (m: CostruttoreMesh, x: number, z: number) => Math.max(...intersezioniVerticali(m, puntiLocali(m), x, z));
  expect(quota(ceramica, 0, .01375)).toBeCloseTo(.24, 4);
  expect(quota(metallo, 0, .01375)).toBeCloseTo(.243, 4);
  expect(quota(ceramica, 0, -.55 * .39)).toBeCloseTo(.4, 4);
  expect(quota(metallo, 0, -.55 * .39)).toBeGreaterThan(.48);
  expect(quota(ceramica, .09, .05)).toBeLessThan(.4 * .92);
});

it.each(["incasso", "incasso_rovere", "appoggio", "sospeso"])("lavabo %s: piletta e rubinetto seguono la conca, senza piano che ne copra l'apertura", modello => {
  const { parti, puntiLocali } = sanitarioNativo("lavabo", modello, 2.17, { l: .8, p: .5, h: .85 });
  const ceramica = parti.get("ceramica")!, metallo = parti.get("metallo")!;
  const z = modello === "appoggio" ? .0125 : .0375;
  const fondo = Math.max(...intersezioniVerticali(ceramica, puntiLocali(ceramica), 0, z));
  const piletta = Math.max(...intersezioniVerticali(metallo, puntiLocali(metallo), 0, z));
  expect(piletta - fondo).toBeCloseTo(.004, 4);
  expect(fondo).toBeLessThan(.85 - .08);
  const yBocca = Math.max(...intersezioniVerticali(metallo, puntiLocali(metallo), 0, -.5 * .12));
  expect(yBocca).toBeGreaterThan(.85 + .025);
  if (modello === "sospeso") expect(parti.has("legno") || parti.has("laccato") || parti.has("rovere_chiaro")).toBe(false);
  else {
    const mobile = parti.get(modello === "incasso_rovere" ? "rovere_chiaro" : modello === "appoggio" ? "legno" : "laccato")!;
    const quote = puntiLocali(mobile).map(q => q[1]);
    expect(Math.min(...quote)).toBeGreaterThan(.2);
    expect(Math.max(...quote)).toBeLessThan(fondo);
  }
});
