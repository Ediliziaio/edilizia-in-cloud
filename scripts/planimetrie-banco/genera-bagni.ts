// Campioni del banco: schizzi di UN SOLO BAGNO, come li fa in cantiere chi rileva
// per una ristrutturazione. Sintetici (nessuna foto di cliente), con la loro verità.
//   node scripts/planimetrie-banco/genera-bagni.ts
// Deterministico: gli stessi semi danno gli stessi file. Aggiunge i «b…» a indice.json.
//
// Coordinate della verità: centimetri, origine nell'angolo in alto a sinistra
// dell'ingombro del bagno, y verso il basso (come lo schizzo sul foglio).

import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const QUI = dirname(fileURLToPath(import.meta.url));
const OUT = join(QUI, "campioni");

type P = [number, number];
type Lato = "alto" | "basso" | "sinistra" | "destra";

interface AperturaVera {
  tipo: "porta" | "finestra";
  da_cm: P;
  a_cm: P;
  parete: Lato;
  larghezza_cm: number;
  luce_netta_cm?: number;
  davanzale_cm?: number;
  /** come è scritto sul foglio: «a ribalta», «vasistas» */
  sistema?: "vasistas" | "anta_ribalta";
  scritta?: string;
}

interface PuntoVero {
  tipo: string;
  /** sul muro: all'asse del punto */
  posizione_cm: P;
  parete: Lato;
  distanza_angolo_cm: number;
  riferimento: "asse" | "bordo";
  larghezza_cm?: number;
  quota_cm?: number;
  nota: string;
}

interface BagnoVero {
  id: string;
  seme: number;
  contorno_cm: P[];
  altezza_cm: number | null;
  rivestimento_cm: number | null;
  aperture: AperturaVera[];
  /** valori come scritti lungo la parete, da sinistra a destra o dall'alto in basso */
  catene: Array<{ parete: Lato; valori_cm: number[]; apertura_indice: number }>;
  punti: PuntoVero[];
  sanitari: Array<{ tipo: string; riquadro_cm: [number, number, number, number]; lato_muro: Lato; scritta: string }>;
  /** px per cm del disegno */
  scala: number;
  /** foto piccola e sfocata, come una copia girata su WhatsApp */
  piccola?: boolean;
}

const BAGNI: BagnoVero[] = [
  {
    id: "b01-bagno-finestra-alta", seme: 311, scala: 3.4,
    contorno_cm: [[0, 0], [170, 0], [170, 240], [0, 240]], altezza_cm: 270, rivestimento_cm: 220,
    aperture: [
      { tipo: "porta", da_cm: [64, 240], a_cm: [147, 240], parete: "basso", larghezza_cm: 83, luce_netta_cm: 67 },
      { tipo: "finestra", da_cm: [55, 0], a_cm: [115, 0], parete: "alto", larghezza_cm: 60, davanzale_cm: 147, sistema: "vasistas", scritta: "F 60 a ribalta" },
    ],
    catene: [{ parete: "basso", valori_cm: [64, 8, 83, 8, 23], apertura_indice: 1 }],
    punti: [],
    sanitari: [
      { tipo: "wc", riquadro_cm: [115, 95, 170, 133], lato_muro: "destra", scritta: "WC" },
      { tipo: "lavabo", riquadro_cm: [0, 60, 45, 120], lato_muro: "sinistra", scritta: "Lav." },
      { tipo: "doccia", riquadro_cm: [90, 0, 170, 80], lato_muro: "alto", scritta: "D." },
    ],
  },
  {
    id: "b02-bagno-a-elle", seme: 337, scala: 3,
    contorno_cm: [[0, 0], [250, 0], [250, 150], [160, 150], [160, 260], [0, 260]], altezza_cm: 275, rivestimento_cm: 200,
    aperture: [
      { tipo: "porta", da_cm: [0, 100], a_cm: [0, 180], parete: "sinistra", larghezza_cm: 80 },
      { tipo: "finestra", da_cm: [90, 0], a_cm: [170, 0], parete: "alto", larghezza_cm: 80, davanzale_cm: 95, scritta: "F 80" },
    ],
    catene: [{ parete: "sinistra", valori_cm: [100, 80, 80], apertura_indice: 1 }],
    punti: [],
    sanitari: [
      { tipo: "vasca", riquadro_cm: [0, 190, 160, 260], lato_muro: "basso", scritta: "Vasca 70x160" },
      { tipo: "wc", riquadro_cm: [195, 0, 233, 55], lato_muro: "alto", scritta: "WC" },
      { tipo: "bidet", riquadro_cm: [195, 95, 233, 150], lato_muro: "basso", scritta: "B" },
    ],
  },
  {
    id: "b03-bagno-parete-obliqua", seme: 359, scala: 3.2,
    contorno_cm: [[0, 0], [200, 0], [200, 180], [0, 250]], altezza_cm: 270, rivestimento_cm: null,
    aperture: [
      { tipo: "porta", da_cm: [200, 60], a_cm: [200, 140], parete: "destra", larghezza_cm: 80 },
      { tipo: "finestra", da_cm: [70, 0], a_cm: [130, 0], parete: "alto", larghezza_cm: 60, davanzale_cm: 100, scritta: "F 60" },
    ],
    catene: [{ parete: "destra", valori_cm: [60, 80, 40], apertura_indice: 1 }],
    punti: [],
    sanitari: [
      { tipo: "wc", riquadro_cm: [0, 40, 55, 78], lato_muro: "sinistra", scritta: "WC" },
      { tipo: "bidet", riquadro_cm: [0, 110, 55, 148], lato_muro: "sinistra", scritta: "B" },
    ],
  },
  {
    id: "b04-bagno-impianti", seme: 383, scala: 3.3,
    contorno_cm: [[0, 0], [180, 0], [180, 230], [0, 230]], altezza_cm: 270, rivestimento_cm: 210,
    aperture: [
      { tipo: "porta", da_cm: [70, 230], a_cm: [150, 230], parete: "basso", larghezza_cm: 80, luce_netta_cm: 64 },
      { tipo: "finestra", da_cm: [180, 80], a_cm: [180, 140], parete: "destra", larghezza_cm: 60, davanzale_cm: 140, sistema: "vasistas", scritta: "F 60 vasistas" },
    ],
    catene: [{ parete: "basso", valori_cm: [70, 8, 80, 8, 30], apertura_indice: 1 }],
    punti: [
      { tipo: "termosifone", posizione_cm: [0, 203.5], parete: "sinistra", distanza_angolo_cm: 9, riferimento: "bordo", larghezza_cm: 35, nota: "A/R" },
      { tipo: "attacco_lavatrice", posizione_cm: [0, 31], parete: "sinistra", distanza_angolo_cm: 31, riferimento: "asse", quota_cm: 60, nota: "lavatr." },
      { tipo: "colonna_scarico", posizione_cm: [180, 12], parete: "destra", distanza_angolo_cm: 12, riferimento: "asse", nota: "col. Ø110" },
    ],
    sanitari: [
      { tipo: "lavabo", riquadro_cm: [60, 0, 120, 45], lato_muro: "alto", scritta: "Lav." },
      { tipo: "wc", riquadro_cm: [125, 160, 180, 198], lato_muro: "destra", scritta: "WC" },
    ],
  },
  {
    id: "b05-bagno-foto-piccola", seme: 401, scala: 1.9, piccola: true,
    contorno_cm: [[0, 0], [160, 0], [160, 220], [0, 220]], altezza_cm: 270, rivestimento_cm: 200,
    aperture: [
      { tipo: "porta", da_cm: [50, 220], a_cm: [130, 220], parete: "basso", larghezza_cm: 80 },
      { tipo: "finestra", da_cm: [50, 0], a_cm: [110, 0], parete: "alto", larghezza_cm: 60, davanzale_cm: 120, scritta: "F 60" },
    ],
    catene: [{ parete: "basso", valori_cm: [50, 80, 30], apertura_indice: 1 }],
    punti: [],
    sanitari: [
      { tipo: "wc", riquadro_cm: [105, 90, 160, 128], lato_muro: "destra", scritta: "WC" },
      { tipo: "lavabo", riquadro_cm: [0, 70, 45, 130], lato_muro: "sinistra", scritta: "Lav." },
    ],
  },
];

const fmt = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");
const lunghezza = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
function areaMq(c: P[]) {
  let s = 0;
  c.forEach((p, i) => { const q = c[(i + 1) % c.length]; s += p[0] * q[1] - q[0] * p[1]; });
  return Math.round(Math.abs(s) / 2 / 100) / 100;
}

function disegna(b: BagnoVero) {
  let s = b.seme;
  const caso = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const k = b.scala;
  const M = Math.round(72 * k);
  const maxX = Math.max(...b.contorno_cm.map((p) => p[0]));
  const maxY = Math.max(...b.contorno_cm.map((p) => p[1]));
  const X = (x: number) => M + x * k;
  const Y = (y: number) => M + y * k;
  const W = Math.round(X(maxX) + M);
  const H = Math.round(Y(maxY) + M + 20 * k);
  const inchiostro = "#1f2d6e";
  const rosso = "#b3261e";
  const mano = "Bradley Hand, Chalkboard, Comic Sans MS, cursive";
  const corpo = Math.max(11, Math.round(5.6 * k));
  const out: string[] = [`<rect width="${W}" height="${H}" fill="#fbf8ee"/>`];
  for (let y = 12 * k; y < H; y += 9.5 * k) out.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#c9d8ef" stroke-width="1"/>`);
  for (let x = 12 * k; x < W; x += 9.5 * k) out.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#dbe6f5" stroke-width="1"/>`);
  const j = () => (caso() - 0.5) * 0.9 * k;
  const tratto = (a: P, c: P, colore = inchiostro, spessore = 0.75 * k) => {
    const n = 5;
    let dd = `M ${X(a[0]) + j()} ${Y(a[1]) + j()}`;
    for (let i = 1; i <= n; i++) dd += ` L ${X(a[0] + (c[0] - a[0]) * i / n) + j()} ${Y(a[1] + (c[1] - a[1]) * i / n) + j()}`;
    out.push(`<path d="${dd}" fill="none" stroke="${colore}" stroke-width="${spessore}" stroke-linecap="round"/>`);
  };
  const scritta = (x: number, y: number, t: string, o: { colore?: string; ancora?: string; ruota?: number; corpo?: number } = {}) => {
    const px = X(x), py = Y(y);
    out.push(`<text x="${px}" y="${py}" font-family="${mano}" font-size="${o.corpo ?? corpo}" fill="${o.colore ?? inchiostro}" text-anchor="${o.ancora ?? "middle"}"${o.ruota ? ` transform="rotate(${o.ruota} ${px} ${py})"` : ""}>${t}</text>`);
  };
  // verso l'esterno del bagno, per ciascun lato dell'ingombro
  const fuori: Record<Lato, P> = { alto: [0, -1], basso: [0, 1], sinistra: [-1, 0], destra: [1, 0] };

  // perimetro, con i vani delle porte lasciati aperti e la quota di ogni lato
  b.contorno_cm.forEach((a, i) => {
    const c = b.contorno_cm[(i + 1) % b.contorno_cm.length];
    const L = lunghezza(a, c);
    const u: P = [(c[0] - a[0]) / L, (c[1] - a[1]) / L];
    const t = (p: P) => (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1];
    const sulLato = (p: P) => Math.abs((p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]) < 0.5 && t(p) > -0.5 && t(p) < L + 0.5;
    const buchi = b.aperture.filter((ap) => ap.tipo === "porta" && sulLato(ap.da_cm) && sulLato(ap.a_cm))
      .map((ap) => [Math.min(t(ap.da_cm), t(ap.a_cm)), Math.max(t(ap.da_cm), t(ap.a_cm))]).sort((x, y) => x[0] - y[0]);
    let cur = 0;
    for (const [da, fino] of [...buchi, [L, L]]) {
      if (da - cur > 1) tratto([a[0] + u[0] * cur, a[1] + u[1] * cur], [a[0] + u[0] * da, a[1] + u[1] * da]);
      cur = fino;
    }
    // la quota del lato sta fuori; sui lati con una catena la catena dice già tutto
    const medio: P = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
    // normale esterna (contorno in senso orario sul foglio, y in giù)
    const n: P = [u[1], -u[0]];
    const haCatena = b.catene.some((ct) => {
      const ap = b.aperture[ct.apertura_indice - 1];
      return sulLato(ap.da_cm) && sulLato(ap.a_cm);
    });
    const distanza = haCatena ? 30 : 14;
    const ang = Math.atan2(u[1], u[0]) * 180 / Math.PI;
    const ruota = Math.abs(ang) > 90 ? ang + 180 : ang;
    scritta(medio[0] + n[0] * distanza, medio[1] + n[1] * distanza + 2, fmt(L), { ruota: Math.abs(ruota) < 1 ? 0 : ruota, corpo: corpo * 1.1 });
  });

  // aperture
  b.aperture.forEach((ap) => {
    const orizz = ap.parete === "alto" || ap.parete === "basso";
    const f = fuori[ap.parete];
    if (ap.tipo === "porta") {
      const l = ap.larghezza_cm;
      // arco verso l'interno
      const c = ap.da_cm;
      const dentro: P = [c[0] - f[0] * l, c[1] - f[1] * l];
      out.push(`<path d="M ${X(ap.a_cm[0])} ${Y(ap.a_cm[1])} A ${l * k} ${l * k} 0 0 ${ap.parete === "basso" || ap.parete === "sinistra" ? 0 : 1} ${X(dentro[0])} ${Y(dentro[1])}" fill="none" stroke="${inchiostro}" stroke-width="${0.4 * k}"/>`);
      tratto(c, dentro, inchiostro, 0.45 * k);
    } else {
      for (const off of [-2.2, 2.2]) tratto([ap.da_cm[0] + f[0] * off, ap.da_cm[1] + f[1] * off], [ap.a_cm[0] + f[0] * off, ap.a_cm[1] + f[1] * off], inchiostro, 0.45 * k);
      const m: P = [(ap.da_cm[0] + ap.a_cm[0]) / 2, (ap.da_cm[1] + ap.a_cm[1]) / 2];
      const righe = [ap.scritta ?? `F ${fmt(ap.larghezza_cm)}`, ...(ap.davanzale_cm ? [`H sotto fin. ${fmt(ap.davanzale_cm)}`] : [])];
      righe.forEach((r, i) => {
        if (orizz) scritta(m[0], m[1] + f[1] * (30 + (righe.length - 1 - i) * 9 * (f[1] < 0 ? 1 : -1)) , r, { colore: rosso });
        else scritta(m[0] + f[0] * (30 + i * 9), m[1], r, { colore: rosso, ruota: 90 });
      });
    }
  });

  // catene di quote lungo la parete della porta
  for (const ct of b.catene) {
    const f = fuori[ct.parete];
    const orizz = ct.parete === "alto" || ct.parete === "basso";
    const ap = b.aperture[ct.apertura_indice - 1];
    const fisso = orizz ? ap.da_cm[1] : ap.da_cm[0];
    const xs = b.contorno_cm.filter((p) => Math.abs((orizz ? p[1] : p[0]) - fisso) < 0.5).map((p) => (orizz ? p[0] : p[1]));
    const inizio = Math.min(...xs), fine = Math.max(...xs);
    // posizioni delle tacche: gli stipiti (≤ 15 fra due tratti lunghi) stanno DENTRO il vano
    const piana = ct.valori_cm.reduce((a, v) => a + v, 0);
    const annidati = Math.abs(piana - (fine - inizio)) > 2;
    const d = 12;
    const linea = (da: number, fino: number, liv: number) => {
      const p1: P = orizz ? [da, fisso + f[1] * (d + liv)] : [fisso + f[0] * (d + liv), da];
      const p2: P = orizz ? [fino, fisso + f[1] * (d + liv)] : [fisso + f[0] * (d + liv), fino];
      tratto(p1, p2, inchiostro, 0.3 * k);
      for (const p of [p1, p2]) tratto([p[0] - (orizz ? 0 : 2), p[1] - (orizz ? 2 : 0)], [p[0] + (orizz ? 0 : 2), p[1] + (orizz ? 2 : 0)], inchiostro, 0.3 * k);
    };
    let cur = inizio;
    ct.valori_cm.forEach((v, i) => {
      const stipite = annidati && v <= 15 && i > 0 && i < ct.valori_cm.length - 1;
      let da = cur, fino = cur + v;
      if (stipite) {
        // primo stipite: dentro l'inizio del vano; secondo: dentro la fine
        const primo = ct.valori_cm[i + 1] > 15;
        if (primo) { da = cur; fino = cur + v; } else { da = cur - v; fino = cur; }
      } else cur += v;
      linea(da, fino, stipite ? -6 : 0);
      const m = (da + fino) / 2;
      if (orizz) scritta(m, fisso + f[1] * (d + (stipite ? -1 : 9)) + (f[1] > 0 ? 2 : 0), fmt(v), { corpo: corpo * (stipite ? 0.85 : 1) });
      else scritta(fisso + f[0] * (d + (stipite ? -1 : 9)), m + 2, fmt(v), { corpo: corpo * (stipite ? 0.85 : 1) });
    });
  }

  // sanitari
  for (const sn of b.sanitari) {
    const [x0, y0, x1, y1] = sn.riquadro_cm;
    const v: P[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    v.forEach((p, i) => tratto(p, v[(i + 1) % 4], inchiostro, 0.4 * k));
    if (sn.tipo === "wc" || sn.tipo === "bidet" || sn.tipo === "lavabo") out.push(`<ellipse cx="${X((x0 + x1) / 2)}" cy="${Y((y0 + y1) / 2)}" rx="${(x1 - x0) * k * 0.3}" ry="${(y1 - y0) * k * 0.3}" fill="none" stroke="${inchiostro}" stroke-width="${0.3 * k}"/>`);
    if (sn.tipo === "doccia") { tratto([x0, y0], [x1, y1], inchiostro, 0.25 * k); tratto([x1, y0], [x0, y1], inchiostro, 0.25 * k); }
    scritta((x0 + x1) / 2, (y0 + y1) / 2 + (sn.tipo === "doccia" ? -8 : 2), sn.scritta, { corpo: corpo * 0.95 });
  }

  // punti impianto: simbolo sul muro, sigla e distanza dall'angolo
  for (const p of b.punti) {
    const f = fuori[p.parete];
    const [px, py] = p.posizione_cm;
    const orizz = p.parete === "alto" || p.parete === "basso";
    const mezzo = (p.larghezza_cm ?? 0) / 2;
    if (p.tipo === "termosifone") {
      const a: P = orizz ? [px - mezzo, py - f[1] * 5] : [px - f[0] * 5, py - mezzo];
      const c: P = orizz ? [px + mezzo, py - f[1] * 5] : [px - f[0] * 5, py + mezzo];
      tratto(a, c, rosso, 1.1 * k);
      for (const q of [a, c]) out.push(`<circle cx="${X(q[0])}" cy="${Y(q[1])}" r="${1.1 * k}" fill="none" stroke="${rosso}" stroke-width="${0.35 * k}"/>`);
    } else if (p.tipo === "colonna_scarico") {
      out.push(`<circle cx="${X(px - f[0] * 7)}" cy="${Y(py - f[1] * 7)}" r="${5.5 * k}" fill="none" stroke="${rosso}" stroke-width="${0.5 * k}"/>`);
    } else {
      tratto([px - 3, py - 3], [px + 3, py + 3], rosso, 0.5 * k);
      tratto([px + 3, py - 3], [px - 3, py + 3], rosso, 0.5 * k);
    }
    const righe = [p.nota + (p.larghezza_cm ? ` ${fmt(p.larghezza_cm)}` : ""), ...(p.quota_cm !== undefined ? [`H ${fmt(p.quota_cm)}`] : [])];
    righe.forEach((r, i) => scritta(px - f[0] * (orizz ? 0 : 22), py - f[1] * (orizz ? 16 : 0) + i * 8 + (orizz ? 0 : -2), r, { colore: rosso, ancora: orizz ? "middle" : f[0] < 0 ? "start" : "end", corpo: corpo * 0.95 }));
    // distanza dall'angolo più vicino, fuori dal muro
    const lungo = orizz ? px : py;
    const estremi = b.contorno_cm.filter((q) => Math.abs((orizz ? q[1] : q[0]) - (orizz ? py : px)) < 0.5).map((q) => (orizz ? q[0] : q[1]));
    const angolo = estremi.reduce((m, e) => (Math.abs(e - lungo) < Math.abs(m - lungo) ? e : m), estremi[0]);
    const arrivo = p.riferimento === "bordo" ? lungo + Math.sign(angolo - lungo) * mezzo : lungo;
    const q1: P = orizz ? [angolo, py + f[1] * 8] : [px + f[0] * 8, angolo];
    const q2: P = orizz ? [arrivo, py + f[1] * 8] : [px + f[0] * 8, arrivo];
    tratto(q1, q2, rosso, 0.3 * k);
    scritta((q1[0] + q2[0]) / 2 + (orizz ? 0 : f[0] * 9), (q1[1] + q2[1]) / 2 + (orizz ? f[1] * 9 : 2), fmt(p.distanza_angolo_cm), { colore: rosso, corpo: corpo * 0.95 });
  }

  // appunti generali in fondo al foglio
  const appunti = [b.altezza_cm ? `H soffitto ${fmt(b.altezza_cm)}` : null, b.rivestimento_cm ? `H piastrelle ${fmt(b.rivestimento_cm)}` : null].filter(Boolean).join("     ");
  out.push(`<text x="${M * 0.5}" y="${H - 9 * k}" font-family="${mano}" font-size="${corpo * 1.1}" fill="${rosso}">BAGNO     ${appunti}</text>`);
  const filtro = b.piccola ? ` style="filter: blur(0.55px)"` : "";
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"${filtro}>${out.join("")}</svg>`, W, H };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const b of BAGNI) {
    const dis = disegna(b);
    const page = await browser.newPage({ viewport: { width: dis.W, height: dis.H } });
    await page.setContent(`<html><body style="margin:0">${dis.svg}</body></html>`);
    const file = `${b.id}.png`;
    await page.screenshot({ path: join(OUT, file), clip: { x: 0, y: 0, width: dis.W, height: dis.H } });
    await page.close();
    const lati = b.contorno_cm.map((p, i) => Math.round(lunghezza(p, b.contorno_cm[(i + 1) % b.contorno_cm.length]) * 10) / 10);
    const verita = {
      id: b.id, ingresso: "schizzo", stile: "bagno", file, mime: "image/png", larghezza_px: dis.W, altezza_px: dis.H,
      foto_piccola: !!b.piccola,
      altezza_cm: b.altezza_cm,
      locali: [{ nome: "Bagno", destinazione: "bagno", area_mq: areaMq(b.contorno_cm), contorno_cm: b.contorno_cm, lati_cm: lati, misure_scritte: true, rivestimento_cm: b.rivestimento_cm }],
      aperture: b.aperture.map(({ scritta: _s, ...a }) => a),
      catene: b.catene,
      punti: b.punti,
      sanitari: b.sanitari.map(({ scritta: _s, ...x }) => x),
      misura_utente: null,
    };
    writeFileSync(join(OUT, `${b.id}.json`), JSON.stringify(verita, null, 1));
    console.log(`${b.id}  ${dis.W} × ${dis.H} px`);
  }
  await browser.close();
  const fileIndice = join(OUT, "indice.json");
  const indice: string[] = existsSync(fileIndice) ? JSON.parse(readFileSync(fileIndice, "utf8")) : [];
  writeFileSync(fileIndice, JSON.stringify([...indice.filter((id) => !/^b\d/.test(id)), ...BAGNI.map((b) => b.id)], null, 1));
}

main();
