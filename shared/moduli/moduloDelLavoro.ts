/**
 * Quale modulo dei preventivi corrisponde al lavoro chiesto (07/12/2026).
 *
 * Florin: «i modelli veri sono o il computo oppure i vari modelli attivi». Dal testo della
 * richiesta si ricava l'area (bagno, tetto, serramenti…) e, per i Bagni, l'intervento del
 * modello. La scelta finale (modulo attivo, modello pubblicato) la fa chi chiama.
 * «Computo» detto esplicitamente vince sempre. Funzione pura.
 */

export type ModuloLavoro =
  | "bagni" | "tetti" | "serramenti" | "climatizzazione" | "elettrico" | "termoidraulico"
  | "fotovoltaico" | "piscine";

export interface LavoroRiconosciuto {
  modulo: ModuloLavoro;
  /** Per i Bagni: completo, vasca-doccia, doccia, sanitari, accessibilita, rinnovo. */
  modello?: string;
}

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export function chiedeComputo(testo: string | null | undefined): boolean {
  return /\bcomput[oi]\b/.test(norm(String(testo ?? "")));
}

const AREE: Array<[ModuloLavoro, RegExp]> = [
  ["bagni", /\b(?:bagn[oi]|doccia|docce|vasca|sanitari|wc|bidet|lavabo|piatto doccia|box doccia)\b/],
  ["tetti", /\b(?:tett[oi]|copertura|tegol\w*|grondai\w*|lattoneri\w*|guaina|coppi)\b/],
  ["serramenti", /\b(?:finestr\w*|serrament\w*|infiss\w*|persian\w*|tapparell\w*|avvolgibil\w*|zanzarier\w*|portoncin\w*|porte? (?:d['’]?ingresso|interne|blindat\w*))\b/],
  ["climatizzazione", /\b(?:condizionator\w*|climatizz\w*|split|canalizzat\w*)\b/],
  ["fotovoltaico", /\b(?:fotovoltaic\w*|pannelli solari|accumulo)\b/],
  ["termoidraulico", /\b(?:caldai\w*|termoidraul\w*|pompa di calore|scaldabagno|scaldacqua|acqua calda)\b/],
  ["elettrico", /\b(?:impianto elettrico|quadro elettrico|elettricist\w*)\b/],
  ["piscine", /\bpiscin\w*\b/],
];

function modelloBagno(t: string): string {
  if (/\b(?:accessibil\w*|disabil\w*|anzian\w*|barriere)\b/.test(t)) return "accessibilita";
  const opere = /\b(?:demol\w*|piastrell\w*|rivestiment\w*|pavimento|massetto|impiant\w*)\b/.test(t);
  if (/\b(?:rinnov\w*|rinfresc\w*|restyling)\b/.test(t)) return "rinnovo";
  if (/\bvasca\b/.test(t) && /\bdoccia\b/.test(t)) return "vasca-doccia";
  if (!opere && /\b(?:sanitari|wc|vaso|bidet|lavabo)\b/.test(t) && !/\b(?:doccia|vasca)\b/.test(t)) return "sanitari";
  if (!opere && /\b(?:doccia|piatto doccia|box doccia)\b/.test(t)) return "doccia";
  return "completo";
}

/** L'area del lavoro: la prima che compare nel testo. Null se non è riconoscibile (→ computo). */
export function moduloDelLavoro(testo: string | null | undefined): LavoroRiconosciuto | null {
  const t = norm(String(testo ?? ""));
  if (!t.trim()) return null;
  let migliore: { modulo: ModuloLavoro; pos: number } | null = null;
  for (const [modulo, re] of AREE) {
    const m = re.exec(t);
    if (m && (!migliore || m.index < migliore.pos)) migliore = { modulo, pos: m.index };
  }
  if (!migliore) return null;
  return migliore.modulo === "bagni" ? { modulo: "bagni", modello: modelloBagno(t) } : { modulo: migliore.modulo };
}
