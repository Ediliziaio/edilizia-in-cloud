// Il JSON che chiediamo al modello di visione e la sua lettura tollerante.
//
// Il modello NON scrive il modello della planimetria: descrive ciò che vede
// (contorni dei locali, aperture come segmenti, quote lette) in un sistema di
// coordinate semplice. Muri, scala e origini delle misure li ricava il codice
// (costruisci.ts): un modello di visione legge bene i numeri scritti e la forma
// delle stanze, molto meno bene spessori e allineamenti al centimetro.

import { ARREDI_CATALOGO } from "../../../shared/planimetrie/catalogoArredi.ts";
import { lunghezzaInMetri, superficieInMq } from "../../../shared/planimetrie/misureTavola.ts";
import { DESTINAZIONI, TIPI_AREA, type Destinazione, type SistemaApertura, type TipoApertura, type TipoArea } from "../../../shared/planimetrie/modello.ts";
import { ETICHETTA_WC_O_LAVATRICE, SANITARI_POSSIBILI, siglaSanitario, siglaWcOLavatrice, tipoPuntoRilievoDa, type SiglaSanitario, type TipoPuntoRilievo } from "../../../shared/planimetrie/puntiRilievo.ts";
import { leggiStatoDiFatto, type StatoDiFatto } from "../../../shared/planimetrie/statoDiFatto.ts";

export type Coppia = [number, number];

export interface LocaleAI {
  nome: string;
  destinazione: Destinazione;
  contorno: Coppia[];
  superficie_scritta_mq: number | null;
  altezza_scritta_m: number | null;
  /** Solo nel sistema «metri»: le misure di questo locale sono scritte sul foglio. */
  misure_lette: boolean;
  /** Più piani sullo stesso foglio (piano terra e sottotetto): a quale appartiene. */
  piano?: string | null;
  /** Più appartamenti sullo stesso foglio (condominio, bifamiliare): «A», «B»… */
  unita?: string | null;
  /** «H piastrelle 220», «H rivestimento»: l'altezza del rivestimento che c'è oggi, se scritta. */
  altezza_rivestimento_m?: number | null;
}

/** Calorifero, colonna, scarichi, attacchi: un punto su una parete, con le quote scritte accanto. */
export interface PuntoImpiantoAI {
  tipo: TipoPuntoRilievo;
  /** Dove sta sulla parete (centro dell'oggetto), nello stesso sistema delle altre coordinate. */
  posizione: Coppia;
  /** La distanza scritta fra lo spigolo più vicino e l'oggetto, in cm. */
  distanza_angolo_cm?: number;
  /** A cosa arriva la distanza scritta: all'asse del punto o al suo bordo più vicino allo spigolo. */
  riferimento?: "asse" | "bordo";
  larghezza_cm?: number;
  quota_pavimento_cm?: number;
  /** La scritta com'è sul foglio: «A/R», «colonna con attacco WC». */
  nota?: string;
  piano?: string | null;
}

/** Una fila di quote scritte lungo una parete, trascritta nell'ordine senza interpretarla. */
export interface CatenaQuoteAI {
  locale_nome: string | null;
  parete: "alto" | "basso" | "sinistra" | "destra";
  /** Da sinistra a destra (pareti in alto e in basso) o dall'alto al basso (pareti laterali). */
  valori_cm: number[];
  /** Indice (da 1) della porta o finestra che la catena attraversa. */
  apertura_indice: number | null;
}

/** Arredi, sanitari e pilastri disegnati: un riquadro e il lato appoggiato al muro. */
export interface ElementoAI {
  /** Solo dalla scansione locale, mai dai dati testuali del modello. */
  trattiSimbolo?: import("../../../shared/planimetrie/modello.ts").Punto[][];
  letturaSimbolo?: "completo" | "parziale" | "incerto";
  /** Quattro angoli in senso orario sul foglio, a partire dal retro sinistro. */
  verticiIngombro?: Coppia[];
  evidenzaScala?: "gradini_e_freccia" | "gradini_e_pianerottolo";
  tipo: string;
  /** [x0, y0, x1, y1] nello stesso sistema delle altre coordinate. */
  riquadro: [number, number, number, number];
  /** Da che parte sta lo schienale o l'attacco (sull'immagine). */
  lato_muro: "alto" | "basso" | "sinistra" | "destra" | null;
  piano?: string | null;
  /** La parola o la sigla scritta nel riquadro, lettera per lettera; null se riconosciuto solo dal disegno. */
  scritta?: string | null;
  /** Una lettera sola: `tipo` è solo un'ipotesi per portare il riquadro fin qui, l'oggetto non si disegna. */
  sigla?: SiglaSanitario;
}

export interface AperturaAI {
  tipo: TipoApertura;
  da: Coppia;
  a: Coppia;
  piano?: string | null;
  /** Coppia leggibile accanto al simbolo del vano, in centimetri. */
  quotaScritta?: { larghezza: number; altezza: number };
  altezza_m?: number | null;
  davanzale_m?: number | null;
  ante?: number;
  /** «a ribalta», «vasistas», «scorrevole», «fissa», quando è scritto accanto al serramento. */
  sistema?: SistemaApertura;
  /** Luce netta di passaggio di una porta, distinta dal vano nel muro (da–a). */
  luce_netta_cm?: number;
  /** Vero quando la larghezza viene da una quota riscontrata dal codice sulla catena della parete. */
  larghezza_da_catena?: boolean;
  cardine?: "da" | "a";
  apertura_verso?: "alto" | "basso" | "sinistra" | "destra";
}

export interface QuotaAI {
  valore_m: number;
  da: Coppia;
  a: Coppia;
}

export interface VerificaDocumentoAI {
  descrizione: string;
  locale_nome?: string | null;
  piano?: string | null;
  /** Indice dell'apertura nell'array, contando da 1. */
  apertura_indice?: number | null;
  campo: "larghezza" | "profondita" | "altezza" | "verso" | "posizione" | "contorno";
  ambito_misura?: "totale_locale" | "vano_apertura" | "segmento" | "dettaglio";
  valori_cm: number[];
}

export interface RispostaAI {
  /** immagine: coordinate 0–1000 sulla larghezza e sull'altezza dell'immagine.
   *  metri: coordinate già in metri (schizzo non in scala, descrizione). */
  sistema: "immagine" | "metri";
  leggibile: boolean;
  motivo_non_leggibile: string | null;
  altezza_m: number | null;
  locali: LocaleAI[];
  aperture: AperturaAI[];
  quote: QuotaAI[];
  /** Assente nelle risposte del prompt «p1». */
  elementi?: ElementoAI[];
  /** Lotto e aree esterne (planimetrie generali, descrizioni con il giardino). */
  aree?: AreaAI[];
  /** Dubbi della lettura, da mostrare insieme agli avvisi geometrici. */
  avvisi?: string[];
  verifiche_documento?: VerificaDocumentoAI[];
  /** «H piastrelle 220» scritta una volta per tutto il foglio. */
  altezza_rivestimento_m?: number | null;
  punti_impianto?: PuntoImpiantoAI[];
  catene_quote?: CatenaQuoteAI[];
  /** Pareti interne a un locale: il divisorio fra doccia e vasca, un gradino, un muretto. */
  muretti?: MurettoAI[];
  /** Solo dal rilievo con le foto: ciò che si vede oggi nel locale. Sempre stimato. */
  stato_di_fatto?: StatoDiFatto | null;
}

export interface MurettoAI {
  da: Coppia;
  a: Coppia;
  spessore_m: number | null;
  /** null = fino al soffitto. */
  altezza_m: number | null;
  nota: string | null;
}

export interface AreaAI {
  tipo: TipoArea;
  contorno: Coppia[];
}

const SINONIMI_AREA: Array<[RegExp, TipoArea]> = [
  [/lott|confin|particell|terreno|propriet/i, "lotto"],
  [/vialett|percors|camminament/i, "vialetto"],
  [/parchegg|posto auto|passo carr|carrabil|asfalt/i, "parcheggio"],
  [/ghiai/i, "ghiaia"],
  [/aiuol|fiori/i, "aiuola"],
  [/orto/i, "orto"],
  [/pavim|cortil|lastric|terrazz|solarium|bordo piscina|marciapied/i, "pavimentato"],
  [/prat|giardin|verde|erba/i, "prato"],
];
export function tipoAreaDa(v: unknown): TipoArea | null {
  const t = String(v ?? "").toLowerCase().trim();
  if ((TIPI_AREA as readonly string[]).includes(t)) return t as TipoArea;
  for (const [re, tipo] of SINONIMI_AREA) if (re.test(t)) return tipo;
  return null;
}

/** Tipi di elemento che l'editor e le esportazioni sanno disegnare, più i pilastri. */
export const TIPI_ELEMENTO_AI = [
  ...ARREDI_CATALOGO.map(voce => voce.tipo), "pilastro", "caldaia", "scala", "piscina", "pergola", "albero", "barbecue",
  "campo_tennis", "campo_padel", "campo_calcio5", "campo_calcio7", "campo_calcio11", "campo_basket", "campo_pallavolo", "campo_beach_volley", "campo_pickleball", "campo_bocce",
] as const;

const SINONIMI_ELEMENTO: Array<[RegExp, string]> = [
  [/scaldasalviett|termoarred/i, "scaldasalviette"],
  [/tend[ae]\b/i, "tenda"],
  [/quadro.*(paret|arte|astratt)|^quadro$/i, "quadro"],
  [/vetrinett|vetrina.*(mobile|rovere)/i, "vetrinetta"],
  [/pianta.*vaso|haworthia/i, "pianta_vaso"],
  [/specchi/i, "specchio_parete"],
  [/barbecue|grill/i, "barbecue"],
  [/pilastr|colonn(?!.*(scaric|wc|w\.c|attacc|braga))/i, "pilastro"],
  [/padel/i, "campo_padel"],
  [/tennis/i, "campo_tennis"],
  [/calcio.*11|calcio a undici|stadio/i, "campo_calcio11"],
  [/calcio.*7|calcio a sette/i, "campo_calcio7"],
  [/calcett|calcio.*5|futsal|calcio/i, "campo_calcio5"],
  [/basket|pallacanestro/i, "campo_basket"],
  [/beach/i, "campo_beach_volley"],
  [/pallavolo|volley/i, "campo_pallavolo"],
  [/pickleball/i, "campo_pickleball"],
  [/bocc/i, "campo_bocce"],
  [/piscin/i, "piscina"],
  [/pergol|gazebo/i, "pergola"],
  [/alber|pianta/i, "albero"],
  [/auto|macchina|vettura/i, "auto"],
  [/scal[ae]\b|rampa/i, "scala"],
  [/\b(pouf|puff|poggiapiedi|ottoman|footstool)\b/i, "pouf"],
  [/divano.*(angol|penisola|chaise)|angolare/i, "divano_angolare"],
  [/poltron/i, "poltrona"],
  [/mobile.*tv|porta.?tv|tv/i, "mobile_tv"],
  [/librer/i, "libreria"],
  [/tavol.*(tond|rotond)/i, "tavolo_rotondo"],
  [/cucina.*(angol|a l\b)/i, "cucina_angolare"],
  [/isola/i, "isola_cucina"],
  [/^w\.?c|water|vaso/i, "wc"],
  [/bidet/i, "bidet"],
  [/lavab|lavandin/i, "lavabo"],
  [/docc/i, "doccia"],
  [/vasca/i, "vasca"],
  [/lavatric|^lvt\.?$/i, "lavatrice"],
  [/frigo/i, "frigorifero"],
  [/cucin|piano.?cottura|fornell/i, "cucina"],
  [/tavol/i, "tavolo"],
  [/sedi/i, "sedia"],
  [/letto.*(singol|una piazza)|singol/i, "letto_singolo"],
  [/letto|matrimonial/i, "letto_matrimoniale"],
  [/cassettier|settimino|chest of drawers|dresser|^comò$/i, "cassettiera"],
  [/comodin/i, "comodino"],
  [/armad|guardarob/i, "armadio"],
  [/scrivan/i, "scrivania"],
  [/divan|sofa/i, "divano"],
  [/caldaia/i, "caldaia"],
];

// Nella lettura di una tavola il tipo è un campo enumerato. Un riferimento
// testuale al locale o una descrizione dubitativa non identifica un oggetto.
const ALIAS_TAVOLA: Record<string, string> = {
  "w.c.": "wc", water: "wc", lavandino: "lavabo", guardaroba: "armadio", colonna: "pilastro",
  comò: "cassettiera", settimino: "cassettiera", dresser: "cassettiera", "chest of drawers": "cassettiera",
  poggiapiedi: "pouf", ottoman: "pouf", footstool: "pouf", puff: "pouf",
  frigo: "frigorifero", "divano ad angolo": "divano_angolare", "cucina ad angolo": "cucina_angolare",
  "piscina interrata": "piscina", automobile: "auto", vettura: "auto",
};

function tipoElementoTavola(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const nome = v.trim().toLowerCase();
  const canonico = nome.replace(/\s+/g, "_");
  if ((TIPI_ELEMENTO_AI as readonly string[]).includes(canonico)) return canonico;
  return Object.hasOwn(ALIAS_TAVOLA, nome) ? ALIAS_TAVOLA[nome] : null;
}

export function tipoElementoDa(v: unknown): string | null {
  const t = String(v ?? "").trim().toLowerCase();
  if (!t) return null;
  if ((TIPI_ELEMENTO_AI as readonly string[]).includes(t)) return t;
  return SINONIMI_ELEMENTO.find(([re]) => re.test(t))?.[1] ?? null;
}

const testoOpzionale = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : null);

/** Numero da un valore del modello: accetta "4,20", "4.20 m", 4.2. */
export function numero(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = v.replace(/\s/g, "").replace(",", ".").match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function coppia(v: unknown): Coppia | null {
  if (Array.isArray(v) && v.length >= 2) {
    const x = numero(v[0]);
    const y = numero(v[1]);
    return x === null || y === null ? null : [x, y];
  }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const x = numero(o.x);
    const y = numero(o.y);
    return x === null || y === null ? null : [x, y];
  }
  return null;
}

const SINONIMI: Array<[RegExp, Destinazione]> = [
  [/soggiorno|salotto|living|sala|pranzo|\bdining\b|\bfamily\s+room\b/, "soggiorno"],
  [/cucin|cottura|kitchen/, "cucina"],
  [/camer|letto|bedroom|matrimonial|cameretta/, "camera"],
  [/bagn|wc|w\.c|servizi|doccia|toilet|\bbath(?:room)?\b/, "bagno"],
  [/corridoio|\bcorridor\b/, "corridoio"],
  [/disimp|passaggio|dis\b|hall/, "disimpegno"],
  [/ingress|entrata|\bentry\b|\bentrance\b|\bfoyer\b/, "ingresso"],
  [/ripost|riposti|rip\b|sgabuzz|armadi|guardaroba|dispensa|\bpantry\b|\bstorage\b|\bcloset\b|\bwardrobe\b/, "ripostiglio"],
  [/studio|ufficio|\bstudy\b|\boffice\b/, "studio"],
  [/lavander|\blaundry\b|\butility\b/, "lavanderia"],
  [/balcon|loggia/, "balcone"],
  [/terrazz|lastrico|\bterrace\b|\bporch\b|portico/, "terrazzo"],
  [/garage|box|autorimessa|\bcarport\b/, "garage"],
  [/giardin|cortil|corte\b|prato|piscin/, "giardino"],
  [/cantin|deposito|magazzino/, "cantina"],
];

export function destinazioneDa(testo: unknown, nome: string): Destinazione {
  const t = String(testo ?? "").toLowerCase().trim();
  if ((DESTINAZIONI as readonly string[]).includes(t)) return t as Destinazione;
  const fonte = `${t} ${nome.toLowerCase()}`;
  for (const [re, d] of SINONIMI) if (re.test(fonte)) return d;
  return "altro";
}

function sistemaApertura(v: unknown): SistemaApertura | null {
  const t = String(v ?? "").toLowerCase();
  if (!t.trim()) return null;
  if (/anta.{0,3}ribalta|oscillo|dreh/.test(t)) return "anta_ribalta";
  if (/ribalta|vasistas|wasistas/.test(t)) return "vasistas";
  if (/scrigno|scomparsa/.test(t)) return "scorrevole_scomparsa";
  if (/scorrevol/.test(t)) return "scorrevole";
  if (/fiss[ao]/.test(t)) return "fisso";
  if (/libro|soffietto/.test(t)) return "libro";
  return null;
}

const LATI = ["alto", "basso", "sinistra", "destra"] as const;

function tipoApertura(v: unknown): TipoApertura | null {
  const t = String(v ?? "").toLowerCase();
  if (/porta.?finestra|portafinestra|french/.test(t)) return "portafinestra";
  if (/finestr|window|lucernari/.test(t)) return "finestra";
  if (/varco|passaggio|apertura senza/.test(t)) return "varco";
  if (/porta|door|basculante|portone carrabile/.test(t)) return "porta";
  return null;
}

/** Toglie i ``` e prende il primo oggetto JSON della risposta. */
export function estraiJson(testo: string): unknown {
  const pulito = testo.replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(pulito);
  } catch {
    const inizio = pulito.indexOf("{");
    const fine = pulito.lastIndexOf("}");
    if (inizio >= 0 && fine > inizio) return JSON.parse(pulito.slice(inizio, fine + 1));
    throw new Error("La risposta non contiene un oggetto JSON.");
  }
}

/** Legge la risposta del modello. Scarta in silenzio gli elementi malformati. */
export function leggiRispostaAI(grezza: unknown, sistemaAtteso: "immagine" | "metri"): RispostaAI {
  const o = (grezza && typeof grezza === "object" ? grezza : {}) as Record<string, unknown>;
  const sistema = o.sistema === "metri" || o.sistema === "immagine" ? o.sistema : sistemaAtteso;
  const locali: LocaleAI[] = [];
  for (const raw of Array.isArray(o.locali) ? o.locali : []) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const nome = String(r.nome ?? "").trim() || "Locale";
    const contorno = (Array.isArray(r.contorno) ? r.contorno : []).map(coppia).filter((c): c is Coppia => c !== null);
    // Un rettangolo descritto da due angoli.
    if (contorno.length === 2) {
      const [[x1, y1], [x2, y2]] = contorno;
      contorno.splice(0, 2, [x1, y1], [x2, y1], [x2, y2], [x1, y2]);
    }
    if (contorno.length > 3) {
      const [fx, fy] = contorno[0];
      const [lx, ly] = contorno[contorno.length - 1];
      if (fx === lx && fy === ly) contorno.pop();
    }
    locali.push({
      nome,
      destinazione: destinazioneDa(r.destinazione, nome),
      contorno,
      superficie_scritta_mq: r.superficie_originale != null
        ? superficieInMq(r.superficie_originale, true) : superficieInMq(r.superficie_scritta_mq),
      altezza_scritta_m: lunghezzaInMetri(r.altezza_scritta_m),
      altezza_rivestimento_m: lunghezzaInMetri(r.altezza_rivestimento_m),
      misure_lette: r.misure_lette === true,
      piano: testoOpzionale(r.piano),
      unita: testoOpzionale(r.unita),
    });
  }
  const aperture: AperturaAI[] = [];
  // Il modello numera le aperture come le ha scritte: se una si scarta, le successive scalano di un posto.
  const posto = new Map<number, number>();
  let scritta = 0;
  const aperturaDi = (v: unknown) => { const n = numero(v); return n === null ? null : posto.get(n) ?? null; };
  for (const raw of Array.isArray(o.aperture) ? o.aperture : []) {
    scritta++;
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const tipo = tipoApertura(r.tipo);
    const da = coppia(r.da);
    const a = coppia(r.a);
    const ante = numero(r.ante);
    const sistema = sistemaApertura(r.sistema ?? r.manovra);
    const luce = numero(r.luce_netta_cm);
    const coppiaScritta = typeof r.quota_scritta_cm === "string"
      ? /^(\d{2,4}(?:[.,]\d+)?)\s*[/×x]\s*(\d{2,4}(?:[.,]\d+)?)$/.exec(r.quota_scritta_cm.trim())
      : null;
    const larghezza = numero(coppiaScritta?.[1]), altezza = numero(coppiaScritta?.[2]);
    const quotaScritta = larghezza !== null && altezza !== null && larghezza >= 30 && larghezza <= 1500 && altezza >= 30 && altezza <= 1500
      ? { larghezza, altezza } : undefined;
    if (tipo && da && a) posto.set(scritta, aperture.length + 1);
    if (tipo && da && a) aperture.push({ tipo, da, a, piano: testoOpzionale(r.piano), ...(quotaScritta ? { quotaScritta } : {}), altezza_m: quotaScritta ? quotaScritta.altezza / 100 : lunghezzaInMetri(r.altezza_m), davanzale_m: lunghezzaInMetri(r.davanzale_m),
      ...(ante !== null && Number.isInteger(ante) && ante >= 1 && ante <= 6 ? { ante } : {}),
      ...(sistema ? { sistema } : {}),
      ...(luce !== null && luce >= 30 && luce <= 400 ? { luce_netta_cm: luce } : {}),
      ...(r.cardine === "da" || r.cardine === "a" ? { cardine: r.cardine } : {}),
      ...(["alto", "basso", "sinistra", "destra"].includes(r.apertura_verso as string) ? { apertura_verso: r.apertura_verso as AperturaAI["apertura_verso"] } : {}),
    });
  }
  const quote: QuotaAI[] = [];
  for (const raw of Array.isArray(o.quote) ? o.quote : []) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const valore = lunghezzaInMetri(r.quota_originale ?? r.valore_m);
    const da = coppia(r.da);
    const a = coppia(r.a);
    if (valore && valore > 0 && da && a) quote.push({ valore_m: valore, da, a });
  }
  // Una sigla «LVC» non sceglie da sola fra WC e lavatrice: il dubbio va a chi ha misurato.
  const dubbiSigla: VerificaDocumentoAI[] = [];
  const dubbioSigla = (descrizione: string, piano: unknown) => dubbiSigla.push({
    descrizione: `${descrizione}: guarda il foglio e metti l'oggetto giusto.`,
    locale_nome: locali.length === 1 ? locali[0].nome : null, piano: testoOpzionale(piano), apertura_indice: null, campo: "posizione", ambito_misura: "dettaglio", valori_cm: [],
  });
  const elementi: ElementoAI[] = [];
  for (const raw of Array.isArray(o.elementi) ? o.elementi : []) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const riconosciuto = sistemaAtteso === "immagine" ? tipoElementoTavola(r.tipo) : tipoElementoDa(r.tipo);
    // Sul rilievo a mano una lettera sola non decide, nemmeno quando il modello un tipo l'ha scelto.
    const scritta = testoOpzionale(r.scritta);
    const daSigla = sistemaAtteso === "metri" ? siglaSanitario(scritta) ?? siglaSanitario(r.tipo) : null;
    const sigla = daSigla && { scritta: daSigla.scritta, possibili: [...new Set([...daSigla.possibili, ...(riconosciuto ? [riconosciuto] : [])])] };
    const tipo = riconosciuto ?? (sigla ? sigla.possibili[0] ?? SANITARI_POSSIBILI[0] : null);
    const q = Array.isArray(r.riquadro) ? r.riquadro.map(numero) : [];
    const [x0, y0, x1, y1] = q as number[];
    const lati = q.length < 4 || q.some((v) => v === null) ? null : [Math.abs(x1 - x0), Math.abs(y1 - y0)];
    if (sigla && (!lati || (sistema === "metri" && lati.some((l) => l < 0.1 || l > 15)))) {
      dubbioSigla(`Sul foglio c'è scritto «${sigla.scritta}», ma non si capisce dove va e la sigla non dice quale sanitario è`, r.piano);
      continue;
    }
    if (!tipo || !lati || lati.some((l) => l <= 0)) continue;
    const lato = r.lato_muro === "alto" || r.lato_muro === "basso" || r.lato_muro === "sinistra" || r.lato_muro === "destra" ? r.lato_muro : null;
    const provaScala = r.evidenza_scala;
    const lettura = r.lettura_simbolo;
    const letturaSimbolo = lettura === "completo" || lettura === "parziale" ? lettura : "incerto";
    const vertici = Array.isArray(r.vertici_ingombro) ? r.vertici_ingombro.map(coppia) : [];
    elementi.push({ tipo,
      ...(lettura !== undefined ? { letturaSimbolo: r.vertici_ingombro != null && (vertici.length !== 4 || vertici.some(p => !p)) ? "incerto" : letturaSimbolo } : {}),
      ...(vertici.length === 4 && vertici.every((p): p is Coppia => p !== null) ? { verticiIngombro: vertici } : {}),
      ...(tipo === "scala" && (provaScala === "gradini_e_freccia" || provaScala === "gradini_e_pianerottolo") ? { evidenzaScala: provaScala } : {}), riquadro: [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)], lato_muro: lato, piano: testoOpzionale(r.piano),
      ...(sistemaAtteso === "metri" ? { scritta } : {}), ...(sigla ? { sigla } : {}) });
  }
  const aree: AreaAI[] = [];
  for (const raw of Array.isArray(o.aree) ? o.aree : []) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const tipo = tipoAreaDa(r.tipo);
    const contorno = Array.isArray(r.contorno) ? r.contorno.map(coppia).filter((c): c is Coppia => c !== null) : [];
    if (tipo && contorno.length >= 3) aree.push({ tipo, contorno });
  }
  const verifiche: VerificaDocumentoAI[] = [];
  for (const raw of (Array.isArray(o.verifiche_documento) ? o.verifiche_documento : []).slice(0, 60)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.descrizione !== "string" || !r.descrizione.trim() || !["larghezza", "profondita", "altezza", "verso", "posizione", "contorno"].includes(r.campo as string)) continue;
    verifiche.push({ descrizione: r.descrizione.trim().slice(0, 1000), locale_nome: testoOpzionale(r.locale_nome), piano: testoOpzionale(r.piano), apertura_indice: aperturaDi(r.apertura_indice), campo: r.campo as VerificaDocumentoAI["campo"], ambito_misura: ["totale_locale", "vano_apertura", "segmento", "dettaglio"].includes(r.ambito_misura as string) ? r.ambito_misura as VerificaDocumentoAI["ambito_misura"] : "dettaglio", valori_cm: [...new Set((Array.isArray(r.valori_cm) ? r.valori_cm : []).map(numero).filter((n): n is number => n !== null && n > 0 && n <= 100000))].slice(0, 20) });
  }
  const punti: PuntoImpiantoAI[] = [];
  for (const raw of (Array.isArray(o.punti_impianto) ? o.punti_impianto : []).slice(0, 60)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const sigla = siglaWcOLavatrice(r.tipo, r.nota);
    const tipo = sigla ? "scarico" : tipoPuntoRilievoDa(r.tipo) ?? tipoPuntoRilievoDa(r.nota);
    const posizione = coppia(r.posizione);
    if (!tipo || !posizione) continue;
    const distanza = numero(r.distanza_angolo_cm);
    const larghezza = numero(r.larghezza_cm);
    const quota = numero(r.quota_pavimento_cm);
    if (sigla) dubbioSigla(`La scritta «LVC»${distanza !== null ? ` a ${String(distanza).replace(".", ",")} cm dallo spigolo` : ""} può essere un WC scritto a mano oppure l'attacco della lavatrice`, r.piano);
    punti.push({ tipo, posizione,
      ...(distanza !== null && distanza >= 0 && distanza <= 2000 ? { distanza_angolo_cm: distanza } : {}),
      ...(r.riferimento === "asse" || r.riferimento === "bordo" ? { riferimento: r.riferimento } : {}),
      ...(larghezza !== null && larghezza >= 3 && larghezza <= 400 ? { larghezza_cm: larghezza } : {}),
      ...(quota !== null && quota >= 0 && quota <= 500 ? { quota_pavimento_cm: quota } : {}),
      ...(sigla ? { nota: ETICHETTA_WC_O_LAVATRICE } : typeof r.nota === "string" && r.nota.trim() ? { nota: r.nota.trim().slice(0, 60) } : {}),
      piano: testoOpzionale(r.piano),
    });
  }
  const muretti: MurettoAI[] = [];
  for (const raw of (Array.isArray(o.muretti) ? o.muretti : []).slice(0, 12)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const da = coppia(r.da), a = coppia(r.a);
    if (!da || !a || (da[0] === a[0] && da[1] === a[1])) continue;
    const sp = lunghezzaInMetri(r.spessore_m), h = lunghezzaInMetri(r.altezza_m);
    muretti.push({ da, a, spessore_m: sp !== null && sp >= 0.03 && sp <= 0.4 ? sp : null, altezza_m: h !== null && h >= 0.05 && h <= 4 ? h : null, nota: testoOpzionale(r.nota) });
  }
  const catene: CatenaQuoteAI[] = [];
  for (const raw of (Array.isArray(o.catene_quote) ? o.catene_quote : []).slice(0, 24)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const valori = (Array.isArray(r.valori_cm) ? r.valori_cm : []).map(numero).filter((n): n is number => n !== null && n > 0 && n <= 5000).slice(0, 16);
    if (valori.length < 2 || !(LATI as readonly unknown[]).includes(r.parete)) continue;
    catene.push({ locale_nome: testoOpzionale(r.locale_nome), parete: r.parete as CatenaQuoteAI["parete"], valori_cm: valori,
      apertura_indice: aperturaDi(r.apertura_indice) });
  }
  return {
    sistema,
    leggibile: o.leggibile !== false,
    motivo_non_leggibile: typeof o.motivo_non_leggibile === "string" ? o.motivo_non_leggibile : null,
    altezza_m: lunghezzaInMetri(o.altezza_m),
    locali,
    aperture,
    quote,
    elementi,
    aree,
    avvisi: Array.isArray(o.avvisi) ? [...new Set(o.avvisi.filter((s): s is string => typeof s === "string" && !!s.trim()).map((s) => s.trim().slice(0, 400)))].slice(0, 20) : [],
    verifiche_documento: [...verifiche, ...dubbiSigla],
    altezza_rivestimento_m: lunghezzaInMetri(o.altezza_rivestimento_m),
    punti_impianto: punti,
    catene_quote: catene,
    muretti,
    stato_di_fatto: leggiStatoDiFatto(o.stato_di_fatto),
  };
}
