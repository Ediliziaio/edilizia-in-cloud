/**
 * Adattatore tra l'editor e il modello della pianta (fase 1, `shared/planimetrie/`).
 *
 * L'editor lavora su una sua «pianta di lavoro» (`Pianta`), comoda per disegnare:
 * coordinate dello schermo (y verso il basso), stanze sull'asse dei muri (così
 * spostando una parete gli angoli delle stanze la seguono), porte col centro, e un
 * solo elenco con lo stato di ogni oggetto (esistente / da demolire / nuovo).
 *
 * Il documento vero è la `Planimetria` della fase 1: y verso l'alto, locali al filo
 * interno, aperture con `offset`, stato di fatto e proposte separati. Tutto il
 * passaggio fra i due sta qui sotto (`daPlanimetria`, `aPlanimetria`), insieme alle
 * quantità (`calcolaQuantita`) e al controllo (`controllaPlanimetria`) della fase 1.
 *
 * Unità: centimetri.
 */
import {
  eAmbienteInterno,
  ID_COLLETTORE_RADIANTE,
  nuovaPlanimetria,
  origineMisura,
  originePeggiore,
  statoVuoto,
  type AlzataCad,
  type Apertura as AperturaModello,
  type CollettoreRadiante,
  type AreaEsterna as AreaModello,
  type Destinazione,
  type TipoArea,
  type Elemento as ElementoModello,
  type Finiture,
  type Livello,
  type Locale as LocaleModello,
  type Manovra,
  type SistemaApertura,
  type TipoCassonetto,
  type TipoOscurante,
  type TipoZanzariera,
  type Muro as MuroModello,
  type Origine,
  type Planimetria,
  type PrezzoVocePlanimetria,
  type Proposta,
  type Quota as QuotaModello,
  type Ricalco,
  type Tetto,
  type StatoLavori,
  type Testo as TestoModello,
  type StatoPianta,
  type TipoMuro,
  type TracciatoImpianto,
  type ZonaRadiante,
} from "../../../../shared/planimetrie/modello.ts";
import { areaPoligono, contornoIncrociato, distanzaDalContorno, distanzaPuntoSegmento, interniSovrapposti, puntoInterno, puntoNelPoligono, ricostruisciLocali, segmentiSiIncrociano } from "../../../../shared/planimetrie/geometria.ts";
import { calcolaQuantita, type MappaQuantita } from "../../../../shared/planimetrie/quantita.ts";
import { controllaPlanimetria, type Problema } from "../../../../shared/planimetrie/controllo.ts";
import { unisciLocaliDopoDemolizione } from "../../../../shared/planimetrie/demolizioni.ts";
import { rinominaRiferimentiQuota, seguiQuota } from "../../../../shared/planimetrie/quote.ts";
import { abitanti, areaComune, ingombroParete, restaAperta, ripartisci, ritaglia, spaziAbitabili, spazioDi, type Residente } from "../../../../shared/planimetrie/ripartizione.ts";
import { dividiContornoSulTramezzo } from "@/lib/planimetrie/frazionamento";
import type { SuperficieFinituraProgetto } from "../../../../shared/planimetrie/superficiFiniture.ts";
import type { InterventoEdilizio } from "../../../../shared/planimetrie/interventiEdilizi.ts";
import type { TaglioNominato } from "../../../../shared/planimetrie/proiezioni.ts";

export type { Destinazione, Origine, Planimetria, Problema };

/** Stato rispetto al progetto: convenzione italiana giallo = demolire, rosso = nuovo. */
export type StatoElemento = StatoLavori;

export interface Punto {
  x: number;
  y: number;
}

export interface Muro {
  misureIniziali?: MuroModello["origineMisure"];
  id: string;
  muroDiFattoId?: string;
  p1: Punto;
  p2: Punto;
  spessore: number;
  altezza: number;
  tipo: TipoMuro;
  stato: StatoElemento;
  origine: Origine;
  origineAltezza?: Origine;
  funzioneDaVerificare?: boolean;
  /** Dichiarata intoccabile dall'utente. */
  bloccato?: boolean;
}

export type TipoApertura = "porta" | "finestra" | "portafinestra" | "varco";

export interface Apertura {
  id: string;
  muroId: string;
  tipo: TipoApertura;
  /** Distanza del centro dell'apertura da `muro.p1`, lungo l'asse del muro. */
  posizione: number;
  larghezza: number;
  altezza: number;
  davanzale: number;
  manovra: Manovra;
  /** Ante (1-6) e sistema del serramento (vedi shared/planimetrie/serramenti.ts); assenti = quelli di default. */
  ante?: number;
  sistema?: SistemaApertura;
  /** Oscurante, cassonetto e motore (vedi shared/planimetrie/serramenti.ts). */
  oscurante?: TipoOscurante;
  cassonetto?: TipoCassonetto;
  altezzaCassonetto?: number;
  motore?: boolean;
  zanzariera?: TipoZanzariera;
  /** Da che parte sta la cerniera e da che lato si apre, guardando da p1 verso p2: come nel documento. */
  verso: { cerniera: "inizio" | "fine"; lato: "sinistra" | "destra" };
  /** Il documento lascia il verso nullo: il segno convenzionale non va mostrato come letto. */
  versoDaVerificare?: boolean;
  stato: StatoElemento;
  origine: Origine;
}

export interface Locale {
  misureIniziali?: LocaleModello["origineMisure"];
  id: string;
  nome: string;
  destinazione: Destinazione;
  /** Contorno sull'asse dei muri oppure al filo interno per le zone aperte o senza un aggancio valido. */
  contorno: Punto[];
  altezza: number;
  aperto?: boolean;
  alFiloInterno?: boolean;
  finiture?: Finiture;
  /** Appartamento (condominio, bifamiliare). */
  unita?: string;
  /** «nuovo» se la stanza nasce disegnata nel progetto. */
  stato: StatoElemento;
  origine: Origine;
}

/** Arredo o sanitario (fase 3 del piano di completamento): centro e rotazione oraria sullo schermo. */
/** Lotto o area esterna nella pianta di lavoro (y verso il basso). */
export interface AreaLavoro {
  id: string;
  tipo: TipoArea;
  nome?: string;
  contorno: Punto[];
  recinzione?: boolean;
  quota?: number;
  stato: StatoElemento;
}

export interface ElementoLavoro {
  localeId?: string | null;
  potenzaKw?: number;
  id: string;
  tipo: string;
  etichetta?: string;
  centro: Punto;
  /** Gradi, in senso orario sullo schermo. */
  rotazione: number;
  larghezza: number;
  profondita: number;
  altezza?: number;
  quotaDaPavimento?: number;
  alzateCad?: AlzataCad[];
  /** Tratti locali normalizzati, con y verso l’alto come nel documento. */
  trattiSimbolo?: Punto[][];
  modello?: string;
  stato: StatoElemento;
  origine: Origine;
  origineMisure?: ElementoModello["origineMisure"];
  fonteIngombro?: ElementoModello["fonteIngombro"];
}

export interface QuotaLavoro extends QuotaModello {
  /** Presente soltanto fra le quote della proposta attiva. */
  soloProgetto?: boolean;
  /** Agganci del rilievo, quando il progetto usa tratti distinti della stessa parete. */
  riferimentiFatto?: QuotaModello["riferimenti"] | null;
}

/** Testo libero sulla pianta. Uguale in «oggi» e nel progetto. */
export interface TestoLavoro {
  id: string;
  posizione: Punto;
  testo: string;
  /** Gradi, in senso orario sullo schermo. */
  rotazione: number;
}

export interface Pianta {
  ambitoDocumento?: Planimetria["ambitoDocumento"];
  letturaDocumento?: Planimetria["letturaDocumento"];
  versione: 1;
  unita: "cm";
  muri: Muro[];
  aperture: Apertura[];
  locali: Locale[];
  /** Arredi, quote e testi: assenti nelle piante di lavoro vecchie (allora restano quelli del documento). */
  elementi?: ElementoLavoro[];
  quote?: QuotaLavoro[];
  testi?: TestoLavoro[];
  /** Lotto e aree esterne. */
  aree?: AreaLavoro[];
  /** Tratti disegnati nella variante attiva, in coordinate dell’editor. */
  tracciatiImpianti?: TracciatoImpianto[];
  pavimentoRadiante?: Partial<Record<"fatto" | "progetto", ZonaRadiante[] | null>>;
  /** Coordinate del documento, con y verso l’alto. */
  collettoriRadianti?: Partial<Record<"fatto" | "progetto", CollettoreRadiante | null>>;
  /** Nome e destinazione dei locali del progetto, quando sono diversi da quelli di oggi. */
  nomiProgetto?: Record<string, { nome: string; destinazione: Destinazione; finiture?: Finiture; unita?: string | null }>;
  /** Rettifiche esplicite del solo pavimento della proposta attiva, coordinate editor. */
  correzioniContornoProgetto?: Record<string, Punto[]>;
  /** Accessorio della proposta su un serramento che rimane in opera. */
  zanzariereProgetto?: Record<string, TipoZanzariera | null>;
  prezziProgetto?: Record<string, PrezzoVocePlanimetria>;
  /** Dati canonici con y verso l'alto: nessuna conversione della geometria delle opere. */
  superficiFiniture?: Partial<Record<"fatto" | "progetto", SuperficieFinituraProgetto[]>>;
  riscontriLocali?: Proposta["misureLavorazioni"];
  pacchettiLocali?: Proposta["pacchettiLocali"];
  interventiEdilizi?: InterventoEdilizio[];
  sezioniProgetto?: Partial<Record<"fatto" | "progetto", TaglioNominato[]>>;
}

export function aperturaNellaVista(pianta: Pianta, apertura: Apertura, vista: "fatto" | "progetto"): Apertura {
  const zanzariera = vista === "progetto" ? pianta.zanzariereProgetto?.[apertura.id] : undefined;
  return zanzariera === undefined ? apertura : { ...apertura, zanzariera: zanzariera ?? undefined };
}

export const DESTINAZIONI: ReadonlyArray<{ valore: Destinazione; etichetta: string }> = [
  { valore: "soggiorno", etichetta: "Soggiorno" },
  { valore: "cucina", etichetta: "Cucina" },
  { valore: "camera", etichetta: "Camera" },
  { valore: "bagno", etichetta: "Bagno" },
  { valore: "ingresso", etichetta: "Ingresso" },
  { valore: "disimpegno", etichetta: "Disimpegno" },
  { valore: "corridoio", etichetta: "Corridoio" },
  { valore: "ripostiglio", etichetta: "Ripostiglio" },
  { valore: "studio", etichetta: "Studio" },
  { valore: "lavanderia", etichetta: "Lavanderia" },
  { valore: "balcone", etichetta: "Balcone" },
  { valore: "terrazzo", etichetta: "Terrazzo" },
  { valore: "garage", etichetta: "Garage" },
  { valore: "cantina", etichetta: "Cantina" },
  { valore: "giardino", etichetta: "Giardino / cortile" },
  { valore: "altro", etichetta: "Altro" },
];

export const SPESSORE_TRAMEZZO = 10;
export const SPESSORE_PORTANTE = 30;
export const ALTEZZA_PIANO = 270;

export function piantaVuota(): Pianta {
  // Le liste vuote appartengono al disegno: durante Annulla sostituiscono quelle del documento corrente.
  return {
    versione: 1, unita: "cm", muri: [], aperture: [], locali: [], elementi: [], quote: [], testi: [], aree: [],
    tracciatiImpianti: [], letturaDocumento: undefined,
    pavimentoRadiante: { fatto: null, progetto: null }, collettoriRadianti: { fatto: null, progetto: null },
  };
}

// ─── Geometria di lavoro ──────────────────────────────────────────────────────
// Le misure interne delle stanze della pianta di lavoro: servono ai comandi (allungare
// un lato «da muro a muro»). Le quantità mostrate all'utente vengono invece dal modello
// (`datiVista`, più sotto), così editor e computo dicono lo stesso numero.

function areaConSegno(punti: Punto[]): number {
  let s = 0;
  for (let i = 0; i < punti.length; i++) {
    const a = punti[i];
    const b = punti[(i + 1) % punti.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Muro che giace sul lato a→b (stesso allineamento, lo copre almeno in parte). */
function muroSulLato(pianta: Pick<Pianta, "muri">, a: Punto, b: Punto): Muro | undefined {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return undefined;
  const ux = dx / len;
  const uy = dy / len;
  let migliore: Muro | undefined;
  let sovrapposizioneMax = 0;
  for (const m of pianta.muri) {
    const d1 = Math.abs((m.p1.x - a.x) * uy - (m.p1.y - a.y) * ux);
    const d2 = Math.abs((m.p2.x - a.x) * uy - (m.p2.y - a.y) * ux);
    if (d1 > 0.5 || d2 > 0.5) continue;
    const t1 = (m.p1.x - a.x) * ux + (m.p1.y - a.y) * uy;
    const t2 = (m.p2.x - a.x) * ux + (m.p2.y - a.y) * uy;
    const sovrapposizione = Math.min(len, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
    if (sovrapposizione > sovrapposizioneMax) {
      sovrapposizioneMax = sovrapposizione;
      migliore = m;
    }
  }
  return migliore;
}

/**
 * Contorno interno (il pavimento calpestabile): il contorno sull'asse spostato verso
 * l'interno di mezzo spessore del muro che sta su ciascun lato.
 */
export function contornoInterno(pianta: Pick<Pianta, "muri">, locale: Pick<Locale, "contorno" | "aperto" | "alFiloInterno">): Punto[] {
  const p = locale.contorno;
  const n = p.length;
  if (n < 3 || locale.aperto || locale.alFiloInterno) return p;
  const orario = areaConSegno(p) > 0; // y verso il basso: area positiva = senso orario a schermo
  // Retta di ogni lato spostata verso l'interno.
  const rette = p.map((a, i) => {
    const b = p[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    // normale interna
    const nx = orario ? -uy : uy;
    const ny = orario ? ux : -ux;
    const muro = muroSulLato(pianta, a, b);
    const off = muro ? muro.spessore / 2 : 0;
    return { a: { x: a.x + nx * off, y: a.y + ny * off }, u: { x: ux, y: uy } };
  });
  return rette.map((r, i) => {
    const prec = rette[(i - 1 + n) % n], incontro = intersezioneRette(prec.a, prec.u, r.a, r.u);
    // Due lati quasi allineati si incontrano lontano dal vertice: lì non c'è una punta, il vertice resta al suo posto.
    const lontano = incontro && prec.u.x * r.u.x + prec.u.y * r.u.y > 0 && lunghezza(incontro, p[i]) > 70;
    return incontro && !lontano ? incontro : r.a;
  });
}

function intersezioneRette(p: Punto, u: Punto, q: Punto, v: Punto): Punto | null {
  const den = u.x * v.y - u.y * v.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / den;
  return { x: p.x + u.x * t, y: p.y + u.y * t };
}

export interface QuantitaLocale {
  /** Superficie del pavimento, in mq. */
  mq: number;
  /** Perimetro interno, in metri. */
  perimetro: number;
  /** Lunghezza interna di ciascun lato, in cm (lato i = contorno[i] → contorno[i+1]). */
  lati: number[];
  stimata: boolean;
}

export function quantitaLocale(pianta: Pianta, locale: Locale): QuantitaLocale {
  const interno = contornoInterno(pianta, locale);
  const lati = interno.map((a, i) => {
    const b = interno[(i + 1) % interno.length];
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
  const stimata =
    locale.origine === "stimata" ||
    locale.contorno.some((a, i) => {
      const m = muroSulLato(pianta, a, locale.contorno[(i + 1) % locale.contorno.length]);
      return m?.origine === "stimata";
    });
  return {
    mq: Math.abs(areaConSegno(interno)) / 10_000,
    perimetro: lati.reduce((s, l) => s + l, 0) / 100,
    lati,
    stimata,
  };
}

/** Il muro su cui giace il lato i del locale, se c'è (serve per correggerne la misura). */
export function muroDelLato(pianta: Pianta, locale: Locale, lato: number): Muro | undefined {
  const c = locale.contorno;
  return muroSulLato(pianta, c[lato], c[(lato + 1) % c.length]);
}

// ─── Ponte verso il documento della fase 1 ────────────────────────────────────

/** In v1 l'editor mostra una sola proposta: questa. */
export const ID_PROPOSTA = "A";
const NOME_PROPOSTA = "Progetto";

const arrotonda2 = (n: number) => Math.round(n * 100) / 100 + 0;

/** Schermo (y in giù) ⇄ documento (y in su): la stessa operazione nei due versi. */
export const capovolgi = (p: Punto): Punto => ({ x: arrotonda2(p.x), y: arrotonda2(0 - p.y) });

/** Per la posa si usa il contorno calpestabile della versione visibile. */
export function localiPerPosa(locali: readonly LocaleModello[]): Locale[] {
  return locali.map(l => ({
    id: l.id, nome: l.nome, destinazione: l.destinazione, altezza: l.altezza, finiture: l.finiture,
    aperto: l.aperto, unita: l.unita, contorno: l.contorno.map(capovolgi), alFiloInterno: true,
    stato: "esistente", origine: l.origine,
  }));
}

const capovolgiAlzata = ([a, b]: AlzataCad): AlzataCad => [{ x: a.x, y: -a.y }, { x: b.x, y: -b.y }];

const lunghezza = (a: Punto, b: Punto) => Math.hypot(b.x - a.x, b.y - a.y);

/** L'origine che l'editor mostra: la peggiore fra quella dell'oggetto e quelle delle sue misure. */
function origineDi(o: { origine: Origine; origineMisure?: Partial<Record<string, Origine>> }): Origine {
  return originePeggiore(o.origine, ...Object.values(o.origineMisure ?? {}).filter((x): x is Origine => !!x));
}

/** Se l'editor non ha cambiato l'origine, si tengono quelle del documento campo per campo. */
function origineVerso<T extends { origine: Origine; origineMisure?: Partial<Record<string, Origine>> }>(origine: Origine, prima?: T) {
  if (prima && origineDi(prima) === origine) {
    return prima.origineMisure ? { origine: prima.origine, origineMisure: prima.origineMisure } : { origine: prima.origine };
  }
  return { origine };
}

function muroDaModello(m: MuroModello): Muro {
  const origine = origineDi(m);
  const origineAltezza = origineMisura(m, "altezza");
  return { id: m.id, ...(m.muroDiFattoId ? { muroDiFattoId: m.muroDiFattoId } : {}), p1: capovolgi(m.p1), p2: capovolgi(m.p2), spessore: m.spessore, altezza: m.altezza, tipo: m.tipo, stato: m.stato, origine,
    funzioneDaVerificare: m.funzioneDaVerificare,
    ...(m.bloccato ? { bloccato: true } : {}),
    ...(origineAltezza !== origine || m.origineMisure?.altezza ? { origineAltezza } : {}) };
}

function aperturaDaModello(a: AperturaModello): Apertura {
  return {
    id: a.id,
    muroId: a.muroId,
    tipo: a.tipo,
    posizione: a.offset + a.larghezza / 2,
    larghezza: a.larghezza,
    altezza: a.altezza,
    davanzale: a.davanzale,
    manovra: a.manovra,
    ...(a.ante ? { ante: a.ante } : {}),
    ...(a.sistema ? { sistema: a.sistema } : {}),
    ...(a.oscurante ? { oscurante: a.oscurante } : {}),
    ...(a.cassonetto ? { cassonetto: a.cassonetto } : {}),
    ...(a.altezzaCassonetto ? { altezzaCassonetto: a.altezzaCassonetto } : {}),
    ...(a.motore ? { motore: true } : {}),
    ...(a.zanzariera ? { zanzariera: a.zanzariera } : {}),
    // La sinistra di chi va da p1 a p2 è la stessa nel documento e sullo schermo: `simboloPorta` tiene già conto
    // della y capovolta. Scambiarla qui disegnava ogni porta al contrario di scheda, PDF e planimetria letta.
    verso: a.verso
      ? { cerniera: a.verso.cardine === "p1" ? "inizio" : "fine", lato: a.verso.lato }
      : { cerniera: "inizio", lato: "sinistra" },
    ...(a.manovra === "battente" && a.verso === null ? { versoDaVerificare: true } : {}),
    stato: a.stato,
    origine: origineDi(a),
  };
}

function intersezione(p: Punto, u: Punto, q: Punto, v: Punto): Punto | null {
  return intersezioneRette(p, u, q, v);
}

/**
 * Dal filo interno all'asse: ogni lato del locale si sposta verso la parete che ci
 * corre accanto (a mezzo spessore), poi i lati spostati si intersecano.
 */
export function contornoSullAsse(contorno: Punto[], muri: MuroModello[]): Punto[] {
  const n = contorno.length;
  const rette = contorno.map((a, i) => {
    const b = contorno[(i + 1) % n];
    const len = lunghezza(a, b) || 1;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const normale = { x: -u.y, y: u.x };
    let spostamento = 0;
    for (const m of muri) {
      const lm = lunghezza(m.p1, m.p2);
      if (lm < 1 || m.stato === "da_demolire") continue;
      const v = { x: (m.p2.x - m.p1.x) / lm, y: (m.p2.y - m.p1.y) / lm };
      if (Math.abs(u.x * v.y - u.y * v.x) > 0.01) continue; // non parallela
      const d = (m.p1.x - a.x) * normale.x + (m.p1.y - a.y) * normale.y;
      if (Math.abs(Math.abs(d) - m.spessore / 2) > 1.5) continue;
      const t1 = (m.p1.x - a.x) * u.x + (m.p1.y - a.y) * u.y;
      const t2 = (m.p2.x - a.x) * u.x + (m.p2.y - a.y) * u.y;
      if (Math.min(len, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)) < 1) continue;
      spostamento = d;
      break;
    }
    return { a: { x: a.x + normale.x * spostamento, y: a.y + normale.y * spostamento }, u };
  });
  return rette.map((r, i) => {
    const prec = rette[(i - 1 + n) % n];
    const p = intersezione(prec.a, prec.u, r.a, r.u) ?? r.a;
    return { x: arrotonda2(p.x), y: arrotonda2(p.y) };
  });
}

export function contornoDiLavoro(locale: Pick<LocaleModello, "contorno" | "aperto">, muriModello: MuroModello[], muri: Muro[]): Pick<Locale, "contorno" | "aperto" | "alFiloInterno"> {
  if (locale.aperto) return { contorno: locale.contorno.map(capovolgi), aperto: true };
  const contorno = contornoSullAsse(locale.contorno, muriModello).map(capovolgi);
  const interno = contornoInterno({ muri }, { contorno }).map(capovolgi), giro = locale.contorno.reduce((s, p, i, c) => s + lunghezza(p, c[(i + 1) % c.length]), 0);
  // Dall'asse si deve ritrovare lo stesso pavimento, a meno di un centimetro lungo il bordo. Una parete non proprio dritta lo spostava di mezzo muro.
  const diverso = areaPoligono(interno) + areaPoligono(locale.contorno) - 2 * areaComune(interno, locale.contorno) > giro;
  // Dove il muro finisce e la stanza continua nell'altra, il bordo fa uno scalino di mezzo muro: sull'asse sparirebbe.
  const scalinoPerso = locale.contorno.some((p, i, c) => lunghezza(p, c[(i + 1) % c.length]) >= 1 && lunghezza(contorno[i], contorno[(i + 1) % c.length]) < 1);
  if (diverso || scalinoPerso || contornoIncrociato(contorno) || contornoIncrociato(interno)) return { contorno: locale.contorno.map(capovolgi), alFiloInterno: true };
  return { contorno };
}

/** Porta ancora il nome che le ha dato l'app: nessuno ha detto che stanza è. */
export const stanzaSenzaNome = (l: Pick<LocaleModello, "nome" | "destinazione">) => l.destinazione === "altro" && /^Stanza( \d+)?$/.test(l.nome);

/** Una stanza aggiunta a mano (misure, rettangolo, contorno, chat): vedi `aggiungiStanza`. Le altre nascono dai muri. */
const stanzaDisegnata = (id: string) => id.startsWith("locale-");

/**
 * Dal documento alla pianta di lavoro (un livello: il primo, o quello indicato).
 * Le pareti della proposta che non ci sono oggi entrano come «nuove»; quelle che la
 * proposta demolisce sono segnate «da demolire».
 */
export function daPlanimetria(doc: Planimetria, livelloId?: string, propostaId: string = ID_PROPOSTA): Pianta {
  const livello = doc.livelli.find((l) => l.id === livelloId) ?? doc.livelli[0];
  if (!livello) return piantaVuota();
  const { fatto } = livello;
  const proposta = livello.proposte.find((p) => p.id === propostaId) ?? livello.proposte[0];
  const muriDiFatto = fatto.muri.map(muroDaModello);
  const suddivise = new Set(proposta?.muri.map(m => m.muroDiFattoId).filter(Boolean));
  const muri = muriDiFatto.filter(m => !suddivise.has(m.id));
  const aperture = fatto.aperture.filter(a => !suddivise.has(a.muroId)).map(aperturaDaModello);
  const nomiProgetto: NonNullable<Pianta["nomiProgetto"]> = {};
  const zanzariereProgetto: NonNullable<Pianta["zanzariereProgetto"]> = {};
  if (proposta) {
    for (const m of proposta.muri) {
      const i = muri.findIndex((x) => x.id === m.id);
      if (i < 0) muri.push(muroDaModello(m));
      else if (m.stato === "da_demolire") muri[i] = { ...muri[i], stato: "da_demolire" };
    }
    for (const a of proposta.aperture) {
      const i = aperture.findIndex((x) => x.id === a.id);
      if (i < 0) aperture.push(aperturaDaModello(a));
      else if (a.stato === "da_demolire") aperture[i] = { ...aperture[i], stato: "da_demolire" };
      else if (a.zanzariera !== aperture[i].zanzariera) zanzariereProgetto[a.id] = a.zanzariera ?? null;
    }
    for (const l of proposta.locali) {
      const oggi = fatto.locali.find((x) => x.id === l.id);
      if (!oggi || oggi.nome !== l.nome || oggi.destinazione !== l.destinazione || oggi.unita !== l.unita || JSON.stringify(oggi.finiture) !== JSON.stringify(l.finiture)) {
        nomiProgetto[l.id] = { nome: l.nome, destinazione: l.destinazione, finiture: l.finiture ?? {}, unita: l.unita ?? null };
      }
    }
  }
  // Il rilievo si rilegge sui muri della sua versione, indipendentemente dalla variante attiva.
  const locali: Locale[] = fatto.locali.map(l => ({
    id: l.id, nome: l.nome, destinazione: l.destinazione, altezza: l.altezza, stato: "esistente", origine: origineDi(l),
    ...contornoDiLavoro(l, fatto.muri, muriDiFatto),
    ...(l.finiture ? { finiture: l.finiture } : {}),
    ...(l.unita ? { unita: l.unita } : {}),
  }));
  const parti = new Set(proposta?.frazionamenti?.flatMap(f => f.parti));
  // Se oggi il piano non ha stanze (nuova costruzione, piano da DWG da rifare), le stanze del progetto
  // sono le sole che ci sono: si caricano nell'editor. Prima restavano solo come nomi sopra il
  // disegno e alla prima stanza aggiunta il salvataggio le perdeva (Callimaco, piano terra, 24/11/2026).
  const soloNelProgetto = !fatto.locali.length;
  const muriProposta = proposta?.muri.filter(m => m.stato !== "da_demolire") ?? [];
  for (const l of proposta?.locali ?? []) {
    if (locali.some(x => x.id === l.id)) continue;
    if (!parti.has(l.id) && !proposta?.distribuzioneBilocali && !soloNelProgetto) {
      // Le stanze disegnate nel progetto restano stanze anche riaprendo la pianta: si misurano, si arredano e si eliminano.
      // Prima tornavano solo come nome sul disegno, coi lati bloccati, e una stanza senza pareti intorno spariva alla prima
      // modifica. Quelle nate da un tramezzo nuovo («progetto-1») si ricavano dai muri e non si caricano.
      if (!stanzaDisegnata(l.id)) continue;
      const diLavoro = contornoDiLavoro(l, muriProposta, muri);
      if (diLavoro.alFiloInterno) continue;
      locali.push({
        id: l.id, nome: l.nome, destinazione: l.destinazione, altezza: l.altezza, stato: "nuovo", origine: origineDi(l), ...diLavoro,
        ...(l.finiture ? { finiture: l.finiture } : {}),
        ...(l.unita ? { unita: l.unita } : {}),
      });
      continue;
    }
    const contorno = proposta?.distribuzioneBilocali && !l.aperto
      ? contornoSullAsse(l.contorno, proposta.muri.filter(m => m.stato !== "da_demolire")) : l.contorno;
    locali.push({
      id: l.id, nome: l.nome, destinazione: l.destinazione, contorno: contorno.map(capovolgi),
      altezza: l.altezza, finiture: l.finiture, unita: l.unita, stato: "nuovo", origine: l.origine,
      ...(l.aperto ? { aperto: true } : {}),
      ...(contorno === l.contorno ? { alFiloInterno: true } : {}),
    });
  }
  // Arredi: quelli di oggi; nel progetto quelli che mancano sono da togliere, quelli in più sono nuovi.
  const elementi: ElementoLavoro[] = fatto.elementi.map((e) => {
    const tolto = !!proposta && !proposta.elementi.some((x) => x.id === e.id);
    return elementoDaModello(e, tolto ? "da_demolire" : "esistente");
  });
  for (const e of proposta?.elementi ?? []) if (!elementi.some((x) => x.id === e.id)) elementi.push(elementoDaModello(e, "nuovo"));
  const quoteOggi = new Map(fatto.quote.map(q => [q.id, q]));
  const quoteProgetto = new Map(proposta?.quote.map(q => [q.id, q]));
  const quote = unisciPerId(fatto.quote, proposta?.quote).map(q => {
    const oggi = quoteOggi.get(q.id);
    const progetto = quoteProgetto.get(q.id) ?? q;
    const riferimentiDiversi = oggi && JSON.stringify(oggi.riferimenti) !== JSON.stringify(progetto.riferimenti);
    return {
      ...quotaDaModello(progetto),
      ...(!oggi && { soloProgetto: true }),
      ...(riferimentiDiversi && { riferimentiFatto: oggi.riferimenti ?? null }),
    };
  });
  const testi = unisciPerId(fatto.testi, proposta?.testi).map(testoDaModello);
  // Aree esterne: come gli arredi (tolte nel progetto = da demolire, in più = nuove).
  // una proposta fatta prima delle aree non ha il campo: allora le aree sono quelle di oggi
  const areeProposta = proposta?.aree;
  const aree: AreaLavoro[] = (fatto.aree ?? []).map((a) => areaDaModello(a, areeProposta && !areeProposta.some((x) => x.id === a.id) ? "da_demolire" : "esistente"));
  for (const a of proposta?.aree ?? []) if (!aree.some((x) => x.id === a.id)) aree.push(areaDaModello(a, "nuovo"));
  return { ...piantaVuota(), ambitoDocumento: doc.ambitoDocumento, ...(doc.letturaDocumento ? { letturaDocumento: { ...doc.letturaDocumento, protocolloVerifica: 1 as const } } : {}), muri, aperture, locali, elementi, quote, testi,
    ...(fatto.superficiFiniture || proposta?.superficiFiniture ? { superficiFiniture: { fatto: fatto.superficiFiniture ?? [], progetto: proposta?.superficiFiniture ?? [] } } : {}),
    ...(proposta?.misureLavorazioni ? { riscontriLocali: proposta.misureLavorazioni } : {}),
    ...(proposta?.pacchettiLocali ? { pacchettiLocali: proposta.pacchettiLocali } : {}),
    ...(proposta?.interventiEdilizi ? { interventiEdilizi: proposta.interventiEdilizi } : {}),
    ...(fatto.sezioniProgetto || proposta?.sezioniProgetto ? { sezioniProgetto: { fatto: fatto.sezioniProgetto ?? [], progetto: proposta?.sezioniProgetto ?? [] } } : {}),
    ...(aree.length ? { aree } : {}), ...(Object.keys(nomiProgetto).length ? { nomiProgetto } : {}),
    ...(proposta?.prezziLavorazioni ? { prezziProgetto: proposta.prezziLavorazioni } : {}),
    ...(proposta?.tracciatiImpianti ? { tracciatiImpianti: proposta.tracciatiImpianti.map(t => ({ ...t, vertici: t.vertici.map(capovolgi) })) } : {}),
    pavimentoRadiante: { fatto: fatto.pavimentoRadiante ?? null, progetto: proposta?.pavimentoRadiante ?? null },
    collettoriRadianti: { fatto: fatto.collettoreRadiante ?? null, progetto: proposta?.collettoreRadiante ?? null },
    ...(Object.keys(zanzariereProgetto).length ? { zanzariereProgetto } : {}) };
}

function unisciPerId<T extends { id: string }>(a: T[], b?: T[]): T[] {
  const out = [...a];
  for (const x of b ?? []) if (!out.some((y) => y.id === x.id)) out.push(x);
  return out;
}

function areaDaModello(a: AreaModello, stato: StatoLavori): AreaLavoro {
  return {
    id: a.id,
    tipo: a.tipo,
    ...(a.nome ? { nome: a.nome } : {}),
    contorno: a.contorno.map(capovolgi),
    ...(a.recinzione !== undefined ? { recinzione: a.recinzione } : {}),
    ...(a.quota ? { quota: a.quota } : {}),
    stato,
  };
}

function areaAModello(a: AreaLavoro, stato: StatoLavori): AreaModello {
  return {
    id: a.id,
    tipo: a.tipo,
    ...(a.nome ? { nome: a.nome } : {}),
    contorno: a.contorno.map(capovolgi),
    ...(a.recinzione !== undefined ? { recinzione: a.recinzione } : {}),
    ...(a.quota ? { quota: a.quota } : {}),
    ...(stato !== "esistente" ? { stato } : {}),
  };
}

export function applicaPredisposizione(pianta: Pianta, proposta: ReturnType<typeof import("../../../../shared/planimetrie/predisponiImpianti.ts").predisponiImpianti>): Pianta {
  if (!proposta.aggiunti.length && !proposta.zoneAggiunte.length && !proposta.collettoreAggiunto) return pianta;
  return {
    ...pianta,
    elementi: [...(pianta.elementi ?? []), ...proposta.aggiunti.map(e => elementoDaModello(e, "nuovo"))],
    ...(proposta.zoneAggiunte.length ? { pavimentoRadiante: { ...pianta.pavimentoRadiante, progetto: proposta.stato.pavimentoRadiante } } : {}),
    ...(proposta.collettoreAggiunto ? { collettoriRadianti: { ...pianta.collettoriRadianti, progetto: proposta.stato.collettoreRadiante } } : {}),
  };
}

export function elementoDaModello(e: ElementoModello, stato: StatoLavori): ElementoLavoro {
  return {
    ...(e.localeId !== undefined ? { localeId: e.localeId } : {}),
    id: e.id,
    tipo: e.tipo,
    ...(e.etichetta ? { etichetta: e.etichetta } : {}),
    ...(e.potenzaKw !== undefined ? { potenzaKw: e.potenzaKw } : {}),
    centro: capovolgi(e.posizione),
    rotazione: arrotonda2(0 - (e.rotazione ?? 0)),
    larghezza: e.larghezza,
    profondita: e.profondita,
    ...(e.altezza != null ? { altezza: e.altezza } : {}),
    ...(e.quotaDaPavimento != null ? { quotaDaPavimento: e.quotaDaPavimento } : {}),
    ...(e.alzateCad ? { alzateCad: e.alzateCad.map(capovolgiAlzata) } : {}),
    ...(e.trattiSimbolo ? { trattiSimbolo: e.trattiSimbolo } : {}),
    ...(e.modello ? { modello: e.modello } : {}),
    stato,
    origine: e.origine,
    ...(e.origineMisure ? { origineMisure: e.origineMisure } : {}),
    ...(e.fonteIngombro ? { fonteIngombro: e.fonteIngombro } : {}),
  };
}

export function elementoAModello(e: ElementoLavoro, stato: StatoLavori, prima?: ElementoModello): ElementoModello {
  const modello = Object.hasOwn(e, "modello") || prima?.tipo !== e.tipo ? e.modello : prima.modello;
  return {
    ...(e.localeId !== undefined ? { localeId: e.localeId } : prima?.localeId !== undefined ? { localeId: prima.localeId } : {}),
    ...(prima?.colore ? { colore: prima.colore } : {}),
    ...(modello ? { modello } : {}),
    id: e.id,
    tipo: e.tipo,
    ...(e.etichetta ? { etichetta: e.etichetta } : {}),
    ...(e.potenzaKw !== undefined ? { potenzaKw: e.potenzaKw } : {}),
    posizione: capovolgi(e.centro),
    rotazione: arrotonda2(0 - e.rotazione),
    larghezza: e.larghezza,
    profondita: e.profondita,
    ...(e.altezza != null ? { altezza: e.altezza } : {}),
    ...(e.quotaDaPavimento != null ? { quotaDaPavimento: e.quotaDaPavimento } : {}),
    ...(e.alzateCad ? { alzateCad: e.alzateCad.map(capovolgiAlzata) } : {}),
    ...(e.trattiSimbolo ? { trattiSimbolo: e.trattiSimbolo } : {}),
    ...(stato !== "esistente" || prima?.stato ? { stato } : {}),
    origine: e.origine,
    ...(e.origineMisure ? { origineMisure: e.origineMisure } : {}),
    ...(e.fonteIngombro ? { fonteIngombro: e.fonteIngombro } : {}),
  };
}

const quotaDaModello = (q: QuotaModello): QuotaLavoro => ({ ...q, p1: capovolgi(q.p1), p2: capovolgi(q.p2), scostamento: arrotonda2(0 - q.scostamento) });
const quotaAModello = ({ soloProgetto: _soloProgetto, riferimentiFatto: _riferimentiFatto, ...q }: QuotaLavoro): QuotaModello => ({
  ...q, p1: capovolgi(q.p1), p2: capovolgi(q.p2), scostamento: arrotonda2(0 - q.scostamento),
});

export function quoteNellaVista(pianta: Pianta, vista: "fatto" | "progetto") {
  const quote = (pianta.quote ?? []).filter(q => vista === "progetto" || !q.soloProgetto);
  const muri = new Map(pianta.muri.filter(m => vista === "fatto" ? m.stato !== "nuovo" : m.stato !== "da_demolire").map(m => [m.id, m]));
  if (vista === "fatto") for (const m of pianta.muri) {
    if (!m.muroDiFattoId || m.stato === "nuovo") continue;
    const prima = muri.get(m.muroDiFattoId);
    muri.set(m.muroDiFattoId, { ...(prima ?? m), p2: m.p2 });
  }
  return quote.map(q => seguiQuota(vista === "fatto" && q.riferimentiFatto !== undefined
    ? { ...q, riferimenti: q.riferimentiFatto ?? undefined } : q, muri));
}

/** Memorizza i capi validi per conservarli anche dopo un'eliminazione o un taglio. */
export function aggiornaQuote(pianta: Pianta): Pianta {
  if (!pianta.quote?.some(q => q.riferimenti)) return pianta;
  const muri = new Map(pianta.muri.map(m => [m.id, m]));
  const quote = pianta.quote.map(q => seguiQuota(q, muri).quota);
  return quote.some((q, i) => q !== pianta.quote![i]) ? { ...pianta, quote } : pianta;
}
const testoDaModello = (t: TestoModello): TestoLavoro => ({ id: t.id, posizione: capovolgi(t.posizione), testo: t.testo, rotazione: arrotonda2(0 - (t.rotazione ?? 0)) });
const testoAModello = (t: TestoLavoro, prima?: TestoModello): TestoModello => ({
  id: t.id, posizione: capovolgi(t.posizione), testo: t.testo,
  ...(t.rotazione || prima?.rotazione !== undefined ? { rotazione: arrotonda2(0 - t.rotazione) } : {}),
});

function muroAModello(m: Muro, stato: StatoLavori, prima?: MuroModello): MuroModello {
  const provenienza = m.misureIniziali && m.origine === "stimata" && !prima
    ? { origine: m.origine, origineMisure: m.misureIniziali }
    : origineVerso(m.origine, prima);
  const altezzaCambiata = m.origineAltezza && m.origineAltezza !== (provenienza.origineMisure?.altezza ?? provenienza.origine);
  // Un rilievo può avere più decimali della griglia dell'editor. Recupera la coordinata
  // originale di ogni asse rimasto fermo, anche quando viene spostato l'altro estremo.
  const estremo = (attuale: Punto, originale?: Punto): Punto => {
    const salvato = capovolgi(attuale);
    if (!originale) return salvato;
    const letto = capovolgi(originale);
    return { x: attuale.x === letto.x ? originale.x : salvato.x, y: attuale.y === letto.y ? originale.y : salvato.y };
  };
  return {
    id: m.id,
    ...(m.muroDiFattoId ? { muroDiFattoId: m.muroDiFattoId } : {}),
    p1: estremo(m.p1, prima?.p1),
    p2: estremo(m.p2, prima?.p2),
    spessore: m.spessore,
    altezza: m.altezza,
    tipo: m.tipo,
    stato,
    ...(m.funzioneDaVerificare !== undefined ? { funzioneDaVerificare: m.funzioneDaVerificare } : {}),
    ...(m.bloccato ? { bloccato: true } : {}),
    ...provenienza,
    ...(altezzaCambiata ? { origineMisure: { ...provenienza.origineMisure, altezza: m.origineAltezza } } : {}),
  };
}

function aperturaAModello(a: Apertura, stato: StatoLavori, prima?: AperturaModello): AperturaModello {
  const battente = a.manovra === "battente" && a.tipo !== "varco";
  const versoImplicitoConservato = prima && prima.verso === undefined && prima.manovra === a.manovra && prima.tipo === a.tipo &&
    a.verso.cerniera === "inizio" && a.verso.lato === "sinistra";
  const stessoSerramento = prima && a.tipo === prima.tipo && a.larghezza === prima.larghezza && a.altezza === prima.altezza
    && a.sistema === prima.sistema && a.manovra === prima.manovra && a.ante === prima.ante;
  return {
    id: a.id,
    muroId: a.muroId,
    tipo: a.tipo,
    offset: prima && a.larghezza === prima.larghezza && a.posizione === prima.offset + prima.larghezza / 2
      ? prima.offset : arrotonda2(a.posizione - a.larghezza / 2),
    larghezza: a.larghezza,
    altezza: a.altezza,
    davanzale: a.davanzale,
    manovra: a.tipo === "varco" ? "nessuna" : a.manovra,
    ...(stessoSerramento && prima.luceNettaCm !== undefined && { luceNettaCm: prima.luceNettaCm }),
    ...(stessoSerramento && prima.superficieApribileMq !== undefined && { superficieApribileMq: prima.superficieApribileMq }),
    ...(stessoSerramento && prima.superficieIlluminanteMq !== undefined && { superficieIlluminanteMq: prima.superficieIlluminanteMq }),
    ...(a.ante ? { ante: a.ante } : {}),
    ...(a.sistema ? { sistema: a.sistema } : {}),
    ...(a.oscurante ? { oscurante: a.oscurante } : {}),
    ...(a.cassonetto ? { cassonetto: a.cassonetto } : {}),
    ...(a.altezzaCassonetto ? { altezzaCassonetto: a.altezzaCassonetto } : {}),
    ...(a.motore ? { motore: true } : {}),
    ...(a.zanzariera ? { zanzariera: a.zanzariera } : {}),
    ...(battente && a.versoDaVerificare ? { verso: null } : battente && !versoImplicitoConservato
      ? { verso: { cardine: a.verso.cerniera === "inizio" ? "p1" : "p2", lato: a.verso.lato } as const }
      : {}),
    stato,
    ...origineVerso(a.origine, prima),
  };
}

function localeAModello(pianta: Pick<Pianta, "muri">, l: Locale, prima?: LocaleModello): LocaleModello {
  return {
    id: l.id,
    nome: l.nome,
    destinazione: l.destinazione,
    contorno: contornoInterno(pianta, l).map(capovolgi),
    altezza: l.altezza,
    ...(prima?.superficieDichiarataMq !== undefined ? { superficieDichiarataMq: prima.superficieDichiarataMq } : {}),
    ...(l.aperto ? { aperto: true } : {}),
    ...(l.finiture ? { finiture: l.finiture } : {}),
    ...(l.unita ? { unita: l.unita } : {}),
    ...(l.misureIniziali && l.origine === "stimata" && !prima
      ? { origine: l.origine, origineMisure: l.misureIniziali }
      : origineVerso(l.origine, prima)),
  };
}

const trova = <T extends { id: string }>(lista: T[] | undefined, id: string) => lista?.find((x) => x.id === id);

/**
 * Dalla pianta di lavoro al documento. `base` è il documento di partenza (o l'ultimo
 * prodotto): da lì si tengono titolo, scala, gli altri livelli e le altre proposte,
 * arredi, quote e testi, le origini campo per campo e gli id dei locali del progetto.
 */
function riportaZoneRadianti(stato: StatoPianta, zone: ZonaRadiante[] | null | undefined) {
  if (zone === null) delete stato.pavimentoRadiante;
  if (!zone) return;
  const interni = new Set(stato.locali.filter(eAmbienteInterno).map(l => l.id));
  stato.pavimentoRadiante = zone.filter(z => interni.has(z.localeId));
}

export function aPlanimetria(pianta: Pianta, base: Planimetria = nuovaPlanimetria(), livelloId?: string, propostaId: string = ID_PROPOSTA, precedente?: Pianta): Planimetria {
  const indice = Math.max(0, base.livelli.findIndex((l) => l.id === livelloId));
  const livelloBase: Livello = base.livelli[indice] ?? { id: "pt", nome: "Piano terra", quota: 0, fatto: statoVuoto(), proposte: [] };
  const fattoBase = livelloBase.fatto;
  const propostaBase = livelloBase.proposte.find((p) => p.id === propostaId);
  const campiOpere = ["superficiFiniture", "interventiEdilizi", "sezioniProgetto", "pacchettiLocali", "prezziProgetto", "riscontriLocali"] as const;
  // Cambiare una scheda o un rivestimento non ripassa i contorni importati nel solver:
  // preserva esattamente geometria, altri piani e altre varianti, anche con Annulla/Ripeti.
  if (precedente && campiOpere.some(k => pianta[k] !== precedente[k]) &&
      Object.keys({ ...precedente, ...pianta }).every(k => campiOpere.some(c => c === k) || pianta[k as keyof Pianta] === precedente[k as keyof Pianta])) {
    const fatto = { ...fattoBase,
      ...(pianta.superficiFiniture?.fatto ? { superficiFiniture: pianta.superficiFiniture.fatto } : {}),
      ...(pianta.sezioniProgetto?.fatto ? { sezioniProgetto: pianta.sezioniProgetto.fatto } : {}),
    };
    const creaProposta = !!(pianta.superficiFiniture?.progetto?.length || pianta.interventiEdilizi?.length || !!Object.keys(pianta.pacchettiLocali ?? {}).length || pianta.sezioniProgetto?.progetto?.length);
    const proposta = propostaBase || creaProposta ? { ...(propostaBase ?? { ...fattoBase, id: propostaId, nome: "Progetto" }),
      ...(pianta.prezziProgetto ? { prezziLavorazioni: pianta.prezziProgetto } : {}),
      ...(pianta.superficiFiniture?.progetto ? { superficiFiniture: pianta.superficiFiniture.progetto } : {}),
      ...(pianta.riscontriLocali ? { misureLavorazioni: pianta.riscontriLocali } : {}),
      ...(pianta.pacchettiLocali ? { pacchettiLocali: pianta.pacchettiLocali } : {}),
      ...(pianta.interventiEdilizi ? { interventiEdilizi: pianta.interventiEdilizi } : {}),
      ...(pianta.sezioniProgetto?.progetto ? { sezioniProgetto: pianta.sezioniProgetto.progetto } : {}),
    } : undefined;
    return { ...base, livelli: base.livelli.map(l => l !== livelloBase ? l : { ...l, fatto,
      proposte: proposta ? propostaBase ? l.proposte.map(p => p === propostaBase ? proposta : p) : [...l.proposte, proposta] : l.proposte }) };
  }
  const correggiPavimenti = (locali: LocaleModello[]) => locali.map(l => {
    const contorno = pianta.correzioniContornoProgetto?.[l.id];
    return contorno ? { ...l, contorno: contorno.map(p => ({ x: p.x, y: 0 - p.y })),
      origineMisure: { ...l.origineMisure, contorno: "stimata" as const } } : l;
  });
  // Un'azione esplicita sul solo pavimento conserva integralmente ogni altro
  // dato, anche le parti importate che un normale passaggio editor potrebbe normalizzare.
  if (propostaBase && pianta.correzioniContornoProgetto && precedente &&
    Object.keys({ ...precedente, ...pianta }).every(k => k === "correzioniContornoProgetto"
      || pianta[k as keyof Pianta] === precedente[k as keyof Pianta])) {
    return { ...base, livelli: base.livelli.map(l => l !== livelloBase ? l : { ...l,
      proposte: l.proposte.map(p => p.id === propostaId ? { ...p, locali: correggiPavimenti(p.locali) } : p),
    }) };
  }
  const daCad = !!livelloBase.tavolaDwg || livelloBase.ricalco?.bloccata !== undefined || /^cad-\d+$/.test(livelloBase.id);
  const muriDiFattoPrecedenti = fattoBase.muri.map(muroDaModello);

  // I tratti appartengono alla proposta. Nello stato di fatto il muro conserva ID, lunghezza e vani originali.
  const interi = new Map<string, Muro>();
  const spostamenti = new Map<string, { id: string; cm: number }>();
  for (const m of pianta.muri) {
    if (!m.muroDiFattoId) continue;
    let intero = interi.get(m.muroDiFattoId);
    if (!intero) {
      const { muroDiFattoId, ...resto } = m;
      intero = { ...resto, id: muroDiFattoId, stato: "esistente" };
      interi.set(muroDiFattoId, intero);
    }
    spostamenti.set(m.id, { id: intero.id, cm: Math.hypot(m.p1.x - intero.p1.x, m.p1.y - intero.p1.y) });
    intero.p2 = m.p2;
  }
  const emessi = new Set<string>();
  const muriOggi = pianta.muri.flatMap(m => {
    if (m.stato === "nuovo") return [];
    if (!m.muroDiFattoId) return [m];
    if (emessi.has(m.muroDiFattoId)) return [];
    emessi.add(m.muroDiFattoId);
    return [interi.get(m.muroDiFattoId)!];
  });
  if (interi.size) {
    const ordine = new Map(fattoBase.muri.map((m, i) => [m.id, i]));
    muriOggi.sort((a, b) => (ordine.get(a.id) ?? Infinity) - (ordine.get(b.id) ?? Infinity));
  }
  const apertureOggi = pianta.aperture.map(a => {
    const origine = spostamenti.get(a.muroId);
    return origine ? { ...a, muroId: origine.id, posizione: a.posizione + origine.cm } : a;
  });
  // Un intervento su impianti, arredi o quote non deve richiudere i contorni della versione corrente.
  const stessiLocali = precedente && precedente.muri === pianta.muri && precedente.locali === pianta.locali;
  const localiOggi = stessiLocali ? fattoBase.locali : pianta.locali.filter(l => l.stato !== "nuovo").map(l => {
    const prima = trova(fattoBase.locali, l.id);
    const locale = localeAModello({ muri: muriOggi }, l, prima);
    if (!prima) return locale;
    const sagoma = contornoDiLavoro(prima, fattoBase.muri, muriDiFattoPrecedenti);
    const ricalcolato = contornoInterno({ muri: muriDiFattoPrecedenti }, sagoma).map(capovolgi);
    // Il ritorno ai fili interni può arrotondare un contorno importato anche senza una modifica geometrica.
    return locale.contorno.length === ricalcolato.length && locale.contorno.every((p, i) => p.x === ricalcolato[i].x && p.y === ricalcolato[i].y)
      ? { ...locale, contorno: prima.contorno } : locale;
  });
  const fatto: StatoPianta = {
    ...fattoBase,
    ...(pianta.superficiFiniture?.fatto ? { superficiFiniture: pianta.superficiFiniture.fatto } : {}),
    ...(pianta.sezioniProgetto?.fatto ? { sezioniProgetto: pianta.sezioniProgetto.fatto } : {}),
    muri: muriOggi.map((m) => muroAModello(m, "esistente", trova(fattoBase.muri, m.id))),
    aperture: apertureOggi
      .filter((a) => a.stato !== "nuovo" && muriOggi.some((m) => m.id === a.muroId))
      .map((a) => aperturaAModello(a, "esistente", trova(fattoBase.aperture, a.id))),
    locali: localiOggi,
    ...(pianta.elementi
      ? { elementi: pianta.elementi.filter((e) => e.stato !== "nuovo").map((e) => elementoAModello(e, "esistente", trova(fattoBase.elementi, e.id))) }
      : {}),
    ...(pianta.quote ? { quote: quoteNellaVista({ ...pianta, muri: muriOggi }, "fatto").map(({ quota }) => quotaAModello(quota)) } : {}),
    ...(pianta.testi ? { testi: pianta.testi.map((t) => testoAModello(t, trova(fattoBase.testi, t.id))) } : {}),
    ...(pianta.aree ? { aree: pianta.aree.filter((a) => a.stato !== "nuovo").map((a) => areaAModello(a, "esistente")) } : {}),
  };
  riportaZoneRadianti(fatto, pianta.pavimentoRadiante?.fatto);
  if (pianta.collettoriRadianti?.fatto === null) delete fatto.collettoreRadiante;
  else if (pianta.collettoriRadianti?.fatto) fatto.collettoreRadiante = pianta.collettoriRadianti.fatto;

  if (fatto.tracciatiImpianti?.length) {
    const ids = new Set(fatto.elementi.map(e => e.id));
    if (fatto.collettoreRadiante) ids.add(ID_COLLETTORE_RADIANTE);
    fatto.tracciatiImpianti = fatto.tracciatiImpianti.filter(t => ids.has(t.daId) && ids.has(t.aId));
  }

  const serveProposta =
    !!propostaBase ||
    !!pianta.interventiEdilizi?.length || !!Object.keys(pianta.pacchettiLocali ?? {}).length || !!pianta.superficiFiniture?.progetto?.length || !!pianta.sezioniProgetto?.progetto?.length ||
    Object.keys(pianta.nomiProgetto ?? {}).length > 0 ||
    pianta.aperture.some(a => a.stato === "esistente" && pianta.zanzariereProgetto?.[a.id] !== undefined) ||
    pianta.muri.some((m) => m.stato !== "esistente" || !!m.muroDiFattoId) ||
    pianta.aperture.some((a) => a.stato !== "esistente") ||
    pianta.locali.some((l) => l.stato === "nuovo") ||
    (pianta.quote ?? []).some(q => q.soloProgetto) ||
    (pianta.elementi ?? []).some((e) => e.stato !== "esistente") ||
    (pianta.aree ?? []).some((a) => a.stato !== "esistente") ||
    !!pianta.tracciatiImpianti?.length ||
    !!pianta.pavimentoRadiante?.progetto?.length ||
    !!pianta.collettoriRadianti?.progetto;
  let proposte = livelloBase.proposte;
  if (serveProposta) {
    const muri = pianta.muri.map((m) => muroAModello(m, m.stato, trova(propostaBase?.muri, m.id) ?? trova(fattoBase.muri, m.muroDiFattoId ?? m.id)));
    let conservaLocali = stessiLocali && precedente.nomiProgetto === pianta.nomiProgetto;
    if (!conservaLocali && precedente?.locali === pianta.locali && precedente.nomiProgetto === pianta.nomiProgetto) {
      const tolti = precedente.muri.filter(m => !pianta.muri.includes(m));
      const aggiunti = pianta.muri.filter(m => !precedente.muri.includes(m));
      const [intero] = tolti;
      // Taglia su una parete esistente introduce un nodo senza cambiare una sola faccia.
      if (tolti.length === 1 && intero.stato === "esistente" && aggiunti.length === 2 &&
        aggiunti.every(m => m.stato === "esistente" && m.muroDiFattoId === (intero.muroDiFattoId ?? intero.id) &&
          m.tipo === intero.tipo && m.spessore === intero.spessore && m.altezza === intero.altezza)) {
        const coincide = (p: Punto, q: Punto) => Math.hypot(p.x - q.x, p.y - q.y) < .02;
        conservaLocali = coincide(intero.p1, aggiunti[0].p1) && coincide(aggiunti[0].p2, aggiunti[1].p1) &&
          coincide(aggiunti[1].p2, intero.p2);
      }
    }
    if (!conservaLocali && precedente && precedente.locali === pianta.locali && precedente.nomiProgetto === pianta.nomiProgetto &&
      pianta.muri.length > precedente.muri.length && precedente.muri.every(m => pianta.muri.includes(m))) {
      const prima = new Set(precedente.muri);
      const aggiunti = new Set(pianta.muri.filter(m => !prima.has(m)).map(m => m.id));
      conservaLocali = !ricostruisciLocali(muri).some(f => f.muriIds.some(id => aggiunti.has(id)));
    }
    const proposta: Proposta = {
      ...(propostaBase ?? { elementi: fattoBase.elementi, quote: fattoBase.quote, testi: fattoBase.testi }),
      id: propostaId,
      nome: propostaBase?.nome ?? (propostaId === ID_PROPOSTA ? NOME_PROPOSTA : `Proposta ${propostaId}`),
      ...(pianta.prezziProgetto ? { prezziLavorazioni: pianta.prezziProgetto } : {}),
      ...(pianta.superficiFiniture?.progetto ? { superficiFiniture: pianta.superficiFiniture.progetto } : {}),
      ...(pianta.riscontriLocali ? { misureLavorazioni: pianta.riscontriLocali } : {}),
      ...(pianta.pacchettiLocali ? { pacchettiLocali: pianta.pacchettiLocali } : {}),
      ...(pianta.interventiEdilizi ? { interventiEdilizi: pianta.interventiEdilizi } : {}),
      ...(pianta.sezioniProgetto?.progetto ? { sezioniProgetto: pianta.sezioniProgetto.progetto } : {}),
      muri,
      aperture: pianta.aperture
        .filter((a) => pianta.muri.some((m) => m.id === a.muroId))
        .map((a) => aperturaAModello(aperturaNellaVista(pianta, a, "progetto"), a.stato, trova(propostaBase?.aperture, a.id) ?? trova(fattoBase.aperture, a.id))),
      locali: conservaLocali
        ? propostaBase?.locali ?? localiOggi : localiDelProgetto(pianta, muri, propostaBase, fattoBase, fatto, daCad ? localiOggi : null,
            precedente ?? daPlanimetria({ ...base, livelli: [{ ...livelloBase, proposte: propostaBase ? [propostaBase] : [] }] }, livelloBase.id, propostaId)),
      ...(pianta.elementi
        ? {
            elementi: pianta.elementi
              .filter((e) => e.stato !== "da_demolire")
              .map((e) => elementoAModello(e, e.stato === "nuovo" ? "nuovo" : "esistente", trova(propostaBase?.elementi, e.id) ?? trova(fattoBase.elementi, e.id))),
          }
        : {}),
      ...(pianta.quote ? { quote: quoteNellaVista(pianta, "progetto").map(({ quota }) => quotaAModello(quota)) } : {}),
      ...(pianta.testi ? { testi: pianta.testi.map((t) => testoAModello(t, trova(propostaBase?.testi, t.id))) } : {}),
      ...(pianta.aree ? { aree: pianta.aree.filter((a) => a.stato !== "da_demolire").map((a) => areaAModello(a, a.stato === "nuovo" ? "nuovo" : "esistente")) } : {}),
    };
    if (pianta.correzioniContornoProgetto) proposta.locali = correggiPavimenti(proposta.locali);
    const localiAttivi = new Set(proposta.locali.map(l => l.id));
    proposta.elementi = proposta.elementi.map(elemento => {
      if (!elemento.localeId || localiAttivi.has(elemento.localeId)) return elemento;
      const ambienti = proposta.locali.filter(l => puntoNelPoligono(elemento.posizione, l.contorno));
      return ambienti.length === 1 ? { ...elemento, localeId: ambienti[0].id } : elemento;
    });
    const tracciati = pianta.tracciatiImpianti?.map(t => ({ ...t, vertici: t.vertici.map(capovolgi) })) ?? propostaBase?.tracciatiImpianti;
    riportaZoneRadianti(proposta, pianta.pavimentoRadiante?.progetto);
    const collettore = pianta.collettoriRadianti?.progetto;
    if (collettore === null) delete proposta.collettoreRadiante;
    else if (collettore) proposta.collettoreRadiante = collettore;
    else if (!propostaBase && fatto.collettoreRadiante) proposta.collettoreRadiante = fatto.collettoreRadiante;
    if (tracciati) {
      const ids = new Set(proposta.elementi.map(e => e.id));
      if (proposta.collettoreRadiante) ids.add(ID_COLLETTORE_RADIANTE);
      proposta.tracciatiImpianti = tracciati.filter(t => ids.has(t.daId) && ids.has(t.aId));
    }
    proposte = propostaBase ? proposte.map((p) => (p.id === propostaId ? proposta : p)) : [proposta, ...proposte];
  }
  // L'altezza rilevata e la funzione riscontrata sono della parete di oggi: valgono in tutte le proposte, tratti compresi.
  const riscontri = new Map(muriOggi.flatMap(m => {
    const prima = trova(fattoBase.muri, m.id);
    if (!prima) return [];
    const altezza = m.origineAltezza === "rilevata" && (m.altezza !== prima.altezza || origineMisura(prima, "altezza") !== "rilevata");
    const funzione = m.tipo !== prima.tipo || m.funzioneDaVerificare !== prima.funzioneDaVerificare;
    return altezza || funzione ? [[m.id, (p: MuroModello): MuroModello => ({ ...p,
      ...(altezza ? { altezza: m.altezza, origineMisure: { ...p.origineMisure, altezza: "rilevata" } } : {}),
      ...(funzione ? { tipo: m.tipo, funzioneDaVerificare: m.funzioneDaVerificare } : {}),
    })] as const] : [];
  }));
  if (riscontri.size) proposte = proposte.map(p => p.id === propostaId ? p : {
    ...p, muri: p.muri.map(m => (m.stato === "nuovo" ? undefined : riscontri.get(m.muroDiFattoId ?? m.id))?.(m) ?? m),
  });

  const livello: Livello = { ...livelloBase, fatto, proposte };
  const livelli = base.livelli.length ? base.livelli.map((l, i) => (i === indice ? livello : l)) : [livello];
  const letturaDocumento = Object.hasOwn(pianta, "letturaDocumento") ? pianta.letturaDocumento : base.letturaDocumento;
  return { ...base, ambitoDocumento: pianta.ambitoDocumento, letturaDocumento, livelli };
}

/**
 * I locali dopo i lavori: si richiudono dalle pareti del progetto (senza le demolite).
 * Ogni locale tiene l'id del locale del progetto che conteneva (così le chiavi del
 * computo non cambiano), altrimenti quello della stanza di oggi più grande che ci
 * sta dentro (abbattendo un tramezzo, il soggiorno si prende la cucina). Tagliata da
 * una parete, la stanza resta il pezzo più grande. Due stanze nello stesso spazio, senza
 * una parete in mezzo, restano due: vedi `ripartizione.ts`.
 */
function localiDelProgetto(pianta: Pianta, muri: MuroModello[], propostaBase: Proposta | undefined, fattoBase: StatoPianta, fatto: StatoPianta,
  localiCad: LocaleModello[] | null, precedente: Pianta): LocaleModello[] {
  const daCad = localiCad !== null;
  const soloDisegnate = !fattoBase.locali.length;
  if (propostaBase?.distribuzioneBilocali) {
    const primaPerId = new Map(propostaBase.muri.map(m => [m.id, m]));
    const localiDiLavoro = new Map(pianta.locali.map(l => [l.id, l]));
    const localiOriginali = new Map(propostaBase.locali.map(l => [l.id, l]));
    const daUnire: MuroModello[] = [];
    const geometriaInvariata = muri.length === primaPerId.size && muri.every(m => {
      const prima = primaPerId.get(m.id);
      if (!prima || prima.spessore !== m.spessore || prima.p1.x !== m.p1.x || prima.p1.y !== m.p1.y ||
        prima.p2.x !== m.p2.x || prima.p2.y !== m.p2.y) return false;
      if (prima.stato === m.stato) return true;
      if (prima.stato !== "esistente" || m.stato !== "da_demolire" || prima.tipo !== "tramezzo" || m.tipo !== "tramezzo") return false;
      daUnire.push(m);
      return true;
    });
    // I contorni di una distribuzione importata possono comprendere passaggi senza una faccia chiusa.
    if (geometriaInvariata && propostaBase.locali.every(l => localiDiLavoro.has(l.id)) &&
      pianta.locali.every(l => l.stato !== "nuovo" || localiOriginali.has(l.id))) {
      const localiConModifiche = propostaBase.locali.map(l => {
        const nomi = pianta.nomiProgetto?.[l.id];
        const nuovo = localiDiLavoro.get(l.id);
        const modificato = nuovo?.stato === "nuovo" ? { ...l, altezza: nuovo.altezza, nome: nuovo.nome,
          destinazione: nuovo.destinazione, finiture: nuovo.finiture, unita: nuovo.unita } : l;
        return nomi ? { ...modificato, ...nomi, unita: nomi.unita === undefined ? modificato.unita : nomi.unita ?? undefined } : modificato;
      });
      return daUnire.reduce((locali, muro) => unisciLocaliDopoDemolizione(locali, muro, muri) ?? locali, localiConModifiche);
    }
  }
  const riferimento = propostaBase ?? fattoBase;
  const stessiPunti = (a: readonly Punto[], b: readonly Punto[]) =>
    a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
  const muriPrima = new Map(riferimento.muri.map(m => [m.id, m]));
  const muriDopo = new Map(muri.map(m => [m.id, m]));
  const stessaPareteAttiva = (m: MuroModello, altro?: MuroModello) => altro && altro.stato !== "da_demolire"
    && m.spessore === altro.spessore && stessiPunti([m.p1, m.p2], [altro.p1, altro.p2]);
  const muriCambiati = [
    ...riferimento.muri.filter(m => m.stato !== "da_demolire" && !stessaPareteAttiva(m, muriDopo.get(m.id))),
    ...muri.filter(m => m.stato !== "da_demolire" && !stessaPareteAttiva(m, muriPrima.get(m.id))),
  ];
  const localiPrima = new Map(precedente.locali.map(l => [l.id, l]));
  const localiDopo = new Map(pianta.locali.map(l => [l.id, l]));
  const contornoModificato = (id: string) => {
    const prima = localiPrima.get(id), dopo = localiDopo.get(id);
    if (!prima || !dopo) return prima !== dopo;
    return prima.aperto !== dopo.aperto || prima.alFiloInterno !== dopo.alFiloInterno ||
      prima.stato !== dopo.stato || !stessiPunti(prima.contorno, dopo.contorno);
  };
  const aggiornaDati = (l: LocaleModello) => {
    const nomi = pianta.nomiProgetto?.[l.id];
    const prima = localiPrima.get(l.id), dopo = localiDopo.get(l.id);
    const aggiornata = prima && dopo && prima !== dopo ? {
      ...l,
      ...(prima.nome !== dopo.nome ? { nome: dopo.nome } : {}),
      ...(prima.destinazione !== dopo.destinazione ? { destinazione: dopo.destinazione } : {}),
      ...(prima.altezza !== dopo.altezza ? { altezza: dopo.altezza } : {}),
      ...(prima.finiture !== dopo.finiture ? { finiture: dopo.finiture } : {}),
      ...(prima.unita !== dopo.unita ? { unita: dopo.unita } : {}),
      ...(prima.origine !== dopo.origine ? origineVerso(dopo.origine, l) : {}),
    } : l;
    if (!nomi) return aggiornata;
    const unita = nomi.unita === undefined ? aggiornata.unita : nomi.unita ?? undefined;
    const finiture = Object.keys(nomi.finiture ?? {}).length || aggiornata.finiture !== undefined ? nomi.finiture ?? aggiornata.finiture : undefined;
    return { ...aggiornata, nome: nomi.nome, destinazione: nomi.destinazione, ...(unita !== aggiornata.unita ? { unita } : {}),
      ...(JSON.stringify(finiture) !== JSON.stringify(aggiornata.finiture) ? { finiture } : {}) };
  };

  // Il cambio di nome o finiture non passa dal riconoscimento delle facce.
  if (riferimento.locali.length && !muriCambiati.length && localiPrima.size === localiDopo.size &&
    ![...localiPrima.keys()].some(contornoModificato)) return riferimento.locali.map(aggiornaDati);

  const usati = new Set<string>();
  const sostituiti = new Set(propostaBase?.frazionamenti?.map(f => f.localeId));
  const disegnati = new Set(propostaBase?.frazionamenti?.flatMap(f => f.parti));
  const esterni = new Map(propostaBase?.distribuzioneBilocali
    ? propostaBase.locali.filter(l => l.aperto && !eAmbienteInterno(l)).map(l => [l.id, l]) : []);
  for (const id of esterni.keys()) disegnati.add(id);
  let stanze = pianta.locali.filter(l => !sostituiti.has(l.id) && (!propostaBase?.distribuzioneBilocali || l.stato === "nuovo" || esterni.has(l.id))).map(l => {
    const prima = propostaBase?.locali.find(p => p.id === l.id);
    const esterno = esterni.get(l.id);
    return { ...(esterno ?? localiCad?.find(s => s.id === l.id) ?? localeAModello(pianta, l, prima)), nuova: l.stato === "nuovo" };
  });
  const conservaContorniCad = daCad && !propostaBase?.distribuzioneBilocali && !disegnati.size && !muri.some(m => m.stato === "da_demolire");
  if (conservaContorniCad) {
    for (const muro of muri.filter(m => m.stato === "nuovo" && m.tipo === "tramezzo")) {
      stanze = stanze.flatMap((l, i) => {
        const parti = !l.aperto && dividiContornoSulTramezzo(l.contorno, muro, muri);
        if (!parti) return [l];
        const [prima, seconda] = parti.sort((a, b) => areaPoligono(b) - areaPoligono(a));
        const id = `${muro.id.slice(0, 50)}-parte-${i + 1}`;
        const esistente = propostaBase?.locali.find(s => s.id === id);
        const finiture = pianta.nomiProgetto?.[l.id]?.finiture ?? l.finiture;
        return [
          { ...l, contorno: prima, superficieDichiarataMq: undefined },
          { ...l, finiture, ...esistente, id, nome: esistente?.nome ?? "Stanza", destinazione: esistente?.destinazione ?? "altro",
            contorno: seconda, superficieDichiarataMq: undefined, nuova: true },
        ];
      });
    }
    // I contorni CAD sono già al filo interno. Mantenerli evita che un raccordo lontano deformi il locale.
    for (const l of stanze) disegnati.add(l.id);
  }
  // Un piano che oggi non ha stanze (nuova costruzione, piano da DWG da rifare): le stanze del progetto
  // sono disegnate a contorno. Se una faccia dei muri ne contiene più d'una e fra loro non c'è un muro
  // da demolire, i muri non le separano (varchi del DWG): restano com'erano. Prima la faccia ne teneva
  // una e le altre sparivano (Callimaco, piano terra: aggiungendo una stanza, 12 locali diventavano 1).
  const conDemolizioni = muri.some((m) => m.stato === "da_demolire");
  const dentro = (contenitore: Punto[]) => (c: { contorno: Punto[] }) => {
    const p = puntoInterno(c.contorno);
    return !!p && puntoNelPoligono(p, contenitore);
  };
  const partiDisegnate = stanze.filter(s => disegnati.has(s.id));
  const contorniCad = daCad ? [...stanze, ...(propostaBase?.locali ?? [])].filter(s => !s.aperto) : [];
  const nuoviMuri = daCad ? new Set(muri.filter(m => m.stato === "nuovo").map(m => m.id)) : undefined;
  // Le tavole CAD e le distribuzioni pronte hanno contorni propri: per loro vale la regola di sempre.
  const daiMuri = !daCad && !propostaBase?.distribuzioneBilocali;
  const spazi = daiMuri ? spaziAbitabili : ricostruisciLocali;
  const facce = spazi(muri).filter(f =>
    !partiDisegnate.some(s => dentro(f.contorno)(s) || dentro(s.contorno)(f)));
  // Il punto del locale originario può cadere nello spessore del nuovo muro.
  const contieneParte = (s: { aperto?: boolean; contorno: Punto[] }, parte: Punto[]) =>
    !s.aperto && areaPoligono(s.contorno) - areaPoligono(parte) > 1
    && parte.every(p => puntoNelPoligono(p, s.contorno) || distanzaDalContorno(p, s.contorno) <= 0.5);
  const scegli = <T extends { id: string; aperto?: boolean; contorno: Punto[] }>(lista: T[], contenitore: Punto[]) => {
    const liberi = lista.filter(c => !usati.has(c.id));
    const interi = liberi.filter(dentro(contenitore));
    const candidati = interi.length ? interi : liberi.filter(c => contieneParte(c, contenitore));
    return candidati.sort((a, b) => areaPoligono(b.contorno) - areaPoligono(a.contorno))[0];
  };

  const faccePrima = riferimento.locali.length ? spazi(riferimento.muri) : [];
  const localiRiferimento = new Map(riferimento.locali.map(l => [l.id, l]));
  const cambiaVicino = (contorno: Punto[]) => muriCambiati.some(m =>
    puntoNelPoligono(m.p1, contorno) || puntoNelPoligono(m.p2, contorno) ||
    contorno.some((p, i) => {
      const q = contorno[(i + 1) % contorno.length], limite = m.spessore / 2 + 2;
      return segmentiSiIncrociano(p, q, m.p1, m.p2) || distanzaPuntoSegmento(p, m.p1, m.p2) <= limite ||
        distanzaPuntoSegmento(m.p1, p, q) <= limite || distanzaPuntoSegmento(m.p2, p, q) <= limite;
    }));
  const contornoCiclicoUguale = (a: Punto[], b: Punto[]) => a.length === b.length && a.some((_, indice) =>
    a.every((p, i) => {
      const q = b[(i + indice) % b.length];
      return arrotonda2(p.x) === arrotonda2(q.x) && arrotonda2(p.y) === arrotonda2(q.y);
    }));
  const localeDaConservare = (id: string, faccia: typeof facce[number]) => {
    const locale = localiRiferimento.get(id);
    if (!locale || contornoModificato(id)) return;
    const punto = puntoInterno(locale.contorno);
    const prima = punto && faccePrima.find(f => puntoNelPoligono(punto, f.contorno));
    if (!prima || !puntoNelPoligono(punto, faccia.contorno)) return;
    if (contornoCiclicoUguale(prima.contorno, faccia.contorno)) return aggiornaDati(locale);
    // Un raccordo tra altri muri può far oscillare il solver anche su una faccia estranea.
    const stessiMuri = prima.muriIds.length === faccia.muriIds.length && prima.muriIds.every(idMuro => {
      const muro = muriPrima.get(idMuro);
      return muro && faccia.muriIds.includes(idMuro) && stessaPareteAttiva(muro, muriDopo.get(idMuro));
    });
    if (stessiMuri && !cambiaVicino(prima.contorno) && !cambiaVicino(faccia.contorno)) return aggiornaDati(locale);
  };

  // Chi vive in ogni faccia.
  const facceOggi = daiMuri ? spaziAbitabili(fatto.muri).map(f => f.contorno) : [];
  const stanzeOggi = new Map(fatto.locali.map(l => [l.id, l]));
  const schede = new Map<string, LocaleModello>();
  const residente = (l: LocaleModello, altro: Partial<Residente> = {}): Residente => {
    schede.set(l.id, l);
    return { id: l.id, prima: l.contorno, oggi: stanzeOggi.get(l.id)?.contorno, provvisoria: stanzaSenzaNome(l), ...altro };
  };
  const senza = (l: LocaleModello, via: Punto[][]): LocaleModello => {
    const contorno = ritaglia(l.contorno, via);
    return contorno === l.contorno ? l : { ...l, contorno, superficieDichiarataMq: undefined };
  };
  // Una stanza nata dopo l'ultimo salvataggio ha già preso il suo pezzo di quelle che c'erano, e la sua parete il proprio.
  const nate = !daiMuri ? [] : stanze.filter(s => s.nuova && !localiRiferimento.has(s.id) && !disegnati.has(s.id)).map(s => s.contorno);
  if (nate.length) nate.push(...muriCambiati.filter(m => muriDopo.get(m.id) === m).map(m => ingombroParete(m)));
  // Il pavimento che passa a chi resta: le stanze tolte dalla pianta insieme alla parete che le chiudeva e i pezzi persi in un taglio.
  const liberato = !daiMuri ? [] : riferimento.locali.filter(l => !disegnati.has(l.id) && localiPrima.has(l.id) && !localiDopo.has(l.id)).map(l => l.contorno);
  const delProgetto = !daiMuri ? [] : riferimento.locali
    .filter(l => !disegnati.has(l.id) && !sostituiti.has(l.id) && (!localiPrima.has(l.id) || localiDopo.has(l.id)))
    .map(l => {
      const ora = contornoModificato(l.id) ? l : senza(l, nate);
      if (ora !== l) liberato.push(l.contorno);
      return ora;
    });
  const vive = delProgetto.map(l => {
      const ora = stanze.find(s => s.id === l.id), prima = localiPrima.get(l.id);
      return residente(aggiornaDati(l), ora && prima && contornoModificato(l.id)
        ? { ritocco: { da: contornoInterno(precedente, prima).map(capovolgi), a: ora.contorno } } : {});
    });
  const assenti: Residente[] = [];
  if (daiMuri) for (const { nuova: _nuova, ...l } of stanze) {
    if (localiRiferimento.has(l.id) || disegnati.has(l.id)) continue;
    if (localiPrima.has(l.id)) assenti.push(residente(aggiornaDati(l)));
    else vive.push(residente(aggiornaDati(l), { nuova: true }));
  }
  const contorniFacce = facce.map(f => f.contorno);
  const inFaccia = daiMuri ? abitanti({ facce: contorniFacce, faccePrima: faccePrima.map(f => f.contorno), facceOggi }, vive, assenti) : [];
  const conCasa = new Set(inFaccia.flat().map(r => r.id));
  const nuovoLocale = (id: string, fonte: LocaleModello | undefined, contorno: Punto[], muriIds: string[], altreOrigini: Origine[] = []): LocaleModello => {
    const nomi = pianta.nomiProgetto?.[id];
    // Se la ricostruzione ha ritrovato gli stessi lati interni dichiarati,
    // uno spessore stimato non rende stimata anche la superficie misurata.
    const stessoContorno = fonte?.origineMisure?.contorno === "rilevata" &&
      (contornoCiclicoUguale(fonte.contorno, contorno) || contornoCiclicoUguale(fonte.contorno, [...contorno].reverse()));
    const origini = muriIds.map((mid) => muri.find((m) => m.id === mid)).filter((m): m is MuroModello => !!m).map(origineDi);
    return {
      id,
      nome: nomi?.nome ?? fonte?.nome ?? "Stanza",
      destinazione: nomi?.destinazione ?? fonte?.destinazione ?? "altro",
      contorno: contorno.map((p) => ({ x: arrotonda2(p.x), y: arrotonda2(p.y) })),
      altezza: fonte?.altezza ?? ALTEZZA_PIANO,
      ...(fonte?.aperto ? { aperto: true } : {}),
      ...((nomi?.finiture ?? fonte?.finiture) ? { finiture: nomi?.finiture ?? fonte?.finiture } : {}),
      unita: nomi?.unita === undefined ? fonte?.unita : nomi.unita ?? undefined,
      origine: originePeggiore(...origini, ...altreOrigini),
      ...(stessoContorno ? { origineMisure: { contorno: "rilevata" as const, altezza: origineMisura(fonte, "altezza") } } : {}),
    };
  };
  /** Lo spazio è quello di oggi, con le stanze di oggi: anche i contorni sono quelli di oggi, al centimetro. */
  const comeOggi = (f: typeof facce[number], qui: Residente[]): LocaleModello[] | null => {
    const quale = facceOggi.findIndex(c => contornoCiclicoUguale(c, f.contorno));
    if (quale < 0 || !qui.length) return null;
    const sue = fatto.locali.filter(l => spazioDi(l.contorno, facceOggi) === quale);
    if (sue.length !== qui.length || !qui.every(r => sue.some(l => l.id === r.id))) return null;
    // Una stanza di oggi può uscire dal suo spazio: una parete aggiunta senza richiudere le stanze l'ha tagliata.
    if (sue.some(l => areaPoligono(l.contorno) - areaComune(l.contorno, f.contorno) > 1000)) return null;
    return qui.map(r => {
      const { origineMisure: _misure, superficieDichiarataMq: _mq, ...scheda } = schede.get(r.id)!, oggi = stanzeOggi.get(r.id)!;
      const misure = oggi.origineMisure && (scheda.altezza === oggi.altezza ? oggi.origineMisure
        : { ...oggi.origineMisure, altezza: origineMisura(schede.get(r.id)!, "altezza") });
      return { ...scheda, contorno: oggi.contorno, origine: oggi.origine, ...(misure ? { origineMisure: misure } : {}),
        ...(oggi.superficieDichiarataMq !== undefined ? { superficieDichiarataMq: oggi.superficieDichiarataMq } : {}) };
    });
  };
  /** Soggiorno e cucina senza una parete in mezzo: ognuna tiene la sua parte della faccia. */
  const conviventi = (f: typeof facce[number], qui: Residente[]): LocaleModello[] | null => {
    const altre = vive.filter(r => !qui.includes(r) && areaComune(r.prima, f.contorno) > 1);
    // Una «Stanza 6» nata da un taglio non è di nessuno: il suo pavimento si divide fra le vicine, tirando dritta la linea.
    const sparite = altre.filter(r => !conCasa.has(r.id) && !r.provvisoria && !restaAperta(r.prima, contorniFacce));
    const esito = ripartisci(f.contorno, qui, {
      sparite: sparite.map(r => r.prima), altre: [...altre.filter(r => !sparite.includes(r)).map(r => r.prima), ...liberato], pareti: muri,
      scoperto: p => faccePrima.some(x => puntoNelPoligono(p, x.contorno)),
    });
    if (!esito || [...esito.contorni.values()].some(contornoIncrociato)) return null;
    return qui.map(r => {
      const contorno = esito.contorni.get(r.id)!, sua = schede.get(r.id)!;
      if (contorno === sua.contorno) return sua;
      // Come fra due stanze sole: abbattuta la parete resta la più grande.
      const [prima] = [r, ...sparite.filter((_, i) => esito.presaDa[i] === r.id)]
        .sort((a, b) => Number(!!a.provvisoria) - Number(!!b.provvisoria) || areaPoligono(b.prima) - areaPoligono(a.prima));
      const fonte = schede.get(prima.id)!;
      const suoi = f.muriIds.filter(id => muri.some(m => m.id === id && contorno.some((p, i) => {
        const q = contorno[(i + 1) % contorno.length];
        return distanzaPuntoSegmento({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, m.p1, m.p2) <= m.spessore / 2 + 2;
      })));
      return nuovoLocale(fonte.id, fonte, contorno, suoi, [origineDi(fonte)]);
    });
  };

  const out: LocaleModello[] = [];
  let progressivo = 1;
  for (const [indice, f] of facce.entries()) {
    if (soloDisegnate && !daiMuri && !conDemolizioni && stanze.filter(dentro(f.contorno)).length > 1) {
      for (const s of stanze.filter(dentro(f.contorno))) disegnati.add(s.id);
      continue;
    }
    // In un DWG una faccia chiusa può essere un vuoto, un cavedio o un contorno senza riscontro.
    const contorniSovrapposti = contorniCad.filter(s => interniSovrapposti(s.contorno, f.contorno));
    if (nuoviMuri && (!contorniSovrapposti.length || conservaContorniCad) && !f.muriIds.every(id => nuoviMuri.has(id))) continue;
    if (daCad && contornoIncrociato(f.contorno)) continue;
    const qui = inFaccia[indice] ?? [];
    const ferme = qui.map(r => localeDaConservare(r.id, f));
    const gruppo = qui.length && ferme.every(l => !!l) ? ferme as LocaleModello[]
      : comeOggi(f, qui) ?? (qui.length > 1 ? conviventi(f, qui) : null);
    if (gruppo) {
      for (const l of gruppo) { usati.add(l.id); out.push(l); }
      continue;
    }
    const fonte: LocaleModello | undefined = daiMuri
      ? qui.map(r => schede.get(r.id)!).sort((a, b) => areaPoligono(b.contorno) - areaPoligono(a.contorno))[0]
      : (propostaBase && scegli(propostaBase.locali, f.contorno)) ||
        scegli(stanze.filter((s) => s.nuova), f.contorno) ||
        scegli(stanze, f.contorno);
    if (!fonte && !daCad && !f.muriIds.some(id => muri.some(m => m.id === id && m.stato === "nuovo"))
      && !stanze.some(s => interniSovrapposti(s.contorno, f.contorno))) continue;
    let id = fonte?.id;
    if (!id) {
      while (usati.has(`progetto-${progressivo}`) || localiRiferimento.has(`progetto-${progressivo}`) || pianta.locali.some((l) => l.id === `progetto-${progressivo}`)) progressivo++;
      id = `progetto-${progressivo}`;
    }
    usati.add(id);
    const conservato = localeDaConservare(id, f);
    if (conservato) {
      out.push(conservato);
      // Una faccia non toccata tiene tutte le stanze che aveva. Un progetto può averne due nello stesso spazio (soggiorno e
      // cucina, col tramezzo segnato da demolire): prima ne restava una sola, e aggiungendo una stanza altrove l'altra spariva.
      for (const altra of riferimento.locali) {
        if (usati.has(altra.id) || !dentro(f.contorno)(altra)) continue;
        const tenuta = localeDaConservare(altra.id, f);
        if (tenuta) { usati.add(altra.id); out.push(tenuta); }
      }
      continue;
    }
    out.push(nuovoLocale(id, fonte, f.contorno, f.muriIds, contorniSovrapposti.map(s => origineMisura(s, "contorno"))));
  }
  // Stanze senza pareti intorno (disegnate solo come contorno): restano come sono.
  const chiusa = (s: { aperto?: boolean; contorno: Punto[] }) => daiMuri ? !restaAperta(s.contorno, contorniFacce) : facce.some(f => dentro(f.contorno)(s) || contieneParte(s, f.contorno));
  // Le stanze disegnate o corrette adesso: una rimasta senza una parete intorno cede loro il posto, e quello della parete spostata.
  const corrette = !daiMuri ? [] : stanze.filter(s => !disegnati.has(s.id) && contornoModificato(s.id));
  const spostati = !corrette.length ? [] : muriCambiati.filter(m => muriDopo.get(m.id) === m).map(m => ingombroParete(m));
  /** Una stanza a cui manca una parete intorno, senza il pezzo che adesso è chiuso ed è di altri. */
  const senzaIlChiuso = (l: LocaleModello): LocaleModello => {
    const suoi = facce.filter(f => areaComune(l.contorno, f.contorno) > 100);
    if (!suoi.length) return l;
    const pareti = muri.filter(m => m.stato !== "da_demolire" && suoi.some(f => f.muriIds.includes(m.id)));
    return senza(l, [...suoi.map(f => f.contorno), ...pareti.map(m => ingombroParete(m))]);
  };
  // Tolta una parete esterna lo spazio non è più chiuso: le stanze del progetto restano com'erano nel progetto, non come sono oggi.
  for (const l of delProgetto) {
    if (usati.has(l.id) || chiusa(l) || contornoModificato(l.id)) continue;
    usati.add(l.id);
    // Se si accavallavano già, è una zona disegnata dentro la stanza: resta com'è.
    const via = corrette.filter(s => areaComune(l.contorno, s.contorno) > 100 && areaComune(l.contorno, localiRiferimento.get(s.id)?.contorno ?? []) <= 100);
    out.push(senza(senzaIlChiuso(aggiornaDati(l)), via.length ? [...via.map(s => s.contorno), ...spostati] : []));
  }
  // Nel progetto non c'era più: torna per ultima, e solo se il suo posto è rimasto libero.
  const torna = (s: { id: string }) => daiMuri && localiPrima.has(s.id) && !disegnati.has(s.id) && !contornoModificato(s.id);
  for (const s of [...stanze.filter(x => !torna(x)), ...stanze.filter(torna)]) {
    if (usati.has(s.id) || (!disegnati.has(s.id) && chiusa(s))) continue;
    const { nuova: _nuova, ...intera } = s;
    let locale: LocaleModello = intera;
    if (torna(s)) {
      if (localiRiferimento.has(s.id)) continue;
      locale = senzaIlChiuso(intera);
      if (out.reduce((somma, l) => somma + areaComune(locale.contorno, l.contorno), 0) > areaPoligono(locale.contorno) / 100) continue;
    }
    usati.add(s.id);
    const nomi = pianta.nomiProgetto?.[s.id];
    out.push(nomi ? { ...locale, ...nomi, unita: nomi.unita === undefined ? locale.unita : nomi.unita ?? undefined } : locale);
  }
  return out;
}

// ─── Quel che l'editor mostra, letto dal documento ───────────────────────────

export interface LocaleVista {
  finiture?: Finiture;
  id: string;
  nome: string;
  destinazione: Destinazione;
  /** Al filo interno, in coordinate dello schermo. */
  contorno: Punto[];
  /** Filo interno esatto della fonte, per la rettifica esplicita senza quantizzare gli altri vertici. */
  contornoPavimento?: Punto[];
  /** Dal pavimento al soffitto, in cm. */
  altezza?: number;
  mq: number;
  superficieDichiarataMq?: number;
  aperto?: boolean;
  unita?: string;
  /** In metri. */
  perimetro: number;
  /** Lunghezza interna di ogni lato, in cm (lato i = contorno[i] → contorno[i+1]). */
  lati: number[];
  stimata: boolean;
}

export interface ElementoVista {
  id: string;
  tipo: string;
  etichetta?: string;
  centro: Punto;
  /** Gradi, in senso orario sullo schermo. */
  rotazione: number;
  larghezza: number;
  profondita: number;
  alzateCad?: AlzataCad[];
  /** Tratti locali normalizzati, con y verso l’alto come nel documento. */
  trattiSimbolo?: Punto[][];
  modello?: string;
}

export interface DatiVista {
  aperturePerTipo: Record<TipoApertura, number>;
  ambito: string;
  locali: LocaleVista[];
  elementi: ElementoVista[];
  testi: Array<{ id: string; posizione: Punto; testo: string; rotazione: number }>;
  problemi: Problema[];
  quantita: MappaQuantita;
}

/**
 * Locali, quantità e problemi della vista scelta, calcolati dal documento con le
 * funzioni della fase 1. «Progetto» senza proposta è lo stato di fatto.
 */
export function datiVista(pianta: Pianta, documento: Planimetria, vista: "fatto" | "progetto", livelloId?: string, propostaId: string = ID_PROPOSTA): DatiVista {
  const livello = documento.livelli.find((l) => l.id === livelloId) ?? documento.livelli[0];
  const proposta = livello?.proposte.find((p) => p.id === propostaId);
  const ambito = vista === "progetto" && proposta ? `progetto:${propostaId}` : "fatto";
  const stato = ambito === "fatto" ? livello?.fatto : proposta;
  const quantita = calcolaQuantita(documento);
  const problemi = controllaPlanimetria(documento).filter((p) => !p.ambito || p.ambito === ambito);
  const locali = (stato?.locali ?? []).map((l): LocaleVista => {
    // Le stanze nuove del progetto si misurano sul loro contorno di lavoro, così il
    // lato i è lo stesso che i comandi allungano.
    const diLavoro = pianta.locali.find((x) => x.id === l.id && (ambito === "fatto" || x.stato === "nuovo"));
    const contorno = ambito !== "fatto" && pianta.correzioniContornoProgetto?.[l.id]
      || (diLavoro ? contornoInterno(pianta, diLavoro) : l.contorno.map(capovolgi));
    const pavimento = quantita[`${ambito}:locale:${l.id}.pavimento_mq`];
    const perimetro = quantita[`${ambito}:locale:${l.id}.perimetro_ml`];
    return {
      id: l.id,
      nome: l.nome,
      destinazione: l.destinazione,
      contorno,
      contornoPavimento: ambito !== "fatto" && pianta.correzioniContornoProgetto?.[l.id]
        || l.contorno.map(p => ({ x: p.x, y: 0 - p.y })),
      finiture: l.finiture,
      altezza: l.altezza,
      mq: pavimento?.valore ?? areaPoligono(l.contorno) / 10_000,
      superficieDichiarataMq: l.superficieDichiarataMq,
      aperto: l.aperto,
      unita: l.unita,
      perimetro: perimetro?.valore ?? 0,
      lati: contorno.map((a, i) => lunghezza(a, contorno[(i + 1) % contorno.length])),
      stimata: (pavimento?.origine ?? origineDi(l)) === "stimata",
    };
  });
  const elementi = (stato?.elementi ?? []).map((e) => ({
    id: e.id,
    tipo: e.tipo,
    etichetta: e.etichetta,
    centro: capovolgi(e.posizione),
    rotazione: 0 - (e.rotazione ?? 0),
    larghezza: e.larghezza,
    profondita: e.profondita,
    alzateCad: e.alzateCad?.map(capovolgiAlzata),
    trattiSimbolo: e.trattiSimbolo,
    modello: e.modello,
  }));
  const testi = (stato?.testi ?? []).map((t) => ({ id: t.id, posizione: capovolgi(t.posizione), testo: t.testo, rotazione: 0 - (t.rotazione ?? 0) }));
  const aperturePerTipo = { porta: 0, finestra: 0, portafinestra: 0, varco: 0 };
  const muriAttivi = new Set(stato?.muri.filter((m) => m.stato !== "da_demolire").map((m) => m.id));
  for (const apertura of stato?.aperture ?? []) {
    if (apertura.stato !== "da_demolire" && muriAttivi.has(apertura.muroId)) aperturePerTipo[apertura.tipo]++;
  }
  return { ambito, locali, elementi, testi, problemi, quantita, aperturePerTipo };
}


// ─── Piani (fase 5 del piano di completamento) ───────────────────────────────

export type BaseNuovoPiano = "vuoto" | "esterni" | "tutto" | "identico";

/**
 * Un piano nuovo sopra (o sotto) quelli che ci sono. Si può partire vuoti, dalle sole pareti
 * esterne del piano scelto (il perimetro dell'edificio), dalla copia di tutte le pareti, porte e
 * finestre di oggi, oppure dal piano identico (anche stanze, arredi, impianti, quote e testi: il
 * piano tipo di un condominio). Gli id copiati prendono un suffisso: sono unici su tutti i livelli.
 */
export function aggiungiLivello(
  doc: Planimetria,
  o: { nome: string; quota: number; base: BaseNuovoPiano; daLivelloId?: string },
): { documento: Planimetria; id: string } {
  const usati = new Set(doc.livelli.map((l) => l.id));
  let n = doc.livelli.length;
  let id = `p${n}`;
  while (usati.has(id)) id = `p${++n}`;
  const origine = doc.livelli.find((l) => l.id === o.daLivelloId) ?? doc.livelli[doc.livelli.length - 1];
  const fatto = statoVuoto();
  if (origine && o.base !== "vuoto") {
    const tutte = o.base === "tutto" || o.base === "identico";
    const muri = origine.fatto.muri.filter((m) => tutte || m.tipo === "esterno" || m.tipo === "portante");
    const ids = new Map(muri.map((m) => [m.id, `${m.id}_${id}`]));
    fatto.muri = muri.map((m) => ({ ...m, id: ids.get(m.id)!, stato: "esistente" as const }));
    if (o.base === "identico") {
      const loc = new Map(origine.fatto.locali.map((l) => [l.id, `${l.id}_${id}`]));
      fatto.locali = origine.fatto.locali.map((l) => ({ ...l, id: loc.get(l.id)! }));
      fatto.elementi = origine.fatto.elementi.map((e) => ({ ...e, id: `${e.id}_${id}`, stato: "esistente" as const, ...(e.localeId ? { localeId: loc.get(e.localeId) ?? null } : {}) }));
      if (origine.fatto.tracciatiImpianti?.length) fatto.tracciatiImpianti = origine.fatto.tracciatiImpianti.map(t => ({
        ...t, daId: `${t.daId}_${id}`, aId: t.aId === ID_COLLETTORE_RADIANTE ? t.aId : `${t.aId}_${id}`, vertici: t.vertici.map(p => ({ ...p })),
      }));
      if (origine.fatto.pavimentoRadiante) fatto.pavimentoRadiante = origine.fatto.pavimentoRadiante.map(z => ({
        ...z, localeId: loc.get(z.localeId)!,
      }));
      if (origine.fatto.collettoreRadiante) fatto.collettoreRadiante = structuredClone(origine.fatto.collettoreRadiante);
      fatto.quote = origine.fatto.quote.map((q) => ({ ...q, id: `${q.id}_${id}`, riferimenti: rinominaRiferimentiQuota(q, ids) }));
      fatto.testi = origine.fatto.testi.map((t) => ({ ...t, id: `${t.id}_${id}` }));
    }
    if (tutte) {
      fatto.aperture = origine.fatto.aperture
        .filter((a) => ids.has(a.muroId))
        .map((a) => ({ ...a, id: `${a.id}_${id}`, muroId: ids.get(a.muroId)!, stato: "esistente" as const }));
    }
  }
  const livello: Livello = { id, nome: o.nome.trim() || `Piano ${doc.livelli.length}`, quota: o.quota, fatto, proposte: [] };
  return { documento: { ...doc, livelli: [...doc.livelli, livello].sort((a, b) => a.quota - b.quota) }, id };
}

/** L'immagine da ricalcare del piano (null per toglierla). */
export function impostaRicalco(doc: Planimetria, livelloId: string, ricalco: Ricalco | null): Planimetria {
  return {
    ...doc,
    livelli: doc.livelli.map((l) => {
      if (l.id !== livelloId) return l;
      const { ricalco: _vecchio, ...resto } = l;
      return ricalco ? { ...resto, ricalco } : resto;
    }),
  };
}

export function rinominaLivello(doc: Planimetria, id: string, campi: { nome?: string; quota?: number; tetto?: Tetto | null }): Planimetria {
  const livelli = doc.livelli.map((l) => {
    if (l.id !== id) return l;
    const { tetto: _prima, ...resto } = l;
    const tetto = campi.tetto === undefined ? l.tetto : campi.tetto ?? undefined;
    return { ...resto, ...(tetto ? { tetto } : {}), ...(campi.nome?.trim() ? { nome: campi.nome.trim() } : {}), ...(campi.quota != null ? { quota: campi.quota } : {}) };
  });
  return { ...doc, livelli: [...livelli].sort((a, b) => a.quota - b.quota) };
}

/** Il piano si toglie solo se ne resta almeno uno. */
export function eliminaLivello(doc: Planimetria, id: string): Planimetria {
  if (doc.livelli.length <= 1) return doc;
  return { ...doc, livelli: doc.livelli.filter((l) => l.id !== id) };
}


// ─── Proposte alternative (seconda parte del piano, A1) ──────────────────────

/** La prossima lettera libera: A, B, C… (poi A2, B2…). */
export function prossimaProposta(livello: Pick<Livello, "proposte">): string {
  const usati = new Set(livello.proposte.map((p) => p.id));
  for (let giro = 1; giro < 10; giro++) {
    for (const l of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
      const id = giro === 1 ? l : `${l}${giro}`;
      if (!usati.has(id)) return id;
    }
  }
  return `P${Date.now().toString(36)}`;
}

/**
 * Un'alternativa nuova copiando una proposta (o, se il livello non ne ha, lo stato di oggi). Gli
 * id dentro la proposta restano quelli: sono unici per stato, e le chiavi del computo non cambiano.
 */
export function duplicaProposta(doc: Planimetria, livelloId: string, daId?: string): { documento: Planimetria; id: string } {
  const livello = doc.livelli.find((l) => l.id === livelloId);
  if (!livello) return { documento: doc, id: daId ?? ID_PROPOSTA };
  const id = prossimaProposta(livello);
  const origine = livello.proposte.find((p) => p.id === daId) ?? livello.proposte[0];
  const copia: Proposta = origine
    ? { ...structuredClone(origine), id, nome: `Proposta ${id}`, alternativaDi: origine.id }
    : { ...structuredClone(livello.fatto), id, nome: `Proposta ${id}` };
  const nuovo: Livello = { ...livello, proposte: [...livello.proposte, copia] };
  return { documento: { ...doc, livelli: doc.livelli.map((l) => (l.id === livelloId ? nuovo : l)) }, id };
}

export function rinominaProposta(doc: Planimetria, livelloId: string, id: string, nome: string): Planimetria {
  const n = nome.trim();
  if (!n) return doc;
  return { ...doc, livelli: doc.livelli.map((l) => (l.id === livelloId ? { ...l, proposte: l.proposte.map((p) => (p.id === id ? { ...p, nome: n } : p)) } : l)) };
}

/** Si toglie un'alternativa; l'ultima rimasta si può togliere solo se non è l'unica del progetto. */
export function eliminaProposta(doc: Planimetria, livelloId: string, id: string): Planimetria {
  return { ...doc, livelli: doc.livelli.map((l) => (l.id === livelloId ? { ...l, proposte: l.proposte.filter((p) => p.id !== id) } : l)) };
}
