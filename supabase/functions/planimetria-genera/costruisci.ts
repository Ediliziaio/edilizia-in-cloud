// Dalla descrizione del modello di visione (rispostaAI.ts) alla planimetria del
// modello della fase 1 (shared/planimetrie/modello.ts): scala, muri ricavati
// dai contorni dei locali, aperture appoggiate ai muri, origine di ogni misura.
//
// Regola del founder: niente misure inventate presentate come vere. Qui si
// decide l'origine:
//   · da_documento — la scala viene da una quota o da una superficie scritta
//     sul disegno, oppure il locale dello schizzo ha le sue misure scritte;
//   · stimata — scala presa dalle porte (80 cm), schizzo senza misure,
//     descrizione a parole, spessori e altezze di default;
//   · rilevata — solo quando una persona conferma (applicaMisuraUtente).
//
// Si lavora con y verso il basso, come nell'immagine; il documento finale ha
// y verso l'alto (convenzione del modello) e si capovolge alla fine.

import {
  VERSIONE_SCHEMA,
  type Apertura, type AreaEsterna, type CampoMisura, type Destinazione, type Elemento, type Locale, type Muro, type Origine, type OrigineMisure, type Planimetria, type Punto, type Quota, type Verso,
} from "../../../shared/planimetrie/modello.ts";
import { intersezioneAssi } from "../../../shared/planimetrie/geometria.ts";
import { ricalibraIngombro } from "../../../shared/planimetrie/ricalibraIngombro.ts";
import { ARREDI_CATALOGO } from "../../../shared/planimetrie/catalogoArredi.ts";
import { PUNTI_RILIEVO } from "../../../shared/planimetrie/puntiRilievo.ts";
import type { Coppia, LocaleAI, RispostaAI } from "./rispostaAI.ts";
import type { IngressoGenerazione, InfoGenerazione, PiantaGenerata, ScalaPianta } from "./generazione.ts";
import { area, distanza, mediana, proiezione, puntoDentro } from "./geometria.ts";
import { controllaSuperfici } from "./pulizia.ts";

export interface OpzioniCostruzione {
  ingresso: IngressoGenerazione;
  /** Dimensioni dell'immagine in pixel (o del foglio del PDF in punti): servono a non deformarla. */
  larghezzaImmagine?: number | null;
  altezzaImmagine?: number | null;
  sorgentePath?: string | null;
  titolo?: string;
  /** Più piani sullo stesso foglio: la scala è una sola, si stima su tutto il foglio. */
  scalaForzata?: Stima | null;
}

/** Due facce entro questa distanza sono lo stesso muro (cm). */
const TOLLERANZA_MURO = 35;
const SPESSORE_ESTERNO = 30;
const SPESSORE_INTERNO = 10;
const ALTEZZA_LOCALE = 270;
const LARGHEZZA_PORTA = 80;
/** Capannoni e magazzini arrivano a 12–15 m sotto trave. */
const ALTEZZA_MASSIMA_M = 15;
const ALTEZZE_APERTURA: Record<Apertura["tipo"], { h: number; davanzale: number }> = {
  porta: { h: 210, davanzale: 0 },
  finestra: { h: 140, davanzale: 90 },
  portafinestra: { h: 230, davanzale: 0 },
  varco: { h: 210, davanzale: 0 },
};

/** Sopra una finestra restano almeno architrave e cassonetto. */
const SPAZIO_SOPRA_FINESTRA = 20;
/** Un punto impianto più lontano di così da ogni parete non si sa dove metterlo (cm). */
const DISTANZA_MASSIMA_PUNTO = 60;

const arr = (v: number) => Math.round(v * 10) / 10;

/**
 * Quanto si possono correggere i lati per far tornare i muri (cm). Una pianta ricalcata da
 * un'immagine ha coordinate approssimate e si raddrizza; uno schizzo quotato o un rilievo no:
 * lì 200 e 215 sono due misure, e la media delle due è un bagno che non esiste.
 */
const SCARTO_MISURATO = 1;

// ── Scala ────────────────────────────────────────────────────────────────────

export interface Stima {
  cm_per_unita: number;
  metodo: ScalaPianta["metodo"];
  concordi: number;
}

function concordiConMediana(valori: number[]): number[] {
  const med = mediana(valori);
  return valori.filter((v) => Math.abs(v - med) / med <= 0.12);
}

export function stimaScala(r: RispostaAI, conv: (c: Coppia) => Punto): Stima | null {
  const daQuote = r.quote
    .map((q) => {
      const d = distanza(conv(q.da), conv(q.a));
      return d > 0 ? (q.valore_m * 100) / d : NaN;
    })
    .filter((v) => Number.isFinite(v) && v > 0);
  if (!daQuote.length) {
    for (const a of r.aperture) {
      const d = distanza(conv(a.da), conv(a.a));
      if (a.quotaScritta && d > 0) daQuote.push(a.quotaScritta.larghezza / d);
    }
  }
  if (daQuote.length) {
    const buone = concordiConMediana(daQuote);
    if (buone.length) return { cm_per_unita: mediana(buone), metodo: "quota_letta", concordi: buone.length };
  }
  const daSuperfici = r.locali
    .filter((l) => l.superficie_scritta_mq && l.contorno.length >= 3)
    .map((l) => Math.sqrt((l.superficie_scritta_mq! * 10_000) / area(l.contorno.map(conv))))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (daSuperfici.length) {
    const buone = concordiConMediana(daSuperfici);
    if (buone.length) return { cm_per_unita: mediana(buone), metodo: "superficie_letta", concordi: buone.length };
  }
  const porte = r.aperture
    .filter((a) => a.tipo === "porta")
    .map((a) => distanza(conv(a.da), conv(a.a)))
    .filter((d) => d > 0);
  if (porte.length) {
    // le porte molto più strette delle altre sono letture sbagliate
    const med = mediana(porte);
    return { cm_per_unita: LARGHEZZA_PORTA / mediana(porte.filter((d) => d > med * 0.6)), metodo: "porte", concordi: 0 };
  }
  return null;
}

// ── Muri dai contorni dei locali ─────────────────────────────────────────────

interface Faccia {
  /** 0 = orizzontale (y costante), 1 = verticale (x costante). */
  asse: 0 | 1;
  quota: number;
  da: number;
  a: number;
  /** +1 se il locale sta dalla parte delle coordinate crescenti. */
  lato: 1 | -1;
  locale: number;
  vertice: number;
  /** Vertici del contorno ai due estremi da–a, prima degli allineamenti. */
  verticeDa: number;
  verticeA: number;
}

function facceDiLocale(contorno: Punto[], locale: number, misurato = false): { facce: Faccia[]; oblique: Array<[Punto, Punto]> } {
  const facce: Faccia[] = [];
  const oblique: Array<[Punto, Punto]> = [];
  for (let i = 0; i < contorno.length; i++) {
    const a = contorno[i];
    const b = contorno[(i + 1) % contorno.length];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx < 1 && dy < 1) continue;
    const mezzo = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (misurato ? dy <= SCARTO_MISURATO && dx > dy : dy <= dx * 0.09) {
      const lato = puntoDentro({ x: mezzo.x, y: mezzo.y + 2 }, contorno) ? 1 : -1;
      facce.push({ asse: 0, quota: mezzo.y, da: Math.min(a.x, b.x), a: Math.max(a.x, b.x), lato, locale, vertice: i, verticeDa: a.x <= b.x ? i : (i + 1) % contorno.length, verticeA: a.x <= b.x ? (i + 1) % contorno.length : i });
    } else if (misurato ? dx <= SCARTO_MISURATO : dx <= dy * 0.09) {
      const lato = puntoDentro({ x: mezzo.x + 2, y: mezzo.y }, contorno) ? 1 : -1;
      facce.push({ asse: 1, quota: mezzo.x, da: Math.min(a.y, b.y), a: Math.max(a.y, b.y), lato, locale, vertice: i, verticeDa: a.y <= b.y ? i : (i + 1) % contorno.length, verticeA: a.y <= b.y ? (i + 1) % contorno.length : i });
    } else {
      oblique.push([a, b]);
    }
  }
  return { facce, oblique };
}

/** Gruppi di facce parallele, vicine e affiancate: diventano un muro ciascuno. */
function raggruppa(facce: Faccia[], misurato = false): Faccia[][] {
  const padre = facce.map((_, i) => i);
  const trova = (i: number): number => (padre[i] === i ? i : (padre[i] = trova(padre[i])));
  for (let i = 0; i < facce.length; i++) {
    for (let j = i + 1; j < facce.length; j++) {
      const f = facce[i];
      const g = facce[j];
      if (f.asse !== g.asse || Math.abs(f.quota - g.quota) > TOLLERANZA_MURO) continue;
      const sovrapp = Math.min(f.a, g.a) - Math.max(f.da, g.da);
      // Due facce opposte dello stesso locale con il locale in mezzo sono i fianchi di una nicchia, non un muro.
      if (f.locale === g.locale && f.lato !== g.lato && (f.lato === 1 ? f.quota - g.quota : g.quota - f.quota) <= 0) continue;
      // Stessa parte: si uniscono solo se si toccano in fila. Parti opposte: se si affiancano davvero.
      if (f.lato === g.lato ? sovrapp > -TOLLERANZA_MURO / 2 && (misurato ? Math.abs(f.quota - g.quota) <= SCARTO_MISURATO : Math.abs(f.quota - g.quota) < 12) : sovrapp > 20) {
        padre[trova(i)] = trova(j);
      }
    }
  }
  const gruppi = new Map<number, Faccia[]>();
  facce.forEach((f, i) => {
    const r = trova(i);
    gruppi.set(r, [...(gruppi.get(r) ?? []), f]);
  });
  return [...gruppi.values()];
}

/**
 * Due bagni profondi 250 e 242 con la stessa stanza dietro finiscono in un gruppo solo: la stanza
 * comune li tiene insieme. Un muro unico starebbe alla media; qui se ne fa uno per ogni tratto in cui
 * le facce hanno la stessa quota.
 */
function dividiPerQuota(gruppo: Faccia[]): Faccia[][] {
  const discorde = ([1, -1] as const).some((lato) => {
    const q = gruppo.filter((f) => f.lato === lato).map((f) => f.quota);
    return q.length > 1 && Math.max(...q) - Math.min(...q) > SCARTO_MISURATO;
  });
  if (!discorde) return [gruppo];
  const tagli = [...new Set(gruppo.flatMap((f) => [f.da, f.a]))].sort((x, y) => x - y);
  const tratti: Array<{ da: number; a: number; facce: Faccia[] }> = [];
  for (let i = 0; i + 1 < tagli.length; i++) {
    const [da, a] = [tagli[i], tagli[i + 1]];
    if (a - da < 0.01) continue;
    const facce = gruppo.filter((f) => f.da <= da + 0.01 && f.a >= a - 0.01);
    const prima = tratti[tratti.length - 1];
    if (!facce.length) continue;
    const uguali = !!prima && prima.a >= da - 0.01 && ([1, -1] as const).every((lato) => {
      const x = prima.facce.filter((f) => f.lato === lato), y = facce.filter((f) => f.lato === lato);
      return !x.length === !y.length && x.every((f) => y.every((g) => Math.abs(f.quota - g.quota) <= SCARTO_MISURATO));
    });
    // Il tratto corto fra due stanze è lo spessore del muro che le divide: resta col muro accanto.
    if (prima && (uguali || (a - da < TOLLERANZA_MURO && prima.a >= da - 0.01 && facce.every((f) => prima.facce.includes(f))))) {
      prima.a = a;
      prima.facce = [...new Set([...prima.facce, ...facce])];
    } else tratti.push({ da, a, facce });
  }
  // Ogni tratto porta con sé solo il suo pezzo di faccia; il vertice resta dove la faccia finisce davvero.
  return tratti.map((t) => t.facce.map((f) => ({
    ...f, da: Math.max(f.da, t.da), a: Math.min(f.a, t.a),
    verticeDa: f.da >= t.da - 0.01 ? f.verticeDa : -1, verticeA: f.a <= t.a + 0.01 ? f.verticeA : -1,
  })));
}

interface MuroGrezzo {
  asse: 0 | 1 | null;
  p1: Punto;
  p2: Punto;
  spessore: number;
  esterno: boolean;
  facce: Faccia[];
}

function muroDaGruppo(gruppo: Faccia[]): MuroGrezzo {
  const asse = gruppo[0].asse;
  const piu = gruppo.filter((f) => f.lato === 1);
  const meno = gruppo.filter((f) => f.lato === -1);
  const media = (fs: Faccia[]) => fs.reduce((s, f) => s + f.quota * (f.a - f.da), 0) / fs.reduce((s, f) => s + (f.a - f.da), 0);
  let quota: number;
  let spessore: number;
  let esterno = false;
  if (piu.length && meno.length) {
    // Locali da tutte e due le parti: le facce sono i due fili del muro.
    const qPiu = media(piu);
    const qMeno = media(meno);
    const gap = qPiu - qMeno;
    spessore = gap >= 4 ? Math.min(50, Math.max(8, gap)) : SPESSORE_INTERNO;
    quota = (qPiu + qMeno) / 2;
  } else {
    // Locali da una parte sola: muro di perimetro, l'asse sta fuori dal locale.
    esterno = true;
    spessore = SPESSORE_ESTERNO;
    const lato = piu.length ? 1 : -1;
    quota = media(gruppo) - (lato * spessore) / 2;
  }
  spessore = Math.round(spessore);
  const da = Math.min(...gruppo.map((f) => f.da));
  const a = Math.max(...gruppo.map((f) => f.a));
  const p1 = asse === 0 ? { x: da, y: quota } : { x: quota, y: da };
  const p2 = asse === 0 ? { x: a, y: quota } : { x: quota, y: a };
  return { asse, p1, p2, spessore, esterno, facce: gruppo };
}

/** Chiude ogni angolo con il muro che condivide il vertice originale del locale.
 * La sola vicinanza non basta: in un rientro corto aggancerebbe entrambi i capi
 * alla stessa parete, cancellando il rientro. */
function chiudiAngoli(muri: MuroGrezzo[]): void {
  const estremi = new Map(muri.map((w) => [w, [{ ...w.p1 }, { ...w.p2 }]]));
  for (const w of muri) {
    if (w.asse === null) continue;
    const k = w.asse === 0 ? "x" : "y";
    const q = w.asse === 0 ? "y" : "x";
    for (const estremo of [w.p1, w.p2]) {
      const vertici = w.facce.flatMap((f) => [
        ...(Math.abs(f.da - estremo[k]) < 0.01 ? [{ locale: f.locale, vertice: f.verticeDa }] : []),
        ...(Math.abs(f.a - estremo[k]) < 0.01 ? [{ locale: f.locale, vertice: f.verticeA }] : []),
      ]);
      const adiacenti = muri.filter((v) => v.asse !== null && v.asse !== w.asse && v.facce.some((f) => vertici.some((p) => p.locale === f.locale && (p.vertice === f.verticeDa || p.vertice === f.verticeA))));
      let migliore: number | null = null;
      for (const v of adiacenti.length ? adiacenti : muri) {
        if (v.asse === null || v.asse === w.asse) continue;
        const [v1, v2] = estremi.get(v)!;
        const posV = v.p1[k];
        const daV = Math.min(v1[q], v2[q]) - TOLLERANZA_MURO;
        const aV = Math.max(v1[q], v2[q]) + TOLLERANZA_MURO;
        const d = Math.abs(posV - estremo[k]);
        if (d <= TOLLERANZA_MURO + v.spessore / 2 && w.p1[q] >= daV && w.p1[q] <= aV && (migliore === null || d < Math.abs(migliore - estremo[k]))) {
          migliore = posV;
        }
      }
      if (migliore !== null) estremo[k] = migliore;
    }
  }
}

/** Un lato quasi dritto (pendenza fino al 9%): è una parete normale, solo fuori squadra. */
const quasiDritta = (a: Punto, b: Punto) => {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  return Math.min(dx, dy) <= Math.max(dx, dy) * 0.09;
};
const fuoriSquadra = (a: Punto, b: Punto) => quasiDritta(a, b) && Math.min(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) > SCARTO_MISURATO;

/** Le pareti fuori squadra hanno spessore e angoli come le altre: l'asse sta fuori dal locale e si chiude su quelle accanto. */
function aggiungiFuoriSquadra(contorni: Punto[][], muri: MuroGrezzo[]): void {
  interface Storto { muro: MuroGrezzo; locale: number; da: number; a: number }
  const storti: Storto[] = [];
  contorni.forEach((c, locale) => c.forEach((a, i) => {
    const b = c[(i + 1) % c.length];
    if (!fuoriSquadra(a, b)) return;
    const l = distanza(a, b);
    let n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
    const mezzo = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (puntoDentro({ x: mezzo.x + n.x * 2, y: mezzo.y + n.y * 2 }, c)) n = { x: -n.x, y: -n.y };
    const esterno = !contorni.some((o, j) => j !== locale && puntoDentro({ x: mezzo.x + n.x * 20, y: mezzo.y + n.y * 20 }, o));
    const spessore = esterno ? SPESSORE_ESTERNO : SPESSORE_INTERNO;
    const p = (v: Punto) => ({ x: v.x + n.x * spessore / 2, y: v.y + n.y * spessore / 2 });
    const [p1, p2] = [p(a), p(b)];
    // Fra due stanze la stessa parete arriva due volte.
    if (muri.some((w) => distanza(w.p1, w.p2) > 0 && proiezione(p1, w.p1, w.p2).distanza < SPESSORE_INTERNO && proiezione(p2, w.p1, w.p2).distanza < SPESSORE_INTERNO)) return;
    const muro: MuroGrezzo = { asse: null, p1, p2, spessore, esterno, facce: [] };
    muri.push(muro);
    storti.push({ muro, locale, da: i, a: (i + 1) % c.length });
  }));
  for (const s of storti) for (const [capo, vertice] of [["p1", s.da], ["p2", s.a]] as const) {
    const accanto = storti.find((o) => o !== s && o.locale === s.locale && (o.da === vertice || o.a === vertice))?.muro
      ?? muri.find((w) => w.facce.some((f) => f.locale === s.locale && (f.verticeDa === vertice || f.verticeA === vertice)));
    const angolo = accanto && intersezioneAssi(s.muro, accanto)?.punto;
    if (!accanto || !angolo || distanza(angolo, s.muro[capo]) > TOLLERANZA_MURO * 1.5) continue;
    s.muro[capo] = angolo;
    const vicino = distanza(accanto.p1, angolo) <= distanza(accanto.p2, angolo) ? "p1" : "p2";
    // Il capo si sposta solo se è quell'angolo: un muro che prosegue oltre resta intero.
    if (distanza(accanto[vicino], angolo) <= TOLLERANZA_MURO * 1.5) accanto[vicino] = { ...angolo };
  }
}

/** Porta i lati dei locali sul filo del loro muro: la pianta torna coerente. */
function allineaLocali(contorni: Punto[][], muri: MuroGrezzo[], scarto = 0): void {
  for (const w of muri) {
    if (w.asse === null) continue;
    const quota = w.asse === 0 ? w.p1.y : w.p1.x;
    const k = w.asse === 0 ? "y" : "x";
    for (const f of w.facce) {
      const filo = quota + (f.lato * w.spessore) / 2;
      const c = contorni[f.locale];
      // La misura scritta resta com'è: un millimetro di scarto lo assorbe il muro.
      if (Math.abs(f.quota - filo) <= scarto) continue;
      c[f.vertice][k] = filo;
      c[(f.vertice + 1) % c.length][k] = filo;
    }
  }
}

/**
 * Schizzo, descrizione e sopralluogo danno stanze che si TOCCANO (le misure
 * sono nette, i muri ignorati). Per non rimpicciolirle, dove due stanze si
 * toccano si apre lo spazio di un tramezzo e si sposta di 10 cm tutto quello
 * che sta oltre: le superfici restano quelle scritte.
 */
function separaStanzeAccostate(contorni: Punto[][]): void {
  const facce = contorni.flatMap((c, i) => facceDiLocale(c, i, true).facce);
  for (const asse of [0, 1] as const) {
    const k = asse === 0 ? "y" : "x";
    // Lo spazio di una parete riguarda solo le stanze che la condividono.
    // Spostare ogni vertice oltre una linea allungava anche stanze lontane:
    // ad esempio un soggiorno 5×4 diventava 5,10×4 per una parete del bagno.
    const dopo = contorni.map(() => new Set<number>());
    for (const g of raggruppa(facce.filter((f) => f.asse === asse), true)) {
      const piu = g.filter((f) => f.lato === 1);
      const meno = g.filter((f) => f.lato === -1);
      if (!piu.length || !meno.length) continue;
      for (const a of meno) for (const b of piu) {
        if (Math.abs(a.quota - b.quota) < 4 && a.locale !== b.locale && Math.min(a.a, b.a) - Math.max(a.da, b.da) > 20) dopo[a.locale].add(b.locale);
      }
    }
    const ingressi = contorni.map(() => 0);
    for (const vicini of dopo) for (const i of vicini) ingressi[i]++;
    const coda = ingressi.flatMap((n, i) => n === 0 ? [i] : []);
    const sposta = contorni.map(() => 0);
    const visitati = new Set<number>();
    for (let j = 0; j < coda.length; j++) {
      const i = coda[j]; visitati.add(i);
      for (const vicino of dopo[i]) {
        sposta[vicino] = Math.max(sposta[vicino], sposta[i] + SPESSORE_INTERNO);
        if (--ingressi[vicino] === 0) coda.push(vicino);
      }
    }
    contorni.forEach((c, i) => { if (visitati.has(i)) for (const p of c) p[k] += sposta[i]; });
  }
}

// ── Costruzione ──────────────────────────────────────────────────────────────

export class ErroreCostruzione extends Error {
  codice: "non_leggibile" | "nessun_locale";
  constructor(codice: "non_leggibile" | "nessun_locale", messaggio: string) {
    super(messaggio);
    this.codice = codice;
  }
}

/** Origine dell'oggetto + le sole misure che se ne discostano. */
function origini(origine: Origine, misure: OrigineMisure): { origine: Origine; origineMisure?: OrigineMisure } {
  const diverse = Object.fromEntries(Object.entries(misure).filter(([, o]) => o !== origine)) as OrigineMisure;
  return Object.keys(diverse).length ? { origine, origineMisure: diverse } : { origine };
}

/** Verifica che i quattro angoli descrivano lo stesso ingombro del riquadro.
 * Il controllo avviene in centimetri dopo aver ripristinato le proporzioni della foto. */
function ingombroOrientato(punti: Punto[], a: Punto, b: Punto) {
  const lati = punti.map((p, i) => ({ x: punti[(i + 1) % 4].x - p.x, y: punti[(i + 1) % 4].y - p.y }));
  const misure = lati.map(p => Math.hypot(p.x, p.y));
  if (misure.some(m => m < 1)) return null;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const prodotto = lati[i].x * lati[j].x + lati[i].y * lati[j].y;
    const verso = lati[i].x * lati[j].y - lati[i].y * lati[j].x;
    if (verso <= 0 || Math.abs(prodotto) > 0.12 * misure[i] * misure[j]) return null;
  }
  for (const asse of ["x", "y"] as const) {
    const valori = punti.map(p => p[asse]);
    const tolleranza = Math.max(2, (b[asse] - a[asse]) * 0.05);
    if (Math.abs(Math.min(...valori) - a[asse]) > tolleranza || Math.abs(Math.max(...valori) - b[asse]) > tolleranza) return null;
  }
  return {
    larghezza: arr((misure[0] + misure[2]) / 2),
    profondita: arr((misure[1] + misure[3]) / 2),
    rotazione: arr(-Math.atan2(lati[0].y - lati[2].y, lati[0].x - lati[2].x) * 180 / Math.PI),
  };
}

// Il singolo modello del catalogo è un riferimento, non una misura standard:
// ad esempio una cucina può comprendere molti moduli e un tavolo può essere quadrato.
const TIPI_A_MISURA = new Set(["armadio", "cucina", "cucina_angolare", "isola_cucina", "divano", "divano_angolare",
  "tavolo", "tavolo_rotondo", "scrivania", "mobile_tv", "libreria", "doccia", "lavabo", "tenda", "quadro", "specchio_parete"]);

/** Altezza di un divisorio interno (doccia/vasca) quando il foglio non la dice, cm. */
const ALTEZZA_DIVISORIO = 200;

export function costruisciPlanimetria(r: RispostaAI, opz: OpzioniCostruzione): PiantaGenerata {
  if (!r.leggibile) throw new ErroreCostruzione("non_leggibile", r.motivo_non_leggibile ?? "Il documento non si legge.");
  const locali3 = r.locali.filter((l) => l.contorno.length >= 3);
  if (!locali3.length) throw new ErroreCostruzione("nessun_locale", "Nel documento non ho trovato stanze.");

  const avvisi: string[] = [...(r.avvisi ?? [])];
  let conv: (c: Coppia) => Punto;
  let scala: ScalaPianta;
  let origineForma: (l: LocaleAI) => Origine;

  if (r.sistema === "immagine") {
    const W = opz.larghezzaImmagine && opz.larghezzaImmagine > 0 ? opz.larghezzaImmagine : 1000;
    const H = opz.altezzaImmagine && opz.altezzaImmagine > 0 ? opz.altezzaImmagine : 1000;
    const inPixel = (c: Coppia): Punto => ({ x: (c[0] / 1000) * W, y: (c[1] / 1000) * H });
    let stima = opz.scalaForzata ?? stimaScala(r, inPixel);
    if (!stima) {
      // Nessun appiglio: scala di ripiego (pianta larga circa 10 m), tutta da confermare.
      const xs = locali3.flatMap((l) => l.contorno.map((c) => inPixel(c).x));
      const larghezza = Math.max(...xs) - Math.min(...xs) || W;
      stima = { cm_per_unita: 1000 / larghezza, metodo: "porte", concordi: 0 };
      avvisi.push("Non ho trovato misure scritte: le dimensioni sono indicative finché non scrivi la misura vera di una parete.");
    } else if (stima.metodo === "porte") {
      avvisi.push("Sul disegno non ci sono misure: ho preso le porte larghe 80 cm. Scrivi la misura vera di una parete per sistemare tutta la pianta.");
    } else if (stima.concordi < 2) {
      avvisi.push("Ho trovato una sola misura per capire la scala: controlla una parete che conosci.");
    }
    const k = stima.cm_per_unita;
    conv = (c) => {
      const p = inPixel(c);
      return { x: p.x * k, y: p.y * k };
    };
    scala = {
      metodo: stima.metodo,
      cm_per_unita: Math.round(k * 10000) / 10000,
      da_confermare: stima.metodo === "porte" || stima.concordi < 2,
    };
    const daDocumento = stima.metodo === "quota_letta" || stima.metodo === "superficie_letta";
    origineForma = () => (daDocumento ? "da_documento" : "stimata");
  } else {
    conv = (c) => ({ x: c[0] * 100, y: c[1] * 100 });
    scala = { metodo: "in_metri", cm_per_unita: 1, da_confermare: opz.ingresso !== "sopralluogo" && opz.ingresso !== "rilievo" };
    // misure prese sul posto col metro: rilevate; quelle dedotte restano stimate
    origineForma = (l) => (opz.ingresso === "schizzo" && l.misure_lette ? "da_documento" : opz.ingresso === "rilievo" && l.misure_lette ? "rilevata" : "stimata");
    if (opz.ingresso === "descrizione") {
      avvisi.push("Pianta di esempio costruita dalla descrizione: tutte le misure sono stimate, vanno controllate.");
    } else if (opz.ingresso === "schizzo" && locali3.some((l) => !l.misure_lette)) {
      avvisi.push("Alcune dimensioni dello schizzo non sono confermate: quote assenti, poco leggibili o discordanti. Le dimensioni corrispondenti restano stimate.");
    } else if (opz.ingresso === "rilievo") {
      const senza = locali3.filter((l) => !l.misure_lette).map((l) => l.nome);
      avvisi.push("Le misure dettate sono quelle prese sul posto; la posizione delle stanze, delle porte e delle finestre è dedotta: controllala.");
      if (senza.length) avvisi.push(`Senza misure dettate (stimate): ${senza.slice(0, 8).join(", ")}${senza.length > 8 ? "…" : ""}.`);
    }
  }

  // Locali (ancora con y verso il basso)
  const altezzaGenerale = r.altezza_m && r.altezza_m > 1.5 && r.altezza_m <= ALTEZZA_MASSIMA_M ? r.altezza_m * 100 : null;
  const contorni = locali3.map((l) => l.contorno.map(conv));
  const contorniOriginali = contorni.map((c) => c.map((p) => ({ ...p })));
  if (r.sistema === "metri") separaStanzeAccostate(contorni);
  const traslazioni = contorni.map((c, i) => ({ x: c[0].x - contorniOriginali[i][0].x, y: c[0].y - contorniOriginali[i][0].y }));
  // Anche vani e arredi seguono la stanza quando si apre lo spazio del muro.
  // Su una parete condivisa il vano si porta a metà delle due facce.
  const traslazionePer = (p: Punto, sulMuro = false): Punto => {
    const locali = contorniOriginali.flatMap((c, i) => {
      if (!sulMuro) return puntoDentro(p, c) ? [i] : [];
      return c.some((a, j) => { const pr = proiezione(p, a, c[(j + 1) % c.length]); return pr.t >= 0 && pr.t <= 1 && pr.distanza < 4; }) ? [i] : [];
    });
    return locali.length ? { x: locali.reduce((s, i) => s + traslazioni[i].x, 0) / locali.length, y: locali.reduce((s, i) => s + traslazioni[i].y, 0) / locali.length } : { x: 0, y: 0 };
  };
  const altezze = locali3.map((l) => {
    const hScritta = l.altezza_scritta_m && l.altezza_scritta_m > 1.5 && l.altezza_scritta_m <= ALTEZZA_MASSIMA_M ? l.altezza_scritta_m * 100 : null;
    if (hScritta) return { valore: hScritta, origine: "da_documento" as Origine };
    if (altezzaGenerale) return { valore: altezzaGenerale, origine: "da_documento" as Origine };
    return { valore: ALTEZZA_LOCALE, origine: "stimata" as Origine };
  });
  if (altezze.some((h) => h.origine === "stimata") && opz.ingresso !== "sopralluogo") {
    avvisi.push("Altezza dei locali non riconosciuta nel documento: ho messo 2,70 m da verificare.");
  }

  // «H piastrelle 220»: il rivestimento che c'è oggi. Scritta per il locale, oppure una volta
  // sola sul foglio: allora vale per i locali umidi (o per l'unico locale disegnato).
  const origineLetta: Origine = opz.ingresso === "rilievo" ? "rilevata" : "da_documento";
  const inCm = (m: number | null | undefined) => (typeof m === "number" && m > 0 ? (m > 15 ? m : m * 100) : null);
  const rivestimentoGenerale = inCm(r.altezza_rivestimento_m);
  const rivestimenti = locali3.map((l, i) => {
    const umido = locali3.length === 1 || ["bagno", "cucina", "lavanderia"].includes(l.destinazione);
    const h = inCm(l.altezza_rivestimento_m) ?? (umido ? rivestimentoGenerale : null);
    return h !== null && h >= 20 && h <= altezze[i].valore ? arr(h) : null;
  });

  // Muri
  const misurato = r.sistema === "metri" && opz.ingresso !== "descrizione";
  const facce: Faccia[] = [];
  const oblique: Array<[Punto, Punto]> = [];
  contorni.forEach((c, i) => {
    const f = facceDiLocale(c, i, misurato);
    facce.push(...f.facce);
    oblique.push(...f.oblique);
  });
  const gruppi = raggruppa(facce, misurato);
  const grezzi: MuroGrezzo[] = (misurato ? gruppi.flatMap(dividiPerQuota) : gruppi).map(muroDaGruppo);
  const primaDeiMuri = contorni.map((c) => c.map((p) => ({ ...p })));
  allineaLocali(contorni, grezzi, misurato ? SCARTO_MISURATO : 0);
  // Se per far tornare i muri un lato scritto è cambiato lo stesso, la misura non è più quella scritta.
  const cambiati = new Set<number>();
  if (misurato) contorni.forEach((c, i) => c.forEach((p, j) => {
    const dopo = distanza(p, c[(j + 1) % c.length]), prima = distanza(primaDeiMuri[i][j], primaDeiMuri[i][(j + 1) % c.length]);
    if (Math.abs(dopo - prima) > SCARTO_MISURATO) cambiati.add(i);
  }));
  for (const i of cambiati) avvisi.push(`${locali3[i].nome}: ho dovuto spostare una parete per chiudere la pianta, le sue misure non sono più quelle scritte. Controllale.`);
  const storti = misurato ? contorni.flatMap((c, i) => c.some((p, j) => fuoriSquadra(p, c[(j + 1) % c.length])) ? [locali3[i].nome] : []) : [];
  if (storti.length) avvisi.push(`${storti.slice(0, 4).join(", ")}: le misure scritte danno pareti fuori squadra e le ho disegnate così. Se il locale è squadrato, una quota è sbagliata.`);
  for (const [a, b] of oblique) {
    if (misurato && quasiDritta(a, b)) continue;
    const doppione = grezzi.some((w) => w.asse === null && proiezione(a, w.p1, w.p2).distanza < TOLLERANZA_MURO && proiezione(b, w.p1, w.p2).distanza < TOLLERANZA_MURO);
    if (!doppione) grezzi.push({ asse: null, p1: { ...a }, p2: { ...b }, spessore: SPESSORE_INTERNO, esterno: false, facce: [] });
  }
  chiudiAngoli(grezzi);
  if (misurato) aggiungiFuoriSquadra(contorni, grezzi);
  // Uno scalino misurato di 6 cm è un muro anche lui: senza, la pianta resta aperta in quel punto.
  const muriBuoni = grezzi.filter((w) => distanza(w.p1, w.p2) >= (misurato ? 2 : 10));

  const formaLocali = locali3.map((l, i) => cambiati.has(i) ? "stimata" as Origine : origineForma(l));
  const origineMuri: Origine = formaLocali.every((o) => o === "da_documento") ? "da_documento" : "stimata";
  const altezzaMuri = Math.max(...altezze.map((h) => h.valore));
  const origineAltezzaMuri: Origine = altezze.every((h) => h.origine === "da_documento") ? "da_documento" : "stimata";

  // Aperture: segmento del vano → muro più vicino e parallelo
  interface ApInt { muro: number; tipo: Apertura["tipo"]; inizio: number; larghezza: number; sorgente: typeof r.aperture[number] }
  const vani: ApInt[] = [];
  const capiPrima = muriBuoni.map((w) => ({ p1: { ...w.p1 }, p2: { ...w.p2 }, spessore: w.spessore }));
  let scartate = 0;
  let daRivedere = 0;
  for (const ap of r.aperture) {
    const a = conv(ap.da);
    const b = conv(ap.a);
    const segmento = distanza(a, b);
    const larghezza = ap.quotaScritta?.larghezza ?? segmento;
    if (segmento <= 0 || larghezza < 30) {
      scartate++;
      continue;
    }
    const mezzo = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const spostamento = traslazionePer(mezzo, true);
    mezzo.x += spostamento.x; mezzo.y += spostamento.y;
    const dir = { x: (b.x - a.x) / segmento, y: (b.y - a.y) / segmento };
    let migliore: { muro: number; t: number; d: number } | null = null;
    muriBuoni.forEach((w, i) => {
      const lw = distanza(w.p1, w.p2);
      const wd = { x: (w.p2.x - w.p1.x) / lw, y: (w.p2.y - w.p1.y) / lw };
      if (Math.abs(dir.x * wd.x + dir.y * wd.y) < 0.95) return;
      const pr = proiezione(mezzo, w.p1, w.p2);
      if (pr.t < -0.02 || pr.t > 1.02 || pr.distanza > w.spessore / 2 + TOLLERANZA_MURO) return;
      if (!migliore || pr.distanza < migliore.d) migliore = { muro: i, t: pr.t, d: pr.distanza };
    });
    if (!migliore) {
      scartate++;
      daRivedere++;
      continue;
    }
    const { muro, t } = migliore as { muro: number; t: number };
    let lw = distanza(muriBuoni[muro].p1, muriBuoni[muro].p2);
    let inizioLetto = t * lw - larghezza / 2;
    // A uno spigolo sporgente la faccia della parete comincia prima dell'asse, di mezzo spessore del muro
    // che gira: una spalletta di 5 cm è una misura buona, è lo spessore a essere stimato. Il muro si allunga
    // fin lì, invece di perdere la porta (e di contarne i m² come piastrelle).
    if (misurato) for (const capo of ["p1", "p2"] as const) {
      const w = muriBuoni[muro], manca = capo === "p1" ? -inizioLetto : inizioLetto + larghezza - lw;
      if (manca <= 0) continue;
      const u = { x: (w.p2.x - w.p1.x) / lw, y: (w.p2.y - w.p1.y) / lw }, fine = w[capo], spigolo = capiPrima[muro][capo];
      // Lo spigolo è quello di prima: un vano dall'altra parte può aver già allungato il muro accanto.
      const gira = capiPrima.filter((o, i) => i !== muro && Math.min(distanza(o.p1, spigolo), distanza(o.p2, spigolo)) < 1
        && Math.abs((o.p2.x - o.p1.x) * u.x + (o.p2.y - o.p1.y) * u.y) < 0.1 * distanza(o.p1, o.p2));
      if (!gira.some((o) => distanza(fine, spigolo) + manca <= o.spessore / 2 + 0.1)) continue;
      const verso = capo === "p1" ? -manca : manca;
      w[capo] = { x: fine.x + u.x * verso, y: fine.y + u.y * verso };
      lw += manca;
      if (capo === "p1") { inizioLetto += manca; for (const v of vani) if (v.muro === muro) v.inizio = arr(v.inizio + manca); }
    }
    // Non accorciare un vano né trascinarlo dentro la parete per farlo entrare.
    // Due centimetri coprono solo l'arrotondamento e l'allineamento delle facce.
    if ((ap.quotaScritta && larghezza > lw) || inizioLetto < -2 || inizioLetto + larghezza > lw + 2 || larghezza > lw + 2) {
      scartate++; daRivedere++; continue;
    }
    const larg = arr(Math.min(larghezza, lw));
    const inizio = arr(Math.min(Math.max(inizioLetto, 0), lw - larg));
    const occupato = vani.find((x) => x.muro === muro && inizio < x.inizio + x.larghezza && x.inizio < inizio + larg);
    // Due tratti identici della stessa apertura non sono due serramenti.
    if (occupato && occupato.tipo === ap.tipo && Math.abs(occupato.inizio - inizio) < 5 && Math.abs(occupato.larghezza - larg) < 5) continue;
    if (occupato || larg < 30) {
      scartate++;
      if (occupato) daRivedere++;
      continue;
    }
    vani.push({ muro, tipo: ap.tipo, inizio, larghezza: larg, sorgente: ap });
  }
  if (scartate) avvisi.push(`${scartate === 1 ? "Una porta o finestra non era" : `${scartate} porte o finestre non erano`} chiaramente su un muro: controlla che non manchi nulla.`);

  // Capovolge y: il modello ha y verso l'alto.
  const tutti = [...contorni.flat(), ...muriBuoni.flatMap((w) => [w.p1, w.p2])];
  const maxY = Math.max(...tutti.map((p) => p.y));
  const su = (p: Punto): Punto => ({ x: arr(p.x), y: arr(maxY - p.y) });

  const muri: Muro[] = muriBuoni.map((w, i) => ({
    id: `m${i + 1}`,
    p1: su(w.p1),
    p2: su(w.p2),
    spessore: w.spessore,
    altezza: altezzaMuri,
    tipo: w.esterno ? "esterno" : w.spessore > 15 ? "portante" : "tramezzo",
    stato: "esistente",
    ...origini(origineMuri, { spessore: "stimata", altezza: origineAltezzaMuri }),
  }));
  // Pareti dentro un locale scritte sullo schizzo: il divisorio fra doccia e vasca, un gradino.
  // Si aggiungono come tramezzi (o muretti, se hanno un'altezza): il contorno del locale resta quello.
  for (const mt of r.muretti ?? []) {
    // Un capo appoggiato alla faccia di un muro va fino al suo asse: altrimenti il muretto resta «staccato».
    const aggancia = (p: Punto): Punto => {
      for (const m of muri) {
        const dx = m.p2.x - m.p1.x, dy = m.p2.y - m.p1.y, l2 = dx * dx + dy * dy;
        if (!l2) continue;
        const t = Math.max(0, Math.min(1, ((p.x - m.p1.x) * dx + (p.y - m.p1.y) * dy) / l2));
        const q = { x: m.p1.x + t * dx, y: m.p1.y + t * dy };
        if (Math.hypot(p.x - q.x, p.y - q.y) <= m.spessore / 2 + 3) return { x: arr(q.x), y: arr(q.y) };
      }
      return p;
    };
    // Se la sua stanza si è spostata per far posto a un muro, il muretto la segue.
    const g1 = conv(mt.da), g2 = conv(mt.a), sp = traslazionePer({ x: (g1.x + g2.x) / 2, y: (g1.y + g2.y) / 2 });
    const c1 = su({ x: g1.x + sp.x, y: g1.y + sp.y }), c2 = su({ x: g2.x + sp.x, y: g2.y + sp.y });
    const p1 = aggancia(c1), p2 = aggancia(c2);
    // L'aggancio allunga il muretto, non lo inclina: vicino a uno spigolo il punto più vicino è fuori linea.
    if (Math.abs(c1.y - c2.y) < 1) { p1.y = c1.y; p2.y = c2.y; } else if (Math.abs(c1.x - c2.x) < 1) { p1.x = c1.x; p2.x = c2.x; }
    if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 5) continue;
    // Senza altezza scritta: con uno spessore è un muro e arriva in alto; una linea fra doccia e vasca
    // (vetro, muretto) non è una parete fino al soffitto. In tutti e due i casi l'altezza è da verificare.
    const altezza = mt.altezza_m !== null ? arr(mt.altezza_m * 100) : mt.spessore_m !== null ? altezzaMuri : ALTEZZA_DIVISORIO;
    muri.push({
      id: `m${muri.length + 1}`, p1, p2,
      spessore: mt.spessore_m !== null ? arr(mt.spessore_m * 100) : 8,
      altezza: Math.min(altezza, altezzaMuri), tipo: "tramezzo", stato: "esistente",
      ...origini("stimata", { spessore: mt.spessore_m !== null ? "da_documento" : "stimata", altezza: mt.altezza_m !== null ? "da_documento" : "stimata" }),
    });
    if (mt.altezza_m === null) avvisi.push(`Divisorio interno${mt.nota ? ` (${mt.nota})` : ""} senza altezza scritta: l'ho messo alto ${Math.min(altezza, altezzaMuri)} cm. Correggi l'altezza, o toglilo se è solo un vetro.`);
    if (mt.altezza_m !== null && mt.altezza_m < 1.2) avvisi.push(`Muretto alto ${Math.round(mt.altezza_m * 100)} cm${mt.nota ? ` (${mt.nota})` : ""}: verifica posizione e larghezza.`);
  }
  // Più appartamenti sullo stesso foglio: il nome dice di quale («A · Camera»).
  const piuUnita = new Set(locali3.map((l) => l.unita).filter(Boolean)).size > 1;
  const locali: Locale[] = locali3.map((l, i) => ({
    id: `l${i + 1}`,
    nome: piuUnita && l.unita ? `${l.unita} · ${l.nome}` : l.nome,
    ...(piuUnita && l.unita ? { unita: l.unita.slice(0, 40) } : {}),
    destinazione: l.destinazione as Destinazione,
    contorno: contorni[i].map(su),
    altezza: altezze[i].valore,
    ...(rivestimenti[i] ? { finiture: { rivestimento: { altezza: rivestimenti[i]!, origine: origineLetta } } } : {}),
    ...origini(formaLocali[i], { altezza: altezze[i].origine }),
  }));
  const chiaveNome = (nome: string) => nome.trim().toLocaleLowerCase("it");
  const riservati = new Set(locali.map((l) => chiaveNome(l.nome)));
  const frequenze = new Map<string, number>();
  for (const l of locali) {
    const nome = chiaveNome(l.nome);
    frequenze.set(nome, (frequenze.get(nome) ?? 0) + 1);
  }
  for (const l of locali) {
    if (frequenze.get(chiaveNome(l.nome)) === 1) continue;
    let n = 1;
    while (riservati.has(chiaveNome(`${l.nome} ${n}`))) n++;
    l.nome = `${l.nome} ${n}`;
    riservati.add(chiaveNome(l.nome));
  }
  const origineVani: Origine = scala.metodo === "porte" ? "stimata" : origineMuri;
  const aperture: Apertura[] = vani.map((v, i) => {
    const std = ALTEZZE_APERTURA[v.tipo];
    const letta = v.sorgente.altezza_m;
    const davanzaleLetto = v.sorgente.davanzale_m;
    const haAltezzaLetta = typeof letta === "number" && letta >= 0.3 && letta <= altezzaMuri / 100;
    // Il davanzale scritto si tiene anche quando è alto («H sotto fin. 147» di una finestra a
    // ribalta): è l'altezza della finestra, se non è scritta o non ci sta, che si adatta al soffitto.
    const haDavanzale = typeof davanzaleLetto === "number" && davanzaleLetto >= 0 && davanzaleLetto * 100 <= altezzaMuri - 30;
    const davanzale = haDavanzale ? arr(davanzaleLetto * 100) : std.davanzale;
    const spazio = altezzaMuri - davanzale - (davanzale > 0 ? SPAZIO_SOPRA_FINESTRA : 0);
    const haAltezza = haAltezzaLetta && (!haDavanzale || letta * 100 <= altezzaMuri - davanzale);
    const altezzaVano = haAltezza ? arr(letta * 100) : arr(Math.max(30, Math.min(std.h, haDavanzale ? spazio : std.h)));
    if (haDavanzale && haAltezzaLetta && !haAltezza) {
      avvisi.push(`${v.tipo === "finestra" ? "Finestra" : "Apertura"}: davanzale a ${arr(davanzaleLetto * 100)} cm e altezza di ${arr(letta * 100)} cm insieme superano l'altezza del locale. Ho tenuto il davanzale e stimato l'altezza: verifica.`);
    }
    const luce = v.sorgente.luce_netta_cm;
    let verso: Verso | null = null;
    if (v.tipo !== "varco" && v.sorgente.cardine && v.sorgente.apertura_verso) {
      const direzioni = { alto: [0, -1], basso: [0, 1], sinistra: [-1, 0], destra: [1, 0] };
      const [dx, dy] = direzioni[v.sorgente.apertura_verso];
      const w = muriBuoni[v.muro];
      const da = conv(v.sorgente.da), a = conv(v.sorgente.a);
      const concorde = (a.x - da.x) * (w.p2.x - w.p1.x) + (a.y - da.y) * (w.p2.y - w.p1.y) > 0;
      // Nel modello y cresce verso l'alto: anche la direzione dell'anta va capovolta.
      const m = muri[v.muro];
      const cross = (m.p2.x - m.p1.x) * -dy - (m.p2.y - m.p1.y) * dx;
      if (Math.abs(cross) > 0.01) verso = { cardine: (v.sorgente.cardine === "da") === concorde ? "p1" : "p2", lato: cross > 0 ? "sinistra" : "destra" };
    }
    return {
      id: `a${i + 1}`,
      muroId: muri[v.muro].id,
      tipo: v.tipo,
      offset: v.inizio,
      larghezza: v.larghezza,
      altezza: altezzaVano,
      davanzale,
      ...(v.tipo === "porta" && typeof luce === "number" && luce > 0 && luce <= v.larghezza ? { luceNettaCm: arr(luce) } : {}),
      manovra: v.tipo === "varco" ? "nessuna" : v.sorgente.sistema?.startsWith("scorrevole") ? "scorrevole" : "battente",
      ...(v.tipo !== "varco" && v.sorgente.sistema ? { sistema: v.sorgente.sistema } : {}),
      ...(v.tipo !== "varco" && v.sorgente.ante ? { ante: v.sorgente.ante } : {}),
      verso,
      stato: "esistente",
      ...origini(origineVani, {
        ...(v.sorgente.quotaScritta ? { larghezza: "da_documento" as const } : {}),
        ...(v.sorgente.larghezza_da_catena && opz.ingresso === "schizzo" ? { larghezza: "da_documento" as const, offset: "da_documento" as const } : {}),
        altezza: haAltezza ? "da_documento" : "stimata", davanzale: haDavanzale ? "da_documento" : "stimata",
      }),
    };
  });

  // Arredi, sanitari e pilastri letti dal disegno: riquadro → centro, misure e verso.
  const ROT_LATO = { alto: 0, destra: 90, basso: 180, sinistra: 270 } as const;
  const elementi: Elemento[] = [];
  const sigle: NonNullable<InfoGenerazione["sigle_da_chiarire"]> = [];
  for (const e of r.elementi ?? []) {
    const daTavola = opz.ingresso === "documento" && r.sistema === "immagine";
    if (daTavola && e.letturaSimbolo === "incerto" && !e.trattiSimbolo) {
      avvisi.push(`Simbolo di tipo ${e.tipo.replace(/_/g, " ")} da verificare sulla tavola prima di inserirlo.`);
      continue;
    }
    if (opz.ingresso === "documento" && e.tipo === "scala" && !e.evidenzaScala) {
      avvisi.push("Possibile scala da verificare sulla tavola: controlla gradini e direzione prima di inserirla nel disegno.");
      continue;
    }
    const a = conv([e.riquadro[0], e.riquadro[1]]);
    const b = conv([e.riquadro[2], e.riquadro[3]]);
    const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    // i campi sportivi sono grandi (calcio a 11: 113 × 74 m)
    const max = e.tipo.startsWith("campo_") ? 12000 : 1500;
    const completo = daTavola && e.letturaSimbolo === "completo" && e.tipo !== "auto";
    const minimo = completo ? 1 : 10;
    if (w < minimo || h < minimo || w > max || h > max) continue;
    if (completo && e.riquadro.some(n => n < 0 || n > 1000)) {
      avvisi.push(`Riquadro di ${e.tipo.replace(/_/g, " ")} fuori dalla tavola, da verificare.`);
      continue;
    }
    const giro = e.tipo === "pilastro" ? 0 : ROT_LATO[e.lato_muro ?? "alto"];
    const traverso = giro === 90 || giro === 270;
    const puntoMedio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const spostamento = traslazionePer(puntoMedio);
    const centro = su({ x: puntoMedio.x + spostamento.x, y: puntoMedio.y + spostamento.y });
    const voce = opz.ingresso === "documento" ? ARREDI_CATALOGO.find((v) => v.tipo === e.tipo) : undefined;
    let larghezza = arr(traverso ? h : w), profondita = arr(traverso ? w : h);
    let rotazione = giro === 0 ? 0 : -giro;
    const orientato = completo && e.verticiIngombro?.length === 4 ? ingombroOrientato(e.verticiIngombro.map(conv), a, b) : null;
    if (completo && e.verticiIngombro && !orientato) {
      avvisi.push(`Gli angoli del simbolo ${e.tipo.replace(/_/g, " ")} non corrispondono al riquadro. Verificali sulla tavola.`);
      continue;
    }
    if (orientato) ({ larghezza, profondita, rotazione } = orientato);
    let fonteIngombro: Elemento["fonteIngombro"] = daTavola ? "riquadro_tavola" : undefined;
    if (e.trattiSimbolo && e.tipo === "auto") {
      if (larghezza < 115 || larghezza > 300 || profondita < 220 || profondita > 680) {
        avvisi.push("Sagoma di auto da verificare: controlla la scala della tavola e le dimensioni dell'autorimessa.");
        continue;
      }
    } else if (voce) {
      const scarto = (x: number, y: number) => Math.max(Math.abs(x / voce.larghezza - 1), Math.abs(y / voce.profondita - 1));
      if (!orientato && !e.lato_muro && scarto(h, w) < scarto(w, h)) {
        larghezza = h;
        profondita = w;
        rotazione = -90;
      }
      const dimensioniCompatibili = completo && TIPI_A_MISURA.has(e.tipo)
        ? larghezza >= voce.larghezza * 0.35 && larghezza <= voce.larghezza * 3 && profondita >= voce.profondita * 0.4 && profondita <= voce.profondita * 2.5
        : scarto(larghezza, profondita) <= (completo ? 0.35 : 0.25);
      if (!dimensioniCompatibili) {
        avvisi.push(`${voce.nome} da confermare: sagoma di ${arr(larghezza)} × ${arr(profondita)} cm, catalogo ${voce.larghezza} × ${voce.profondita} cm. Controlla il simbolo sulla tavola prima di inserirlo.`);
        continue;
      }
      if (!completo) {
        fonteIngombro = "catalogo";
        larghezza = voce.larghezza;
        profondita = voce.profondita;
        if (e.letturaSimbolo === "parziale") avvisi.push(`${voce.nome}: contorno parziale. Ingombro stimato dalle misure di catalogo.`);
      }
    } else if (daTavola && e.letturaSimbolo === "parziale") {
      avvisi.push(`Ingombro parziale di ${e.tipo.replace(/_/g, " ")} da verificare sulla tavola.`);
      continue;
    }
    const id = `e${elementi.length + 1}`;
    if (e.sigla) sigle.push({ id, ...e.sigla });
    elementi.push({
      id,
      tipo: e.tipo,
      posizione: centro,
      // il modello ha gli angoli antiorari, lo schermo orari
      rotazione, larghezza: arr(larghezza), profondita: arr(profondita),
      ...(fonteIngombro ? { fonteIngombro } : {}),
      ...(e.trattiSimbolo ? { trattiSimbolo: e.trattiSimbolo } : {}),
      ...(e.tipo === "pilastro" ? { altezza: altezzaMuri } : {}),
      stato: "esistente",
      ...origini("stimata", daTavola ? {
        posizione: origineVani,
        rotazione: orientato || e.lato_muro ? "da_documento" : "stimata",
        larghezza: fonteIngombro === "riquadro_tavola" ? origineVani : "stimata",
        profondita: fonteIngombro === "riquadro_tavola" ? origineVani : "stimata",
      } : {}),
    });
  }

  // Punti impianto del rilievo (calorifero, colonna, scarichi, attacchi): sulla parete più vicina,
  // alla distanza scritta dallo spigolo; la quota da pavimento resta sul simbolo.
  const quote: Quota[] = [];
  let puntiFuori = 0;
  for (const q of r.punti_impianto ?? []) {
    if (r.sistema !== "metri") break;
    const letto = conv(q.posizione);
    const sp = traslazionePer(letto, true);
    const p = { x: letto.x + sp.x, y: letto.y + sp.y };
    let vicino: { locale: number; a: Punto; b: Punto; t: number; d: number } | null = null;
    contorni.forEach((c, i) => c.forEach((a, j) => {
      const b = c[(j + 1) % c.length];
      if (distanza(a, b) < 5) return;
      const pr = proiezione(p, a, b);
      const t = Math.max(0, Math.min(1, pr.t));
      const d = distanza(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      if (!vicino || d < vicino.d) vicino = { locale: i, a, b, t, d };
    }));
    if (!vicino || (vicino as { d: number }).d > DISTANZA_MASSIMA_PUNTO) { puntiFuori++; continue; }
    const { locale, a, b, t } = vicino as { locale: number; a: Punto; b: Punto; t: number };
    const lunga = distanza(a, b);
    const u = { x: (b.x - a.x) / lunga, y: (b.y - a.y) / lunga };
    const voce = PUNTI_RILIEVO[q.tipo];
    const larghezza = Math.min(q.larghezza_cm ?? voce.larghezza, lunga);
    const aBordo = (q.riferimento ?? (q.larghezza_cm ? "bordo" : "asse")) === "bordo";
    let lungo = Math.min(Math.max(t * lunga, larghezza / 2), lunga - larghezza / 2);
    let spigolo: Punto | null = null;
    let quotata = false;
    if (q.distanza_angolo_cm !== undefined) {
      const centro = q.distanza_angolo_cm + (aBordo ? larghezza / 2 : 0);
      // Lo spigolo è quello che lascia il punto più vicino a dove il modello l'ha visto.
      const daA = centro, daB = lunga - centro;
      const scelto = Math.abs(daA - t * lunga) <= Math.abs(daB - t * lunga) ? daA : daB;
      if (scelto >= 0 && scelto <= lunga) {
        lungo = scelto;
        spigolo = scelto === daA ? a : b;
        quotata = true;
      } else {
        avvisi.push(`${voce.nome}: la distanza scritta (${arr(q.distanza_angolo_cm)} cm) non sta sulla parete di ${arr(lunga)} cm. Posizione da verificare.`);
      }
    }
    const sulMuro = { x: a.x + u.x * lungo, y: a.y + u.y * lungo };
    // normale verso l'interno del locale
    let n = { x: -u.y, y: u.x };
    if (!puntoDentro({ x: sulMuro.x + n.x * 3, y: sulMuro.y + n.y * 3 }, contorni[locale])) n = { x: -n.x, y: -n.y };
    const profondita = voce.profondita;
    const centro = { x: sulMuro.x + (n.x * profondita) / 2, y: sulMuro.y + (n.y * profondita) / 2 };
    // Il retro guarda la parete; nel modello y cresce verso l'alto e gli angoli sono antiorari.
    const rotazione = arr((Math.atan2(n.x, n.y) * 180) / Math.PI) || 0;
    const id = `e${elementi.length + 1}`;
    elementi.push({
      id, tipo: q.tipo, posizione: su(centro), rotazione, larghezza: arr(larghezza), profondita,
      ...(q.quota_pavimento_cm !== undefined ? { quotaDaPavimento: q.quota_pavimento_cm } : {}),
      localeId: `l${locale + 1}`,
      // Sul disegno ci va una sigla («LVC», «A/R»), non la frase con cui il modello ha descritto il punto.
      etichetta: q.nota && q.nota.length <= 24 && q.nota.toLowerCase() !== voce.nome.toLowerCase() ? `${voce.nome} · ${q.nota}` : voce.nome,
      stato: "esistente",
      ...origini("stimata", { ...(quotata ? { posizione: origineLetta } : {}), ...(q.larghezza_cm ? { larghezza: origineLetta } : {}) }),
    });
    if (quotata && spigolo && q.distanza_angolo_cm! >= 1) {
      // La quota scritta resta sul disegno: dallo spigolo all'asse (o al bordo) dell'oggetto, dentro il locale.
      const verso = spigolo === a ? 1 : -1;
      const arrivo = { x: spigolo.x + u.x * verso * q.distanza_angolo_cm!, y: spigolo.y + u.y * verso * q.distanza_angolo_cm! };
      const p1 = su(spigolo), p2 = su(arrivo);
      const interno = { x: n.x, y: -n.y };
      const sinistra = { x: -(p2.y - p1.y), y: p2.x - p1.x };
      quote.push({ id: `q${quote.length + 1}`, p1, p2, scostamento: sinistra.x * interno.x + sinistra.y * interno.y >= 0 ? 25 : -25, origine: origineLetta, testoOriginale: `${arr(q.distanza_angolo_cm!)}`.replace(".", ",") });
    }
  }
  if (puntiFuori) avvisi.push(`${puntiFuori === 1 ? "Un punto impianto non era" : `${puntiFuori} punti impianto non erano`} vicino a nessuna parete: non ${puntiFuori === 1 ? "l'ho messo" : "li ho messi"} nel disegno.`);

  // Lotto e aree esterne (planimetrie generali, descrizioni col giardino)
  const aree: AreaEsterna[] = (r.aree ?? []).map((a, i) => ({
    id: `r${i + 1}`,
    tipo: a.tipo,
    contorno: a.contorno.map((c) => su(conv(c))).map((p) => ({ x: arr(p.x), y: arr(p.y) })),
  })).filter((a) => a.contorno.length >= 3);

  const superfici: Record<string, number> = {};
  locali3.forEach((l, i) => {
    if (l.superficie_scritta_mq) superfici[`l${i + 1}`] = l.superficie_scritta_mq;
  });
  const planimetria: Planimetria = {
    schema: VERSIONE_SCHEMA,
    unita: "cm",
    ...(opz.titolo ? { titolo: opz.titolo } : {}),
    scala: 100,
    livelli: [{ id: "pt", nome: "Piano", quota: 0, fatto: { muri, aperture, locali, elementi, quote, testi: [], ...(aree.length ? { aree } : {}) }, proposte: [] }],
  };
  const generazione: InfoGenerazione = {
    ...(["documento", "schizzo"].includes(opz.ingresso) ? { aperture_sorgente: vani.map((v, i) => ({ id: `a${i + 1}`, tipo: v.tipo, da: v.sorgente.da, a: v.sorgente.a, sistema: r.sistema, ...(v.sorgente.quotaScritta ? { larghezzaScrittaCm: v.sorgente.quotaScritta.larghezza } : {}) })) } : {}),
    ...(daRivedere ? { aperture_da_rivedere: daRivedere } : {}),
    ...(sigle.length ? { sigle_da_chiarire: sigle } : {}),
    ingresso: opz.ingresso,
    scala,
    avvisi,
    sorgente_path: opz.sorgentePath ?? null,
    sfondo_dxf: null,
    superfici_scritte: superfici,
    ...(r.stato_di_fatto ? { stato_di_fatto: r.stato_di_fatto } : {}),
  };
  return { planimetria, generazione };
}

// ── Più piani sullo stesso foglio ────────────────────────────────────────────

const centroDi = (pts: Coppia[]): Coppia => [pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length];

/**
 * Come `costruisciPlanimetria`, ma se il modello ha diviso le stanze per piano (piano terra e
 * sottotetto sullo stesso foglio) ne fa un livello per piano. La scala è quella del foglio intero;
 * porte, finestre e arredi senza piano vanno al piano che li contiene.
 */
/**
 * La quota di un piano dal suo nome: interrato e cantine sotto zero, piano terra a zero, primo,
 * secondo… a 3 m l'uno, sottotetto e mansarda sopra tutti. Senza indizi: l'ordine del foglio.
 */
export function quotaDalNome(nome: string, ordine: number, quanti: number): number {
  const n = nome.toLowerCase();
  if (/secondo interrato|-2|meno due/.test(n)) return -600;
  if (/interrat|seminterrat|cantin|piano -1|meno uno|scantinat|autorimessa interrata/.test(n)) return -300;
  if (/terra|rialzat|pt\b/.test(n)) return 0;
  const ordinali: Array<[RegExp, number]> = [[/primo|1°|piano 1\b|p1\b/, 300], [/secondo|2°|piano 2\b/, 600], [/terzo|3°|piano 3\b/, 900], [/quarto|4°|piano 4\b/, 1200], [/quinto|5°|piano 5\b/, 1500]];
  for (const [re, q] of ordinali) if (re.test(n)) return q;
  if (/sottotett|mansard|soffitt|attico/.test(n)) return Math.max(1, quanti - 1) * 300;
  return ordine * 300;
}

export function costruisciPiani(r: RispostaAI, opz: OpzioniCostruzione): PiantaGenerata {
  const piani = [...new Set(r.locali.filter((l) => l.contorno.length >= 3).map((l) => l.piano ?? ""))];
  if (piani.length <= 1) return costruisciPlanimetria(r, opz);

  // Sul foglio la scala è una sola; in metri (schizzo, descrizione) non serve.
  const W = opz.larghezzaImmagine && opz.larghezzaImmagine > 0 ? opz.larghezzaImmagine : 1000;
  const H = opz.altezzaImmagine && opz.altezzaImmagine > 0 ? opz.altezzaImmagine : 1000;
  const scalaForzata = r.sistema === "immagine" ? stimaScala(r, (c) => ({ x: (c[0] / 1000) * W, y: (c[1] / 1000) * H })) : null;

  // il riquadro di ogni piano, per assegnare ciò che non dice a quale piano sta
  const riquadri = piani.map((pn) => {
    const pts = r.locali.filter((l) => (l.piano ?? "") === pn).flatMap((l) => l.contorno);
    return { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) };
  });
  const pianoDi = (dichiarato: string | null | undefined, pts: Coppia[]): string => {
    if (dichiarato && piani.includes(dichiarato)) return dichiarato;
    const [cx, cy] = centroDi(pts);
    const dist = riquadri.map((q) => Math.max(q.x0 - cx, 0, cx - q.x1) + Math.max(q.y0 - cy, 0, cy - q.y1));
    return piani[dist.indexOf(Math.min(...dist))];
  };

  const pianoTerra = piani.find((pn, i) => quotaDalNome(pn, i, piani.length) === 0) ?? piani[0];
  const generate = piani.map((pn) => costruisciPlanimetria({
    ...r,
    locali: r.locali.filter((l) => (l.piano ?? "") === pn),
    aperture: r.aperture.filter((a) => pianoDi(a.piano, [a.da, a.a]) === pn),
    elementi: (r.elementi ?? []).filter((e) => pianoDi(e.piano, [[e.riquadro[0], e.riquadro[1]], [e.riquadro[2], e.riquadro[3]]]) === pn),
    punti_impianto: (r.punti_impianto ?? []).filter((q) => pianoDi(q.piano, [q.posizione]) === pn),
    muretti: (r.muretti ?? []).filter((m) => pianoDi(null, [m.da, m.a]) === pn),
    // il giardino e il lotto stanno al piano terra (o al primo piano del foglio)
    aree: pn === pianoTerra ? r.aree : [],
  }, { ...opz, scalaForzata }));

  // id unici fra i piani: «m1» del secondo piano diventa «p2-m1»
  const livelli = generate.map((g, i) => {
    const l = g.planimetria.livelli[0];
    const pre = i === 0 ? "" : `p${i + 1}-`;
    return {
      ...l,
      id: i === 0 ? "pt" : `p${i + 1}`,
      nome: piani[i] || `Piano ${i + 1}`,
      quota: quotaDalNome(piani[i] ?? "", i, piani.length),
      fatto: {
        ...l.fatto,
        muri: l.fatto.muri.map((m) => ({ ...m, id: pre + m.id })),
        aperture: l.fatto.aperture.map((a) => ({ ...a, id: pre + a.id, muroId: pre + a.muroId })),
        locali: l.fatto.locali.map((x) => ({ ...x, id: pre + x.id })),
        elementi: l.fatto.elementi.map((x) => ({ ...x, id: pre + x.id, ...(x.localeId ? { localeId: pre + x.localeId } : {}) })),
        quote: l.fatto.quote.map((x) => ({ ...x, id: pre + x.id })),
        ...(l.fatto.aree ? { aree: l.fatto.aree.map((x) => ({ ...x, id: pre + x.id })) } : {}),
      },
    };
  });
  const superfici: Record<string, number> = {};
  generate.forEach((g, i) => {
    for (const [k, v] of Object.entries(g.generazione.superfici_scritte)) superfici[(i === 0 ? "" : `p${i + 1}-`) + k] = v;
  });
  const sigle = generate.flatMap((g, i) => (g.generazione.sigle_da_chiarire ?? []).map((s) => ({ ...s, id: (i === 0 ? "" : `p${i + 1}-`) + s.id })));
  const avvisi = [...new Set(generate.flatMap((g) => g.generazione.avvisi))];
  avvisi.push(`Sul foglio c'erano ${piani.length} piani: li trovi come piani separati (${piani.map((p, i) => p || `Piano ${i + 1}`).join(", ")}). Controlla la quota di ognuno.`);
  return {
    planimetria: { ...generate[0].planimetria, livelli: [...livelli].sort((a, b) => a.quota - b.quota) },
    generazione: { ...generate[0].generazione,
      aperture_sorgente: generate.flatMap((g, i) => (g.generazione.aperture_sorgente ?? []).map((a) => ({ ...a, id: (i === 0 ? "" : `p${i + 1}-`) + a.id }))),
      sigle_da_chiarire: sigle.length ? sigle : undefined,
      aperture_da_rivedere: generate.reduce((n, g) => n + (g.generazione.aperture_da_rivedere ?? 0), 0), avvisi, superfici_scritte: superfici },
  };
}

// ── Conferma della scala da parte dell'utente ────────────────────────────────

/**
 * Dopo la conferma della scala, le misure in pianta (`inPianta`) diventano «da
 * documento», salvo quelle già rilevate; le altre (`proprie`: spessore, altezza,
 * davanzale) restano com'erano.
 */
function dopoScala<T extends { origine: Origine; origineMisure?: OrigineMisure }>(o: T, inPianta: CampoMisura[], proprie: CampoMisura[]): T {
  const origine: Origine = o.origine === "rilevata" ? "rilevata" : "da_documento";
  const misure: OrigineMisure = {};
  for (const c of proprie) misure[c] = o.origineMisure?.[c] ?? o.origine;
  for (const c of inPianta) if (o.origineMisure?.[c] === "rilevata") misure[c] = "rilevata";
  const { origineMisure: _vecchie, ...resto } = o;
  return { ...resto, ...origini(origine, misure) } as T;
}

function ridimensiona(g: PiantaGenerata, f: number): PiantaGenerata {
  const s = (pt: Punto): Punto => ({ x: arr(pt.x * f), y: arr(pt.y * f) });
  const p = g.planimetria;
  if (!(f > 0) || !Number.isFinite(f)) throw new Error("La misura deve essere un numero positivo.");
  const risultato = controllaSuperfici({
    planimetria: {
      ...p,
      livelli: p.livelli.map((l) => ({
        ...l,
        fatto: {
          ...l.fatto,
          locali: l.fatto.locali.map((loc) => dopoScala({ ...loc, contorno: loc.contorno.map(s) }, ["contorno"], ["altezza"])),
          muri: l.fatto.muri.map((w) => dopoScala({ ...w, p1: s(w.p1), p2: s(w.p2) }, ["lunghezza"], ["spessore", "altezza"])),
          aperture: l.fatto.aperture.map((a) => {
            const letta = g.generazione.aperture_sorgente?.find((v) => v.id === a.id)?.larghezzaScrittaCm;
            const larghezza = letta ?? arr(a.larghezza * f);
            const offset = arr((a.offset + a.larghezza / 2) * f - larghezza / 2);
            return dopoScala({ ...a, offset, larghezza }, ["offset", "larghezza"], ["altezza", "davanzale"]);
          }),
          quote: l.fatto.quote.map((q) => ({ ...q, p1: s(q.p1), p2: s(q.p2) })),
          testi: l.fatto.testi.map((t) => ({ ...t, posizione: s(t.posizione) })),
          elementi: l.fatto.elementi.map(e => {
            const spostato = { ...e, posizione: s(e.posizione) };
            return e.fonteIngombro ? ricalibraIngombro(spostato, f, "da_documento") : spostato;
          }),
          ...(l.fatto.aree ? { aree: l.fatto.aree.map((a) => ({ ...a, contorno: a.contorno.map(s) })) } : {}),
        },
      })),
    },
    generazione: {
      ...g.generazione,
      scala: g.generazione.scala ? { ...g.generazione.scala, metodo: "misura_utente", cm_per_unita: Math.round(g.generazione.scala.cm_per_unita * f * 10000) / 10000, da_confermare: false } : null,
      avvisi: g.generazione.avvisi.filter(a => !/^(Non ho trovato misure scritte|Sul disegno non ci sono misure|Ho trovato una sola misura per capire la scala)/.test(a)),
    },
  });
  // Una quota scritta resta fissa anche quando cambia la scala del foglio.
  // Rifiuta la calibrazione se due vani si sovrappongono o escono dalla parete.
  const quotate = new Set(g.generazione.aperture_sorgente?.filter(v => v.larghezzaScrittaCm).map(v => v.id));
  for (const livello of risultato.planimetria.livelli) {
    for (const muro of livello.fatto.muri) {
      const vani = livello.fatto.aperture.filter(a => a.muroId === muro.id).sort((a, b) => a.offset - b.offset);
      if (!vani.some(a => quotate.has(a.id))) continue;
      const lunghezza = distanza(muro.p1, muro.p2);
      let fine = 0;
      for (const vano of vani) {
        if (vano.offset < fine - 0.02 || vano.offset + vano.larghezza > lunghezza + 0.02) {
          throw new Error("La misura inserita è incompatibile con le aperture quotate su questa parete. Verifica la misura di riferimento.");
        }
        fine = vano.offset + vano.larghezza;
      }
    }
  }
  return risultato;
}

function soloInScala(g: PiantaGenerata) {
  if (g.generazione.ingresso !== "documento") throw new Error("La scala si conferma solo sui disegni in scala.");
}

/**
 * «Questa parete è 4,20 m»: tutta la pianta in scala si adegua. Vale solo per
 * i disegni in scala (catastale, geometra); su schizzo e descrizione la
 * misura si corregge parete per parete nell'editor.
 */
export function applicaMisuraUtente(g: PiantaGenerata, muroId: string, valoreCm: number): PiantaGenerata {
  soloInScala(g);
  const muro = g.planimetria.livelli.flatMap((l) => l.fatto.muri).find((w) => w.id === muroId);
  if (!muro || !(valoreCm > 0)) throw new Error("Parete o misura non valida.");
  const nuova = ridimensiona(g, valoreCm / distanza(muro.p1, muro.p2));
  for (const l of nuova.planimetria.livelli) {
    l.fatto.muri = l.fatto.muri.map((w) => {
      if (w.id !== muroId) return w;
      const misure: OrigineMisure = { spessore: w.origineMisure?.spessore ?? w.origine, altezza: w.origineMisure?.altezza ?? w.origine };
      return { ...w, ...origini("rilevata", misure) };
    });
  }
  return nuova;
}

/** Variante per locale: «il soggiorno è largo 4,20 m» (lato orizzontale x o verticale y). */
export function applicaMisuraLocale(g: PiantaGenerata, localeId: string, asse: "x" | "y", valoreCm: number): PiantaGenerata {
  soloInScala(g);
  const loc = g.planimetria.livelli.flatMap((l) => l.fatto.locali).find((l) => l.id === localeId);
  if (!loc || !(valoreCm > 0)) throw new Error("Locale o misura non valida.");
  const vals = loc.contorno.map((pt) => pt[asse]);
  const attuale = Math.max(...vals) - Math.min(...vals);
  if (!(attuale > 0)) throw new Error("Locale senza dimensione su quel lato.");
  return ridimensiona(g, valoreCm / attuale);
}
