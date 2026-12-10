/**
 * La scena: la pianta ridotta a poligoni, archi, cerchi e scritte, ognuno sul
 * suo livello (muri, aperture, quote…). PDF, SVG, PNG e DXF disegnano tutti la
 * stessa scena, così le quattro uscite non possono raccontare piante diverse.
 *
 * Coordinate in centimetri della pianta, y verso il basso. Le misure «di
 * foglio» (spessore delle linee, altezza delle scritte, distanza delle quote)
 * sono in millimetri stampati e passano in centimetri con la scala.
 */
import { NOMI_AREA, type TipoArea } from "../../../../shared/planimetrie/modello.ts";
import { latoEsterno } from "../../../../shared/planimetrie/serramenti.ts";
import {
  allarga, diff, distanza, lungo, numeroIt, per, puntiArco, posizioneEtichetta, riquadroDi, riquadroVuoto, sinistra, somma, versore,
  type Riquadro,
} from "./geometria";
import { ordineArrediInPianta, simboloElemento } from "./simboli";
import { texturaPavimento } from "./texture";
import type {
  AperturaVista, MuroVista, OrigineMisura, Punto, StatoCostruttivo, StileDisegno, VistaPianta,
} from "./tipi";

export type NomeLayer =
  | "TERRENO" | "ESTERNI" | "MURI" | "DEMOLIZIONI" | "NUOVO" | "APERTURE" | "LOCALI" | "PAVIMENTI" | "ARREDI" | "QUOTE" | "TESTI";

/** L'ordine in cui i livelli si disegnano: sotto i pavimenti, sopra le scritte. */
export const ORDINE_LAYER: NomeLayer[] = [
  "TERRENO", "ESTERNI", "PAVIMENTI", "LOCALI", "ARREDI", "MURI", "DEMOLIZIONI", "NUOVO", "APERTURE", "QUOTE", "TESTI",
];

export interface Tratto {
  colore: string;
  /** Spessore della linea stampata, in mm. */
  spessoreMm: number;
  /** Tratteggio stampato, in mm (pieno, vuoto, …). */
  tratteggioMm?: number[];
}

interface Base {
  layer: NomeLayer;
  /** Contorno di un’opera persistente: resta nel DXF anche senza texture decorative. */
  opera?: boolean;
}

export interface Poligono extends Base {
  tipo: "poligono";
  punti: Punto[];
  chiuso: boolean;
  riempimento?: string;
  tratto?: Tratto;
}

export interface Arco extends Base {
  tipo: "arco";
  centro: Punto;
  raggio: number;
  /** Radianti, crescenti in senso orario sullo schermo; `fine` > `inizio`. */
  inizio: number;
  fine: number;
  tratto: Tratto;
}

export interface Cerchio extends Base {
  tipo: "cerchio";
  centro: Punto;
  raggio: number;
  riempimento?: string;
  tratto?: Tratto;
}

export interface Testo extends Base {
  tipo: "testo";
  posizione: Punto;
  testo: string;
  /** Altezza del carattere stampato, in mm. */
  altezzaMm: number;
  allinea: "sinistra" | "centro" | "destra";
  verticale: "basso" | "centro" | "alto";
  /** Gradi, in senso orario sullo schermo. */
  rotazione: number;
  colore: string;
  grassetto?: boolean;
}

export type Primitiva = Poligono | Arco | Cerchio | Testo;

export interface Scena {
  primitive: Primitiva[];
  /** Tutto ciò che si disegna, quote e scritte comprese, in cm. */
  riquadro: Riquadro;
  scala: number;
  stile: StileDisegno;
}

export interface OpzioniScena {
  stile?: StileDisegno;
  /** Denominatore della scala (50 = 1:50): serve per spessori, scritte e quote. */
  scala?: number;
  /** Catene di quote sui lati esterni. Di serie sì. */
  quoteAutomatiche?: boolean | "ingombri";
  /** Le quote in metri («4,20») o in centimetri («420»). */
  unitaQuote?: "m" | "cm";
  /** Le scritte nei locali (nome, superficie, altezza). Di serie sì. */
  etichetteLocali?: boolean;
  /** Quando le misure sono già in tabella, lascia il solo nome se le tre righe coprono un arredo. */
  etichetteCompatte?: boolean;
}

// ─── Colori ──────────────────────────────────────────────────────────────────

/** Giallo e rosso della convenzione italiana; il nero dei muri esistenti. */
export const COLORI_STATO: Record<StatoCostruttivo, { riempimento: string; bordo: string }> = {
  esistente: { riempimento: "#3A3A3A", bordo: "#000000" },
  da_demolire: { riempimento: "#FFD400", bordo: "#7A6400" },
  nuovo: { riempimento: "#E30613", bordo: "#7A0008" },
};

const LAYER_STATO: Record<StatoCostruttivo, NomeLayer> = {
  esistente: "MURI",
  da_demolire: "DEMOLIZIONI",
  nuovo: "NUOVO",
};

const INCHIOSTRO = "#111111";
const GRIGIO_QUOTE = "#222222";

// ─── Muri ────────────────────────────────────────────────────────────────────

interface Intervallo {
  da: number;
  a: number;
}

/**
 * Quanto allungare (o accorciare, se negativo) un muro alle due estremità.
 * In un angolo, dove due muri finiscono nello stesso punto, ognuno si allunga
 * di mezzo spessore dell'altro e l'angolo si chiude. In una T, dove un muro
 * finisce sull'asse di un altro, si ferma sul filo di quello e non ci entra:
 * altrimenti un tramezzo giallo coprirebbe un pezzo di muro esterno che resta.
 */
export function allungamenti(m: MuroVista, muri: MuroVista[]): [number, number] {
  const tolleranza = 1;
  const allunga = (p: Punto) => {
    let angolo = 0, ti = 0;
    for (const o of muri) {
      if (o === m) continue;
      if (distanza(p, o.p1) <= tolleranza || distanza(p, o.p2) <= tolleranza) angolo = Math.max(angolo, o.spessore / 2);
      else if (distanzaPuntoAsse(p, o) <= tolleranza) ti = Math.max(ti, o.spessore / 2);
    }
    return angolo > 0 ? angolo : -ti;
  };
  return [allunga(m.p1), allunga(m.p2)];
}

function distanzaPuntoAsse(p: Punto, m: MuroVista): number {
  const ab = diff(m.p2, m.p1);
  const l2 = ab.x * ab.x + ab.y * ab.y;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - m.p1.x) * ab.x + (p.y - m.p1.y) * ab.y) / l2));
  return distanza(p, lungo(m.p1, ab, t));
}

/** Il rettangolo del muro fra le ascisse `da` e `a` (cm dall'inizio dell'asse). */
export function quadMuro(m: MuroVista, da: number, a: number): Punto[] {
  const d = versore(diff(m.p2, m.p1));
  const n = per(sinistra(d), m.spessore / 2);
  const p0 = lungo(m.p1, d, da), p1 = lungo(m.p1, d, a);
  return [somma(p0, n), somma(p1, n), diff(p1, n), diff(p0, n)];
}

export function intervalliAperture(m: MuroVista, aperture: AperturaVista[]): (Intervallo & { apertura: AperturaVista })[] {
  const L = distanza(m.p1, m.p2);
  return aperture
    .filter((a) => a.muroId === m.id)
    .map((a) => ({ da: Math.max(0, a.distanza), a: Math.min(L, a.distanza + a.larghezza), apertura: a }))
    .filter((i) => i.a > i.da)
    .sort((x, y) => x.da - y.da);
}

/** Il muro meno i vani delle aperture: i pezzi pieni, da `-e1` a `L + e2`. */
export function pezziMuro(m: MuroVista, muri: MuroVista[], aperture: AperturaVista[]): Intervallo[] {
  const L = distanza(m.p1, m.p2);
  const [e1, e2] = allungamenti(m, muri);
  const pezzi: Intervallo[] = [];
  let cursore = -e1;
  for (const v of intervalliAperture(m, aperture)) {
    if (v.da > cursore + 1e-6) pezzi.push({ da: cursore, a: v.da });
    cursore = Math.max(cursore, v.a);
  }
  if (L + e2 > cursore + 1e-6) pezzi.push({ da: cursore, a: L + e2 });
  return pezzi;
}

/** Colori delle aree esterne nel disegno (presentazione: pieno; tecnico: solo il bordo). */
const COLORI_AREA: Record<string, { pieno: string; bordo: string }> = {
  prato: { pieno: "#DCEFC8", bordo: "#7FA865" },
  aiuola: { pieno: "#BFDDA2", bordo: "#6A9A4F" },
  pavimentato: { pieno: "#EDE7DC", bordo: "#B3A893" },
  vialetto: { pieno: "#E8E2D6", bordo: "#A89F8C" },
  ghiaia: { pieno: "#E6E5DF", bordo: "#A3A39A" },
  parcheggio: { pieno: "#D9D9D9", bordo: "#8C8C8C" },
  orto: { pieno: "#E6D5B6", bordo: "#A0835A" },
};

// ─── Zone delle tavole di vendita ────────────────────────────────────────────

export type ZonaLocale = "giorno" | "notte" | "servizi" | "comuni" | "esterni";
export const COLORI_ZONA: Record<ZonaLocale, { pieno: string; nome: string }> = {
  giorno: { pieno: "#FCE7B2", nome: "Zona giorno" },
  notte: { pieno: "#C9DDF5", nome: "Zona notte" },
  servizi: { pieno: "#CDEBDF", nome: "Bagni e servizi" },
  comuni: { pieno: "#E5E1DA", nome: "Parti comuni" },
  esterni: { pieno: "#DDEFC6", nome: "Balconi e terrazzi" },
};

/** La zona dalla destinazione, e dal nome se la destinazione è generica («letto», «dis.», «atrio»). */
export function zonaDelLocale(l: { destinazione?: string; nome: string }): ZonaLocale {
  const d = l.destinazione ?? "", n = l.nome.toLowerCase();
  if (/balcon|terrazz|loggia|portico|giardin/.test(d + " " + n)) return "esterni";
  if (/atrio|scal[ae]\b|androne|condomin|pianerottol|vano scala/.test(n) || d === "scala") return "comuni";
  if (/camera|letto/.test(d) || /\bletto\b|camer/.test(n)) return "notte";
  if (/bagno|lavanderia|ripostiglio|disimpegno|corridoio|cabina|guardaroba|wc|cantina|locale_tecnico/.test(d)
    || /bagn|\bwc\b|\bdis\b|disimp|\brip\b|ripost|corrid|armadio|cabina|lavand|cantin/.test(n)) return "servizi";
  return "giorno";
}

// ─── Costruzione ─────────────────────────────────────────────────────────────

export function costruisciScena(vista: VistaPianta, opzioni: OpzioniScena = {}): Scena {
  const stile = opzioni.stile ?? "tecnico";
  const scala = opzioni.scala ?? 50;
  /** Millimetri stampati → centimetri della pianta. */
  const mm = (v: number) => (v * scala) / 10;
  const presentazione = stile === "presentazione";
  const primitive: Primitiva[] = [];
  const muriPerId = new Map(vista.muri.map((m) => [m.id, m]));

  // Lotto e aree esterne: sotto tutto. Il lotto è il confine (tratto e punto rosso), le aree
  // hanno il loro colore in presentazione e solo il contorno, col nome, nel tecnico.
  for (const a of vista.aree ?? []) {
    if (a.contorno.length < 3) continue;
    const lotto = a.tipo === "lotto";
    const colore = COLORI_AREA[a.tipo] ?? COLORI_AREA.prato;
    primitive.push({
      tipo: "poligono", layer: "ESTERNI", punti: a.contorno, chiuso: true,
      ...(lotto || stile === "tecnico" ? {} : { riempimento: colore.pieno }),
      tratto: lotto ? { colore: "#DC2626", spessoreMm: 0.35, tratteggioMm: [6, 1.5, 1, 1.5] } : { colore: colore.bordo, spessoreMm: 0.13, ...(a.stato === "nuovo" ? { tratteggioMm: [2, 1] } : {}) },
    });
    const etichetta = `${a.nome || NOMI_AREA[a.tipo as TipoArea] || a.tipo}${a.superficieMq && !lotto ? ` ${numeroIt(a.superficieMq)} m²` : ""}`;
    const pos = lotto ? a.contorno.reduce((m, p) => (p.y < m.y || (p.y === m.y && p.x < m.x) ? p : m)) : a.contorno.reduce((t, p) => ({ x: t.x + p.x / a.contorno.length, y: t.y + p.y / a.contorno.length }), { x: 0, y: 0 });
    primitive.push({
      tipo: "testo", layer: "ESTERNI", posizione: lotto ? { x: pos.x + mm(2), y: pos.y + mm(2) } : pos, testo: etichetta, altezzaMm: 2,
      allinea: lotto ? "sinistra" : "centro", verticale: lotto ? "alto" : "centro", rotazione: 0, colore: lotto ? "#DC2626" : "#4D7C0F",
    });
  }

  // Terreno: curve di livello marroni sottili (ogni metro un po' più marcate, con la quota) e
  // la quota dei punti misurati accanto al loro simbolo.
  if (vista.terreno) {
    const scritte = new Set<number>();
    for (const c of vista.terreno.curve) {
      const metro = Math.abs(c.quota % 100) < 1;
      primitive.push({ tipo: "poligono", layer: "TERRENO", punti: [c.a, c.b], chiuso: false, tratto: { colore: "#92400E", spessoreMm: metro ? 0.18 : 0.09 } });
      if (metro && !scritte.has(c.quota)) {
        scritte.add(c.quota);
        primitive.push({ tipo: "testo", layer: "TERRENO", posizione: { x: (c.a.x + c.b.x) / 2, y: (c.a.y + c.b.y) / 2 }, testo: `${(c.quota / 100).toLocaleString("it-IT")}`, altezzaMm: 1.8, allinea: "centro", verticale: "centro", rotazione: 0, colore: "#92400E" });
      }
    }
    for (const q of vista.terreno.punti) {
      primitive.push({ tipo: "testo", layer: "TERRENO", posizione: { x: q.posizione.x + mm(3), y: q.posizione.y - mm(3) }, testo: q.testo, altezzaMm: 2, allinea: "sinistra", verticale: "centro", rotazione: 0, colore: "#92400E" });
    }
  }

  // Pavimenti (solo presentazione) e contorni dei locali
  for (const l of vista.locali) {
    if (l.contorno.length < 3) continue;
    if (presentazione) {
      const t = texturaPavimento(l);
      primitive.push({ tipo: "poligono", layer: "PAVIMENTI", punti: l.contorno, chiuso: true, riempimento: t.colore });
      for (const [a, b] of t.linee) {
        primitive.push({
          tipo: "poligono", layer: "PAVIMENTI", punti: [a, b], chiuso: false,
          tratto: { colore: t.coloreLinee, spessoreMm: t.spessoreMm },
        });
      }
    }
    if (stile === "zone") {
      primitive.push({ tipo: "poligono", layer: "PAVIMENTI", punti: l.contorno, chiuso: true, riempimento: COLORI_ZONA[zonaDelLocale(l)].pieno });
    }
    primitive.push({
      tipo: "poligono", layer: "LOCALI", punti: l.contorno, chiuso: true,
      tratto: { colore: presentazione ? "#9A9488" : "#9CA3AF", spessoreMm: 0.1 },
    });
  }

  // Arredi e sanitari
  for (const e of [...vista.elementi].sort(ordineArrediInPianta)) primitive.push(...simboloElemento(e, stile));

  // Muri: prima gli esistenti, poi il giallo, poi il rosso (sopra gli altri).
  // Ogni pezzo si disegna due volte: prima il bordo (spessore doppio), poi il
  // pieno sopra. Il pieno copre la metà interna del bordo e i bordi che cadono
  // dentro un altro muro: resta il contorno dell'unione, senza righe negli angoli.
  const bordi: Poligono[] = [], pieni: Poligono[] = [];
  const ordineStati: StatoCostruttivo[] = ["esistente", "da_demolire", "nuovo"];
  for (const stato of ordineStati) {
    for (const m of vista.muri.filter((x) => x.stato === stato)) {
      const colori = COLORI_STATO[m.stato];
      const riempimento = presentazione && m.stato === "esistente" ? "#2B2B2B" : colori.riempimento;
      for (const p of pezziMuro(m, vista.muri, vista.aperture)) {
        const punti = quadMuro(m, p.da, p.a);
        bordi.push({
          tipo: "poligono", layer: LAYER_STATO[m.stato], punti, chiuso: true,
          tratto: { colore: colori.bordo, spessoreMm: 2 * (m.stato === "esistente" ? 0.35 : 0.25) },
        });
        pieni.push({ tipo: "poligono", layer: LAYER_STATO[m.stato], punti, chiuso: true, riempimento });
      }
    }
  }

  primitive.push(...bordi);
  bordi.length = 0;
  // Vani: un'apertura nuova in un muro che resta è un pezzo di muro da demolire;
  // un'apertura che si chiude è un tamponamento nuovo.
  for (const m of vista.muri) {
    if (m.stato !== "esistente") continue;
    for (const v of intervalliAperture(m, vista.aperture)) {
      const s = v.apertura.stato;
      if (s === "esistente") continue;
      const statoVano: StatoCostruttivo = s === "nuovo" ? "da_demolire" : "nuovo";
      const punti = quadMuro(m, v.da, v.a);
      bordi.push({ tipo: "poligono", layer: LAYER_STATO[statoVano], punti, chiuso: true, tratto: { colore: COLORI_STATO[statoVano].bordo, spessoreMm: 0.5 } });
      pieni.push({ tipo: "poligono", layer: LAYER_STATO[statoVano], punti, chiuso: true, riempimento: COLORI_STATO[statoVano].riempimento });
    }
  }
  primitive.push(...bordi, ...pieni);

  // Aperture
  for (const a of vista.aperture) {
    const m = muriPerId.get(a.muroId);
    if (m) primitive.push(...simboloApertura(a, m, presentazione), ...simboloOscurante(a, m, presentazione, vista.locali.map((l) => l.contorno)), ...simboloZanzariera(a, m, presentazione, vista.locali.map((l) => l.contorno)));
  }

  // Quote
  const formato = (cm: number, origine?: OrigineMisura) => {
    const t = opzioni.unitaQuote === "cm" ? String(Math.round(cm)) : numeroIt(cm / 100);
    return origine === "stimata" ? `~${t}` : t;
  };
  for (const q of vista.quote) {
    const d = versore(diff(q.p2, q.p1));
    const n = sinistra(d);
    const segno = q.scostamento >= 0 ? 1 : -1;
    primitive.push(...quota(q.p1, q.p2, per(n, segno), Math.abs(q.scostamento), q.testo ?? formato(distanza(q.p1, q.p2), q.origine), mm));
  }
  if (opzioni.quoteAutomatiche ?? true) primitive.push(...quoteEsterne(vista, mm, (cm) => formato(cm), opzioni.quoteAutomatiche === "ingombri"));

  // Scritte dei locali: lontano dagli arredi; in un corridoio stretto si girano
  if (opzioni.etichetteLocali ?? true) {
    const puntiDi = (ps: Primitiva[]) => ps.flatMap((x) =>
      x.tipo === "poligono" ? x.punti : x.tipo === "arco" ? puntiArco(x.centro, x.raggio, x.inizio, x.fine, 15) : []);
    const ostacoli = [
      // Le quote manuali possono passare nel mezzo dei corridoi: le etichette
      // dei locali le evitano come evitano gli ingombri di arredi e porte.
      ...primitive.flatMap(p => {
        if (p.tipo !== "testo" || p.layer !== "QUOTE") return [];
        const w = larghezzaTesto(p.testo, mm(p.altezzaMm)), h = mm(p.altezzaMm * 1.4);
        const rad = p.rotazione * Math.PI / 180, c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
        const dx = (c * w + s * h) / 2 + mm(.6), dy = (s * w + c * h) / 2 + mm(.6);
        return [{ minX: p.posizione.x - dx, maxX: p.posizione.x + dx, minY: p.posizione.y - dy, maxY: p.posizione.y + dy }];
      }),
      ...vista.elementi.map((e) => riquadroDi(puntiDi(simboloElemento(e, "tecnico")))),
      ...vista.aperture.filter((a) => a.tipo !== "finestra").flatMap((a) => {
        const m = muriPerId.get(a.muroId);
        return m ? [riquadroDi(puntiDi(simboloApertura(a, m, false)))] : [];
      }),
    ];
    for (const l of vista.locali) {
      if (l.contorno.length < 3) continue;
      const stimata = l.origine === "stimata";
      const righe: { testo: string; altezza: number; grassetto?: boolean }[] = [
        { testo: l.nome, altezza: 2.6, grassetto: true },
        { testo: `${numeroIt(l.superficieMq ?? 0)} m²${stimata ? " *" : ""}`, altezza: 2.2 },
      ];
      if (l.altezza) righe.push({ testo: `h ${numeroIt(l.altezza / 100)} m`, altezza: 1.9 });
      const r = riquadroDi(l.contorno);
      const largo = Math.max(...righe.map((x) => larghezzaTesto(x.testo, mm(x.altezza))));
      const alto = righe.reduce((s, x) => s + mm(x.altezza * 1.6), 0);
      // Girata di 90° se non sta in orizzontale e il locale è più alto che largo
      const gira = largo > (r.maxX - r.minX) * 0.75 && r.maxY - r.minY > r.maxX - r.minX;
      const spazio = gira ? r.maxY - r.minY : r.maxX - r.minX;
      const riduci = Math.min(1, (spazio * 0.92) / largo);
      const [bw, bh] = gira ? [alto * riduci, largo * riduci] : [largo * riduci, alto * riduci];
      const pos = posizioneEtichetta(l.contorno, { ostacoli, larghezza: bw, altezza: bh });
      if (opzioni.etichetteCompatte && !pos.libera) {
        const corpo = Math.min(2, 2.6 * riduci);
        const larghezza = larghezzaTesto(l.nome, mm(corpo));
        const altezza = mm(corpo * 1.4);
        const orizz = posizioneEtichetta(l.contorno, { ostacoli, larghezza, altezza });
        const vert = orizz.libera ? undefined : posizioneEtichetta(l.contorno, { ostacoli, larghezza: altezza, altezza: larghezza });
        const ruotata = !orizz.libera && (vert?.libera || gira);
        primitive.push({
          tipo: "testo", layer: "TESTI", testo: l.nome, posizione: ruotata && vert ? vert.punto : orizz.punto,
          altezzaMm: corpo, grassetto: true, allinea: "centro", verticale: "centro", rotazione: ruotata ? -90 : 0,
          colore: presentazione ? "#1F2937" : INCHIOSTRO,
        });
        continue;
      }
      const c = pos.punto;
      const versoRighe = gira ? { x: 1, y: 0 } : { x: 0, y: 1 };
      let s = -(alto * riduci) / 2;
      for (const x of righe) {
        const h = mm(x.altezza * 1.6) * riduci;
        primitive.push({
          tipo: "testo", layer: "TESTI", posizione: lungo(c, versoRighe, s + h / 2), testo: x.testo, altezzaMm: x.altezza * riduci,
          allinea: "centro", verticale: "centro", rotazione: gira ? -90 : 0, colore: presentazione ? "#1F2937" : INCHIOSTRO,
          grassetto: x.grassetto,
        });
        s += h;
      }
    }
  }

  for (const t of vista.testi) {
    primitive.push({
      tipo: "testo", layer: "TESTI", posizione: t.posizione, testo: t.testo, altezzaMm: t.altezzaMm ?? 2.5,
      allinea: "centro", verticale: "centro", rotazione: t.rotazione ?? 0, colore: INCHIOSTRO,
    });
  }

  primitive.push(...(vista.opere ?? []));
  return { primitive, riquadro: riquadroScena(primitive, scala), scala, stile };
}

/** Larghezza stimata di una scritta alta `altezza` (maiuscole): Helvetica, lettere miste. */
export const larghezzaTesto = (testo: string, altezza: number) => testo.length * altezza * 0.7;

/** Il riquadro di tutto ciò che si vede, scritte comprese (larghezza stimata). */
export function riquadroScena(primitive: Primitiva[], scala: number): Riquadro {
  const r = riquadroVuoto();
  const mm = (v: number) => (v * scala) / 10;
  for (const p of primitive) {
    if (p.tipo === "poligono") p.punti.forEach((q) => allarga(r, q));
    else if (p.tipo === "arco") puntiArco(p.centro, p.raggio, p.inizio, p.fine, 5).forEach((q) => allarga(r, q));
    else if (p.tipo === "cerchio") allarga(r, p.centro, p.raggio);
    else {
      const meta = Math.max(larghezzaTesto(p.testo, mm(p.altezzaMm)) / 2, mm(p.altezzaMm));
      allarga(r, p.posizione, meta);
    }
  }
  return r;
}

// ─── Aperture ────────────────────────────────────────────────────────────────

function trattoApertura(a: AperturaVista, presentazione: boolean, spessoreMm: number): Tratto {
  if (a.stato === "nuovo") return { colore: COLORI_STATO.nuovo.riempimento, spessoreMm };
  if (a.stato === "da_demolire") return { colore: "#B89600", spessoreMm, tratteggioMm: [1.2, 0.8] };
  return { colore: presentazione ? "#374151" : INCHIOSTRO, spessoreMm };
}

/** L'anta che gira: la linea dell'anta aperta a 90° e l'arco fino alla battuta. */
function anta(cerniera: Punto, verso: Punto, battuta: Punto, raggio: number, tratto: Tratto, chiaro?: string): Primitiva[] {
  const aperta = lungo(cerniera, verso, raggio);
  const aAperta = Math.atan2(verso.y, verso.x);
  const dirBattuta = versore(diff(battuta, cerniera));
  let aBattuta = Math.atan2(dirBattuta.y, dirBattuta.x);
  while (aBattuta - aAperta > Math.PI) aBattuta -= 2 * Math.PI;
  while (aBattuta - aAperta < -Math.PI) aBattuta += 2 * Math.PI;
  const [inizio, fine] = aAperta < aBattuta ? [aAperta, aBattuta] : [aBattuta, aAperta];
  const out: Primitiva[] = [];
  if (chiaro) {
    out.push({
      tipo: "poligono", layer: "APERTURE", chiuso: true, riempimento: chiaro,
      punti: [cerniera, ...puntiArco(cerniera, raggio, inizio, fine)],
    });
  }
  out.push(
    { tipo: "poligono", layer: "APERTURE", punti: [cerniera, aperta], chiuso: false, tratto: { ...tratto, spessoreMm: tratto.spessoreMm * 1.6 } },
    { tipo: "arco", layer: "APERTURE", centro: cerniera, raggio, inizio, fine, tratto: { ...tratto, spessoreMm: tratto.spessoreMm * 0.7 } },
  );
  return out;
}

export function simboloApertura(a: AperturaVista, m: MuroVista, presentazione: boolean): Primitiva[] {
  const d = versore(diff(m.p2, m.p1));
  const nSin = sinistra(d);
  const latoN = a.lato === "destra" ? per(nSin, -1) : nSin;
  const t = m.spessore;
  const da = a.distanza, aa = a.distanza + a.larghezza;
  const asse = (s: number, off = 0) => somma(lungo(m.p1, d, s), per(latoN, off));
  const tratto = trattoApertura(a, presentazione, 0.18);
  const out: Primitiva[] = [];

  // Le spalle del vano, sottili
  for (const s of [da, aa]) {
    out.push({ tipo: "poligono", layer: "APERTURE", punti: [asse(s, t / 2), asse(s, -t / 2)], chiuso: false, tratto: { ...tratto, spessoreMm: 0.13 } });
  }

  // Varco o vano senza anta: solo le spalle
  if (a.tipo === "varco" || a.manovra === "nessuna") return out;

  // Porta a scomparsa: la tasca nel muro (tratteggiata) a fianco del vano e l'anta chiusa nel vano
  if (a.sistema === "scorrevole_scomparsa" && a.tipo !== "finestra") {
    const lungoMuro = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y);
    const dopo = lungoMuro - aa >= da;
    const tratteggio = { ...tratto, spessoreMm: 0.13, tratteggioMm: [1.2, 0.8] };
    const s1 = dopo ? aa : da, s2 = dopo ? aa + a.larghezza + 5 : da - a.larghezza - 5;
    out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: tratteggio, punti: [asse(s1, t / 2 - 1), asse(s2, t / 2 - 1), asse(s2, -t / 2 + 1), asse(s1, -t / 2 + 1)] });
    out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: { ...tratto, spessoreMm: tratto.spessoreMm * 1.4 }, punti: [asse(da, 0), asse(aa, 0)] });
    return out;
  }
  // Porta a libro: le ante ripiegate fanno uno zig-zag nel vano
  if (a.sistema === "libro" && a.tipo !== "finestra") {
    const passi = Math.max(2, (a.ante ?? 2) * 2);
    const pt = Array.from({ length: passi + 1 }, (_, i) => asse(da + (a.larghezza * i) / passi, i % 2 ? t * 0.35 : -t * 0.35));
    out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: { ...tratto, spessoreMm: tratto.spessoreMm * 1.2 }, punti: pt });
    return out;
  }
  // Fisso: solo il vetro
  if (a.sistema === "fisso" && a.tipo !== "finestra") {
    out.push({ tipo: "poligono", layer: "APERTURE", punti: [asse(da, 0), asse(aa, 0)], chiuso: false, tratto: { ...tratto, spessoreMm: 0.13 } });
    return out;
  }
  if (a.tipo === "porta" && a.manovra === "scorrevole") {
    // L'anta chiusa, sottile, sul lato dove scorre, e la linea del binario
    const s0 = da, s1 = aa;
    const off = t / 2 + 2;
    out.push({
      tipo: "poligono", layer: "APERTURE", chiuso: true, riempimento: presentazione ? "#FFFFFF" : undefined, tratto,
      punti: [asse(Math.min(s0, s1), off), asse(Math.max(s0, s1), off), asse(Math.max(s0, s1), off + 4), asse(Math.min(s0, s1), off + 4)],
    });
    out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: { ...tratto, spessoreMm: 0.13 }, punti: [asse(da, off + 9), asse(aa, off + 9)] });
    return out;
  }

  if (a.tipo === "porta" && (a.ante ?? 1) >= 2 && a.manovra !== "scorrevole") {
    // porta a due ante: ognuna mezza luce, cerniere alle due spalle
    const meta = a.larghezza / 2, faccia = (s: number) => asse(s, t / 2);
    out.push(...anta(faccia(da), latoN, faccia(da + meta), meta, tratto, presentazione ? "rgba(255,255,255,0.55)" : undefined), ...anta(faccia(aa), latoN, faccia(aa - meta), meta, tratto, presentazione ? "rgba(255,255,255,0.55)" : undefined));
    return out;
  }
  if (a.tipo === "porta") {
    const inizio = a.cerniera !== "fine";
    const cerniera = asse(inizio ? da : aa, t / 2);
    const battuta = asse(inizio ? aa : da, t / 2);
    out.push(...anta(cerniera, latoN, battuta, a.larghezza, tratto, presentazione ? "rgba(255,255,255,0.55)" : undefined));
    return out;
  }

  // Finestra e portafinestra: il telaio nello spessore del muro, il vetro in mezzo
  const telaio = Math.max(4, t / 3);
  out.push({
    tipo: "poligono", layer: "APERTURE", chiuso: true,
    punti: [asse(da, telaio / 2), asse(aa, telaio / 2), asse(aa, -telaio / 2), asse(da, -telaio / 2)],
    riempimento: presentazione ? "#CFE8F5" : "#FFFFFF", tratto,
  });
  out.push({ tipo: "poligono", layer: "APERTURE", punti: [asse(da, 0), asse(aa, 0)], chiuso: false, tratto: { ...tratto, spessoreMm: 0.13 } });
  // Il davanzale sul filo esterno (il lato opposto a quello dove si apre)
  if (a.tipo === "finestra") {
    out.push({ tipo: "poligono", layer: "APERTURE", punti: [asse(da - 3, -t / 2), asse(aa + 3, -t / 2)], chiuso: false, tratto });
  }
  // Montanti fra le ante (e anta scorrevole davanti al vetro per i sistemi a scorrere)
  const nAnte = Math.max(1, a.ante ?? 1);
  for (let i = 1; i < nAnte; i++) out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: { ...tratto, spessoreMm: 0.2 }, punti: [asse(da + (a.larghezza * i) / nAnte, telaio / 2), asse(da + (a.larghezza * i) / nAnte, -telaio / 2)] });
  if (a.manovra === "scorrevole") {
    for (let i = 0; i < nAnte; i++) {
      const off = i % 2 ? -(t / 2 + 3) : t / 2 + 3;
      out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: { ...tratto, spessoreMm: tratto.spessoreMm * 1.4 }, punti: [asse(da + (a.larghezza * i) / nAnte, off), asse(da + (a.larghezza * (i + 1)) / nAnte + (i < nAnte - 1 ? 4 : 0), off)] });
    }
  }
  if (a.tipo === "portafinestra" && a.manovra === "battente") {
    const ante = a.ante ?? 2;
    const faccia = (s: number) => asse(s, t / 2);
    const tr = { ...tratto, tratteggioMm: undefined as number[] | undefined };
    if (ante === 2) {
      const meta = a.larghezza / 2;
      out.push(...anta(faccia(da), latoN, faccia(da + meta), meta, tr), ...anta(faccia(aa), latoN, faccia(aa - meta), meta, tr));
    } else {
      out.push(...anta(faccia(da), latoN, faccia(aa), a.larghezza, tr));
    }
  }
  return out;
}

/**
 * Oscurante di una finestra in pianta: cassonetto tratteggiato sopra il vano (nello spessore del muro, o sul prospetto
 * se è esterno), guide di tapparelle e veneziane sul filo esterno, ante aperte a 90° per persiane (fuori) e scuri (dentro).
 * L'esterno è il lato senza stanze; se non si capisce, quello opposto a dove si apre l'anta (come il davanzale).
 */
export function simboloOscurante(a: AperturaVista, m: MuroVista, presentazione: boolean, contorni: Punto[][]): Primitiva[] {
  const o = a.oscurante;
  if (!o) return [];
  const d = versore(diff(m.p2, m.p1));
  const nSin = sinistra(d);
  const latoN = a.lato === "destra" ? per(nSin, -1) : nSin;
  const t = m.spessore, h = t / 2;
  const da = a.distanza, aa = a.distanza + a.larghezza;
  const centro = somma(lungo(m.p1, d, (da + aa) / 2), per(latoN, 0));
  const fuori = latoEsterno(centro, latoN, t, contorni) || -1;
  const asse = (s: number, off = 0) => somma(lungo(m.p1, d, s), per(latoN, off * fuori));
  const tratto = trattoApertura(a, presentazione, 0.13);
  const tratteggio = { ...tratto, tratteggioMm: [1.2, 0.8] };
  const out: Primitiva[] = [];
  const c = o.cassonetto;
  if (c) {
    const [x0, x1] = c.tipo === "esterno" ? [h, h + c.altezza] : [-(h - 1), Math.min(h - 1, -(h - 1) + c.profondita)];
    out.push({ tipo: "poligono", layer: "APERTURE", chiuso: true, tratto: tratteggio, punti: [asse(da, x0), asse(aa, x0), asse(aa, x1), asse(da, x1)] });
  }
  if (o.tipo === "tapparella" || o.tipo === "veneziana") {
    for (const s of [da, aa]) out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: { ...tratto, spessoreMm: 0.3 }, punti: [asse(s, h), asse(s, h + 4)] });
    return out;
  }
  const verso = o.tipo === "persiana" ? 1 : -1;
  const foglia = a.larghezza / Math.max(1, o.ante);
  const sin = Math.ceil(Math.max(1, o.ante) / 2), des = Math.max(1, o.ante) - sin;
  for (let i = 0; i < sin; i++) out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto, punti: [asse(da - i * 2, verso * h), asse(da - i * 2, verso * (h + foglia))] });
  for (let i = 0; i < des; i++) out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto, punti: [asse(aa + i * 2, verso * h), asse(aa + i * 2, verso * (h + foglia))] });
  return out;
}

/** Zanzariera: una linea a tratti sul filo interno del vano (più il segno del tipo: zig-zag, cassetta, anta). */
export function simboloZanzariera(a: AperturaVista, m: MuroVista, presentazione: boolean, contorni: Punto[][]): Primitiva[] {
  const z = a.zanzariera;
  if (!z) return [];
  const d = versore(diff(m.p2, m.p1));
  const nSin = sinistra(d);
  const latoN = a.lato === "destra" ? per(nSin, -1) : nSin;
  const t = m.spessore, h = t / 2;
  const da = a.distanza, aa = a.distanza + a.larghezza;
  const centro = lungo(m.p1, d, (da + aa) / 2);
  const fuori = latoEsterno(centro, latoN, t, contorni) || -1;
  // l'interno è dalla parte opposta all'esterno
  const asse = (s: number, off = 0) => somma(lungo(m.p1, d, s), per(latoN, off * -fuori));
  const tratto = trattoApertura(a, presentazione, 0.1);
  const y = h + 2;
  const out: Primitiva[] = [{ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: { ...tratto, tratteggioMm: [0.4, 0.8] }, punti: [asse(da, y), asse(aa, y)] }];
  if (z.tipo === "plisse") {
    const pt = Array.from({ length: 9 }, (_, i) => asse(aa - (Math.min(a.larghezza / 3, 30) * i) / 8, y + (i % 2 ? 2 : -2)));
    out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto, punti: pt });
  } else if (z.tipo === "verticale") {
    out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto, punti: [asse(da, y - 3), asse(aa, y - 3)] }, { tipo: "poligono", layer: "APERTURE", chiuso: false, tratto, punti: [asse(da, y + 3), asse(aa, y + 3)] });
  } else if (z.tipo === "battente") {
    out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto, punti: [asse(da, y), asse(da + a.larghezza * 0.7, y + a.larghezza * 0.7)] });
  } else {
    for (const s of [da, aa]) out.push({ tipo: "poligono", layer: "APERTURE", chiuso: false, tratto: { ...tratto, spessoreMm: 0.2 }, punti: [asse(s, y - 2), asse(s, y + 2)] });
  }
  return out;
}

// ─── Quote ───────────────────────────────────────────────────────────────────

/**
 * Una quota: linee di richiamo, linea di quota con i tagli a 45° e il numero
 * sopra. `fuori` è il versore verso cui si sposta la linea di quota.
 */
export function quota(a: Punto, b: Punto, fuori: Punto, distanzaCm: number, testo: string, mm: (v: number) => number): Primitiva[] {
  const tratto: Tratto = { colore: GRIGIO_QUOTE, spessoreMm: 0.13 };
  const a1 = somma(a, per(fuori, distanzaCm)), b1 = somma(b, per(fuori, distanzaCm));
  const staccoInizio = Math.min(mm(1), distanzaCm * 0.3);
  const d = versore(diff(b, a));
  const obliquo = versore(somma(d, fuori));
  const taglio = (p: Punto): Primitiva => ({
    tipo: "poligono", layer: "QUOTE", chiuso: false, tratto: { ...tratto, spessoreMm: 0.3 },
    punti: [somma(p, per(obliquo, -mm(1.1))), somma(p, per(obliquo, mm(1.1)))],
  });
  let rotazione = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  if (rotazione > 89.5) rotazione -= 180;
  if (rotazione <= -90.5) rotazione += 180;
  const altezza = 2;
  const centro = somma(per(somma(a1, b1), 0.5), per(fuori, mm(0.9 + altezza / 2)));
  return [
    { tipo: "poligono", layer: "QUOTE", chiuso: false, tratto, punti: [somma(a, per(fuori, staccoInizio)), somma(a1, per(fuori, mm(1.5)))] },
    { tipo: "poligono", layer: "QUOTE", chiuso: false, tratto, punti: [somma(b, per(fuori, staccoInizio)), somma(b1, per(fuori, mm(1.5)))] },
    { tipo: "poligono", layer: "QUOTE", chiuso: false, tratto, punti: [somma(a1, per(d, -mm(1.5))), somma(b1, per(d, mm(1.5)))] },
    taglio(a1),
    taglio(b1),
    {
      tipo: "testo", layer: "QUOTE", posizione: centro, testo, altezzaMm: altezza, allinea: "centro", verticale: "centro",
      rotazione, colore: GRIGIO_QUOTE,
    },
  ];
}

type Lato = "nord" | "sud" | "ovest" | "est";

/**
 * Le quote dei lati esterni, come le fa il geometra: una catena con i vani
 * delle aperture e, più fuori, la misura totale. Valgono per i muri che stanno
 * sul bordo del riquadro della pianta (le piante a L hanno anche le quote del
 * modello).
 */
export function quoteEsterne(vista: VistaPianta, mm: (v: number) => number, formato: (cm: number) => string, soliIngombri = false): Primitiva[] {
  if (vista.muri.length === 0) return [];
  const bordo = riquadroVuoto();
  const pezzi = new Map<MuroVista, Punto[][]>();
  for (const m of vista.muri) {
    const q = pezziMuro(m, vista.muri, []).map((p) => quadMuro(m, p.da, p.a));
    pezzi.set(m, q);
    q.flat().forEach((p) => allarga(bordo, p));
  }
  if (soliIngombri) {
    const {minX,minY,maxX,maxY} = bordo;
    const righeManuali = vista.quote.flatMap(q => {
      const normale = per(sinistra(versore(diff(q.p2, q.p1))), q.scostamento);
      return [somma(q.p1, normale), somma(q.p2, normale)];
    });
    const piuInBasso = righeManuali.reduce((y, p) => Math.max(y, p.y), maxY);
    const piuASinistra = righeManuali.reduce((x, p) => Math.min(x, p.x), minX);
    return [
      ...quota({x:minX,y:maxY},{x:maxX,y:maxY},{x:0,y:1},piuInBasso-maxY+mm(7),formato(maxX-minX),mm),
      ...quota({x:minX,y:minY},{x:minX,y:maxY},{x:-1,y:0},minX-piuASinistra+mm(7),formato(maxY-minY),mm),
    ];
  }
  const out: Primitiva[] = [];
  const lati: { lato: Lato; orizzontale: boolean; valore: number; fuori: Punto }[] = [
    { lato: "nord", orizzontale: true, valore: bordo.minY, fuori: { x: 0, y: -1 } },
    { lato: "sud", orizzontale: true, valore: bordo.maxY, fuori: { x: 0, y: 1 } },
    { lato: "ovest", orizzontale: false, valore: bordo.minX, fuori: { x: -1, y: 0 } },
    { lato: "est", orizzontale: false, valore: bordo.maxX, fuori: { x: 1, y: 0 } },
  ];
  for (const s of lati) {
    const sulLato = vista.muri.filter((m) => {
      const d = versore(diff(m.p2, m.p1));
      const parallelo = s.orizzontale ? Math.abs(d.y) < 1e-6 : Math.abs(d.x) < 1e-6;
      if (!parallelo) return false;
      const filo = (s.orizzontale ? m.p1.y : m.p1.x) + (s.lato === "nord" || s.lato === "ovest" ? -1 : 1) * (m.spessore / 2);
      return Math.abs(filo - s.valore) < 1;
    });
    if (sulLato.length === 0) continue;
    const coord = (p: Punto) => (s.orizzontale ? p.x : p.y);
    const valori: number[] = [];
    for (const m of sulLato) {
      for (const q of pezzi.get(m) ?? []) q.forEach((p) => valori.push(coord(p)));
      const d = versore(diff(m.p2, m.p1));
      for (const v of intervalliAperture(m, vista.aperture)) {
        valori.push(coord(lungo(m.p1, d, v.da)), coord(lungo(m.p1, d, v.a)));
      }
    }
    valori.sort((x, y) => x - y);
    const unici = valori.filter((v, i) => i === 0 || v - valori[i - 1] > 0.5);
    if (unici.length < 2) continue;
    const punto = (v: number): Punto => (s.orizzontale ? { x: v, y: s.valore } : { x: s.valore, y: v });
    // Una catena che misura lo stesso tratto di una quota del modello è doppia: resta quella del modello.
    const giaNelModello = (a: number, b: number) => vista.quote.some((q) => {
      const parallela = s.orizzontale ? Math.abs(q.p1.y - q.p2.y) < 1 : Math.abs(q.p1.x - q.p2.x) < 1;
      const [qa, qb] = [coord(q.p1), coord(q.p2)].sort((x, y) => x - y);
      const sulLato = Math.abs((s.orizzontale ? q.p1.y : q.p1.x) - s.valore) < 60;
      return parallela && sulLato && Math.abs(qa - a) < 2 && Math.abs(qb - b) < 2;
    });
    const primaFila = mm(7);
    if (unici.length > 2) {
      for (let i = 0; i < unici.length - 1; i++) {
        out.push(...quota(punto(unici[i]), punto(unici[i + 1]), s.fuori, primaFila, formato(unici[i + 1] - unici[i]), mm));
      }
    }
    const totale = unici[unici.length - 1] - unici[0];
    const distanzaTotale = unici.length > 2 ? primaFila + mm(7) : primaFila;
    if (!giaNelModello(unici[0], unici[unici.length - 1])) {
      out.push(...quota(punto(unici[0]), punto(unici[unici.length - 1]), s.fuori, distanzaTotale, formato(totale), mm));
    }
  }
  return out;
}
