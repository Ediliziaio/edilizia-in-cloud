/**
 * Il disegno dei prospetti interni e della pianta del locale, con la quotatura automatica.
 *
 * Esce una lista di segni in centimetri (u a destra, z in su), come un disegno CAD: anche l'altezza
 * dei testi è in cm del modello, così SVG e PDF scalano tutto insieme e ciò che non si sovrappone
 * qui non si sovrappone sulla carta.
 *
 * Quotatura:
 * - catena orizzontale sotto il pavimento (spigolo → ingombri o punti → spigolo) e, sotto, il totale;
 *   un'etichetta che non entra nel suo tratto scende di una riga, e poi di un'altra;
 * - a sinistra altezza del rivestimento e del soffitto;
 * - a destra l'asta delle quote da pavimento: una tacca per quota, le etichette si scostano fra loro;
 * - una misura stimata ha «~» davanti e il suo segno è tratteggiato e vuoto.
 */
import type { Locale, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { distanzaPuntoSegmento, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import { elementiDelLocale, puntoSullaParete, tipoPuntoDi, type ElementoInParete, type PareteLocale, type ProspettoParete, type TipoPunto } from "./prospettoInterno";
import { cm, COLORI_MESTIERE, mestiereDelPunto, versoDiPosa, type Mestiere, type VoceMestiere } from "./schedeMestiere";

export interface Tratto { colore: string; /** mm sulla carta */ spessore: number; tratteggio?: boolean }
type P2 = [number, number];
export type Segno = (
  | { t: "rett"; u1: number; u2: number; z1: number; z2: number; riempi?: string; opacita?: number; bordo?: Tratto }
  | { t: "linea"; a: P2; b: P2; tratto: Tratto }
  | { t: "cerchio"; u: number; z: number; r: number; riempi?: string; bordo?: Tratto }
  | { t: "poligono"; punti: P2[]; riempi?: string; opacita?: number; bordo?: Tratto }
  /** (u, z) è il CENTRO del testo; `h` l'altezza del carattere in cm; `ruota` in gradi antiorari. */
  | { t: "testo"; u: number; z: number; testo: string; h: number; colore: string; ruota?: number; grassetto?: boolean; ancora?: "inizio" | "centro" | "fine" }
) & { /** Oggetto della pianta a cui il segno si riferisce (per trascinarlo nell'editor). */ rif?: string };

export interface DisegnoInterno {
  titolo: string;
  segni: Segno[];
  minU: number; maxU: number; minZ: number; maxZ: number;
  /** Altezza dei testi di quota, in cm. */
  modulo: number;
}

const INCHIOSTRO = "#0f172a", GRIGIO = "#64748b", CHIARO = "#cbd5e1", QUOTA = "#0f766e";
const largTesto = (s: string, h: number) => s.length * h * 0.56;

/** Tratteggio a 45° dentro un rettangolo. */
function campitura(u1: number, u2: number, z1: number, z2: number, passo: number, tratto: Tratto): Segno[] {
  const out: Segno[] = [], w = u2 - u1, h = z2 - z1;
  for (let c = passo; c < w + h; c += passo) {
    const a: P2 = c <= h ? [u1, z1 + c] : [u1 + c - h, z2], b: P2 = c <= w ? [u1 + c, z1] : [u2, z1 + c - w];
    out.push({ t: "linea", a, b, tratto });
  }
  return out;
}

interface Riquadro { u1: number; u2: number; z1: number; z2: number }
const siToccano = (a: Riquadro, b: Riquadro) => a.u1 < b.u2 && b.u1 < a.u2 && a.z1 < b.z2 && b.z1 < a.z2;

/**
 * Catena di quote lungo una retta qualunque. `origine` + `ex`·t è il punto a distanza t;
 * `fuori` è il verso in cui le etichette scendono quando non entrano nel tratto.
 * Restituisce i segni e di quante righe è scesa (0, 1 o 2).
 */
export function catenaQuote(origine: P2, ex: P2, fuori: P2, tacche: Array<{ t: number; stimata?: boolean }>, m: number, colore: string): { segni: Segno[]; righe: number } {
  const pts = [...tacche].sort((a, b) => a.t - b.t).filter((p, i, tutti) => i === 0 || p.t - tutti[i - 1].t > 0.9);
  if (pts.length < 2) return { segni: [], righe: 0 };
  const P = (t: number, f = 0): P2 => [origine[0] + ex[0] * t + fuori[0] * f, origine[1] + ex[1] * t + fuori[1] * f];
  const tratto: Tratto = { colore, spessore: 0.18 };
  const segni: Segno[] = [{ t: "linea", a: P(pts[0].t), b: P(pts[pts.length - 1].t), tratto }];
  for (const p of pts) segni.push({ t: "linea", a: P(p.t - 0.45 * m, 0.45 * m), b: P(p.t + 0.45 * m, -0.45 * m), tratto: { colore, spessore: 0.3 } });
  let angolo = Math.atan2(ex[1], ex[0]) * 180 / Math.PI;
  if (angolo > 90.01 || angolo <= -89.99) angolo += angolo > 0 ? -180 : 180;
  const ultimaFine = [-Infinity, -Infinity];
  let righe = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], testo = `${a.stimata || b.stimata ? "~" : ""}${cm(b.t - a.t)}`, w = largTesto(testo, m), centro = (a.t + b.t) / 2;
    let riga = 0;
    if (w > b.t - a.t - 0.5 * m) {
      riga = centro - w / 2 > ultimaFine[0] + 0.6 * m ? 1 : 2;
      ultimaFine[riga - 1] = centro + w / 2;
      righe = Math.max(righe, riga);
      segni.push({ t: "linea", a: P(centro), b: P(centro, riga === 1 ? 0.55 * m : 1.9 * m), tratto: { colore, spessore: 0.12 } });
    }
    const c = P(centro, riga === 0 ? -0.85 * m : riga === 1 ? 1.25 * m : 2.6 * m);
    segni.push({ t: "testo", u: c[0], z: c[1], testo, h: m, colore, ...(Math.abs(angolo) > 0.01 ? { ruota: angolo } : {}) });
  }
  return { segni, righe };
}

/** Asta verticale delle quote da pavimento: tacche a `u`, etichette a destra che non si toccano. */
function astaQuote(u: number, livelli: Array<{ z: number; stimata?: boolean; colore: string; prefisso?: string }>, m: number): { segni: Segno[]; larghezza: number } {
  const distinti = [...livelli].sort((a, b) => a.z - b.z).filter((l, i, tutti) => i === 0 || Math.abs(l.z - tutti[i - 1].z) > 0.4 || l.colore !== tutti[i - 1].colore);
  if (!distinti.length) return { segni: [], larghezza: 0 };
  const segni: Segno[] = [{ t: "linea", a: [u, 0], b: [u, Math.max(...distinti.map(l => l.z))], tratto: { colore: GRIGIO, spessore: 0.15 } }];
  let libero = -Infinity, larghezza = 0;
  for (const l of distinti) {
    const testo = `${l.prefisso ?? ""}${l.stimata ? "~" : ""}${cm(l.z)}`, zc = Math.max(l.z, libero + 1.35 * m);
    libero = zc;
    segni.push({ t: "linea", a: [u - 0.5 * m, l.z], b: [u + 0.5 * m, l.z], tratto: { colore: l.colore, spessore: 0.3 } });
    segni.push({ t: "linea", a: [u + 0.5 * m, l.z], b: [u + 1.1 * m, zc], tratto: { colore: l.colore, spessore: 0.12 } });
    segni.push({ t: "testo", u: u + 1.4 * m, z: zc, testo, h: m, colore: l.colore, ancora: "inizio" });
    larghezza = Math.max(larghezza, 1.4 * m + largTesto(testo, m));
  }
  return { segni, larghezza };
}

/**
 * Richiami scritti sopra il disegno, ognuno con la sua linea fino all'oggetto (come nelle schede fatte a mano:
 * «MURETTO DA COSTRUIRE H 120»). Il più a destra sta più in basso: nessuna linea attraversa una scritta.
 */
function richiamiSopra(voci: Array<{ testo: string; u: number; z: number; colore: string }>, zBase: number, m: number): { segni: Segno[]; alto: number; destra: number } {
  const segni: Segno[] = [], h = m * 1.05, passo = 1.9 * m;
  let destra = -Infinity;
  [...voci].sort((a, b) => b.u - a.u).forEach((v, i) => {
    const zr = zBase + (i + 0.9) * passo, tratto: Tratto = { colore: v.colore, spessore: 0.16 };
    segni.push({ t: "linea", a: [v.u, v.z], b: [v.u, zr], tratto }, { t: "linea", a: [v.u, zr], b: [v.u + 0.8 * m, zr], tratto },
      { t: "cerchio", u: v.u, z: v.z, r: 0.3 * m, riempi: v.colore },
      { t: "testo", u: v.u + 1.1 * m, z: zr, testo: v.testo, h, colore: v.colore, grassetto: true, ancora: "inizio" });
    destra = Math.max(destra, v.u + 1.1 * m + largTesto(v.testo, h) * 1.2);
  });
  return { segni, alto: zBase + (voci.length + 0.6) * passo, destra };
}
const formatoEVerso = (r: { formatoCm?: [number, number]; posaGradi?: number }) =>
  r.formatoCm ? ` · ${r.formatoCm.map(cm).join("x")}${versoDiPosa(r.posaGradi) ? ` ${versoDiPosa(r.posaGradi)!.replace(/^posa /, "").toUpperCase()}` : ""}` : "";

const SIGLE: Record<TipoPunto, string> = {
  acqua_calda: "C", acqua_fredda: "F", acqua: "A", scarico: "S", colonna: "CS", saracinesca: "V", riscaldamento: "T", collettore: "CL",
  presa: "P", interruttore: "I", punto_luce: "L", aspiratore: "AS", scatola_derivazione: "D", termostato: "TH", quadro: "Q",
};
/** Sigla dentro il simbolo del punto: la stessa nel disegno e nella legenda. */
export const siglaPunto = (tipo: TipoPunto) => SIGLE[tipo];

function simboloPunto(tipo: TipoPunto, u: number, z: number, r: number, colore: string, stimato: boolean, rif: string): Segno[] {
  const sigla = SIGLE[tipo], quadro = tipo === "interruttore" || tipo === "scatola_derivazione" || tipo === "termostato" || tipo === "quadro";
  const bordo: Tratto = { colore, spessore: 0.3, ...(stimato ? { tratteggio: true } : {}) };
  const corpo: Segno = quadro
    ? { t: "rett", u1: u - r, u2: u + r, z1: z - r, z2: z + r, riempi: stimato ? "#ffffff" : colore, bordo, rif }
    : { t: "cerchio", u, z, r, riempi: stimato ? "#ffffff" : colore, bordo, rif };
  const anello: Segno[] = tipo === "scarico" || tipo === "colonna" ? [{ t: "cerchio", u, z, r: r * 1.35, bordo: { colore, spessore: 0.2 }, rif }] : [];
  return [...anello, corpo, { t: "testo", u, z, testo: sigla, h: r * (sigla.length > 1 ? 0.95 : 1.25), colore: stimato ? colore : "#ffffff", grassetto: true, rif }];
}

/** Sagoma di un elemento visto di fronte. */
function sagoma(e: ElementoInParete, tratto: Tratto, riempi: string | undefined): Segno[] {
  const { u1, u2, z1, z2, id } = e, w = u2 - u1, h = z2 - z1, sottile: Tratto = { ...tratto, spessore: tratto.spessore * 0.55 };
  const scatola: Segno = { t: "rett", u1, u2, z1, z2, ...(riempi ? { riempi } : {}), bordo: tratto, rif: id };
  if (e.diProfilo) return [{ ...scatola, bordo: { ...sottile, tratteggio: true } }];
  if (e.tipo === "wc" || e.tipo === "bidet") {
    // Vaso visto di fronte: bordo piatto in alto e catino arrotondato sotto.
    const punti: P2[] = [[u1, z2]];
    for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; punti.push([u1 + w / 2 - Math.cos(a) * w / 2, z2 - 0.18 * h - Math.sin(a) * 0.82 * h]); }
    punti.push([u2, z2]);
    return [{ t: "poligono", punti, ...(riempi ? { riempi } : {}), bordo: tratto, rif: id }];
  }
  if (e.tipo === "lavabo") return [scatola, { t: "linea", a: [u1, z2 - Math.min(14, h * 0.3)], b: [u2, z2 - Math.min(14, h * 0.3)], tratto: sottile }, ...(w > 50 ? [{ t: "linea", a: [u1 + w / 2, z1], b: [u1 + w / 2, z2 - Math.min(14, h * 0.3)], tratto: sottile } as Segno] : [])];
  if (e.tipo === "specchio_parete") return [scatola, { t: "linea", a: [u1 + w * 0.2, z1 + h * 0.55], b: [u1 + w * 0.4, z1 + h * 0.8], tratto: sottile }, { t: "linea", a: [u1 + w * 0.3, z1 + h * 0.45], b: [u1 + w * 0.6, z1 + h * 0.82], tratto: sottile }];
  if (e.tipo === "doccia") return [scatola, { t: "rett", u1, u2, z1, z2: z1 + Math.min(5, h), riempi: "#e2e8f0", bordo: sottile }, { t: "linea", a: [u1 + w * 0.3, z1 + h * 0.45], b: [u1 + w * 0.55, z1 + h * 0.7], tratto: sottile }, { t: "linea", a: [u1 + w * 0.4, z1 + h * 0.4], b: [u1 + w * 0.7, z1 + h * 0.7], tratto: sottile }];
  if (e.tipo === "scaldasalviette") {
    const barre: Segno[] = [];
    for (let z = z1 + 6; z < z2 - 3; z += Math.max(7, h / 16)) barre.push({ t: "linea", a: [u1 + 2, z], b: [u2 - 2, z], tratto: sottile });
    return [scatola, ...barre];
  }
  if (e.tipo === "lavatrice") return [scatola, { t: "cerchio", u: u1 + w / 2, z: z1 + h * 0.45, r: Math.min(w, h) * 0.3, bordo: sottile }];
  return [scatola];
}

export interface OpzioniDisegnoProspetto {
  /** Mestieri evidenziati a colori; vuoto o assente = prospetto generale in nero. */
  mestieri?: readonly Mestiere[];
  /** Le voci della tavola (stessi numeri dell'elenco a lato). */
  voci?: readonly VoceMestiere[];
  titolo?: string;
}

/** Il prospetto di una parete: generale, o con uno o più mestieri in evidenza. */
export function disegnoProspetto(p: ProspettoParete, o: OpzioniDisegnoProspetto = {}): DisegnoInterno {
  const L = p.parete.lunghezza, H = p.parete.altezza, mestieri = o.mestieri ?? [], voci = o.voci ?? [];
  const ha = (x: Mestiere) => mestieri.includes(x), generale = mestieri.length === 0;
  const m = Math.min(12, Math.max(5.5, Math.max(L, H) / 44)), S = 9;
  const segni: Segno[] = [];
  const base: Tratto = { colore: INCHIOSTRO, spessore: 0.35 }, fine: Tratto = { colore: GRIGIO, spessore: 0.18 }, spento: Tratto = { colore: generale ? INCHIOSTRO : "#94a3b8", spessore: generale ? 0.3 : 0.22 };
  const numero = (mestiere: Mestiere, id: string) => voci.find(v => v.mestiere === mestiere && v.rif.id === id)?.n;

  // Involucro: spigoli, pavimento e soffitto in sezione.
  for (const [u1, u2, z1, z2] of [[-S, 0, -S, H + S], [L, L + S, -S, H + S], [0, L, -S, 0], [0, L, H, H + S]] as const) {
    segni.push({ t: "rett", u1, u2, z1, z2, riempi: "#f1f5f9" }, ...campitura(u1, u2, z1, z2, 5, { colore: CHIARO, spessore: 0.15 }));
  }
  segni.push({ t: "rett", u1: 0, u2: L, z1: 0, z2: H, riempi: "#ffffff", bordo: base });

  // Rivestimento: fascia chiara; a colori (con la trama delle piastrelle) per il piastrellista.
  const cPias = COLORI_MESTIERE.piastrellista;
  for (const r of p.rivestimento) {
    const zona = r.id !== "fascia";
    if (ha("piastrellista")) {
      segni.push({ t: "rett", u1: r.u1, u2: r.u2, z1: r.z1, z2: r.z2, riempi: cPias, opacita: zona ? 0.22 : 0.09, bordo: { colore: cPias, spessore: zona ? 0.35 : 0.25 }, rif: r.id });
      if (r.formatoCm) {
        const verticale = ((r.posaGradi ?? 0) % 180 + 180) % 180 === 90, lungo = Math.max(...r.formatoCm), corto = Math.min(...r.formatoCm);
        const passoU = verticale ? corto : lungo, passoZ = verticale ? lungo : corto, trama: Tratto = { colore: cPias, spessore: 0.1 };
        if (passoU >= 3 && passoZ >= 3) {
          for (let u = r.u1 + passoU; u < r.u2 - 0.5; u += passoU) segni.push({ t: "linea", a: [u, r.z1], b: [u, r.z2], tratto: trama });
          for (let z = r.z1 + passoZ; z < r.z2 - 0.5; z += passoZ) segni.push({ t: "linea", a: [r.u1, z], b: [r.u2, z], tratto: trama });
        }
      }
    } else if (!zona) {
      segni.push({ t: "rett", u1: r.u1, u2: r.u2, z1: r.z1, z2: r.z2, riempi: "#f8fafc" }, { t: "linea", a: [r.u1, r.z2], b: [r.u2, r.z2], tratto: { ...fine, tratteggio: true } });
    }
  }

  // Porte e finestre.
  for (const ap of p.aperture) {
    const nuova = ap.stato === "nuovo" && ha("muratore"), t: Tratto = nuova ? { colore: COLORI_MESTIERE.muratore, spessore: 0.45 } : base;
    segni.push({ t: "rett", u1: ap.u1, u2: ap.u2, z1: ap.z1, z2: ap.z2, riempi: ap.tipo === "finestra" || ap.tipo === "portafinestra" ? "#e0f2fe" : "#ffffff", bordo: t, rif: ap.id });
    const g = Math.min(5, (ap.u2 - ap.u1) / 8);
    segni.push({ t: "rett", u1: ap.u1 + g, u2: ap.u2 - g, z1: ap.z1 + (ap.z1 > 0 ? g : 0), z2: ap.z2 - g, bordo: fine });
    const mezzo = (ap.u1 + ap.u2) / 2, tr: Tratto = { ...fine, tratteggio: true };
    if (ap.sistema === "anta_ribalta" || ap.sistema === "vasistas") segni.push({ t: "linea", a: [ap.u1 + g, ap.z1 + g], b: [mezzo, ap.z2 - g], tratto: tr }, { t: "linea", a: [ap.u2 - g, ap.z1 + g], b: [mezzo, ap.z2 - g], tratto: tr });
    else if (ap.tipo === "porta") segni.push({ t: "cerchio", u: ap.u2 - g - 6, z: ap.z1 + 100, r: 1.6, bordo: fine });
    else if (ap.tipo !== "varco") segni.push({ t: "linea", a: [ap.u1 + g, ap.z2 - g], b: [ap.u2 - g, (ap.z1 + ap.z2) / 2], tratto: tr }, { t: "linea", a: [ap.u1 + g, ap.z1 + g], b: [ap.u2 - g, (ap.z1 + ap.z2) / 2], tratto: tr });
  }

  // Muretti e contropareti (muratore).
  const cMur = COLORI_MESTIERE.muratore, etichette: Array<{ u: number; z: number; r: number; testo: string; colore: string }> = [];
  const richiami: Array<{ testo: string; u: number; z: number; colore: string }> = [];
  for (const mu of p.muretti) {
    const demolire = mu.stato === "da_demolire", colore = ha("muratore") && mu.stato !== "esistente" ? (demolire ? "#ca8a04" : cMur) : GRIGIO;
    segni.push({ t: "rett", u1: mu.u1, u2: mu.u2, z1: 0, z2: mu.altezza, riempi: colore, opacita: 0.1, bordo: { colore, spessore: 0.4, ...(demolire ? { tratteggio: true } : {}) }, rif: mu.id },
      ...campitura(mu.u1, mu.u2, 0, mu.altezza, 7, { colore, spessore: 0.15 }));
    const n = numero("muratore", mu.id);
    if (ha("muratore") && n) richiami.push({ u: (mu.u1 + mu.u2) / 2, z: mu.altezza, colore, testo: `${n} · ${mu.altezza < H - 1 ? "MURETTO" : "PARETE"} ${demolire ? "DA DEMOLIRE" : "DA COSTRUIRE"} H ${cm(mu.altezza)} SP ${cm(mu.spessore)}` });
  }

  // Sanitari, mobili, accessori.
  const occupati: Riquadro[] = [];
  const cMon = COLORI_MESTIERE.montatori;
  for (const e of p.elementi) {
    const evidenza = ha("montatori") && !e.diProfilo, nicchia = e.tipo === "nicchia_doccia" && ha("muratore");
    const t: Tratto = evidenza ? { colore: cMon, spessore: 0.45 } : nicchia ? { colore: cMur, spessore: 0.45 } : { ...spento, ...(e.quotaStimata && generale ? { tratteggio: true } : {}) };
    segni.push(...sagoma(e, { ...t, ...(e.quotaStimata && evidenza ? { tratteggio: true } : {}) }, e.tipo === "specchio_parete" ? "#eef2f7" : e.tipo === "doccia" ? undefined : "#ffffff"));
    const nome = e.nome, hn = m * 0.85;
    if (generale && !e.diProfilo) {
      // Il nome sta sopra lo spigolo alto della sagoma (dentro, per ciò che arriva in alto), se il posto è libero.
      // Se sopra c'è altro (una vasca accanto alla doccia), prova dentro la sagoma: una vasca senza nome non si capisce.
      const w = largTesto(nome, hn), primaDentro = e.z2 > H - 3 * hn || e.tipo === "doccia";
      for (const dentro of primaDentro ? [true] : [false, true]) {
        const zc = dentro ? e.z2 - 1.1 * hn : e.z2 + 0.9 * hn, u1 = e.u1 + (dentro ? 0.6 * hn : 0);
        const q = { u1, u2: u1 + w, z1: zc - hn * 0.6, z2: zc + hn * 0.6 };
        if (dentro && !primaDentro && (q.u2 > e.u2 || q.z1 < e.z1)) continue;
        const sopraAltro = (x: { u1: number; u2: number; z1: number; z2: number }) => siToccano(x, q);
        if (q.u2 > L || occupati.some(sopraAltro) || p.elementi.some(x => x.id !== e.id && sopraAltro(x))) continue;
        occupati.push(q);
        segni.push({ t: "testo", u: q.u1, z: zc, testo: nome, h: hn, colore: GRIGIO, ancora: "inizio" });
        break;
      }
    }
    const n = evidenza ? numero("montatori", e.id) : nicchia ? numero("muratore", e.id) : undefined;
    if (n && nicchia) richiami.push({ u: e.u, z: e.z2, colore: cMur, testo: `${n} · NICCHIA ${cm(e.u2 - e.u1)}x${cm(e.z2 - e.z1)} A H ${cm(e.z1)}` });
    else if (n) etichette.push({ u: e.u2, z: e.z2, r: 0, testo: String(n), colore: cMon });
  }
  // Da togliere: tratteggio ocra col suo numero, nella tavola di chi lo deve fare.
  const OCRA = "#ca8a04";
  if (ha("montatori")) for (const e of p.daTogliere?.elementi ?? []) {
    segni.push({ t: "rett", u1: e.u1, u2: e.u2, z1: e.z1, z2: e.z2, bordo: { colore: OCRA, spessore: 0.4, tratteggio: true }, rif: e.id });
    const n = numero("montatori", e.id);
    if (n) etichette.push({ u: e.u2, z: e.z2, r: 0, testo: String(n), colore: OCRA });
  }
  if (ha("muratore")) for (const ap of p.daTogliere?.aperture ?? []) {
    segni.push({ t: "rett", u1: ap.u1, u2: ap.u2, z1: ap.z1, z2: ap.z2, bordo: { colore: OCRA, spessore: 0.4, tratteggio: true }, rif: ap.id });
    const n = numero("muratore", ap.id);
    if (n) richiami.push({ u: (ap.u1 + ap.u2) / 2, z: ap.z2, colore: OCRA, testo: `${n} · VANO ${ap.sostituita ? "DA SOSTITUIRE" : "DA CHIUDERE"} ${cm(ap.u2 - ap.u1)}x${cm(ap.z2 - ap.z1)}` });
  }
  for (const pt of p.daTogliere?.punti ?? []) if (ha(mestiereDelPunto(pt.tipo))) {
    segni.push(...simboloPunto(pt.tipo, pt.u, pt.z, m * 0.55, OCRA, true, pt.id));
    const n = numero(mestiereDelPunto(pt.tipo), pt.id);
    if (n) etichette.push({ u: pt.u, z: pt.z, r: m * 0.8, testo: String(n), colore: OCRA });
  }
  for (const r of p.rivestimento) {
    const n = ha("piastrellista") ? numero("piastrellista", r.id) : undefined;
    if (!n) continue;
    // La fascia si aggancia dove non c'è una zona sopra: il primo tratto libero da sinistra.
    const coperto = r.id === "fascia" ? p.rivestimento.filter(x => x.id !== "fascia") : [];
    let u = (r.u1 + r.u2) / 2;
    if (coperto.length) { const libero = [r.u1 + 3 * m, r.u2 - 3 * m, (r.u1 + r.u2) / 2].find(x => !coperto.some(c => x >= c.u1 && x <= c.u2)); if (libero !== undefined) u = libero; }
    richiami.push({ u, z: r.z2 - 1.2 * m, colore: cPias, testo: `${n} · ${(r.id === "fascia" ? "RIVESTIMENTO" : r.nome.toUpperCase())} H ${cm(r.z2)}${formatoEVerso(r)}` });
  }

  // Punti impianto.
  const rp = m * 0.72;
  const puntiVisti = p.punti.filter(pt => generale || ha(mestiereDelPunto(pt.tipo)));
  for (const pt of puntiVisti) {
    const mestiere = mestiereDelPunto(pt.tipo), colore = generale ? GRIGIO : COLORI_MESTIERE[mestiere], r = generale ? rp * 0.75 : rp;
    segni.push(...simboloPunto(pt.tipo, pt.u, pt.z, r, colore, pt.uStimata || pt.zStimata, pt.id));
    occupati.push({ u1: pt.u - r * 1.4, u2: pt.u + r * 1.4, z1: pt.z - r * 1.4, z2: pt.z + r * 1.4 });
    const n = generale ? undefined : numero(mestiere, pt.id);
    if (n) etichette.push({ u: pt.u, z: pt.z, r: r * 1.4, testo: String(n), colore });
  }
  // Numeri delle voci: accanto al segno, nel primo posto libero.
  for (const et of etichette) {
    const w = largTesto(et.testo, m * 1.15) + 0.5 * m, h = 1.3 * m, d = et.r + 0.2 * m;
    const posti: P2[] = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
    let scelto: Riquadro | null = null;
    for (let giro = 0; giro < 4 && !scelto; giro++) for (const [du, dz] of posti) {
      const cu = et.u + du * (d + w / 2 + giro * m), cz = et.z + dz * (d + h / 2 + giro * m);
      const q = { u1: cu - w / 2, u2: cu + w / 2, z1: cz - h / 2, z2: cz + h / 2 };
      if (!occupati.some(x => siToccano(x, q))) { scelto = q; break; }
    }
    scelto ??= { u1: et.u + d, u2: et.u + d + w, z1: et.z + d, z2: et.z + d + h };
    occupati.push(scelto);
    segni.push({ t: "testo", u: (scelto.u1 + scelto.u2) / 2, z: (scelto.z1 + scelto.z2) / 2, testo: et.testo, h: m * 1.15, colore: et.colore, grassetto: true });
  }

  // ── Quote ──
  const coloreQuote = generale ? QUOTA : GRIGIO;
  // Catena in basso: nel generale gli ingombri e i vani, in una tavola di mestiere i suoi punti.
  const tacche: Array<{ t: number; stimata?: boolean }> = [{ t: 0 }, { t: L }];
  let coloreCatena = coloreQuote;
  // Nel generale, se la parete ha sia vani sia ingombri, i vani hanno una catena loro: la larghezza di porta e finestra resta intera.
  const vani = p.aperture.flatMap(ap => [{ t: ap.u1, stimata: ap.stimata }, { t: ap.u2, stimata: ap.stimata }]);
  const vaniAParte = generale && vani.length > 0 && p.elementi.some(e => !e.diProfilo);
  if ((generale && !vaniAParte) || ha("muratore") || ha("piastrellista")) tacche.push(...vani);
  if (generale) for (const e of p.elementi) { if (!e.diProfilo) tacche.push({ t: e.u1, stimata: e.posizioneStimata }, { t: e.u2, stimata: e.posizioneStimata }); }
  if (ha("idraulico") || ha("elettricista")) { for (const pt of puntiVisti) tacche.push({ t: pt.u, stimata: pt.uStimata }); coloreCatena = COLORI_MESTIERE[ha("idraulico") ? "idraulico" : "elettricista"]; }
  if (ha("montatori")) { for (const e of p.elementi) if (!e.diProfilo) tacche.push({ t: e.u, stimata: e.posizioneStimata }); coloreCatena = cMon; }
  if (ha("muratore")) { for (const mu of p.muretti) if (mu.stato !== "esistente") tacche.push({ t: mu.u1 }, { t: mu.u2 }); for (const e of p.elementi) if (e.tipo === "nicchia_doccia") tacche.push({ t: e.u1 }, { t: e.u2 }); coloreCatena = cMur; }
  if (ha("piastrellista")) { for (const r of p.rivestimento) tacche.push({ t: r.u1 }, { t: r.u2 }); coloreCatena = cPias; }
  const z1 = -S - 2.2 * m;
  const prima = catenaQuote([0, z1], [1, 0], [0, -1], tacche, m, coloreCatena);
  segni.push(...prima.segni);
  // Linee di richiamo sottili dai punti alla catena.
  if (ha("idraulico") || ha("elettricista")) for (const pt of puntiVisti) segni.push({ t: "linea", a: [pt.u, pt.z - rp * 1.5], b: [pt.u, z1], tratto: { colore: COLORI_MESTIERE[mestiereDelPunto(pt.tipo)], spessore: 0.1, tratteggio: true } });
  if (ha("montatori")) for (const e of p.elementi) if (!e.diProfilo) segni.push({ t: "linea", a: [e.u, e.z1], b: [e.u, z1], tratto: { colore: cMon, spessore: 0.1, tratteggio: true } });
  let fondo = z1 - (prima.righe === 0 ? 0.6 * m : prima.righe === 1 ? 2 * m : 3.4 * m);
  if (vaniAParte) {
    const zv = fondo - 2.4 * m, cat = catenaQuote([0, zv], [1, 0], [0, -1], [{ t: 0 }, { t: L }, ...vani], m, coloreQuote);
    segni.push(...cat.segni);
    fondo = zv - (cat.righe === 0 ? 0.6 * m : cat.righe === 1 ? 2 * m : 3.4 * m);
  }
  if (tacche.length > 2 || vaniAParte) {
    const z2 = fondo - 2.4 * m;
    segni.push(...catenaQuote([0, z2], [1, 0], [0, -1], [{ t: 0 }, { t: L }], m, coloreQuote).segni);
    fondo = z2 - 0.6 * m;
  }

  // A sinistra: rivestimento e soffitto.
  let sinistra = -S - 2 * m;
  const hRiv = p.altezzaRivestimento;
  if (hRiv && hRiv < H - 1) {
    segni.push(...catenaQuote([sinistra, 0], [0, 1], [-1, 0], [{ t: 0 }, { t: hRiv }, { t: H, stimata: p.altezzaStimata }], m, ha("piastrellista") ? cPias : coloreQuote).segni);
    sinistra -= 2.6 * m;
  }
  segni.push(...catenaQuote([sinistra, 0], [0, 1], [-1, 0], [{ t: 0 }, { t: H, stimata: p.altezzaStimata }], m, coloreQuote).segni);
  sinistra -= 0.8 * m;

  // A destra: l'asta delle quote da pavimento.
  const livelli: Array<{ z: number; stimata?: boolean; colore: string }> = [];
  if (generale) {
    for (const ap of p.aperture) { if (ap.z1 > 0) livelli.push({ z: ap.z1, stimata: ap.stimata, colore: coloreQuote }); livelli.push({ z: ap.z2, stimata: ap.stimata, colore: coloreQuote }); }
    for (const e of p.elementi) if (!e.diProfilo) { if (e.z1 > 0.5) livelli.push({ z: e.z1, stimata: e.quotaStimata, colore: coloreQuote }); livelli.push({ z: e.z2, stimata: e.quotaStimata, colore: coloreQuote }); }
  }
  for (const pt of puntiVisti) if (!generale) livelli.push({ z: pt.z, stimata: pt.zStimata, colore: COLORI_MESTIERE[mestiereDelPunto(pt.tipo)] });
  if (ha("montatori")) for (const e of p.elementi) if (!e.diProfilo) { if (e.z1 > 0.5) livelli.push({ z: e.z1, stimata: e.quotaStimata, colore: cMon }); livelli.push({ z: e.z2, stimata: e.quotaStimata, colore: cMon }); }
  if (ha("muratore")) { for (const mu of p.muretti) if (mu.stato !== "esistente") livelli.push({ z: mu.altezza, colore: cMur }); for (const e of p.elementi) if (e.tipo === "nicchia_doccia") livelli.push({ z: e.z1, stimata: e.quotaStimata, colore: cMur }, { z: e.z2, stimata: e.quotaStimata, colore: cMur }); for (const ap of p.aperture) if (ap.stato === "nuovo") livelli.push({ z: ap.z1, colore: cMur }, { z: ap.z2, colore: cMur }); }
  if (ha("piastrellista")) for (const r of p.rivestimento) { if (r.z1 > 0) livelli.push({ z: r.z1, colore: cPias }); livelli.push({ z: r.z2, colore: cPias }); }
  const uAsta = L + S + 1.6 * m, asta = astaQuote(uAsta, livelli.filter(l => l.z > 0.4), m);
  segni.push(...asta.segni);
  if (asta.segni.length) segni.push({ t: "testo", u: uAsta, z: -S - 0.9 * m, testo: "H da pavimento", h: m * 0.7, colore: GRIGIO });

  const destra = asta.segni.length ? Math.max(uAsta + asta.larghezza, uAsta + largTesto("H da pavimento", m * 0.7) / 2) + 0.5 * m : L + S + m;
  const altoAsta = asta.segni.reduce((z, s) => s.t === "testo" ? Math.max(z, s.z + m) : z, H + S);
  const rich = richiamiSopra(richiami, Math.max(H + S, altoAsta), m);
  segni.push(...rich.segni);
  return { titolo: o.titolo ?? `Parete ${p.parete.lettera}`, segni, minU: sinistra - m, maxU: Math.max(destra, rich.destra + 0.5 * m), minZ: fondo - m, maxZ: Math.max(H + S + m, altoAsta, richiami.length ? rich.alto : 0), modulo: m };
}

// ─── Pianta del locale ───────────────────────────────────────────────────────

/** Colore della parete scelta nella pianta di orientamento. */
const EVIDENZA = "#ea580c";

export interface OpzioniDisegnoPianta {
  mestieri?: readonly Mestiere[]; voci?: readonly VoceMestiere[]; titolo?: string;
  /** La parete che si sta guardando: filo interno marcato e lettera in colore, per ritrovarla nella pianta. */
  evidenzia?: string;
  /** Piantina di orientamento: senza catene di quote, così sta grande in un riquadro piccolo. */
  senzaQuote?: boolean;
}

/** La pianta del solo locale, quotata, con le lettere delle pareti. */
export function disegnoPiantaLocale(locale: Locale, stato: StatoPianta, prospetti: readonly ProspettoParete[], o: OpzioniDisegnoPianta = {}): DisegnoInterno {
  const mestieri = o.mestieri ?? [], ha = (x: Mestiere) => mestieri.includes(x), generale = mestieri.length === 0, voci = o.voci ?? [];
  const xs = locale.contorno.map(p => p.x), ys = locale.contorno.map(p => p.y);
  const box = { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
  const m = Math.min(12, Math.max(5.5, Math.max(box.x2 - box.x1, box.y2 - box.y1) / 40));
  const segni: Segno[] = [], cMur = COLORI_MESTIERE.muratore, cPias = COLORI_MESTIERE.piastrellista;
  const numero = (mestiere: Mestiere, id: string) => voci.find(v => v.mestiere === mestiere && v.rif.id === id)?.n;
  const vicino = (p: { x: number; y: number }, soglia: number) => puntoNelPoligono(p, locale.contorno) || locale.contorno.some((q, i) => distanzaPuntoSegmento(p, q, locale.contorno[(i + 1) % locale.contorno.length]) <= soglia);

  // Pavimento.
  segni.push({ t: "poligono", punti: locale.contorno.map(p => [p.x, p.y] as P2), riempi: ha("piastrellista") ? cPias : "#ffffff", ...(ha("piastrellista") ? { opacita: 0.1 } : {}) });
  const richiami: Array<{ testo: string; u: number; z: number; colore: string }> = [];
  if (ha("piastrellista")) {
    // Trama delle piastrelle del pavimento, nel verso di posa, ritagliata sul contorno.
    const pav = (stato.superficiFiniture ?? []).find(f => f.tipo === "pavimento" && f.localeId === locale.id && f.formatoCm);
    if (pav?.formatoCm) {
      const verticale = ((pav.posaGradi ?? 0) % 180 + 180) % 180 === 90, lungo = Math.max(...pav.formatoCm), corto = Math.min(...pav.formatoCm);
      const passoX = verticale ? corto : lungo, passoY = verticale ? lungo : corto, trama: Tratto = { colore: cPias, spessore: 0.1 };
      const tagli = (fisso: number, asse: "x" | "y") => {
        const altro = asse === "x" ? "y" : "x", incroci: number[] = [];
        locale.contorno.forEach((a, i) => {
          const b = locale.contorno[(i + 1) % locale.contorno.length];
          if ((a[asse] <= fisso) !== (b[asse] <= fisso)) incroci.push(a[altro] + (fisso - a[asse]) / (b[asse] - a[asse]) * (b[altro] - a[altro]));
        });
        incroci.sort((x, y) => x - y);
        for (let i = 0; i + 1 < incroci.length; i += 2) segni.push({ t: "linea", a: asse === "x" ? [fisso, incroci[i]] : [incroci[i], fisso], b: asse === "x" ? [fisso, incroci[i + 1]] : [incroci[i + 1], fisso], tratto: trama });
      };
      if (passoX >= 3 && passoY >= 3) {
        for (let x = box.x1 + passoX; x < box.x2 - 0.5; x += passoX) tagli(x, "x");
        for (let y = box.y1 + passoY; y < box.y2 - 0.5; y += passoY) tagli(y, "y");
      }
    }
    const n = numero("piastrellista", locale.id);
    if (n) richiami.push({ u: box.x1 + (box.x2 - box.x1) * 0.42, z: box.y1 + (box.y2 - box.y1) * 0.42, colore: cPias, testo: `${n} · PAVIMENTO${pav ? formatoEVerso(pav) : ""}` });
  }

  // Pareti attorno al locale, tagliate poco oltre i suoi spigoli.
  const margine = 30;
  for (const mu of stato.muri) {
    const lm = Math.hypot(mu.p2.x - mu.p1.x, mu.p2.y - mu.p1.y);
    if (lm < 1 || ![mu.p1, mu.p2, { x: (mu.p1.x + mu.p2.x) / 2, y: (mu.p1.y + mu.p2.y) / 2 }].some(q => vicino(q, mu.spessore / 2 + 6))
      && !locale.contorno.some(q => distanzaPuntoSegmento(q, mu.p1, mu.p2) <= mu.spessore / 2 + 6)) continue;
    const d = { x: (mu.p2.x - mu.p1.x) / lm, y: (mu.p2.y - mu.p1.y) / lm }, n = { x: -d.y * mu.spessore / 2, y: d.x * mu.spessore / 2 };
    // Si tiene solo il tratto d'asse dentro il riquadro del locale (più un margine).
    let t1 = 0, t2 = lm;
    for (const [p0, dd, lo, hi] of [[mu.p1.x, d.x, box.x1 - margine, box.x2 + margine], [mu.p1.y, d.y, box.y1 - margine, box.y2 + margine]] as const) {
      if (Math.abs(dd) < 1e-9) { if (p0 < lo || p0 > hi) t2 = -1; continue; }
      const a = (lo - p0) / dd, b = (hi - p0) / dd;
      t1 = Math.max(t1, Math.min(a, b)); t2 = Math.min(t2, Math.max(a, b));
    }
    if (t2 - t1 < 1) continue;
    const A = { x: mu.p1.x + d.x * t1, y: mu.p1.y + d.y * t1 }, B = { x: mu.p1.x + d.x * t2, y: mu.p1.y + d.y * t2 };
    const punti: P2[] = [[A.x + n.x, A.y + n.y], [B.x + n.x, B.y + n.y], [B.x - n.x, B.y - n.y], [A.x - n.x, A.y - n.y]];
    const nuovo = mu.stato === "nuovo", demolire = mu.stato === "da_demolire";
    const colore = ha("muratore") && nuovo ? cMur : ha("muratore") && demolire ? "#ca8a04" : INCHIOSTRO;
    segni.push({ t: "poligono", punti, riempi: demolire ? "#fef9c3" : nuovo ? (ha("muratore") ? "#fecaca" : "#e2e8f0") : "#cbd5e1", bordo: { colore, spessore: nuovo || demolire ? 0.4 : 0.3, ...(demolire ? { tratteggio: true } : {}) }, rif: mu.id });
    const num = ha("muratore") ? numero("muratore", mu.id) : undefined;
    if (num) richiami.push({ u: (A.x + B.x) / 2, z: (A.y + B.y) / 2, colore, testo: `${num} · ${mu.altezza < locale.altezza - 1 ? "MURETTO" : "PARETE"} ${demolire ? "DA DEMOLIRE" : "DA COSTRUIRE"} H ${cm(mu.altezza)} SP ${cm(mu.spessore)}` });
    // Vani: un tassello bianco sul muro, anta e arco per le porte.
    for (const ap of stato.aperture) {
      if (ap.muroId !== mu.id || ap.stato === "da_demolire" || ap.offset + ap.larghezza < t1 || ap.offset > t2) continue;
      const P = (t: number, s: number): P2 => [mu.p1.x + d.x * t + n.x * s, mu.p1.y + d.y * t + n.y * s];
      segni.push({ t: "poligono", punti: [P(ap.offset, 1), P(ap.offset + ap.larghezza, 1), P(ap.offset + ap.larghezza, -1), P(ap.offset, -1)], riempi: "#ffffff", bordo: { colore: INCHIOSTRO, spessore: 0.2 } });
      if (ap.tipo === "finestra" || ap.tipo === "portafinestra") segni.push({ t: "linea", a: P(ap.offset, 0.25), b: P(ap.offset + ap.larghezza, 0.25), tratto: { colore: INCHIOSTRO, spessore: 0.2 } }, { t: "linea", a: P(ap.offset, -0.25), b: P(ap.offset + ap.larghezza, -0.25), tratto: { colore: INCHIOSTRO, spessore: 0.2 } });
      else if (ap.tipo === "porta" && ap.verso && ap.manovra === "battente") {
        const cardine = ap.verso.cardine === "p1" ? ap.offset : ap.offset + ap.larghezza, verso = ap.verso.cardine === "p1" ? 1 : -1, lato = ap.verso.lato === "sinistra" ? 1 : -1;
        const c: P2 = [mu.p1.x + d.x * cardine, mu.p1.y + d.y * cardine], arco: P2[] = [];
        for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 * i / 10, lungo = Math.cos(a) * ap.larghezza * verso, fuori = Math.sin(a) * ap.larghezza * lato; arco.push([c[0] + d.x * lungo - d.y * fuori, c[1] + d.y * lungo + d.x * fuori]); }
        for (let i = 1; i < arco.length; i++) segni.push({ t: "linea", a: arco[i - 1], b: arco[i], tratto: { colore: GRIGIO, spessore: 0.15 } });
        segni.push({ t: "linea", a: c, b: arco[arco.length - 1], tratto: { colore: INCHIOSTRO, spessore: 0.3 } });
      }
    }
  }
  segni.push({ t: "poligono", punti: locale.contorno.map(p => [p.x, p.y] as P2), bordo: { colore: INCHIOSTRO, spessore: 0.35 } });
  // Piastrellista: il rivestimento corre lungo le pareti, più marcato dove c'è una zona a parte (doccia).
  if (ha("piastrellista")) for (const pr of prospetti) for (const r of pr.rivestimento) {
    const zona = r.id !== "fascia", d = zona ? 2.2 : 1, a = puntoSullaParete(pr.parete, r.u1, d), b = puntoSullaParete(pr.parete, r.u2, d);
    segni.push({ t: "linea", a: [a.x, a.y], b: [b.x, b.y], tratto: { colore: cPias, spessore: zona ? 0.9 : 0.3 }, rif: r.id });
    if (zona) { const c = puntoSullaParete(pr.parete, (r.u1 + r.u2) / 2, d); richiami.push({ u: c.x, z: c.y, colore: cPias, testo: `${r.nome.toUpperCase()} H ${cm(r.z2)}${formatoEVerso(r)}` }); }
  }

  // Elementi e punti.
  const ingombri: Riquadro[] = [];
  for (const e of elementiDelLocale(locale, stato)) {
    const tipo = tipoPuntoDi(e);
    if (tipo) {
      const mestiere = mestiereDelPunto(tipo), acceso = ha(mestiere);
      segni.push(...simboloPunto(tipo, e.posizione.x, e.posizione.y, m * (acceso ? 0.8 : 0.6), acceso ? COLORI_MESTIERE[mestiere] : GRIGIO, e.quotaDaPavimento === undefined, e.id));
      const n = acceso ? numero(mestiere, e.id) : undefined;
      if (n) segni.push({ t: "testo", u: e.posizione.x + m * 1.6, z: e.posizione.y + m * 1.2, testo: String(n), h: m * 1.1, colore: COLORI_MESTIERE[mestiere], grassetto: true });
      continue;
    }
    const a = (e.rotazione || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), l = e.larghezza / 2, pr = e.profondita / 2;
    const punti = ([[-l, -pr], [l, -pr], [l, pr], [-l, pr]] as P2[]).map(([x, y]): P2 => [e.posizione.x + x * c - y * s, e.posizione.y + x * s + y * c]);
    const colore = ha("montatori") ? COLORI_MESTIERE.montatori : generale ? INCHIOSTRO : "#94a3b8";
    segni.push({ t: "poligono", punti, riempi: "#ffffff", opacita: 0.85, bordo: { colore, spessore: ha("montatori") ? 0.4 : 0.28 }, rif: e.id });
    ingombri.push({ u1: Math.min(...punti.map(q => q[0])), u2: Math.max(...punti.map(q => q[0])), z1: Math.min(...punti.map(q => q[1])), z2: Math.max(...punti.map(q => q[1])) });
    // Sagoma del sanitario: il «dietro» è il lato più vicino a una parete.
    const dist = (x: number, y: number) => Math.min(...locale.contorno.map((q, i) => distanzaPuntoSegmento({ x, y }, q, locale.contorno[(i + 1) % locale.contorno.length])));
    const dietro = dist(e.posizione.x - s * pr, e.posizione.y + c * pr) <= dist(e.posizione.x + s * pr, e.posizione.y - c * pr) ? 1 : -1;
    const Q = (x: number, y: number): P2 => [e.posizione.x + x * c - y * dietro * s, e.posizione.y + x * s + y * dietro * c];
    const ovale = (cx: number, cy: number, rx: number, ry: number): P2[] => Array.from({ length: 24 }, (_, i) => Q(cx + Math.cos(i * Math.PI / 12) * rx, cy + Math.sin(i * Math.PI / 12) * ry));
    const sottile: Tratto = { colore, spessore: 0.18 }, D = e.profondita;
    let disegnato = true;
    if (e.tipo === "wc" || e.tipo === "bidet") {
      const cassetta = e.modello === "sospeso" ? 0.08 * D : 0.26 * D;
      segni.push({ t: "linea", a: Q(-l, pr - cassetta), b: Q(l, pr - cassetta), tratto: sottile }, { t: "poligono", punti: ovale(0, -cassetta / 2, l * 0.88, (D - cassetta) / 2 * 0.92), bordo: sottile });
      if (e.tipo === "bidet") segni.push({ t: "cerchio", u: Q(0, pr - cassetta - 5)[0], z: Q(0, pr - cassetta - 5)[1], r: 1.6, bordo: sottile });
    } else if (e.tipo === "lavabo" || e.tipo === "lavello") {
      segni.push({ t: "poligono", punti: ovale(0, -0.06 * D, Math.min(l * 0.62, 27), pr * 0.6), bordo: sottile }, { t: "cerchio", u: Q(0, pr * 0.74)[0], z: Q(0, pr * 0.74)[1], r: 1.7, bordo: sottile });
    } else if (e.tipo === "doccia") {
      segni.push({ t: "linea", a: Q(-l, -pr), b: Q(l, pr), tratto: { ...sottile, spessore: 0.1 } }, { t: "linea", a: Q(-l, pr), b: Q(l, -pr), tratto: { ...sottile, spessore: 0.1 } }, { t: "cerchio", u: e.posizione.x, z: e.posizione.y, r: 3.2, riempi: "#ffffff", bordo: sottile });
    } else if (e.tipo === "vasca") {
      segni.push({ t: "poligono", punti: ovale(0, 0, l - 6, pr - 6), bordo: sottile });
    } else disegnato = false;
    if (disegnato) continue;
    const nome = (e.etichetta?.trim() || e.tipo.replace(/_/g, " ")).replace(/^./, ch => ch.toUpperCase()), hn = m * 0.7;
    const orizzontale = Math.abs(c) >= Math.abs(s), lungo = orizzontale ? e.larghezza : e.profondita;
    const largoX = Math.abs(c) * e.larghezza + Math.abs(s) * e.profondita, largoY = Math.abs(s) * e.larghezza + Math.abs(c) * e.profondita;
    if (largTesto(nome, hn) < largoX - 2 && largoY > hn * 1.6) segni.push({ t: "testo", u: e.posizione.x, z: e.posizione.y, testo: nome, h: hn, colore: generale ? GRIGIO : colore });
    else if (largTesto(nome, hn) < largoY - 2 && largoX > hn * 1.6 && lungo) segni.push({ t: "testo", u: e.posizione.x, z: e.posizione.y, testo: nome, h: hn, colore: generale ? GRIGIO : colore, ruota: 90 });
  }

  // Quote dei lati (fuori dal muro) e lettere delle pareti (dentro).
  let fuoriMax = 0;
  for (const pr of prospetti) {
    const p = pr.parete, spess = Math.max(10, ...stato.muri.filter(x => p.muriId.includes(x.id)).map(x => x.spessore));
    const dist = spess + 2.4 * m, fuori: P2 = [-p.interno.x, -p.interno.y];
    const tacche = [{ t: 0 }, { t: p.lunghezza }, ...pr.aperture.flatMap(ap => [{ t: ap.u1, stimata: ap.stimata }, { t: ap.u2, stimata: ap.stimata }])];
    if (o.senzaQuote) fuoriMax = Math.max(fuoriMax, spess);
    else {
      const cat = catenaQuote([p.a.x + fuori[0] * dist, p.a.y + fuori[1] * dist], [p.dir.x, p.dir.y], fuori, tacche, m, generale ? QUOTA : GRIGIO);
      segni.push(...cat.segni);
      fuoriMax = Math.max(fuoriMax, dist + (cat.righe === 0 ? 1 : cat.righe === 1 ? 2.2 : 3.6) * m);
    }
    // La lettera sta dentro la stanza, nel primo tratto della parete dove non copre un sanitario.
    const posto = (f: number, d = 2.1 * m) => ({ x: p.a.x + p.dir.x * p.lunghezza * f + p.interno.x * d, y: p.a.y + p.dir.y * p.lunghezza * f + p.interno.y * d });
    // Se la parete è tutta occupata (un mobile lungo), la lettera si sposta verso il centro della stanza.
    const c = [2.1 * m, 2.1 * m + 50, 2.1 * m + 75].flatMap(d => [0.5, 0.32, 0.68, 0.18, 0.82, 0.08, 0.92].map(f => posto(f, d))).find(q => !ingombri.some(r => q.x > r.u1 - 1.5 * m && q.x < r.u2 + 1.5 * m && q.y > r.z1 - 1.5 * m && q.y < r.z2 + 1.5 * m)) ?? posto(0.5);
    const scelta = o.evidenzia === p.lettera;
    if (scelta) segni.push({ t: "linea", a: [p.a.x + p.interno.x * 1.2, p.a.y + p.interno.y * 1.2], b: [p.b.x + p.interno.x * 1.2, p.b.y + p.interno.y * 1.2], tratto: { colore: EVIDENZA, spessore: 1.2 } });
    segni.push({ t: "cerchio", u: c.x, z: c.y, r: (scelta ? 1.6 : 1.25) * m, riempi: scelta ? EVIDENZA : INCHIOSTRO }, { t: "testo", u: c.x, z: c.y, testo: p.lettera, h: (scelta ? 1.6 : 1.25) * m, colore: "#ffffff", grassetto: true });
  }
  const bordo = fuoriMax + m;
  const rich = richiamiSopra(richiami, box.y2 + fuoriMax, m);
  segni.push(...rich.segni);
  return { titolo: o.titolo ?? `Pianta - ${locale.nome}`, segni, minU: box.x1 - bordo, maxU: Math.max(box.x2 + bordo, rich.destra + 0.5 * m), minZ: box.y1 - bordo, maxZ: richiami.length ? Math.max(box.y2 + bordo, rich.alto) : box.y2 + bordo, modulo: m };
}

/** Le lettere usate sopra, per chi disegna la pianta altrove (l'editor): centro del bollino dentro la stanza. */
export function bolliniPareti(pareti: readonly PareteLocale[], distanza = 25): Array<{ lettera: string; x: number; y: number }> {
  return pareti.map(p => ({ lettera: p.lettera, x: (p.a.x + p.b.x) / 2 + p.interno.x * distanza, y: (p.a.y + p.b.y) / 2 + p.interno.y * distanza }));
}

// ─── SVG ─────────────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Il contenuto dell'SVG (senza il tag esterno) e il suo riquadro: serve all'editor per sovrapporre le maniglie. */
export function segniInSvg(d: DisegnoInterno, scala = 25): { interno: string; larghezza: number; altezza: number; X: (u: number) => number; Y: (z: number) => number } {
  const X = (u: number) => u - d.minU, Y = (z: number) => d.maxZ - z, f = (v: number) => (Math.round(v * 100) / 100).toString();
  const sp = (mm: number) => f(mm * scala / 10);
  const linea = (t?: Tratto) => t ? ` stroke="${t.colore}" stroke-width="${sp(t.spessore)}"${t.tratteggio ? ` stroke-dasharray="${sp(1.4)} ${sp(1)}"` : ""}` : ` stroke="none"`;
  const pieno = (c?: string, o?: number) => ` fill="${c ?? "none"}"${o !== undefined ? ` fill-opacity="${o}"` : ""}`;
  const parti: string[] = [];
  for (const s of d.segni) {
    if (s.t === "rett") parti.push(`<rect x="${f(X(s.u1))}" y="${f(Y(s.z2))}" width="${f(s.u2 - s.u1)}" height="${f(s.z2 - s.z1)}"${pieno(s.riempi, s.opacita)}${linea(s.bordo)}/>`);
    else if (s.t === "linea") parti.push(`<line x1="${f(X(s.a[0]))}" y1="${f(Y(s.a[1]))}" x2="${f(X(s.b[0]))}" y2="${f(Y(s.b[1]))}"${linea(s.tratto)} stroke-linecap="round"/>`);
    else if (s.t === "cerchio") parti.push(`<circle cx="${f(X(s.u))}" cy="${f(Y(s.z))}" r="${f(s.r)}"${pieno(s.riempi)}${linea(s.bordo)}/>`);
    else if (s.t === "poligono") parti.push(`<polygon points="${s.punti.map(q => `${f(X(q[0]))},${f(Y(q[1]))}`).join(" ")}"${pieno(s.riempi, s.opacita)}${linea(s.bordo)} stroke-linejoin="round"/>`);
    else {
      const x = f(X(s.u)), y = f(Y(s.z));
      parti.push(`<text x="${x}" y="${y}"${s.ruota ? ` transform="rotate(${f(-s.ruota)} ${x} ${y})"` : ""} font-family="Helvetica, Arial, sans-serif" font-size="${f(s.h)}" font-weight="${s.grassetto ? 700 : 400}" fill="${s.colore}" text-anchor="${s.ancora === "inizio" ? "start" : s.ancora === "fine" ? "end" : "middle"}" dominant-baseline="central">${esc(s.testo)}</text>`);
    }
  }
  return { interno: parti.join(""), larghezza: d.maxU - d.minU, altezza: d.maxZ - d.minZ, X, Y };
}

/** SVG in scala 1:`scala`, con le misure vere in mm. */
export function disegnoInternoInSvg(d: DisegnoInterno, scala = 25): { svg: string; larghezzaMm: number; altezzaMm: number } {
  const s = segniInSvg(d, scala), w = s.larghezza * 10 / scala, h = s.altezza * 10 / scala;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w.toFixed(1)}mm" height="${h.toFixed(1)}mm" viewBox="0 0 ${s.larghezza.toFixed(2)} ${s.altezza.toFixed(2)}"><rect width="100%" height="100%" fill="#ffffff"/>${s.interno}</svg>`,
    larghezzaMm: w, altezzaMm: h,
  };
}

/** I riquadri dei testi (in cm): serve alle prove per dire che nessuna quota ne copre un'altra. */
export function riquadriTesti(d: DisegnoInterno): Array<Riquadro & { testo: string }> {
  return d.segni.flatMap(s => {
    if (s.t !== "testo") return [];
    const w = largTesto(s.testo, s.h), verticale = Math.abs(((s.ruota ?? 0) % 180 + 180) % 180 - 90) < 45;
    const lu = verticale ? s.h : w, lz = verticale ? w : s.h;
    const u1 = verticale || !s.ancora || s.ancora === "centro" ? s.u - lu / 2 : s.ancora === "inizio" ? s.u : s.u - lu;
    return [{ testo: s.testo, u1, u2: u1 + lu, z1: s.z - lz / 2, z2: s.z + lz / 2 }];
  });
}
