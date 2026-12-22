// I punti che il tecnico segna nel rilievo di un bagno e che non sono sanitari:
// calorifero, colonna, scarichi, attacchi, valvole. Stanno su una parete, a una
// distanza scritta da uno spigolo e, quando serve, a una quota da pavimento.
//
// Qui c'è solo l'anagrafica (nome, ingombro e quota di ripiego): la usano la
// lettura AI dello schizzo (planimetria-genera) e chi disegna pianta e alzati.
// Le misure sono di ripiego: valgono finché sul foglio non c'è quella vera.

export const TIPI_PUNTO_RILIEVO = [
  "termosifone", "scaldasalviette", "colonna_scarico", "scarico", "punto_acqua", "attacco_lavatrice",
  "valvola_arresto", "aspiratore", "scatola_derivazione", "presa", "interruttore", "punto_luce",
] as const;
export type TipoPuntoRilievo = typeof TIPI_PUNTO_RILIEVO[number];

export interface VocePuntoRilievo {
  nome: string;
  /** Lungo la parete, cm. */
  larghezza: number;
  /** Sporgenza dalla parete, cm. */
  profondita: number;
  /** Quota da pavimento dell'asse o dell'attacco quando non è scritta, cm. */
  quota: number;
}

export const PUNTI_RILIEVO: Record<TipoPuntoRilievo, VocePuntoRilievo> = {
  termosifone: { nome: "Calorifero", larghezza: 80, profondita: 12, quota: 15 },
  scaldasalviette: { nome: "Scaldasalviette", larghezza: 52, profondita: 13, quota: 80 },
  colonna_scarico: { nome: "Colonna di scarico", larghezza: 16, profondita: 16, quota: 0 },
  scarico: { nome: "Scarico", larghezza: 12, profondita: 10, quota: 0 },
  punto_acqua: { nome: "Attacco acqua", larghezza: 12, profondita: 10, quota: 50 },
  attacco_lavatrice: { nome: "Attacco lavatrice", larghezza: 14, profondita: 10, quota: 60 },
  valvola_arresto: { nome: "Valvola d'arresto", larghezza: 10, profondita: 8, quota: 100 },
  aspiratore: { nome: "Aspiratore", larghezza: 16, profondita: 10, quota: 230 },
  scatola_derivazione: { nome: "Scatola di derivazione", larghezza: 12, profondita: 6, quota: 250 },
  presa: { nome: "Presa", larghezza: 12, profondita: 10, quota: 30 },
  interruttore: { nome: "Interruttore", larghezza: 12, profondita: 10, quota: 110 },
  punto_luce: { nome: "Punto luce", larghezza: 18, profondita: 18, quota: 270 },
};

/**
 * «LVC» scritto a mano è quasi sempre un «WC» con la W larga: sul foglio vero del 18/12/2026 lo era,
 * e in pianta finiva un attacco lavatrice al posto del vaso. La sigla da sola non decide.
 */
export const siglaWcOLavatrice = (...scritte: unknown[]): boolean =>
  scritte.some((v) => typeof v === "string" && /(^|[^a-z])l\.?\s?v\.?\s?c(?![a-z])/i.test(v));

export const ETICHETTA_WC_O_LAVATRICE = "WC o lavatrice?";

// L'ordine conta: «colonna con attacco WC» è una colonna, «attacco lavatrice» non è una lavatrice.
const SINONIMI: Array<[RegExp, TipoPuntoRilievo]> = [
  [/colonn|montante|braga|^col\.?(\s|$)/i, "colonna_scarico"],
  [/lavatric|\blvt\b|lava.?asciuga/i, "attacco_lavatrice"],
  // Finché non si sa se è un WC o una lavatrice resta ciò che hanno in comune: lo scarico.
  [/\blvc\b/i, "scarico"],
  [/scaldasalviett|termoarred/i, "scaldasalviette"],
  [/calorifer|termosifon|radiator|\ba\s*\/\s*r\b|andata.*ritorno/i, "termosifone"],
  [/saracinesc|valvol|rubinetto d.?arresto|arresto|intercett|chiave d.?arresto/i, "valvola_arresto"],
  [/aspirator|estrattor|ventola/i, "aspiratore"],
  [/scatola|derivazion/i, "scatola_derivazione"],
  [/scaric|sifon|piletta|^sc\.?$/i, "scarico"],
  [/acqua|attacc|carico|calda|fredda|\ba\.?f\b|\ba\.?c\b/i, "punto_acqua"],
  [/interruttor|pulsante/i, "interruttore"],
  [/presa/i, "presa"],
  [/punto.?luce|lampad|applique|plafonier/i, "punto_luce"],
];

/** Dal tipo scritto dal modello (o da una sigla di cantiere) al tipo del rilievo. */
export function tipoPuntoRilievoDa(v: unknown): TipoPuntoRilievo | null {
  const t = String(v ?? "").trim().toLowerCase();
  if (!t) return null;
  const canonico = t.replace(/\s+/g, "_");
  if ((TIPI_PUNTO_RILIEVO as readonly string[]).includes(canonico)) return canonico as TipoPuntoRilievo;
  return SINONIMI.find(([re]) => re.test(t))?.[1] ?? null;
}
