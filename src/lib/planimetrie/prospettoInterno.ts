/**
 * Prospetto delle pareti INTERNE di un locale (18/12/2026).
 *
 * `prospetti.ts` disegna le facciate e scarta apposta le pareti interne. Qui si fa il contrario:
 * dato un locale, ogni lato del contorno è una parete vista da dentro, con porte e finestre,
 * fascia del rivestimento, sanitari e mobili appoggiati, punti impianto con distanza dallo
 * spigolo e quota da pavimento. È il dato da cui nascono le schede per mestiere.
 *
 * Regole:
 * - una parete = un lato del contorno (i vertici allineati si fondono): vale per le stanze a L
 *   e per le pareti oblique;
 * - ordine e nome stabili: «Parete A» è quella della porta, poi in senso orario visto dall'alto;
 * - `u` è la distanza dallo spigolo SINISTRO di chi guarda la parete da dentro, `z` la quota da
 *   pavimento; tutto in centimetri, coordinate della pianta con y verso l'alto;
 * - un dato che manca prende un'altezza standard (le stesse di `shared/planimetrie/impianti.ts`
 *   dove esistono) ed è sempre marcato `stimata`: a vista e negli elenchi non si confonde mai con
 *   una quota rilevata;
 * - niente dati paralleli: tutto si ricava da `StatoPianta`. Correggere una quota vuol dire
 *   scrivere `posizione` e `quotaDaPavimento` dell'elemento (vedi `spostaSullaParete`).
 */
import { origineMisura, type Apertura, type Elemento, type Locale, type Muro, type Punto, type StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { distanzaPuntoSegmento, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import { quotaPunto } from "../../../shared/planimetrie/impianti.ts";
import { eAccessorioParete } from "../../../shared/planimetrie/accessoriParete.ts";

// ─── Tipi ────────────────────────────────────────────────────────────────────

export interface PareteLocale {
  indice: number;
  /** «A», «B», … «Z», «AA». */
  lettera: string;
  /** Spigolo sinistro e destro di chi guarda la parete da dentro, sul filo interno. */
  a: Punto;
  b: Punto;
  lunghezza: number;
  altezza: number;
  /** Versore lungo la parete (a → b) e versore verso l'interno della stanza. */
  dir: Punto;
  interno: Punto;
  muriId: string[];
  /** Né parallela né perpendicolare alle altre pareti: un bagno disegnato girato di 10° resta squadrato. */
  obliqua: boolean;
}

export interface AperturaInParete {
  id: string;
  tipo: Apertura["tipo"];
  sistema?: Apertura["sistema"];
  u1: number;
  u2: number;
  z1: number;
  z2: number;
  luceNettaCm?: number;
  stato: Apertura["stato"];
  stimata: boolean;
}

export interface ElementoInParete {
  id: string;
  tipo: string;
  nome: string;
  u1: number;
  u2: number;
  /** Asse dell'ingombro. */
  u: number;
  z1: number;
  z2: number;
  /** Quanto sporge dalla parete. */
  sporgenza: number;
  /** Falso su ogni parete tranne quella a cui l'ingombro è appoggiato (una vasca ad angolo tocca due pareti, ma si monta una volta). */
  appoggiato?: boolean;
  /** L'elemento è appoggiato a un'altra parete: qui lo si vede di fianco. */
  diProfilo: boolean;
  /** La quota verticale è un'altezza standard, non un dato della pianta. */
  quotaStimata: boolean;
  /** La posizione in pianta è stimata (lettura AI non confermata). */
  posizioneStimata: boolean;
  stato: NonNullable<Elemento["stato"]>;
}

export type TipoPunto =
  | "acqua_calda" | "acqua_fredda" | "acqua" | "scarico" | "colonna" | "saracinesca" | "riscaldamento" | "collettore"
  | "presa" | "interruttore" | "punto_luce" | "aspiratore" | "scatola_derivazione" | "termostato" | "quadro";

export const NOMI_PUNTO: Record<TipoPunto, string> = {
  acqua_calda: "Acqua calda", acqua_fredda: "Acqua fredda", acqua: "Attacco acqua", scarico: "Scarico",
  colonna: "Colonna di scarico", saracinesca: "Saracinesca", riscaldamento: "Attacco termoarredo", collettore: "Collettore",
  presa: "Presa", interruttore: "Interruttore", punto_luce: "Punto luce", aspiratore: "Aspiratore",
  scatola_derivazione: "Scatola di derivazione", termostato: "Termostato", quadro: "Quadro elettrico",
};

export interface PuntoInParete {
  /** Id dell'elemento della pianta; per un attacco dedotto `<id sanitario>:<tipo>`. */
  id: string;
  tipo: TipoPunto;
  nome: string;
  /** Distanza dallo spigolo sinistro e quota da pavimento. */
  u: number;
  z: number;
  /** Punto dedotto da un sanitario (non c'è un simbolo in pianta): sempre stimato. */
  dedottoDa?: string;
  /** A che cosa serve: «lavabo», «wc»… */
  servizio?: string;
  uStimata: boolean;
  zStimata: boolean;
}

export interface MurettoInParete {
  id: string;
  u1: number;
  u2: number;
  altezza: number;
  spessore: number;
  lunghezza: number;
  stato: Muro["stato"];
}

export interface ZonaRivestimento {
  /** «fascia» = rivestimento del locale; altrimenti l'id della superficie di finitura. */
  id: string;
  nome: string;
  u1: number;
  u2: number;
  z1: number;
  z2: number;
  materiale?: string;
  formatoCm?: [number, number];
  fugaMm?: number;
  /** 0 = lato lungo in orizzontale, 90 = in verticale. */
  posaGradi?: number;
  mqLordi: number;
  /** Tolti porte e finestre. */
  mqNetti: number;
}

export interface ProspettoParete {
  parete: PareteLocale;
  localeId: string;
  aperture: AperturaInParete[];
  elementi: ElementoInParete[];
  punti: PuntoInParete[];
  muretti: MurettoInParete[];
  rivestimento: ZonaRivestimento[];
  /** Altezza del rivestimento del locale, se c'è. */
  altezzaRivestimento?: number;
  altezzaStimata: boolean;
  /** Ciò che oggi sta su questa parete e il progetto toglie: sanitari da smontare, attacchi da eliminare, vani da chiudere. */
  daTogliere?: { elementi: ElementoInParete[]; punti: PuntoInParete[]; aperture: Array<AperturaInParete & { sostituita: boolean }> };
}

export interface OpzioniProspettoInterno {
  /** Vince su `locale.finiture.rivestimento.altezza`. */
  altezzaRivestimentoCm?: number;
  /** Senza attacchi dedotti dai sanitari: solo i simboli messi in pianta. */
  soloPuntiEspliciti?: boolean;
}

// ─── Geometria ───────────────────────────────────────────────────────────────

const dot = (a: Punto, b: Punto) => a.x * b.x + a.y * b.y;
const meno = (a: Punto, b: Punto): Punto => ({ x: a.x - b.x, y: a.y - b.y });
const r1 = (v: number) => Math.round(v * 10) / 10 + 0;
const lettera = (i: number): string => i < 26 ? String.fromCharCode(65 + i) : lettera(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26));

/** Contorno senza doppioni né vertici allineati, in senso orario visto dall'alto (y in su). */
export function contornoOrario(contorno: readonly Punto[]): Punto[] {
  let pts = contorno.filter((p, i) => { const q = contorno[(i + contorno.length - 1) % contorno.length]; return Math.hypot(p.x - q.x, p.y - q.y) > 0.5 || contorno.length === 1; });
  pts = pts.filter((p, i) => {
    const prima = pts[(i + pts.length - 1) % pts.length], dopo = pts[(i + 1) % pts.length];
    const a = meno(p, prima), b = meno(dopo, p), la = Math.hypot(a.x, a.y), lb = Math.hypot(b.x, b.y);
    return Math.abs(a.x * b.y - a.y * b.x) / (la * lb || 1) > 0.01 || dot(a, b) < 0;
  });
  let area = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p.x * q.y - q.x * p.y; });
  return area > 0 ? [...pts].reverse() : pts;
}

function latoDelMuro(m: Muro, a: Punto, dir: Punto, L: number): [number, number] | null {
  const lm = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y);
  if (lm < 1) return null;
  const dm = { x: (m.p2.x - m.p1.x) / lm, y: (m.p2.y - m.p1.y) / lm };
  if (Math.abs(dir.x * dm.y - dir.y * dm.x) > 0.05) return null;
  const rel = meno(m.p1, a);
  if (Math.abs(rel.x * dir.y - rel.y * dir.x) > m.spessore / 2 + 4) return null;
  const u1 = dot(rel, dir), u2 = dot(meno(m.p2, a), dir);
  const da = Math.max(0, Math.min(u1, u2)), fino = Math.min(L, Math.max(u1, u2));
  return fino - da > 1 ? [da, fino] : null;
}

/** Quanto l'asse del muro sta dentro la stanza (cm): il perimetro è a zero o fuori, un muretto addossato è dentro. */
const dentroLaStanza = (m: Muro, a: Punto, dir: Punto) => { const r = meno(m.p1, a); return r.x * dir.y - r.y * dir.x; };

/**
 * I muri che FANNO la parete: quelli sulla linea del contorno. Un muretto o una controparete addossati
 * dentro la stanza sono un'altra cosa (li elenca `muretti`): non ne cambiano né l'altezza né i m².
 */
function muriDelContorno(muri: Muro[], a: Punto, dir: Punto): Muro[] {
  const sulFilo = muri.filter(m => dentroLaStanza(m, a, dir) <= 2);
  return sulFilo.length ? sulFilo : muri;
}

/** Sotto questa altezza è un gradino, non una parete (cm). */
const ALTEZZA_GRADINO = 60;

/**
 * L'altezza della parete è quella dei muri che ne coprono la parte più lunga. Il gradino di una
 * doccia che prosegue un risvolto non lo abbassa: conta solo se lì non c'è nient'altro.
 */
function altezzaDellaParete(muri: Muro[], a: Punto, dir: Punto, L: number, massima: number): number {
  const lunghezze = new Map<number, number>();
  for (const m of muri) {
    const t = latoDelMuro(m, a, dir, L);
    if (t && m.altezza > 0) lunghezze.set(m.altezza, (lunghezze.get(m.altezza) ?? 0) + t[1] - t[0]);
  }
  const pareti = [...lunghezze].filter(([h]) => h >= ALTEZZA_GRADINO);
  const scelta = (pareti.length ? pareti : [...lunghezze]).sort((x, y) => y[1] - x[1] || y[0] - x[0])[0]?.[0];
  return scelta ? Math.min(massima, scelta) : massima;
}

/** Le pareti del locale, già ordinate e nominate. */
export function paretiDelLocale(locale: Locale, stato: Pick<StatoPianta, "muri" | "aperture">): PareteLocale[] {
  const pts = contornoOrario(locale.contorno);
  if (pts.length < 3) return [];
  const vivi = stato.muri.filter(m => m.stato !== "da_demolire");
  const lati = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length], lunghezza = Math.hypot(b.x - a.x, b.y - a.y);
    const dir = { x: (b.x - a.x) / lunghezza, y: (b.y - a.y) / lunghezza };
    const muri = vivi.filter(m => latoDelMuro(m, a, dir, lunghezza));
    const haPorta = stato.aperture.some(ap => ap.stato !== "da_demolire" && ap.tipo === "porta" && muri.some(m => m.id === ap.muroId && tratto(ap, m, a, dir, lunghezza)));
    return { a, b, lunghezza, dir, muri, haPorta };
  });
  // Senza porta si parte dal lato più in alto (e più a sinistra): resta stabile a ogni ricalcolo.
  let primo = lati.findIndex(l => l.haPorta);
  if (primo < 0) primo = lati.reduce((m, l, i) => {
    const c = (l.a.y + l.b.y) / 2 - (lati[m].a.y + lati[m].b.y) / 2;
    return c > 0.5 || (Math.abs(c) <= 0.5 && l.a.x + l.b.x < lati[m].a.x + lati[m].b.x) ? i : m;
  }, 0);
  // La squadra del locale: la direzione su cui (o a 90° dalla quale) corre più parete.
  const inSquadra = (d: Punto, e: Punto) => Math.abs(dot(d, e)) < 0.02 || Math.abs(d.x * e.y - d.y * e.x) < 0.02;
  const squadra = lati.map(l => ({ dir: l.dir, cm: lati.reduce((s, x) => s + (inSquadra(l.dir, x.dir) ? x.lunghezza : 0), 0) }))
    .reduce((m, x) => x.cm > m.cm + 0.5 || (Math.abs(x.cm - m.cm) <= 0.5 && inSquadra(x.dir, { x: 1, y: 0 }) && !inSquadra(m.dir, { x: 1, y: 0 })) ? x : m).dir;
  return lati.map((_, k) => {
    const l = lati[(primo + k) % lati.length], contorno = muriDelContorno(l.muri, l.a, l.dir);
    return {
      indice: k, lettera: lettera(k), a: l.a, b: l.b, lunghezza: r1(l.lunghezza), dir: l.dir,
      interno: { x: l.dir.y, y: -l.dir.x },
      altezza: altezzaDellaParete(contorno, l.a, l.dir, l.lunghezza, locale.altezza),
      muriId: contorno.map(m => m.id),
      obliqua: !inSquadra(l.dir, squadra),
    };
  });
}

function tratto(ap: Pick<Apertura, "offset" | "larghezza">, m: Muro, a: Punto, dir: Punto, L: number): [number, number] | null {
  const lm = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) || 1;
  const dm = { x: (m.p2.x - m.p1.x) / lm, y: (m.p2.y - m.p1.y) / lm };
  const p = (d: number) => dot(meno({ x: m.p1.x + dm.x * d, y: m.p1.y + dm.y * d }, a), dir);
  const u1 = p(ap.offset), u2 = p(ap.offset + ap.larghezza);
  const da = Math.max(0, Math.min(u1, u2)), fino = Math.min(L, Math.max(u1, u2));
  return fino - da > 1 ? [da, fino] : null;
}

/** Punto della pianta che sta a `u` dallo spigolo sinistro e a `distanza` dalla parete, verso l'interno. */
export function puntoSullaParete(p: PareteLocale, u: number, distanza = 0): Punto {
  return { x: r1(p.a.x + p.dir.x * u + p.interno.x * distanza), y: r1(p.a.y + p.dir.y * u + p.interno.y * distanza) };
}

/** Coordinate di un punto della pianta rispetto alla parete: lungo (u) e distanza verso l'interno (d). */
export function rispettoAllaParete(p: PareteLocale, punto: Punto): { u: number; d: number } {
  const rel = meno(punto, p.a);
  return { u: dot(rel, p.dir), d: dot(rel, p.interno) };
}

// ─── Elementi, punti, altezze standard ───────────────────────────────────────

const TIPI_PUNTO: Record<string, TipoPunto> = {
  presa: "presa", interruttore: "interruttore", punto_luce: "punto_luce", punto_acqua: "acqua", scarico: "scarico",
  colonna_scarico: "colonna", saracinesca: "saracinesca", aspiratore: "aspiratore", scatola_derivazione: "scatola_derivazione",
  termostato: "termostato", quadro_elettrico: "quadro", collettore: "collettore",
  // I nomi con cui la lettura del rilievo scrive gli stessi punti.
  valvola_arresto: "saracinesca", attacco_lavatrice: "acqua",
};

/** Che punto impianto è un simbolo della pianta (null = è un ingombro: sanitario, mobile…). */
export function tipoPuntoDi(e: Pick<Elemento, "tipo" | "etichetta">): TipoPunto | null {
  const t = TIPI_PUNTO[e.tipo];
  if (t !== "acqua") return t ?? null;
  return /cald/i.test(e.etichetta ?? "") ? "acqua_calda" : /fredd/i.test(e.etichetta ?? "") ? "acqua_fredda" : "acqua";
}

/** Il simbolo della pianta con cui si scrive un punto di questo tipo. */
export function simboloDelPunto(tipo: TipoPunto): { tipo: string; etichetta?: string; larghezza: number; profondita: number; altezza: number } {
  const base = (t: string, etichetta?: string) => ({ tipo: t, ...(etichetta ? { etichetta } : {}), larghezza: 24, profondita: 24, altezza: quotaPunto(t) });
  if (tipo === "acqua_calda") return base("punto_acqua", "Acqua calda");
  if (tipo === "acqua_fredda") return base("punto_acqua", "Acqua fredda");
  if (tipo === "riscaldamento") return base("punto_acqua", "Attacco termoarredo");
  const simbolo = Object.entries(TIPI_PUNTO).find(([, v]) => v === tipo)?.[0] ?? "punto_acqua";
  return { ...base(simbolo), altezza: QUOTE_STANDARD[tipo] };
}

/** Quote da pavimento quando la pianta non le dice (cm). Dove `impianti.ts` ha un valore, è quello. */
export const QUOTE_STANDARD: Record<TipoPunto, number> = {
  acqua_calda: quotaPunto("punto_acqua"), acqua_fredda: quotaPunto("punto_acqua"), acqua: quotaPunto("punto_acqua"),
  scarico: 50, colonna: quotaPunto("colonna_scarico"), saracinesca: 110, riscaldamento: 12, collettore: quotaPunto("collettore"),
  presa: quotaPunto("presa"), interruttore: quotaPunto("interruttore"), punto_luce: 210, aspiratore: 240,
  scatola_derivazione: 250, termostato: quotaPunto("termostato"), quadro: quotaPunto("quadro_elettrico"),
};

const sospeso = (e: Pick<Elemento, "modello" | "quotaDaPavimento">) => /sospes|incasso/i.test(e.modello ?? "") || (e.quotaDaPavimento ?? 0) > 0;

/** Attacchi che un sanitario porta con sé: scostamento dall'asse (cm, a destra positivo) e quota. Sempre stimati. */
export function attacchiStandard(e: Pick<Elemento, "tipo" | "modello" | "quotaDaPavimento" | "larghezza">): Array<{ tipo: TipoPunto; du: number; z: number }> {
  const s = sospeso(e);
  switch (e.tipo) {
    case "lavabo": return [{ tipo: "acqua_calda", du: -7.5, z: quotaPunto("lavabo") }, { tipo: "acqua_fredda", du: 7.5, z: quotaPunto("lavabo") }, { tipo: "scarico", du: 0, z: 50 }];
    case "bidet": return [{ tipo: "acqua_calda", du: -7.5, z: quotaPunto("bidet") }, { tipo: "acqua_fredda", du: 7.5, z: quotaPunto("bidet") }, { tipo: "scarico", du: 0, z: 10 }];
    case "wc": return s
      ? [{ tipo: "acqua_fredda", du: -15, z: 100 }, { tipo: "scarico", du: 0, z: 23 }]
      : [{ tipo: "acqua_fredda", du: -15, z: quotaPunto("wc") }, { tipo: "scarico", du: 0, z: 0 }];
    case "doccia": return [{ tipo: "acqua_calda", du: -7.5, z: 110 }, { tipo: "acqua_fredda", du: 7.5, z: 110 }, { tipo: "scarico", du: 0, z: 0 }];
    case "vasca": return [{ tipo: "acqua_calda", du: -7.5, z: 70 }, { tipo: "acqua_fredda", du: 7.5, z: 70 }, { tipo: "scarico", du: 0, z: 0 }];
    case "lavatrice": return [{ tipo: "acqua_fredda", du: -10, z: quotaPunto("lavatrice") }, { tipo: "scarico", du: 10, z: quotaPunto("lavatrice") }, { tipo: "presa", du: 0, z: 110 }];
    case "termosifone":
    case "scaldasalviette": { const d = Math.max(5, e.larghezza / 2 - 2.5); return [{ tipo: "riscaldamento", du: -d, z: 12 }, { tipo: "riscaldamento", du: d, z: 12 }]; }
    default: return [];
  }
}

const NOMI_ELEMENTO: Record<string, string> = {
  wc: "WC", bidet: "Bidet", lavabo: "Lavabo", doccia: "Doccia", vasca: "Vasca", specchio_parete: "Specchio",
  scaldasalviette: "Termoarredo", termosifone: "Calorifero", lavatrice: "Lavatrice", nicchia_doccia: "Nicchia doccia", portarotolo: "Portarotolo",
  portasciugamani: "Portasciugamani", appendino: "Appendino", cestello_doccia: "Cestello doccia",
};
export const nomeElementoParete = (e: Pick<Elemento, "tipo" | "etichetta" | "modello">) =>
  e.etichetta?.trim() || `${NOMI_ELEMENTO[e.tipo] ?? e.tipo.replace(/_/g, " ").replace(/^./, c => c.toUpperCase())}${/sospes/i.test(e.modello ?? "") && (e.tipo === "wc" || e.tipo === "bidet") ? " sospeso" : ""}`;

/** Per questi tipi `altezza` è la quota del bordo superiore, non l'altezza dell'oggetto. */
const A_QUOTA_SUPERIORE = new Set(["lavabo", "specchio_parete", "wc", "bidet"]);

/** Altezza dell'oggetto quando la pianta non la dice (cm): senza, tutto risulterebbe alto 80. */
const ALTEZZE_DI_RIPIEGO: Record<string, number> = { vasca: 58, doccia: 200, lavatrice: 85, asciugatrice: 85, lavello: 86, lavatoio: 86 };

/** Da che quota a che quota un elemento occupa la parete, e se la quota è un valore standard. */
export function alzatoElemento(e: Pick<Elemento, "tipo" | "modello" | "altezza" | "quotaDaPavimento" | "larghezza">): { z1: number; z2: number; stimata: boolean } {
  const q = e.quotaDaPavimento, h = e.altezza && e.altezza > 0 ? e.altezza : undefined;
  if (eAccessorioParete(e.tipo)) {
    const centro = q ?? h ?? 110, meta = e.tipo === "nicchia_doccia" ? 15 : 6;
    return { z1: centro - meta, z2: centro + meta, stimata: q === undefined };
  }
  if (A_QUOTA_SUPERIORE.has(e.tipo)) {
    const cima = h ?? (e.tipo === "lavabo" ? 85 : e.tipo === "specchio_parete" ? 185 : 40);
    const base = q ?? (e.tipo === "specchio_parete" ? cima - Math.min(e.larghezza * 1.22, cima * 0.58)
      : e.tipo === "lavabo" ? (sospeso(e) ? Math.max(0, cima - 50) : 0) : sospeso(e) ? 10 : 0);
    return { z1: r1(base), z2: cima > base ? cima : base + cima, stimata: h === undefined || (q === undefined && base > 0) };
  }
  if (e.tipo === "scaldasalviette") {
    const alto = h ?? 120, base = q ?? Math.max(15, 180 - alto);
    return { z1: base, z2: base + alto, stimata: h === undefined || q === undefined };
  }
  if (e.tipo === "termosifone") {
    const alto = h ?? 60, base = q ?? 15;
    return { z1: base, z2: base + alto, stimata: h === undefined || q === undefined };
  }
  return { z1: q ?? 0, z2: (q ?? 0) + (h ?? ALTEZZE_DI_RIPIEGO[e.tipo] ?? 80), stimata: h === undefined };
}

function angoliElemento(e: Pick<Elemento, "posizione" | "rotazione" | "larghezza" | "profondita">): Punto[] {
  const a = (e.rotazione || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), l = e.larghezza / 2, p = e.profondita / 2;
  return [[-l, -p], [l, -p], [l, p], [-l, p]].map(([x, y]) => ({ x: e.posizione.x + x * c - y * s, y: e.posizione.y + x * s + y * c }));
}

/** Gli elementi che appartengono al locale (per `localeId` o perché stanno dentro il contorno). */
export function elementiDelLocale(locale: Locale, stato: Pick<StatoPianta, "elementi">): Elemento[] {
  return stato.elementi.filter(e => (e.stato ?? "esistente") !== "da_demolire" && (e.localeId ? e.localeId === locale.id
    : puntoNelPoligono(e.posizione, locale.contorno) || locale.contorno.some((p, i) => distanzaPuntoSegmento(e.posizione, p, locale.contorno[(i + 1) % locale.contorno.length]) <= 30)));
}

/** A quanto dalla parete un ingombro si considera ancora appoggiato, e un punto impianto ancora «su» quella parete. */
const SOGLIA_APPOGGIO = 12, SOGLIA_PUNTO = 45;
const AD_ANGOLO = new Set(["doccia", "vasca"]);
/** Solo questi danno il nome a un attacco messo a mano («acqua fredda lavabo»): un termoarredo non ha uno scarico. */
const SANITARI_CON_ATTACCHI = new Set(["lavabo", "wc", "bidet", "doccia", "vasca", "lavatrice", "lavello", "lavatoio"]);

// ─── Il prospetto ────────────────────────────────────────────────────────────

/** Tutti i prospetti del locale, uno per parete. */
export function prospettiDelLocale(locale: Locale, stato: StatoPianta, opzioni: OpzioniProspettoInterno = {}): ProspettoParete[] {
  const pareti = paretiDelLocale(locale, stato);
  const esito = alzatiDellePareti(locale, stato, opzioni, pareti);
  // Un muro da demolire porta via i suoi vani: qui contano solo quelli da chiudere in un muro che resta.
  const vivi = new Set(stato.muri.filter(m => m.stato !== "da_demolire").map(m => m.id));
  const elementi = stato.elementi.filter(e => e.stato === "da_demolire").map((e): Elemento => ({ ...e, stato: "esistente" }));
  const aperture = stato.aperture.filter(a => a.stato === "da_demolire" && vivi.has(a.muroId)).map((a): Apertura => ({ ...a, stato: "esistente" }));
  if (!elementi.length && !aperture.length) return esito;
  const prima = alzatiDellePareti(locale, { ...stato, elementi, aperture, superficiFiniture: [] }, { soloPuntiEspliciti: true }, pareti);
  return esito.map((p, k) => {
    const via = { elementi: prima[k].elementi.filter(e => !e.diProfilo && e.appoggiato !== false), punti: prima[k].punti,
      // Un vano nuovo sopra quello vecchio è una sostituzione, non una chiusura.
      aperture: prima[k].aperture.map(a => ({ ...a, sostituita: p.aperture.some(n => Math.min(n.u2, a.u2) - Math.max(n.u1, a.u1) > 1) })) };
    return via.elementi.length || via.punti.length || via.aperture.length ? { ...p, daTogliere: via } : p;
  });
}

function alzatiDellePareti(locale: Locale, stato: StatoPianta, opzioni: OpzioniProspettoInterno, pareti: PareteLocale[]): ProspettoParete[] {
  const elementi = elementiDelLocale(locale, stato);
  const ingombri = elementi.filter(e => !tipoPuntoDi(e)), simboli = elementi.filter(e => tipoPuntoDi(e));
  const hRiv = opzioni.altezzaRivestimentoCm ?? locale.finiture?.rivestimento?.altezza;
  const materialeRiv = locale.finiture?.rivestimento?.materiale;

  // Ogni ingombro: la parete a cui è appoggiato è quella più vicina; sulle altre che tocca si vede di fianco.
  const misure = ingombri.map(e => pareti.map(p => {
    const c = angoliElemento(e).map(q => rispettoAllaParete(p, q));
    return { u1: Math.min(...c.map(q => q.u)), u2: Math.max(...c.map(q => q.u)), d1: Math.min(...c.map(q => q.d)), d2: Math.max(...c.map(q => q.d)) };
  }));
  const tocca = (m: { u1: number; u2: number; d1: number }, p: PareteLocale) => m.d1 <= SOGLIA_APPOGGIO && m.d1 > -40 && Math.min(m.u2, p.lunghezza) - Math.max(m.u1, 0) >= 2;
  // A parità di distanza (entro 2 cm) vince la parete su cui il pezzo poggia per più lunghezza: una doccia
  // in un angolo con un risvolto da 22 cm ha gli attacchi sulla parete lunga, non sul risvolto.
  const contatto = (m: { u1: number; u2: number }, p: PareteLocale) => Math.min(m.u2, p.lunghezza) - Math.max(m.u1, 0);
  const appoggio = ingombri.map((_, i) => {
    let migliore = -1;
    pareti.forEach((p, k) => {
      if (!tocca(misure[i][k], p)) return;
      if (migliore < 0) { migliore = k; return; }
      const d = misure[i][k].d1, dm = misure[i][migliore].d1;
      if (d < dm - 2 || (Math.abs(d - dm) <= 2 && contatto(misure[i][k], p) > contatto(misure[i][migliore], pareti[migliore]) + 0.5)) migliore = k;
    });
    return migliore;
  });
  // Ogni simbolo sta sulla parete più vicina; oltre la soglia è a soffitto o a pavimento.
  const pareteDelSimbolo = simboli.map(e => {
    let migliore = -1, distanza = SOGLIA_PUNTO;
    pareti.forEach((p, k) => { const d = distanzaPuntoSegmento(e.posizione, p.a, p.b); if (d < distanza - 0.01) { distanza = d; migliore = k; } });
    return migliore;
  });

  return pareti.map((parete, k) => {
    const L = parete.lunghezza;
    /** Il muro della parete, o la controparete che la copre: porte, finestre e piastrelle possono stare su entrambi. */
    const sullaParete = (m: Muro) => parete.muriId.includes(m.id) || (m.stato !== "da_demolire" && !!latoDelMuro(m, parete.a, parete.dir, L));
    const aperture: AperturaInParete[] = [];
    for (const m of stato.muri) {
      if (!sullaParete(m)) continue;
      for (const ap of stato.aperture) {
        if (ap.muroId !== m.id || ap.stato === "da_demolire") continue;
        const t = tratto(ap, m, parete.a, parete.dir, L);
        if (!t) continue;
        aperture.push({
          id: ap.id, tipo: ap.tipo, ...(ap.sistema ? { sistema: ap.sistema } : {}), u1: r1(t[0]), u2: r1(t[1]), z1: ap.davanzale, z2: ap.davanzale + ap.altezza,
          ...(ap.luceNettaCm ? { luceNettaCm: ap.luceNettaCm } : {}), stato: ap.stato,
          stimata: ["offset", "larghezza", "altezza", "davanzale"].some(c => origineMisura(ap, c as "offset") === "stimata"),
        });
      }
    }
    aperture.sort((x, y) => x.u1 - y.u1);

    const elementiParete: ElementoInParete[] = [];
    const punti: PuntoInParete[] = [];
    simboli.forEach((e, i) => {
      if (pareteDelSimbolo[i] !== k) return;
      const tipo = tipoPuntoDi(e)!;
      const z = e.quotaDaPavimento ?? (quotaPunto(e.tipo, e.altezza) || QUOTE_STANDARD[tipo]);
      punti.push({
        id: e.id, tipo, nome: e.etichetta?.trim() || NOMI_PUNTO[tipo], u: r1(Math.max(0, Math.min(L, rispettoAllaParete(parete, e.posizione).u))), z,
        uStimata: origineMisura(e, "posizione") === "stimata", zStimata: e.quotaDaPavimento === undefined || origineMisura(e, "altezza") === "stimata",
      });
    });
    ingombri.forEach((e, i) => {
      const m = misure[i][k];
      if (!tocca(m, parete)) return;
      const diProfilo = appoggio[i] !== k && !AD_ANGOLO.has(e.tipo);
      const v = alzatoElemento(e);
      const u1 = r1(Math.max(0, m.u1)), u2 = r1(Math.min(L, m.u2));
      elementiParete.push({
        id: e.id, tipo: e.tipo, nome: nomeElementoParete(e), u1, u2, u: r1((u1 + u2) / 2), z1: v.z1, z2: Math.min(v.z2, parete.altezza),
        sporgenza: r1(m.d2 - Math.max(0, m.d1)), diProfilo, appoggiato: appoggio[i] === k, quotaStimata: v.stimata || origineMisura(e, "altezza") === "stimata", posizioneStimata: origineMisura(e, "posizione") === "stimata",
        stato: e.stato ?? "esistente",
      });
      if (diProfilo || appoggio[i] !== k || opzioni.soloPuntiEspliciti) return;
      for (const att of attacchiStandard(e)) {
        const u = r1(Math.max(0, Math.min(L, (u1 + u2) / 2 + att.du)));
        const famiglia = (t: TipoPunto) => t === "acqua_calda" || t === "acqua_fredda" || t === "acqua" ? "acqua" : t;
        // Un simbolo messo a mano sotto il sanitario sostituisce l'attacco dedotto dello stesso genere.
        const giaMesso = punti.some(p => !p.dedottoDa && p.u >= u1 - 10 && p.u <= u2 + 10 && famiglia(p.tipo) === famiglia(att.tipo) && (p.tipo === att.tipo || p.tipo === "acqua" || att.tipo === "acqua"));
        if (giaMesso) continue;
        punti.push({ id: `${e.id}:${att.tipo}${att.du > 0 && att.tipo === "riscaldamento" ? ":2" : ""}`, tipo: att.tipo, nome: e.tipo === "termosifone" ? "Attacco calorifero" : NOMI_PUNTO[att.tipo], u, z: att.z, dedottoDa: e.id,
          // Il nome del tipo, non l'etichetta: «acqua calda lavabo», non «acqua calda <nome della finitura>».
          ...(e.tipo === "termosifone" ? {} : { servizio: (NOMI_ELEMENTO[e.tipo] ?? nomeElementoParete(e)).toLowerCase() }), uStimata: true, zStimata: true });
      }
    });
    elementiParete.sort((x, y) => x.u1 - y.u1 || x.z1 - y.z1);
    // Gli attacchi espliciti prendono il nome del sanitario che servono.
    for (const p of punti) if (!p.servizio) {
      const sotto = elementiParete.find(e => !e.diProfilo && SANITARI_CON_ATTACCHI.has(e.tipo) && p.u >= e.u1 - 10 && p.u <= e.u2 + 10 && attacchiStandard({ tipo: e.tipo, larghezza: e.u2 - e.u1 }).length);
      if (sotto && ["acqua_calda", "acqua_fredda", "acqua", "scarico"].includes(p.tipo)) p.servizio = sotto.nome.toLowerCase();
    }
    punti.sort((x, y) => x.u - y.u || x.z - y.z);

    // Muretti e contropareti nuovi (o da demolire) che toccano la parete senza farne parte.
    const muretti: MurettoInParete[] = [];
    for (const m of stato.muri) {
      if (parete.muriId.includes(m.id)) continue;
      // Esistenti solo se stanno dentro la stanza (il divisorio della doccia, un gradino): il perimetro no.
      if (m.stato === "esistente" && !puntoNelPoligono({ x: (m.p1.x + m.p2.x) / 2, y: (m.p1.y + m.p2.y) / 2 }, locale.contorno)) continue;
      const lm = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y);
      if (lm < 1) continue;
      const n = { x: -(m.p2.y - m.p1.y) / lm * m.spessore / 2, y: (m.p2.x - m.p1.x) / lm * m.spessore / 2 };
      const c = [{ x: m.p1.x + n.x, y: m.p1.y + n.y }, { x: m.p1.x - n.x, y: m.p1.y - n.y }, { x: m.p2.x + n.x, y: m.p2.y + n.y }, { x: m.p2.x - n.x, y: m.p2.y - n.y }].map(q => rispettoAllaParete(parete, q));
      const d1 = Math.min(...c.map(q => q.d)), u1 = Math.max(0, Math.min(...c.map(q => q.u))), u2 = Math.min(L, Math.max(...c.map(q => q.u)));
      const centro = { x: (m.p1.x + m.p2.x) / 2, y: (m.p1.y + m.p2.y) / 2 };
      if (d1 > 5 || d1 < -(m.spessore / 2 + 30) || u2 - u1 < 2 || !(puntoNelPoligono(centro, locale.contorno) || distanzaPuntoSegmento(centro, parete.a, parete.b) <= m.spessore)) continue;
      muretti.push({ id: m.id, u1: r1(u1), u2: r1(u2), altezza: Math.min(m.altezza, parete.altezza), spessore: m.spessore, lunghezza: r1(lm), stato: m.stato });
    }

    const rivestimento: ZonaRivestimento[] = [];
    const netto = (u1: number, u2: number, z1: number, z2: number) => {
      let cm2 = (u2 - u1) * (z2 - z1);
      for (const ap of aperture) cm2 -= Math.max(0, Math.min(u2, ap.u2) - Math.max(u1, ap.u1)) * Math.max(0, Math.min(z2, ap.z2) - Math.max(z1, ap.z1));
      return Math.round(Math.max(0, cm2) / 100) / 100;
    };
    if (hRiv && hRiv > 0) {
      const h = Math.min(hRiv, parete.altezza);
      rivestimento.push({ id: "fascia", nome: "Rivestimento", u1: 0, u2: L, z1: 0, z2: h, ...(materialeRiv ? { materiale: materialeRiv } : {}), mqLordi: Math.round(L * h / 100) / 100, mqNetti: netto(0, L, 0, h) });
    }
    // Le superfici di finitura a parete (formato, fuga, verso) sono zone con piastrella propria.
    for (const s of stato.superficiFiniture ?? []) {
      if (s.tipo !== "parete") continue;
      const m = stato.muri.find(x => x.id === s.muroId);
      if (!m || !sullaParete(m)) continue;
      // La faccia deve essere quella che guarda dentro il locale.
      const sinistra = { x: -(m.p2.y - m.p1.y), y: m.p2.x - m.p1.x };
      if ((dot(sinistra, parete.interno) > 0) !== (s.faccia === "sinistra")) continue;
      const t = tratto({ offset: Math.min(s.daCm, s.aCm), larghezza: Math.abs(s.aCm - s.daCm) }, m, parete.a, parete.dir, L);
      if (!t) continue;
      const z1 = Math.max(0, s.quotaInferioreCm), z2 = Math.min(parete.altezza, s.quotaSuperioreCm);
      if (z2 - z1 < 1) continue;
      rivestimento.push({
        id: s.id, nome: s.nome, u1: r1(t[0]), u2: r1(t[1]), z1, z2, ...(s.materiale ? { materiale: s.materiale } : {}),
        ...(s.formatoCm ? { formatoCm: s.formatoCm } : {}), ...(s.fugaMm !== undefined ? { fugaMm: s.fugaMm } : {}), ...(s.posaGradi !== undefined ? { posaGradi: s.posaGradi } : {}),
        mqLordi: Math.round((t[1] - t[0]) * (z2 - z1) / 100) / 100, mqNetti: netto(t[0], t[1], z1, z2),
      });
    }

    // Dove c'è una zona con piastrella propria la fascia del locale non si conta due volte.
    const fascia = rivestimento.find(r => r.id === "fascia");
    if (fascia) {
      let tolti = 0;
      for (const z of rivestimento) if (z !== fascia && Math.min(z.u2, fascia.u2) > Math.max(z.u1, fascia.u1) && Math.min(z.z2, fascia.z2) > Math.max(z.z1, fascia.z1)) tolti += netto(Math.max(z.u1, fascia.u1), Math.min(z.u2, fascia.u2), Math.max(z.z1, fascia.z1), Math.min(z.z2, fascia.z2));
      fascia.mqNetti = Math.round(Math.max(0, fascia.mqNetti - tolti) * 100) / 100;
    }

    return {
      parete, localeId: locale.id, aperture, elementi: elementiParete, punti, muretti, rivestimento,
      ...(hRiv && hRiv > 0 ? { altezzaRivestimento: Math.min(hRiv, parete.altezza) } : {}),
      altezzaStimata: origineMisura(locale, "altezza") === "stimata",
    };
  });
}

/** Punti impianto del locale che non stanno su nessuna parete (a soffitto, a pavimento, in mezzo alla stanza). */
export function puntiFuoriParete(locale: Locale, stato: StatoPianta): Array<{ id: string; tipo: TipoPunto; nome: string; z: number; zStimata: boolean }> {
  const pareti = paretiDelLocale(locale, stato);
  return elementiDelLocale(locale, stato).flatMap(e => {
    const tipo = tipoPuntoDi(e);
    if (!tipo || pareti.some(p => distanzaPuntoSegmento(e.posizione, p.a, p.b) < SOGLIA_PUNTO - 0.01)) return [];
    return [{ id: e.id, tipo, nome: e.etichetta?.trim() || NOMI_PUNTO[tipo], z: e.quotaDaPavimento ?? (quotaPunto(e.tipo, e.altezza) || QUOTE_STANDARD[tipo]), zStimata: e.quotaDaPavimento === undefined || origineMisura(e, "altezza") === "stimata" }];
  });
}

/** Nome della zona come sulle tavole: «Zona lavabo», «Zona doccia e sanitari». Null se la parete è nuda. */
export function nomeZona(p: Pick<ProspettoParete, "elementi">): string | null {
  const tipi = new Set(p.elementi.filter(e => !e.diProfilo).map(e => e.tipo));
  const parti = [
    tipi.has("lavabo") && "lavabo", tipi.has("doccia") && "doccia", tipi.has("vasca") && "vasca",
    (tipi.has("wc") || tipi.has("bidet")) && "sanitari", tipi.has("lavatrice") && "lavatrice",
    tipi.has("scaldasalviette") && !tipi.has("lavabo") && !tipi.has("doccia") && !tipi.has("wc") && !tipi.has("bidet") && "termoarredo",
  ].filter((s): s is string => !!s);
  if (!parti.length) return null;
  return `Zona ${parti.length > 1 ? `${parti.slice(0, -1).join(", ")} e ${parti[parti.length - 1]}` : parti[0]}`;
}

// ─── Scrivere nel modello ────────────────────────────────────────────────────

/**
 * La correzione fatta sul prospetto, tradotta nei campi dell'elemento della pianta: nuova distanza
 * dallo spigolo (dell'asse) e nuova quota da pavimento. La distanza dalla parete resta quella di prima.
 */
export function spostaSullaParete(e: Pick<Elemento, "posizione">, parete: PareteLocale, campi: { u?: number; z?: number }): { posizione?: Punto; quotaDaPavimento?: number } {
  const esito: { posizione?: Punto; quotaDaPavimento?: number } = {};
  if (campi.u !== undefined && Number.isFinite(campi.u)) {
    const ora = rispettoAllaParete(parete, e.posizione);
    esito.posizione = puntoSullaParete(parete, Math.max(0, Math.min(parete.lunghezza, campi.u)), ora.d);
  }
  if (campi.z !== undefined && Number.isFinite(campi.z)) esito.quotaDaPavimento = Math.max(0, Math.min(parete.altezza, Math.round(campi.z * 10) / 10));
  return esito;
}

/** Un punto impianto dato «a parole» (lettura di un prospetto annotato, dettatura in cantiere). */
export interface PuntoDaProspetto {
  /** Lettera («A») o indice della parete. */
  parete: string | number;
  tipo: TipoPunto;
  /** Distanza dallo spigolo in cm, misurata da sinistra (predefinito) o da destra di chi guarda. */
  distanzaCm: number;
  da?: "sx" | "dx";
  quotaCm?: number;
  etichetta?: string;
  origine?: Elemento["origine"];
}

/** L'elemento della pianta che corrisponde a un punto dato sulla parete: pronto da aggiungere a `stato.elementi`. */
export function elementoDaPunto(punto: PuntoDaProspetto, pareti: readonly PareteLocale[], localeId: string, id: string): Elemento | null {
  const parete = pareti.find(p => typeof punto.parete === "number" ? p.indice === punto.parete : p.lettera === punto.parete.trim().toUpperCase());
  if (!parete || !Number.isFinite(punto.distanzaCm)) return null;
  const u = Math.max(0, Math.min(parete.lunghezza, punto.da === "dx" ? parete.lunghezza - punto.distanzaCm : punto.distanzaCm));
  const s = simboloDelPunto(punto.tipo);
  const origine = punto.origine ?? "da_documento";
  return {
    id, tipo: s.tipo, etichetta: punto.etichetta ?? s.etichetta, posizione: puntoSullaParete(parete, u, 0),
    rotazione: Math.round(Math.atan2(parete.dir.y, parete.dir.x) * 1800 / Math.PI) / 10, larghezza: s.larghezza, profondita: s.profondita, altezza: s.altezza,
    ...(punto.quotaCm !== undefined ? { quotaDaPavimento: punto.quotaCm } : {}), localeId, stato: "nuovo", origine,
  };
}
