/**
 * Prospetti e sezioni dalla pianta (fase 6 del piano di completamento, 1/11/2026).
 *
 * Non serve un modello nuovo: muri (asse, spessore, altezza) e aperture (offset, larghezza,
 * altezza, davanzale) bastano per disegnare le facciate e una sezione verticale, in scala.
 *
 * - Prospetto: si guarda l'edificio da un lato (nord, sud, est, ovest). Si disegnano le pareti la cui
 *   faccia esterna guarda chi osserva, dalla più lontana alla più vicina (la vicina copre la lontana),
 *   con porte e finestre al loro posto.
 * - Sezione: un piano verticale taglia la pianta lungo una linea libera selezionata con due punti. Le pareti
 *   tagliate sono campite; quelle oltre il taglio si vedono in alzato, più chiare.
 *
 * Uscita: primitive in cm (u = orizzontale da sinistra a destra di chi guarda, z = altezza dal
 * pavimento del piano), poi SVG in scala e DXF a layer.
 */
import { eAmbienteInterno, type Apertura, type Locale, type Muro, type Planimetria, type StatoPianta, type Tetto } from "../../../shared/planimetrie/modello.ts";
import { anteDi, eAvvolgibile, misureOscurante, sistemaDi } from "../../../shared/planimetrie/serramenti.ts";
import { statoPerAmbito } from "../../../shared/render-planimetria/vincoli.ts";
import { abacoSerramenti } from "./abachi";
import { baseTetto, facceTetto, quotaFalde, rettangoloTetto, type Faccia } from "../../../shared/planimetrie/tetto.ts";
import { puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import { finitureInAlzato, finitureInSezione } from "./prospettiFiniture";
import { MotoreDxfR12 } from "./esporta/dxf/r12";

export type Lato = "sud" | "nord" | "est" | "ovest";
import { taglioValido, type Taglio, type TaglioNominato } from "../../../shared/planimetrie/proiezioni.ts";
export type { Taglio, TaglioNominato } from "../../../shared/planimetrie/proiezioni.ts";
/** Azimut geografico del punto di osservazione: 0=N, 90=E, 180=S, 270=O. */
export type DirezioneProspetto = Lato | { azimut: number };
export interface OpzioniProspetto { nord?: number }
export const azimutNormalizzato = (gradi: number) => ((gradi % 360) + 360) % 360;
export function sguardoProspetto(direzione: DirezioneProspetto, nord = 0): P {
  if (!Number.isFinite(nord) || (typeof direzione !== "string" && !Number.isFinite(direzione.azimut))) throw new Error("La direzione e il nord devono essere angoli finiti.");
  const azimut = typeof direzione === "string" ? { nord: 0, est: 90, sud: 180, ovest: 270 }[direzione] : direzione.azimut;
  const a = ((azimutNormalizzato(azimut) - nord) * Math.PI) / 180;
  const zero = (n: number) => Math.abs(n) < 1e-12 ? 0 : n;
  return { x: zero(-Math.sin(a)), y: zero(-Math.cos(a)) };
}
const titoloProspetto = (d: DirezioneProspetto) => typeof d === "string" ? NOMI_LATO[d] : `Prospetto · azimut ${azimutNormalizzato(d.azimut).toFixed(1).replace(".", ",")}°`;

/** La linea è infinita; p1→p2 indica la destra del disegno, si guarda a sinistra del segmento. */
export function riferimentoTaglio(taglio: Taglio): { origine: P; asse: P; sguardo: P } {
  if (!taglioValido(taglio)) throw new Error("Scegli due punti distinti per il taglio, con coordinate finite.");
  if ("asse" in taglio) return taglio.asse === "orizzontale"
    ? { origine: { x: 0, y: taglio.valore }, asse: { x: 1, y: 0 }, sguardo: { x: 0, y: 1 } }
    : { origine: { x: taglio.valore, y: 0 }, asse: { x: 0, y: -1 }, sguardo: { x: 1, y: 0 } };
  const dx = taglio.p2.x - taglio.p1.x, dy = taglio.p2.y - taglio.p1.y;
  const l = Math.hypot(dx, dy);
  if (!Number.isFinite(l) || l < 0.01) throw new Error("Scegli due punti distinti per il taglio.");
  const segno = taglio.inverti ? -1 : 1;
  const asse = { x: dx / l * segno, y: dy / l * segno };
  return { origine: taglio.p1, asse, sguardo: { x: -asse.y, y: asse.x } };
}

interface P { x: number; y: number }
export type Primitiva = (
  | { tipo: "rett"; u1: number; u2: number; z1: number; z2: number; stile: "muro" | "muro_lontano" | "taglio" | "vano" | "vetro" | "porta" | "porta_chiusa" | "cassonetto" | "cassonetto_nascosto" | "persiana" }
  | { tipo: "linea"; a: { u: number; z: number }; b: { u: number; z: number }; stile: "terra" | "quota" | "solaio" | "richiamo" | "montante" | "apertura" | "lamella" | "taglio_tetto" | "profilo_finitura" }
  | { tipo: "testo"; u: number; z: number; testo: string; stile: "titolo" | "quota" | "etichetta"; ruota?: boolean; ancora?: "fine" | "inizio" }
  | { tipo: "poligono"; punti: Array<{ u: number; z: number }>; stile: "falda" | "falda_verde" | "falda_lamiera" | "timpano" | "falda_lontana" | "taglio_tetto" | "finitura" | "strato_finitura" }
) & { colore?: string; superficieId?: string; stratoId?: string };

export interface Disegno2D {
  titolo: string;
  avvisi?: string[];
  primitive: Primitiva[];
  /** Estensione in cm. */
  minU: number; maxU: number; minZ: number; maxZ: number;
}

export const NOMI_LATO: Record<Lato, string> = { sud: "Prospetto sud", nord: "Prospetto nord", est: "Prospetto est", ovest: "Prospetto ovest" };

/** La destra di chi guarda: l'asse u del disegno. */
const destra = (v: P): P => ({ x: v.y, y: -v.x });
const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;

function proiezioneSpessore(m: Muro, asse: P): number {
  const l = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) || 1;
  return Math.abs(dot({ x: -(m.p2.y - m.p1.y) / l, y: (m.p2.x - m.p1.x) / l }, asse)) * m.spessore / 2;
}
function rettangoloMuro(m: Muro, da = 0, a = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y)): P[] {
  const l = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) || 1;
  const dx = (m.p2.x - m.p1.x) / l, dy = (m.p2.y - m.p1.y) / l, h = m.spessore / 2;
  return [[da, -1], [a, -1], [a, 1], [da, 1]].map(([t, s]) => ({ x: m.p1.x + dx * t - dy * h * s, y: m.p1.y + dy * t + dx * h * s }));
}
function intersezioneLinea(punti: P[], coord: (p: P) => number, asse: P): number[] {
  const us: number[] = [];
  punti.forEach((a, i) => {
    const b = punti[(i + 1) % punti.length], ca = coord(a), cb = coord(b);
    if (Math.abs(ca) < 1e-7) us.push(dot(a, asse));
    if (ca * cb < 0) { const t = ca / (ca - cb); us.push(dot({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, asse)); }
  });
  return us;
}
function clipSemipiano<T extends P & { z: number }>(punti: T[], coord: (p: P) => number): T[] {
  const out: T[] = [];
  punti.forEach((a, i) => {
    const b = punti[(i + 1) % punti.length], ca = coord(a), cb = coord(b);
    if (ca >= -1e-7) out.push(a);
    if ((ca < 0 && cb > 0) || (ca > 0 && cb < 0)) {
      const t = ca / (ca - cb); out.push({ ...a, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
  }); return out;
}
const TIPI_ESTERNI = new Set(["parapetto", "ringhiera", "balcone", "pensilina", "unita_esterna", "pompa_calore", "wallbox", "presa_aria_esterna", "espulsione_aria"]);
function avvisiDati(piani: Array<{ stato: StatoPianta; tetto?: Tetto | null }>, nord?: number, orientamento = true): string[] {
  const avvisi: string[] = [];
  if (orientamento && nord === undefined) avvisi.push("Nord geografico non impostato: orientamento riferito agli assi della pianta.");
  const oggetti = piani.flatMap(p => [...p.stato.muri, ...p.stato.aperture, ...p.stato.elementi]).filter(o => o.stato !== "da_demolire");
  if (oggetti.some(o => o.origine === "stimata" || Object.values(o.origineMisure ?? {}).includes("stimata"))) avvisi.push("Misure stimate presenti: verificare quote e altezze prima dell'uso esecutivo.");
  if (piani.some(p => p.tetto)) avvisi.push("Copertura ricostruita dai muri e dai parametri del tetto; stratigrafia non definita.");
  if (piani.some(p => p.stato.elementi.some(e => e.stato !== "da_demolire" && TIPI_ESTERNI.has(e.tipo) && (!(e.altezza! > 0) || !Number.isFinite((e as typeof e & { quotaDaPavimento?: number }).quotaDaPavimento))))) avvisi.push("Elementi esterni senza altezza o quota di posa: alzato non rappresentato.");
  if (piani.some(p => p.stato.locali.some(l => l.destinazione === "balcone" || l.destinazione === "terrazzo"))) avvisi.push("Balconi e terrazzi: contorno del pavimento; soletta e parapetti solo se modellati.");
  if(piani.some(p=>p.stato.superficiFiniture?.some(s=>!s.strati.length||s.strati.some(v=>v.spessoreCm===undefined)))) avvisi.push("Stratigrafia da definire. Nessuno spessore viene supposto.");
  if(!avvisi.some(a=>a.startsWith("Misure stimate"))&&piani.some(p=>p.stato.superficiFiniture?.some(s=>s.origine==="stimata"||s.strati.some(v=>v.origine==="stimata")))) avvisi.push("Misure stimate presenti: verificare quote e altezze prima dell'uso esecutivo.");
  return avvisi;
}
function conAvvisi(d: Disegno2D, avvisi: string[]): Disegno2D {
  if (!d.primitive.length) return { ...d, avvisi };
  const primitive = [...d.primitive, ...avvisi.map((testo, i): Primitiva => ({ tipo: "testo", u: d.minU, z: d.minZ - 60 - i * 48, testo, stile: "etichetta", ancora: "inizio" }))];
  const out = estensione(d.titolo, primitive);
  // Riservare spazio per Helvetica 6,5 pt anche a 1:200; le note partono dal margine.
  // L'ingombro prudente non modifica nessuna coordinata o quota del modello.
  out.maxU = Math.max(out.maxU, ...avvisi.map(t => d.minU + t.length * 22));
  return { ...out, avvisi };
}
function elementiEsterni(stato: StatoPianta, v: P, asse: P): Primitiva[] {
  const out: Primitiva[] = [];
  const muri = paretiVisibili(stato, v);
  const visibile = (p: P, z: number) => !muri.some(m => {
    if (z > m.altezza) return false;
    const u = dot(p, asse), u1 = dot(m.p1, asse), u2 = dot(m.p2, asse);
    if (Math.abs(u2 - u1) < 1e-7 || u < Math.min(u1, u2) || u > Math.max(u1, u2)) return false;
    const t = (u - u1) / (u2 - u1), prof = dot(m.p1, v) + (dot(m.p2, v) - dot(m.p1, v)) * t;
    return prof < dot(p, v) - 0.1;
  });
  for (const e of stato.elementi) {
    if (e.stato === "da_demolire" || !TIPI_ESTERNI.has(e.tipo) || !(e.altezza! > 0)) continue;
    const z1 = (e as typeof e & { quotaDaPavimento?: number }).quotaDaPavimento;
    if (!Number.isFinite(z1)) continue;
    const z2 = z1! + e.altezza!;
    const r = e.rotazione * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    const punti = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: e.posizione.x + a * e.larghezza / 2 * c - b * e.profondita / 2 * s, y: e.posizione.y + a * e.larghezza / 2 * s + b * e.profondita / 2 * c }));
    const us = punti.map(p => dot(p, asse)), minU = Math.min(...us), maxU = Math.max(...us);
    const profondita = Math.min(...punti.map(p => dot(p, v)));
    const ostacoli = muri.map(m => {
      const u1 = dot(m.p1, asse), u2 = dot(m.p2, asse), lo = Math.min(u1, u2), hi = Math.max(u1, u2);
      return { m, u1, u2, lo, hi };
    }).filter(o => o.hi > minU && o.lo < maxU && o.hi - o.lo > 1e-7);
    const stazioni = [...new Set([minU, maxU, ...ostacoli.flatMap(o => [Math.max(minU, o.lo), Math.min(maxU, o.hi)])])].sort((a, b) => a - b);
    for (let i = 0; i < stazioni.length - 1; i++) {
      const lo = stazioni[i], hi = stazioni[i + 1], u = (lo + hi) / 2;
      let basso = z1!;
      for (const o of ostacoli) if (u >= o.lo && u <= o.hi) {
        const t = (u - o.u1) / (o.u2 - o.u1), prof = dot(o.m.p1, v) + (dot(o.m.p2, v) - dot(o.m.p1, v)) * t;
        if (prof < profondita - 0.1) basso = Math.max(basso, o.m.altezza);
      }
      if (z2 > basso && hi - lo > 0.01) out.push({ tipo: "rett", u1: lo, u2: hi, z1: basso, z2, stile: "cassonetto" });
    }
  }
  for (const l of stato.locali.filter(l => l.destinazione === "balcone" || l.destinazione === "terrazzo")) {
    l.contorno.forEach((p, i) => { const q = l.contorno[(i + 1) % l.contorno.length]; if (visibile(p, 0) || visibile(q, 0)) out.push({ tipo: "linea", a: { u: dot(p, asse), z: 0 }, b: { u: dot(q, asse), z: 0 }, stile: "solaio" }); });
  }
  return out;
}

function versoEsterno(m: Muro, locali: Locale[]): P | null {
  const l = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y);
  if (l < 1) return null;
  const n = { x: -(m.p2.y - m.p1.y) / l, y: (m.p2.x - m.p1.x) / l };
  const c = { x: (m.p1.x + m.p2.x) / 2, y: (m.p1.y + m.p2.y) / 2 };
  const prova = (s: number) => ({ x: c.x + n.x * s * (m.spessore / 2 + 15), y: c.y + n.y * s * (m.spessore / 2 + 15) });
  const dentro = (p: P) => locali.some((loc) => eAmbienteInterno(loc) && puntoNelPoligono(p, loc.contorno));
  const a = dentro(prova(1)), b = dentro(prova(-1));
  if (a && !b) return { x: -n.x, y: -n.y };
  if (b && !a) return n;
  return null; // interno (stanze da tutte e due le parti) o isolato
}

function vaniDelMuro(m: Muro, aperture: Apertura[]): Array<{ a: Apertura; da: P; a2: P }> {
  const l = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) || 1;
  const d = { x: (m.p2.x - m.p1.x) / l, y: (m.p2.y - m.p1.y) / l };
  return aperture.filter((x) => x.muroId === m.id && x.stato !== "da_demolire").map((a) => ({
    a,
    da: { x: m.p1.x + d.x * a.offset, y: m.p1.y + d.y * a.offset },
    a2: { x: m.p1.x + d.x * (a.offset + a.larghezza), y: m.p1.y + d.y * (a.offset + a.larghezza) },
  }));
}

function estensione(titolo: string, primitive: Primitiva[]): Disegno2D {
  const us: number[] = [], zs: number[] = [];
  for (const p of primitive) {
    if (p.tipo === "rett") { us.push(p.u1, p.u2); zs.push(p.z1, p.z2); }
    else if (p.tipo === "linea") { us.push(p.a.u, p.b.u); zs.push(p.a.z, p.b.z); }
    else if (p.tipo === "poligono") for (const q of p.punti) { us.push(q.u); zs.push(q.z); }
    else { us.push(p.u); if (p.ancora === "fine") us.push(p.u - p.testo.length * 11); zs.push(p.z); }
  }
  return { titolo, primitive, minU: us.length ? Math.min(...us) : 0, maxU: us.length ? Math.max(...us) : 1, minZ: zs.length ? Math.min(...zs) : 0, maxZ: zs.length ? Math.max(...zs) : 1 };
}

function vani(primitive: Primitiva[], m: Muro, aperture: Apertura[], asse: P, stileMuro: "muro" | "muro_lontano") {
  for (const v of vaniDelMuro(m, aperture)) {
    const u1 = dot(v.da, asse), u2 = dot(v.a2, asse);
    const z1 = Math.max(0, v.a.davanzale), z2 = Math.min(m.altezza, v.a.davanzale + v.a.altezza);
    if (z2 <= z1) continue;
    const lo = Math.min(u1, u2), hi = Math.max(u1, u2);
    if (hi - lo < 1) continue;
    const stile = v.a.tipo === "finestra" || v.a.tipo === "portafinestra" ? "vetro" : v.a.tipo === "porta" ? "porta" : "vano";
    primitive.push({ tipo: "rett", u1: lo, u2: hi, z1, z2: Math.min(z2, m.altezza), stile: stileMuro === "muro_lontano" ? "vano" : stile });
  }
}

/**
 * Le facce del tetto nelle coordinate della pianta (y verso nord). tetto.ts lavora con y verso il
 * basso (come il 3D): si ribalta all'andata e al ritorno. Il tetto parte dalla cima dei muri.
 */
function facceDelTetto(stato: StatoPianta, tetto: Tetto | null | undefined): Faccia[] {
  const muri = stato.muri.filter((m) => m.stato !== "da_demolire");
  if (!tetto || !muri.length) return [];
  // Si costruisce nel sistema locale dei muri: un edificio ruotato mantiene falde e colmo.
  const principale = [...muri].sort((a, b) => Math.hypot(b.p2.x - b.p1.x, b.p2.y - b.p1.y) - Math.hypot(a.p2.x - a.p1.x, a.p2.y - a.p1.y))[0];
  const angolo = Math.atan2(principale.p2.y - principale.p1.y, principale.p2.x - principale.p1.x);
  const c = Math.cos(angolo), sn = Math.sin(angolo);
  const locale = (p: P) => ({ x: p.x * c + p.y * sn, y: p.x * sn - p.y * c });
  const r = rettangoloTetto(muri.map(m => ({ a: locale(m.p1), b: locale(m.p2), spessore: m.spessore })), tetto.sporto);
  if (!r) return [];
  const h = baseTetto(tetto, Math.max(...muri.map((m) => m.altezza)));
  return facceTetto(r, h, tetto).map(f => ({ ...f, vertici: f.vertici.map(q => ({ x: q.x * c + q.y * sn, y: q.x * sn - q.y * c, z: q.z })) }));
}

/** Le facce del tetto proiettate su chi guarda, dalla più lontana (la vicina copre la lontana). */
function tettoInAlzato(facce: Faccia[], v: P, asse: P, lontano: boolean, finitura?: string): Primitiva[] {
  return facce
    .map((f) => ({ f, profondita: f.vertici.reduce((t, q) => t + dot(q, v), 0) / f.vertici.length }))
    .sort((a, b) => b.profondita - a.profondita)
    .map(({ f }): Primitiva => ({
      tipo: "poligono",
      punti: f.vertici.map((q) => ({ u: dot(q, asse), z: q.z })),
      stile: lontano ? "falda_lontana" : f.genere === "timpano" ? "timpano" : finitura === "verde" || finitura === "verde_intensivo" ? "falda_verde" : finitura === "lamiera" ? "falda_lamiera" : "falda",
    }))
    // una falda vista di taglio è una linea: non aggiunge niente
    .filter((p) => p.tipo !== "poligono" || areaUZ(p.punti) > 1);
}

const areaUZ = (pts: Array<{ u: number; z: number }>) => Math.abs(pts.reduce((t, a, i) => { const b = pts[(i + 1) % pts.length]; return t + a.u * b.z - b.u * a.z; }, 0)) / 2;

/** Il taglio delle falde è una linea: lo spessore del pacchetto non è contenuto nel modello. */
function tettoTagliato(facce: Faccia[], coord: (p: P) => number, valore: number, asse: P): Primitiva[] {
  const out: Primitiva[] = [];
  for (const f of facce) {
    if (f.genere === "timpano") continue;
    const tagli: Array<{ u: number; z: number }> = [];
    f.vertici.forEach((a, i) => {
      const b = f.vertici[(i + 1) % f.vertici.length];
      const ca = coord(a) - valore, cb = coord(b) - valore;
      if (Math.abs(ca) < 1e-7) tagli.push({ u: dot(a, asse), z: a.z });
      if (Math.abs(cb) < 1e-7) tagli.push({ u: dot(b, asse), z: b.z });
      if (Math.abs(ca - cb) < 1e-9 || ca * cb > 0) return;
      const t = ca / (ca - cb);
      const x = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      tagli.push({ u: dot(x, asse), z: a.z + (b.z - a.z) * t });
    });
    if (tagli.length < 2) continue;
    tagli.sort((p, q) => p.u - q.u);
    const [p, q] = [tagli[0], tagli[tagli.length - 1]];
    if (Math.hypot(q.u - p.u, q.z - p.z) < 1) continue;
    out.push({ tipo: "linea", a: p, b: q, stile: "taglio_tetto" });
  }
  return out;
}

/**
 * I lucernari (finestre a tetto) visti nel prospetto: solo quelli sulle falde che scendono
 * verso chi guarda (gli altri li copre il tetto). Il vetro sulla falda inclinata si vede
 * accorciato: alto quanto la sua lunghezza per il seno della pendenza.
 */
function lucernariInAlzato(stato: StatoPianta, facce: Faccia[], v: P, asse: P): Primitiva[] {
  if (!facce.length) return [];
  const out: Primitiva[] = [];
  for (const e of stato.elementi) {
    if (e.tipo !== "lucernario" || e.stato === "da_demolire") continue;
    const { x, y } = e.posizione;
    const z = quotaFalde(facce, x, y);
    if (z === null) continue;
    // pendenza della falda nel punto: verso dove sale
    const gx = ((quotaFalde(facce, x + 5, y) ?? z) - (quotaFalde(facce, x - 5, y) ?? z)) / 10;
    const gy = ((quotaFalde(facce, x, y + 5) ?? z) - (quotaFalde(facce, x, y - 5) ?? z)) / 10;
    const pend = Math.hypot(gx, gy);
    if (pend < 0.01 || gx * v.x + gy * v.y <= 0) continue;
    const largo = e.larghezza ?? 78, lungo = e.profondita ?? 118;
    const alto = (lungo * pend) / Math.sqrt(1 + pend * pend);
    const u = dot({ x, y }, asse);
    out.push({ tipo: "rett", u1: u - largo / 2, u2: u + largo / 2, z1: z - alto / 2, z2: z + alto / 2, stile: "vetro" });
  }
  return out;
}

/** Le pareti esterne che guardano chi osserva (`v` = direzione dello sguardo), dalla più lontana alla più vicina. */
function paretiVisibili(stato: StatoPianta, v: P): Muro[] {
  const muri = stato.muri.filter((m) => m.stato !== "da_demolire");
  return muri
    .map((m) => ({ m, n: versoEsterno(m, stato.locali) }))
    // senza stanze (pianta di sole pareti) si prendono tutte le pareti che guardano verso chi osserva
    .filter(({ m, n }) => (n ? dot(n, v) < -1e-7 : !stato.locali.some(eAmbienteInterno) && Math.abs(dot({ x: -(m.p2.y - m.p1.y), y: m.p2.x - m.p1.x }, v)) > 0.2))
    .map(({ m }) => ({ m, profondita: dot({ x: (m.p1.x + m.p2.x) / 2, y: (m.p1.y + m.p2.y) / 2 }, v) }))
    .sort((a, b) => b.profondita - a.profondita)
    .map(({ m }) => m);
}

/** Pareti, porte e finestre di un lato (senza tetto, terra e quote). */
function primitiveProspetto(stato: StatoPianta, v: P, asse: P, dettagli?: (m: Muro) => Primitiva[]): Primitiva[] {
  const primitive: Primitiva[] = [];
  const finiture=finitureInAlzato(stato,{asse,sguardo:v},paretiVisibili(stato,v));
  const muroFinitura=new Map((stato.superficiFiniture??[]).map(s=>[s.id,s.tipo==="parete"?s.muroId:undefined]));
  for (const m of paretiVisibili(stato, v)) {
    const u1 = dot(m.p1, asse), u2 = dot(m.p2, asse);
    const meta = proiezioneSpessore(m, asse);
    const lo = Math.min(u1, u2) - meta, hi = Math.max(u1, u2) + meta;
    primitive.push({ tipo: "rett", u1: lo, u2: hi, z1: 0, z2: m.altezza, stile: "muro" });
    primitive.push(...finiture.filter(p=>p.superficieId&&muroFinitura.get(p.superficieId)===m.id));
    vani(primitive, m, stato.aperture, asse, "muro");
    if (dettagli) primitive.push(...dettagli(m));
  }
  primitive.push(...finiture.filter(p=>p.superficieId&&!muroFinitura.get(p.superficieId)));
  return primitive;
}

/** Un prospetto: le pareti esterne viste da un lato, con porte e finestre. */
export function prospetto(stato: StatoPianta, lato: DirezioneProspetto, tetto?: Tetto | null, opzioni: OpzioniProspetto = {}): Disegno2D {
  const v = sguardoProspetto(lato, opzioni.nord);
  const asse = destra(v);
  const primitive = primitiveProspetto(stato, v, asse);
  const facce = facceDelTetto(stato, tetto);
  primitive.push(...elementiEsterni(stato, v, asse));
  primitive.push(...tettoInAlzato(facce, v, asse, false, tetto?.finitura));
  primitive.push(...lucernariInAlzato(stato, facce, v, asse));
  return conAvvisi(conTerraEQuote(titoloProspetto(lato), primitive), avvisiDati([{ stato, tetto }], opzioni.nord));
}

/** Sezione verticale lungo una linea: pareti tagliate campite, quelle oltre in alzato. */
export function sezione(stato: StatoPianta, taglio: Taglio, nome = "Sezione A-A", tetto?: Tetto | null): Disegno2D {
  return conAvvisi(conTerraEQuote(nome, primitiveSezione(stato, taglio, tetto)), avvisiDati([{ stato, tetto }], undefined, false));
}

function primitiveSezione(stato: StatoPianta, taglio: Taglio, tetto?: Tetto | null): Primitiva[] {
  const { origine, asse, sguardo: v } = riferimentoTaglio(taglio);
  const coord = (p: P) => dot({ x: p.x - origine.x, y: p.y - origine.y }, v);
  const muri = stato.muri.filter(m => m.stato !== "da_demolire");
  const out: Primitiva[] = [];
  // Le pareti di fondo vengono ritagliate al semipiano realmente oltre il taglio.
  for (const m of [...muri].sort((a, b) => coord(b.p1) + coord(b.p2) - coord(a.p1) - coord(a.p2))) {
    const c1 = coord(m.p1), c2 = coord(m.p2);
    if (Math.max(c1, c2) <= 1e-7) continue;
    const t = c1 / (c1 - c2);
    const incrocio = { x: m.p1.x + (m.p2.x - m.p1.x) * t, y: m.p1.y + (m.p2.y - m.p1.y) * t };
    const a = c1 < 0 ? incrocio : m.p1, b = c2 < 0 ? incrocio : m.p2;
    const lo = Math.min(dot(a, asse), dot(b, asse)), hi = Math.max(dot(a, asse), dot(b, asse));
    if (hi - lo < 0.01) continue;
    out.push({ tipo: "rett", u1: lo, u2: hi, z1: 0, z2: m.altezza, stile: "muro_lontano" });
    const aperture: Primitiva[] = [];
    vani(aperture, m, stato.aperture, asse, "muro_lontano");
    for (const p of aperture) if (p.tipo === "rett" && Math.min(p.u2, hi) - Math.max(p.u1, lo) > 0.01) out.push({ ...p, u1: Math.max(p.u1, lo), u2: Math.min(p.u2, hi) });
  }
  for (const m of muri) {
    // Ogni tratto di muro e vano è un solido distinto: il taglio obliquo attraversa anche le spallette.
    const l = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y);
    if (l < 0.01) continue;
    const aperture = stato.aperture.filter(a => a.muroId === m.id && a.stato !== "da_demolire");
    const stazioni = [...new Set([0, l, ...aperture.flatMap(a => [Math.max(0, Math.min(l, a.offset)), Math.max(0, Math.min(l, a.offset + a.larghezza))])])].sort((a, b) => a - b);
    for (let i = 0; i < stazioni.length - 1; i++) {
      const da = stazioni[i], a = stazioni[i + 1], centro = (da + a) / 2;
      const vaniQui = aperture.filter(v => centro > v.offset && centro < v.offset + v.larghezza);
      const zs = [...new Set([0, m.altezza, ...vaniQui.flatMap(v => [Math.max(0, Math.min(m.altezza, v.davanzale)), Math.max(0, Math.min(m.altezza, v.davanzale + v.altezza))])])].sort((a, b) => a - b);
      const poligono = rettangoloMuro(m, da, a);
      const us = intersezioneLinea(poligono, coord, asse);
      if (us.length < 2) continue;
      for (let j = 0; j < zs.length - 1; j++) {
        const z1 = zs[j], z2 = zs[j + 1], z = (z1 + z2) / 2;
        if (z2 - z1 < 0.01 || vaniQui.some(v => z > v.davanzale && z < v.davanzale + v.altezza)) continue;
        out.push({ tipo: "rett", u1: Math.min(...us), u2: Math.max(...us), z1, z2, stile: "taglio" });
      }
    }
  }
  const facce = facceDelTetto(stato, tetto);
  const fondo = facce.map(f => ({ ...f, vertici: clipSemipiano(f.vertici, coord) })).filter(f => f.vertici.length >= 3);
  out.unshift(...tettoInAlzato(fondo, v, asse, true));
  out.push(...tettoTagliato(facce, coord, 0, asse));
  out.push(...finitureInSezione(stato,origine,{asse,sguardo:v}));
  return out;
}

/** Sezione coordinata fra piani, quote globali rispetto allo zero dell'edificio. */
export function sezioneEdificio(piani: PianoProspetto[], taglio: Taglio, nome = "Sezione A-A"): Disegno2D {
  const primitive: Primitiva[] = [], etichette: Primitiva[] = [];
  for (const piano of [...piani].sort((a, b) => a.quota - b.quota)) {
    const pp = primitiveSezione(piano.stato, taglio, piano.tetto);
    primitive.push(...pp.map(p => spostaZ(p, piano.quota)));
    if (pp.length) {
      const d = estensione(nome, pp);
      etichette.push({ tipo: "testo", u: d.minU - 100, z: piano.quota + 8, testo: `${quotaM(piano.quota)} ${piano.nome}`.trim(), stile: "etichetta", ancora: "fine" });
    }
  }
  const quotato = conTerraEQuote(nome, primitive);
  return conAvvisi(estensione(nome, [...quotato.primitive, ...etichette]), avvisiDati(piani, undefined, false));
}

function conTerraEQuote(titolo: string, primitive: Primitiva[]): Disegno2D {
  const d = estensione(titolo, primitive);
  if (!primitive.length) return d;
  const out = [...primitive];
  out.push({ tipo: "linea", a: { u: d.minU - 50, z: 0 }, b: { u: d.maxU + 50, z: 0 }, stile: "terra" });
  // quota d'altezza a sinistra e larghezza sotto
  const qu = d.minU - 60;
  const basso = Math.min(0, d.minZ), altezza = d.maxZ - basso;
  out.push({ tipo: "linea", a: { u: qu, z: basso }, b: { u: qu, z: d.maxZ }, stile: "quota" });
  out.push({ tipo: "testo", u: qu - 32, z: (d.maxZ + basso) / 2, testo: `${(altezza / 100).toFixed(2).replace(".", ",")} m`, stile: "quota" });
  out.push({ tipo: "linea", a: { u: d.minU, z: basso-45 }, b: { u: d.maxU, z: basso-45 }, stile: "quota" });
  out.push({ tipo: "testo", u: (d.minU + d.maxU) / 2, z: basso-70, testo: `${((d.maxU - d.minU) / 100).toFixed(2).replace(".", ",")} m`, stile: "quota" });
  out.push({ tipo: "testo", u: d.minU, z: d.maxZ + 50, testo: titolo, stile: "titolo" });
  return estensione(titolo, out);
}

// ─── Prospetto quotato ───────────────────────────────────────────────────────

/** Un piano dell'edificio per il prospetto: `quota` = pavimento rispetto al piano terra, cm. */
export interface PianoProspetto { id: string; nome: string; quota: number; stato: StatoPianta; tetto?: Tetto | null; nord?: number }

/** I piani di una planimetria per un ambito (fatto o progetto:X); dove la proposta manca resta il fatto. */
export function pianiProspetto(doc: Planimetria, ambito: string): PianoProspetto[] {
  return [...doc.livelli].sort((a, b) => a.quota - b.quota).map((l) => ({
    id: l.id, nome: l.nome, quota: l.quota, stato: statoPerAmbito(doc, l.id, ambito) ?? l.fatto, tetto: l.tetto, nord: doc.nord,
  }));
}

export interface OpzioniTavolaProspetti extends OpzioniProspetto { tagli?: TaglioNominato[] }
/** Quattro prospetti geografici e i tagli salvati; il taglio medio è il fallback dei documenti precedenti. */
export function disegniDellaTavola(stato: StatoPianta | null | undefined, tetto?: Tetto | null, piani?: PianoProspetto[], opzioni: OpzioniTavolaProspetti = {}): Disegno2D[] {
  if (!stato) return [];
  const tutti: PianoProspetto[] = piani?.length ? piani : [{id:"corrente",nome:"",quota:0,stato,tetto,nord:opzioni.nord}];
  const muri=tutti.flatMap(p=>p.stato.muri).filter(m=>m.stato!=="da_demolire");
  if (!muri.length) return [];
  const pts=muri.flatMap(m=>[m.p1,m.p2]);
  const minX=Math.min(...pts.map(p=>p.x)),maxX=Math.max(...pts.map(p=>p.x)),minY=Math.min(...pts.map(p=>p.y)),maxY=Math.max(...pts.map(p=>p.y));
  const taglioMedio:Taglio=maxX-minX>=maxY-minY?{asse:"verticale",valore:(minX+maxX)/2}:{asse:"orizzontale",valore:(minY+maxY)/2};
  const tagli=opzioni.tagli??stato.sezioniProgetto??[{id:"sezione-a",nome:"A-A",taglio:taglioMedio}];
  return [
    ...(["sud","nord","est","ovest"] as Lato[]).map(lato=>prospettoQuotato(tutti,lato,opzioni)),
    ...tagli.map(s=>sezioneEdificio(tutti,s.taglio,`Sezione ${s.nome}`)),
  ].filter(d=>d.primitive.length>0);
}

/** I codici dell'abaco (F1, P2, PF1…) per id di apertura: il prospetto e l'abaco parlano la stessa lingua. */
function codiciAperture(stato: StatoPianta): Map<string, string> {
  const doc = { schemaVersione: 1, titolo: "", livelli: [{ id: "x", nome: "x", quota: 0, fatto: stato, proposte: [] }] } as unknown as Planimetria;
  return new Map(abacoSerramenti(doc, "x", "fatto").map((r) => [r.id, r.codice]));
}

const spostaZ = (p: Primitiva, dz: number): Primitiva => {
  if (p.tipo === "rett") return { ...p, z1: p.z1 + dz, z2: p.z2 + dz };
  if (p.tipo === "linea") return { ...p, a: { ...p.a, z: p.a.z + dz }, b: { ...p.b, z: p.b.z + dz } };
  if (p.tipo === "poligono") return { ...p, punti: p.punti.map((q) => ({ ...q, z: q.z + dz })) };
  return { ...p, z: p.z + dz };
};

const num = (cm: number) => String(Math.round(cm));
const quotaM = (cm: number) => `${cm > 0.5 ? "+" : cm < -0.5 ? "−" : "±"}${(Math.abs(cm) / 100).toFixed(2).replace(".", ",")}`;

/**
 * Segni di un serramento visto da fuori: montanti fra le ante, linee di apertura (il triangolo dei battenti,
 * il vasistas, la freccia degli scorrevoli), cassonetto sopra il vano, guide e lamelle della tapparella, persiane chiuse.
 */
function dettagliSerramento(a: Apertura, m: Muro, lo: number, hi: number, z1: number, z2: number, asse: P): Primitiva[] {
  const out: Primitiva[] = [];
  const linea = (u1: number, zz1: number, u2: number, zz2: number, stile: "montante" | "apertura" | "lamella"): void => {
    out.push({ tipo: "linea", a: { u: u1, z: zz1 }, b: { u: u2, z: zz2 }, stile });
  };
  const largo = hi - lo;
  if (a.tipo !== "varco") {
    const sistema = sistemaDi(a), ante = Math.max(1, anteDi(a));
    const passo = largo / ante;
    for (let i = 1; i < ante; i++) linea(lo + passo * i, z1, lo + passo * i, z2, "montante");
    const cerniera = a.verso?.cardine === "p2" ? (dot(m.p2, asse) >= dot(m.p1, asse) ? "destra" : "sinistra") : (dot(m.p1, asse) <= dot(m.p2, asse) ? "sinistra" : "destra");
    for (let i = 0; i < ante; i++) {
      const u0 = lo + passo * i, u1 = u0 + passo, mezzo = (z1 + z2) / 2;
      // il lato delle cerniere: le ante esterne sul loro lato, la sola anta dove dice il verso
      const asx = ante === 1 ? cerniera === "sinistra" : i < ante / 2;
      const [uc, ul] = asx ? [u0, u1] : [u1, u0];
      if (sistema === "battente" || sistema === "anta_ribalta") {
        linea(ul, z1, uc, mezzo, "apertura");
        linea(ul, z2, uc, mezzo, "apertura");
      }
      if (sistema === "anta_ribalta" || sistema === "vasistas") {
        linea(u0, z2, (u0 + u1) / 2, z1, "apertura");
        linea(u1, z2, (u0 + u1) / 2, z1, "apertura");
      }
      if (sistema === "scorrevole" || sistema === "alzante_scorrevole" || sistema === "scorrevole_scomparsa") {
        const dir = i % 2 ? -1 : 1, cx = (u0 + u1) / 2, l = Math.min(30, passo / 3);
        linea(cx - l * dir, mezzo, cx + l * dir, mezzo, "apertura");
        linea(cx + l * dir, mezzo, cx + (l - 8) * dir, mezzo + 6, "apertura");
        linea(cx + l * dir, mezzo, cx + (l - 8) * dir, mezzo - 6, "apertura");
      }
    }
  }
  const o = misureOscurante(a);
  if (o?.cassonetto) {
    const c = o.cassonetto;
    out.push(c.tipo === "esterno"
      ? { tipo: "rett", u1: lo, u2: hi, z1: z2, z2: z2 + c.altezza, stile: "cassonetto" }
      : { tipo: "rett", u1: lo, u2: hi, z1: c.tipo === "monoblocco" ? z2 - c.altezza : z2, z2: c.tipo === "monoblocco" ? z2 : z2 + c.altezza, stile: "cassonetto_nascosto" });
  }
  if (o && eAvvolgibile(o.tipo)) {
    // il telo abbassato di un terzo: lamelle, e le guide ai lati
    const top = o.cassonetto?.tipo === "monoblocco" ? z2 - o.cassonetto.altezza : z2;
    const giu = top - (top - z1) / 3, passoL = o.tipo === "veneziana" ? 9 : 6;
    for (let z = top - passoL; z > giu; z -= passoL) linea(lo + 4, z, hi - 4, z, "lamella");
    linea(lo + 4, z1, lo + 4, top, "montante");
    linea(hi - 4, z1, hi - 4, top, "montante");
  } else if (o && o.tipo === "persiana") {
    const n = Math.max(1, o.ante), pp = largo / n;
    for (let i = 0; i < n; i++) {
      out.push({ tipo: "rett", u1: lo + pp * i, u2: lo + pp * (i + 1), z1, z2, stile: "persiana" });
      for (let z = z1 + 8; z < z2 - 4; z += 8) linea(lo + pp * i + 2, z, lo + pp * (i + 1) - 2, z, "lamella");
    }
  }
  return out;
}

/** La catena di quote parziali e il totale, sotto il terreno: spalle dei vani e filo dei muri, in cm. */
function catenaOrizzontale(punti: number[], zLinea: number, minU: number, maxU: number, zRiferimento=0): Primitiva[] {
  const out: Primitiva[] = [];
  const u = [...new Set([minU, maxU, ...punti].map((x) => Math.round(x)))].sort((a, b) => a - b);
  const tick = (x: number, z: number) => out.push({ tipo: "linea", a: { u: x - 4, z: z - 4 }, b: { u: x + 4, z: z + 4 }, stile: "quota" });
  out.push({ tipo: "linea", a: { u: u[0], z: zLinea }, b: { u: u[u.length - 1], z: zLinea }, stile: "quota" });
  for (const x of u) {
    out.push({ tipo: "linea", a: { u: x, z: zRiferimento-6 }, b: { u: x, z: zLinea - 8 }, stile: "richiamo" });
    tick(x, zLinea);
  }
  for (let i = 0; i < u.length - 1; i++) {
    const l = u[i + 1] - u[i];
    if (l >= 30) out.push({ tipo: "testo", u: (u[i] + u[i + 1]) / 2, z: zLinea + 6, testo: num(l), stile: "quota" });
  }
  // totale, un gradino più giù
  const zt = zLinea - 45;
  out.push({ tipo: "linea", a: { u: u[0], z: zt }, b: { u: u[u.length - 1], z: zt }, stile: "quota" });
  for (const x of [u[0], u[u.length - 1]]) {
    out.push({ tipo: "linea", a: { u: x, z: zLinea - 8 }, b: { u: x, z: zt - 8 }, stile: "richiamo" });
    tick(x, zt);
  }
  out.push({ tipo: "testo", u: (u[0] + u[u.length - 1]) / 2, z: zt + 6, testo: num(u[u.length - 1] - u[0]), stile: "quota" });
  return out;
}

/** Quota verticale (linea con tacche e numero ruotato) tra due altezze, a una data distanza dal disegno. */
function quotaVerticale(u: number, z1: number, z2: number, testo?: string): Primitiva[] {
  const tick = (z: number): Primitiva => ({ tipo: "linea", a: { u: u - 4, z: z - 4 }, b: { u: u + 4, z: z + 4 }, stile: "quota" });
  const out: Primitiva[] = [{ tipo: "linea", a: { u, z: z1 }, b: { u, z: z2 }, stile: "quota" }, tick(z1), tick(z2)];
  if (z2 - z1 >= 20) out.push({ tipo: "testo", u: u - 6, z: (z1 + z2) / 2, testo: testo ?? num(z2 - z1), stile: "quota", ruota: true });
  return out;
}

/**
 * Prospetto quotato di tutto l'edificio da un lato: i piani uno sopra l'altro, ogni serramento col suo codice e le
 * misure, i simboli di apertura, cassonetti e oscuranti, la catena di quote orizzontali, le quote di piano e le
 * altezze dei vani. Con un piano solo è il prospetto della pianta.
 */
export function prospettoQuotato(piani: PianoProspetto[], lato: DirezioneProspetto, opzioni: OpzioniProspetto = {}): Disegno2D {
  const nord = opzioni.nord ?? piani.find(p => p.nord !== undefined)?.nord;
  const v = sguardoProspetto(lato, nord);
  const asse = destra(v);
  const ordinati = [...piani].sort((a, b) => a.quota - b.quota).filter((p) => p.stato.muri.some((m) => m.stato !== "da_demolire"));
  const primitive: Primitiva[] = [];
  const punti: number[] = [];
  const quoteVani: Array<{ u: number; z1: number; z2: number }> = [];
  const ultimo = ordinati.length - 1;
  ordinati.forEach((piano, indice) => {
    const base = piano.quota;
    const visibili = paretiVisibili(piano.stato, v);
    const codici = codiciAperture(piano.stato);
    const dettagli = new Map<string, Primitiva[]>();
    for (const m of visibili) {
      const locale: Primitiva[] = [];
      dettagli.set(m.id, locale);
      const u1 = dot(m.p1, asse), u2 = dot(m.p2, asse);
      if (indice === 0) punti.push(Math.min(u1, u2) - proiezioneSpessore(m, asse), Math.max(u1, u2) + proiezioneSpessore(m, asse));
      for (const vano of vaniDelMuro(m, piano.stato.aperture)) {
        const lo = Math.min(dot(vano.da, asse), dot(vano.a2, asse)), hi = Math.max(dot(vano.da, asse), dot(vano.a2, asse));
        if (hi - lo < 1) continue;
        const z1 = Math.max(0, vano.a.davanzale), z2 = Math.min(vano.a.davanzale + vano.a.altezza, m.altezza);
        if (z2 <= z1) continue;
        if (indice === 0) punti.push(lo, hi);
        locale.push(...dettagliSerramento(vano.a, m, lo, hi, z1, z2, asse));
        const cod = codici.get(vano.a.id);
        if (cod && hi - lo >= 40) {
          locale.push({ tipo: "testo", u: (lo + hi) / 2, z: (z1 + z2) / 2 + 14, testo: cod, stile: "etichetta" });
          if (hi - lo >= 80 && z2 - z1 >= 60) locale.push({ tipo: "testo", u: (lo + hi) / 2, z: (z1 + z2) / 2 - 14, testo: `${num(vano.a.larghezza)}×${num(vano.a.altezza)}`, stile: "etichetta" });
        }
        if (vano.a.tipo !== "varco" && !quoteVani.some((q) => Math.abs(q.z1 - (base + z1)) < 1 && Math.abs(q.z2 - (base + z2)) < 1)) quoteVani.push({ u: hi, z1: base + z1, z2: base + z2 });
      }
    }
    const locale = primitiveProspetto(piano.stato, v, asse, m => dettagli.get(m.id) ?? []).map(p => p.tipo === "rett" && p.stile === "porta" ? { ...p, stile: "porta_chiusa" as const } : p);
    locale.push(...elementiEsterni(piano.stato, v, asse));
    primitive.push(...locale.map((p) => spostaZ(p, base)));
    if (indice === ultimo) {
      const facce = facceDelTetto(piano.stato, piano.tetto).map((f) => ({ ...f }));
      primitive.push(...[...tettoInAlzato(facce, v, asse, false, piano.tetto?.finitura), ...lucernariInAlzato(piano.stato, facce, v, asse)].map((p) => spostaZ(p, base)));
    }
  });
  if (!primitive.length) return estensione(titoloProspetto(lato), []);

  const base = estensione(titoloProspetto(lato), primitive);
  const out = [...primitive];
  // terreno e catena di quote
  out.push({ tipo: "linea", a: { u: base.minU - 50, z: 0 }, b: { u: base.maxU + 50, z: 0 }, stile: "terra" });
  const baseQuote=Math.min(0,base.minZ);
  out.push(...catenaOrizzontale(punti, baseQuote-45, base.minU, base.maxU,baseQuote));
  // quote di piano e altezze a sinistra: una catena fra le quote dei solai e il totale
  const quotaU = base.minU - 60;
  const quotaMinima = Math.min(0, ...ordinati.map(p => p.quota));
  const livelli = [...new Set([0, ...ordinati.map((p) => Math.round(p.quota)), Math.round(base.maxZ)])].sort((a, b) => a - b);
  for (let i = 0; i < livelli.length - 1; i++) out.push(...quotaVerticale(quotaU, livelli[i], livelli[i + 1]));
  out.push(...quotaVerticale(quotaU - 45, quotaMinima, Math.round(base.maxZ)));
  for (const z of livelli) {
    out.push({ tipo: "linea", a: { u: quotaU - 49, z }, b: { u: base.minU - 4, z }, stile: "richiamo" });
  }
  for (const piano of ordinati) {
    out.push({ tipo: "linea", a: { u: base.minU - 4, z: piano.quota }, b: { u: base.minU - 40, z: piano.quota }, stile: "terra" });
    out.push({ tipo: "testo", u: base.minU - 115, z: piano.quota + 6, testo: `${quotaM(piano.quota)} ${piano.nome}`.trim(), stile: "etichetta", ancora: "fine" });
  }
  out.push({ tipo: "testo", u: base.minU - 115, z: Math.round(base.maxZ) + 6, testo: quotaM(Math.round(base.maxZ)), stile: "etichetta", ancora: "fine" });
  // altezze dei vani a destra: davanzale, luce, architrave
  const quotaD = base.maxU + 60;
  const ordine = [...quoteVani].sort((a, b) => a.z1 - b.z1 || a.z2 - b.z2);
  const alte = [...new Set(ordine.flatMap((q) => [Math.round(q.z1), Math.round(q.z2)]))].sort((a, b) => a - b);
  if (alte.length) {
    const stack = [0, ...alte];
    for (let i = 0; i < stack.length - 1; i++) if (stack[i + 1] > stack[i]) out.push(...quotaVerticale(quotaD, stack[i], stack[i + 1]));
    for (const z of stack) out.push({ tipo: "linea", a: { u: base.maxU + 4, z }, b: { u: quotaD + 4, z }, stile: "richiamo" });
  }
  out.push({ tipo: "testo", u: base.minU, z: base.maxZ + 50, testo: ordinati.length > 1 ? `${titoloProspetto(lato)} · tutto l'edificio` : titoloProspetto(lato), stile: "titolo" });
  return conAvvisi(estensione(titoloProspetto(lato), out), avvisiDati(ordinati, nord));
}

// ─── Uscite ──────────────────────────────────────────────────────────────────

/** Stesso aspetto per ante, oscuranti e coperture nell'anteprima e nel PDF. */
export const STILE_DISEGNO: Record<string, { fill: string; stroke: string; width: number; dash?: string }> = {
  finitura: { fill: "#e7e5df", stroke: "#64748b", width: 0 },
  strato_finitura: { fill: "#d6c5a5", stroke: "#475569", width: 0.2 },
  profilo_finitura: { fill: "none", stroke: "#78716c", width: 0.2 },
  muro: { fill: "#ffffff", stroke: "#0f172a", width: 0.5 },
  muro_lontano: { fill: "#f8fafc", stroke: "#94a3b8", width: 0.3 },
  taglio: { fill: "#1e293b", stroke: "#0f172a", width: 0.5 },
  vano: { fill: "#ffffff", stroke: "#64748b", width: 0.3 },
  vetro: { fill: "#e0f2fe", stroke: "#0f172a", width: 0.35 },
  porta: { fill: "#f1f5f9", stroke: "#0f172a", width: 0.35 },
  porta_chiusa: { fill: "#f1f5f9", stroke: "#0f172a", width: 0.35 },
  terra: { fill: "none", stroke: "#0f172a", width: 0.7 },
  quota: { fill: "none", stroke: "#0f766e", width: 0.25 },
  solaio: { fill: "none", stroke: "#475569", width: 0.35, dash: "2 1.5" },
  richiamo: { fill: "none", stroke: "#0f766e", width: 0.15 },
  montante: { fill: "none", stroke: "#0f172a", width: 0.3 },
  apertura: { fill: "none", stroke: "#475569", width: 0.2, dash: "1.4 1" },
  lamella: { fill: "none", stroke: "#94a3b8", width: 0.15 },
  cassonetto: { fill: "#e5e7eb", stroke: "#0f172a", width: 0.35 },
  cassonetto_nascosto: { fill: "none", stroke: "#64748b", width: 0.25, dash: "1.6 1" },
  persiana: { fill: "#dfe6d6", stroke: "#0f172a", width: 0.3 },
  falda_verde: { fill: "#b9d39a", stroke: "#0f172a", width: 0.4 },
  falda_lamiera: { fill: "#cfd4d8", stroke: "#0f172a", width: 0.4 },
  falda: { fill: "#e7d3c4", stroke: "#0f172a", width: 0.4 },
  timpano: { fill: "#ffffff", stroke: "#0f172a", width: 0.5 },
  falda_lontana: { fill: "#f8fafc", stroke: "#94a3b8", width: 0.3 },
  taglio_tetto: { fill: "#1e293b", stroke: "#0f172a", width: 0.5 },
};

/** SVG in scala (1:scala), con larghezza e altezza in mm veri. */
export function disegnoInSvg(d: Disegno2D, scala = 50): { svg: string; larghezzaMm: number; altezzaMm: number } {
  const k = 10 / scala; // cm → mm
  const margine = 12;
  const w = (d.maxU - d.minU) * k + margine * 2;
  const h = (d.maxZ - d.minZ) * k + margine * 2;
  const X = (u: number) => (u - d.minU) * k + margine;
  const Y = (z: number) => (d.maxZ - z) * k + margine;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const parti: string[] = [`<rect width="${w}" height="${h}" fill="#ffffff"/>`];
  for (const p of d.primitive) {
    const st = STILE_DISEGNO[p.stile] ?? STILE_DISEGNO.muro;
    const fill = p.colore && /^#[0-9a-f]{6}$/i.test(p.colore) ? p.colore : st.fill;
    if (p.tipo === "rett") {
      parti.push(`<rect x="${X(p.u1).toFixed(2)}" y="${Y(p.z2).toFixed(2)}" width="${((p.u2 - p.u1) * k).toFixed(2)}" height="${((p.z2 - p.z1) * k).toFixed(2)}" fill="${fill}" stroke="${st.stroke}" stroke-width="${st.width}"/>`);
      if (p.stile === "porta") parti.push(`<line x1="${X(p.u1)}" y1="${Y(p.z2)}" x2="${X((p.u1 + p.u2) / 2)}" y2="${Y(p.z1)}" stroke="#94a3b8" stroke-width="0.2"/>`);
    } else if (p.tipo === "poligono") {
      parti.push(`<polygon points="${p.punti.map((q) => `${X(q.u).toFixed(2)},${Y(q.z).toFixed(2)}`).join(" ")}" fill="${fill}" stroke="${st.stroke}" stroke-width="${st.width}"/>`);
    } else if (p.tipo === "linea") {
      parti.push(`<line x1="${X(p.a.u).toFixed(2)}" y1="${Y(p.a.z).toFixed(2)}" x2="${X(p.b.u).toFixed(2)}" y2="${Y(p.b.z).toFixed(2)}" stroke="${st.stroke}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""}/>`);
    } else {
      const titolo = p.stile === "titolo", etichetta = p.stile === "etichetta";
      const x = X(p.u).toFixed(2), y = Y(p.z).toFixed(2);
      parti.push(`<text x="${x}" y="${y}"${p.ruota ? ` transform="rotate(-90 ${x} ${y})"` : ""} font-family="Helvetica, Arial, sans-serif" font-size="${titolo ? 4.2 : etichetta ? 2.1 : 2.6}" font-weight="${titolo ? 700 : 500}" fill="${titolo || etichetta ? "#0f172a" : "#0f766e"}" text-anchor="${titolo || p.ancora === "inizio" ? "start" : p.ancora === "fine" ? "end" : "middle"}">${esc(p.testo)}</text>`);
    }
  }
  parti.push(`<text x="${w - margine}" y="${h - 4}" font-family="Helvetica, Arial, sans-serif" font-size="2.6" fill="#64748b" text-anchor="end">Scala 1:${scala}</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w.toFixed(1)}mm" height="${h.toFixed(1)}mm" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}">${parti.join("")}</svg>`;
  return { svg, larghezzaMm: w, altezzaMm: h };
}

/** DXF in centimetri, a layer (PROSPETTO, TAGLIO, APERTURE, QUOTE, TESTI). */
export function disegnoInDxf(d: Disegno2D): Uint8Array {
  const m = new MotoreDxfR12();
  const LAYER: Record<string, string> = { finitura:"FINITURE",strato_finitura:"STRATI",profilo_finitura:"FINITURE",muro: "PROSPETTO", muro_lontano: "OLTRE", taglio: "TAGLIO", vano: "APERTURE", vetro: "APERTURE", porta: "APERTURE", terra: "PROSPETTO", quota: "QUOTE", solaio: "OLTRE", falda: "TETTO", falda_verde: "TETTO", falda_lamiera: "TETTO", timpano: "TETTO", falda_lontana: "OLTRE", taglio_tetto: "TAGLIO", porta_chiusa: "APERTURE", richiamo: "QUOTE", montante: "APERTURE", apertura: "APERTURE", lamella: "APERTURE", cassonetto: "APERTURE", cassonetto_nascosto: "APERTURE", persiana: "APERTURE" };
  m.layer({ nome: "PROSPETTO", colore: 7 });
  m.layer({ nome: "OLTRE", colore: 8 });
  m.layer({ nome: "TAGLIO", colore: 7 });
  m.layer({ nome: "APERTURE", colore: 4 });
  m.layer({ nome: "QUOTE", colore: 3 });
  m.layer({ nome: "TESTI", colore: 7 });
  m.layer({ nome: "TETTO", colore: 1 });
  m.layer({ nome: "FINITURE", colore: 8 });
  m.layer({ nome: "STRATI", colore: 6 });
  for (const p of d.primitive) {
    if (p.tipo === "rett") {
      const pts = [{ x: p.u1, y: p.z1 }, { x: p.u2, y: p.z1 }, { x: p.u2, y: p.z2 }, { x: p.u1, y: p.z2 }];
      if (p.stile === "taglio") m.pieno(LAYER.taglio, pts);
      m.polilinea(LAYER[p.stile] ?? "PROSPETTO", pts, true);
    } else if (p.tipo === "poligono") {
      const pts = p.punti.map((q) => ({ x: q.u, y: q.z }));
      if (p.stile === "taglio_tetto") m.pieno(LAYER.taglio, pts);
      m.polilinea(LAYER[p.stile] ?? "TETTO", pts, true);
    } else if (p.tipo === "linea") {
      m.linea(LAYER[p.stile] ?? "PROSPETTO", { x: p.a.u, y: p.a.z }, { x: p.b.u, y: p.b.z });
    } else {
      m.testo(p.stile === "quota" ? "QUOTE" : "TESTI", { x: p.u, y: p.z }, p.testo, p.stile === "titolo" ? 25 : p.stile === "etichetta" ? 11 : 15, { orizzontale: p.stile === "titolo" || p.ancora === "inizio" ? "sinistra" : p.ancora === "fine" ? "destra" : "centro", ...(p.ruota ? { rotazione: 90 } : {}) });
    }
  }
  return m.chiudi();
}
