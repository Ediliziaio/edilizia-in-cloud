// La lettura di un PROSPETTO PARETE annotato: la foto di un alzato (stampato o
// a mano) con le quote a penna — «↔ 116», «H 175», interassi, altezze di
// scarichi e attacchi. È ciò che esce da planimetria-genera con
// `ingresso: "prospetto"`; chi disegna gli alzati parte da qui.
//
// Sistema di misura, uguale per tutto: centimetri, x dallo SPIGOLO SINISTRO
// della parete come la si guarda, y dal PAVIMENTO finito verso l'alto.
// Ogni misura dice da dove viene: «da_documento» se è scritta sul foglio,
// «stimata» se è presa dalle proporzioni del disegno. Una misura stimata non va
// mai presentata come rilevata.

import { ETICHETTA_WC_O_LAVATRICE, siglaWcOLavatrice, TIPI_PUNTO_RILIEVO, tipoPuntoRilievoDa, type TipoPuntoRilievo } from "./puntiRilievo.ts";

export type OrigineLettura = "da_documento" | "stimata";

/** Ciò che è disegnato sulla parete e ha un ingombro. */
export const TIPI_ELEMENTO_PROSPETTO = [
  "mobile_lavabo", "lavabo", "specchio", "pensile", "colonna", "mensola", "wc", "bidet", "vasca", "box_doccia", "piatto_doccia",
  "termosifone", "scaldasalviette", "lavatrice", "finestra", "porta", "nicchia", "altro",
] as const;
export type TipoElementoProspetto = typeof TIPI_ELEMENTO_PROSPETTO[number];

export interface ElementoProspetto {
  tipo: TipoElementoProspetto;
  /** La scritta sul foglio o il nome del prodotto («specchio 116», «mobile sospeso»). */
  etichetta: string | null;
  /** Bordo sinistro dallo spigolo sinistro della parete, cm. */
  x_cm: number | null;
  /** Bordo inferiore dal pavimento, cm (0 = appoggiato a terra). */
  y_cm: number | null;
  larghezza_cm: number | null;
  altezza_cm: number | null;
  origine: { x: OrigineLettura; y: OrigineLettura; larghezza: OrigineLettura; altezza: OrigineLettura };
}

/** Punto impianto sulla parete: attacco, scarico, presa, valvola. */
export interface PuntoProspetto {
  tipo: TipoPuntoRilievo;
  /** A cosa serve, se si capisce: «lavabo», «wc», «bidet», «doccia», «lavatrice», «scaldasalviette»… */
  serve: string | null;
  /** Lo spigolo dal quale è presa la distanza scritta. */
  da_spigolo: "sinistra" | "destra";
  /** La distanza orizzontale com'è scritta, dallo spigolo dichiarato all'asse del punto, cm. */
  distanza_cm: number | null;
  /** La stessa posizione riportata allo spigolo sinistro; null se manca la larghezza della parete. */
  x_cm: number | null;
  /** Quota da pavimento dell'asse del punto, cm. */
  quota_cm: number | null;
  /** Interasse fra due attacchi gemelli (calda e fredda, andata e ritorno), cm. */
  interasse_cm: number | null;
  origine: { x: OrigineLettura; quota: OrigineLettura };
  /** La scritta com'è sul foglio («H 50», «int. 12», «A/R»). */
  nota: string | null;
}

export interface DubbioProspetto {
  descrizione: string;
  /** Tutte le letture alternative, senza scelta. */
  valori_cm: number[];
}

export interface LetturaProspetto {
  leggibile: boolean;
  motivo_non_leggibile: string | null;
  /** Titolo del foglio («Bagno doccia — prospetto parete mobile»). */
  titolo: string | null;
  /** Di quanti gradi (in senso orario) va girata la foto per leggerla dritta. */
  rotazione_foto: 0 | 90 | 180 | 270;
  parete: {
    larghezza_cm: number | null;
    altezza_cm: number | null;
    /** «H piastrelle» / «H rivestimento», se scritta. */
    altezza_rivestimento_cm: number | null;
    origine: { larghezza: OrigineLettura; altezza: OrigineLettura; rivestimento: OrigineLettura };
  };
  elementi: ElementoProspetto[];
  punti: PuntoProspetto[];
  /** Scritte sulle finiture (piastrelle, posa, fuga, profili), come sono sul foglio. */
  finiture: string[];
  /** Frasi brevi per l'utente: cosa controllare. */
  avvisi: string[];
  /** Quote ambigue o non attribuite. */
  dubbi: DubbioProspetto[];
}

const oggetto = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null);
const testo = (v: unknown, max = 120): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Centimetri da un valore del modello: accetta 116, "116", "116,5 cm". Fuori da 0–2000 è scartato. */
function cm(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number((v.replace(/\s/g, "").replace(",", ".").match(/-?\d+(\.\d+)?/) ?? [""])[0] || NaN) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 2000 ? Math.round(n * 10) / 10 : null;
}

/**
 * Vera solo se il modello ha detto che la misura è scritta E la misura c'è. Accetta anche una lettura già
 * normalizzata («da_documento»): il server normalizza e il browser rilegge la stessa lettura. Fino al 19/12/2026
 * la seconda passata trasformava ogni misura scritta in «stimata» e il foglio arrivava tutto con la tilde.
 */
const origine = (letta: unknown, valore: number | null): OrigineLettura => ((letta === true || letta === "da_documento") && valore !== null ? "da_documento" : "stimata");

const SINONIMI_ELEMENTO: Array<[RegExp, TipoElementoProspetto]> = [
  [/specchi/i, "specchio"],
  [/pensil/i, "pensile"],
  [/colonn/i, "colonna"],
  [/mensol/i, "mensola"],
  [/mobile|base|sottolavabo|consolle|cassett/i, "mobile_lavabo"],
  [/lavab|lavandin/i, "lavabo"],
  [/^w\.?c|water|vaso|sanitar/i, "wc"],
  [/bidet/i, "bidet"],
  [/vasca/i, "vasca"],
  [/box|cabina|cristall|parete doccia|walk/i, "box_doccia"],
  [/piatto|docc/i, "piatto_doccia"],
  [/scaldasalviett|termoarred/i, "scaldasalviette"],
  [/calorifer|termosifon|radiator/i, "termosifone"],
  [/lavatric/i, "lavatrice"],
  [/finestr/i, "finestra"],
  [/porta/i, "porta"],
  [/nicchi/i, "nicchia"],
];

function tipoElemento(v: unknown): TipoElementoProspetto {
  const t = String(v ?? "").trim().toLowerCase();
  const canonico = t.replace(/\s+/g, "_");
  if ((TIPI_ELEMENTO_PROSPETTO as readonly string[]).includes(canonico)) return canonico as TipoElementoProspetto;
  return SINONIMI_ELEMENTO.find(([re]) => re.test(t))?.[1] ?? "altro";
}

/** Riporta allo spigolo sinistro una distanza presa dallo spigolo dichiarato. */
function daSinistra(distanza: number | null, spigolo: "sinistra" | "destra", larghezzaParete: number | null, ingombro = 0): number | null {
  if (distanza === null) return null;
  if (spigolo === "sinistra") return distanza;
  if (larghezzaParete === null) return null;
  const x = Math.round((larghezzaParete - distanza - ingombro) * 10) / 10;
  return x >= 0 ? x : null;
}

/**
 * Lettura tollerante della risposta del modello. Scarta ciò che è malformato,
 * non inventa: una misura assente resta null e la sua origine «stimata».
 */
export function leggiLetturaProspetto(grezzo: unknown): LetturaProspetto {
  const o = oggetto(grezzo) ?? {};
  const p = oggetto(o.parete) ?? {};
  const larghezza = cm(p.larghezza_cm);
  const altezza = cm(p.altezza_cm);
  const rivestimento = cm(p.altezza_rivestimento_cm);
  const lette = oggetto(p.misure_lette) ?? oggetto(p.origine) ?? {};
  const avvisi: string[] = Array.isArray(o.avvisi)
    ? [...new Set(o.avvisi.filter((s): s is string => typeof s === "string" && !!s.trim()).map((s) => s.trim().slice(0, 400)))].slice(0, 30) : [];
  const lato = (v: unknown): "sinistra" | "destra" => (v === "destra" ? "destra" : "sinistra");

  const elementi: ElementoProspetto[] = [];
  for (const raw of (Array.isArray(o.elementi) ? o.elementi : []).slice(0, 60)) {
    const r = oggetto(raw);
    if (!r) continue;
    const w = cm(r.larghezza_cm);
    const h = cm(r.altezza_cm);
    const spigolo = lato(r.da_spigolo);
    const distanza = cm(r.distanza_cm ?? r.x_cm);
    const x = daSinistra(distanza, spigolo, larghezza, w ?? 0);
    const y = cm(r.quota_base_cm ?? r.y_cm);
    const l = oggetto(r.misure_lette) ?? oggetto(r.origine) ?? {};
    if (x === null && y === null && w === null && h === null) continue;
    elementi.push({
      // Un tipo che non si riconosce si cerca anche nella scritta («specchio 116» con tipo "accessorio").
      tipo: tipoElemento(r.tipo) !== "altro" ? tipoElemento(r.tipo) : tipoElemento(r.etichetta), etichetta: testo(r.etichetta),
      x_cm: x, y_cm: y, larghezza_cm: w, altezza_cm: h,
      // Una distanza da destra senza la larghezza scritta di parete o elemento non è una x letta.
      origine: {
        x: spigolo === "destra" && (origine(lette.larghezza, larghezza) === "stimata" || origine(l.larghezza, w) === "stimata") ? "stimata" : origine(l.distanza ?? l.x, x),
        y: origine(l.quota_base ?? l.y, y), larghezza: origine(l.larghezza, w), altezza: origine(l.altezza, h),
      },
    });
  }

  const punti: PuntoProspetto[] = [];
  for (const raw of (Array.isArray(o.punti) ? o.punti : []).slice(0, 80)) {
    const r = oggetto(raw);
    if (!r) continue;
    const sigla = siglaWcOLavatrice(r.tipo, r.nota, r.serve);
    const tipo = sigla ? "scarico" : tipoPuntoRilievoDa(r.tipo);
    if (!tipo) continue;
    const spigolo = lato(r.da_spigolo);
    const distanza = cm(r.distanza_cm);
    const quota = cm(r.quota_cm);
    if (distanza === null && quota === null) continue;
    const l = oggetto(r.misure_lette) ?? oggetto(r.origine) ?? {};
    const x = daSinistra(distanza, spigolo, larghezza);
    punti.push({
      tipo, serve: sigla ? ETICHETTA_WC_O_LAVATRICE : testo(r.serve, 40), da_spigolo: spigolo, distanza_cm: distanza, x_cm: x, quota_cm: quota,
      interasse_cm: cm(r.interasse_cm),
      origine: {
        x: spigolo === "destra" && origine(lette.larghezza, larghezza) === "stimata" ? "stimata" : origine(l.distanza ?? l.x, x),
        quota: origine(l.quota, quota),
      },
      nota: testo(r.nota),
    });
  }

  const dubbi: DubbioProspetto[] = [];
  for (const raw of (Array.isArray(o.dubbi) ? o.dubbi : []).slice(0, 40)) {
    const r = oggetto(raw);
    const descrizione = testo(r?.descrizione ?? raw, 600);
    if (!descrizione) continue;
    dubbi.push({ descrizione, valori_cm: [...new Set((Array.isArray(r?.valori_cm) ? r.valori_cm : []).map(cm).filter((n): n is number => n !== null && n > 0))].slice(0, 12) });
  }

  const dubbioSigla = "La scritta «LVC» può essere un WC scritto a mano oppure l'attacco della lavatrice: guarda il foglio.";
  // La lettura si rilegge anche da salvata: il dubbio non si raddoppia.
  if (punti.some((p) => p.serve === ETICHETTA_WC_O_LAVATRICE) && !dubbi.some((d) => d.descrizione === dubbioSigla)) dubbi.push({ descrizione: dubbioSigla, valori_cm: [] });

  // Fuori parete: resta, ma lo si dice. Chi disegna non deve scoprirlo dal disegno.
  if (larghezza !== null) {
    for (const e of elementi) {
      if (e.x_cm !== null && e.larghezza_cm !== null && e.x_cm + e.larghezza_cm > larghezza + 2) {
        avvisi.push(`${e.etichetta ?? e.tipo.replace(/_/g, " ")}: con le misure lette esce dalla parete (${e.x_cm} + ${e.larghezza_cm} cm su ${larghezza} cm). Controlla la distanza dallo spigolo.`);
      }
    }
    for (const q of punti) if (q.x_cm !== null && q.x_cm > larghezza + 2) avvisi.push(`${q.nota ?? q.tipo.replace(/_/g, " ")}: la distanza letta (${q.x_cm} cm) supera la larghezza della parete (${larghezza} cm).`);
  }
  const rotazione = [0, 90, 180, 270].includes(o.rotazione_foto as number) ? o.rotazione_foto as 0 | 90 | 180 | 270 : 0;
  return {
    leggibile: o.leggibile !== false,
    motivo_non_leggibile: testo(o.motivo_non_leggibile, 300),
    titolo: testo(o.titolo, 160),
    rotazione_foto: rotazione,
    parete: {
      larghezza_cm: larghezza, altezza_cm: altezza, altezza_rivestimento_cm: rivestimento,
      origine: { larghezza: origine(lette.larghezza, larghezza), altezza: origine(lette.altezza, altezza), rivestimento: origine(lette.altezza_rivestimento ?? lette.rivestimento, rivestimento) },
    },
    elementi, punti,
    finiture: Array.isArray(o.finiture) ? [...new Set(o.finiture.map(f => testo(f, 200)).filter((f): f is string => f !== null))].slice(0, 12) : [],
    avvisi: [...new Set(avvisi)].slice(0, 40), dubbi,
  };
}

export { TIPI_PUNTO_RILIEVO };
