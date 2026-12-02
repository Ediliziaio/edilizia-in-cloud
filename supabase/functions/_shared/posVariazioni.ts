import { normalizzaPos } from "./posModello.ts";

export interface VoceVariazionePos { id: string; titolo: string; sezioni: string[] }
export interface VerificaVariazioniPos {
  stato: "da_riesaminare" | "nessuna_variazione" | "non_verificabile";
  revisione_base: number | null;
  emesso_il: string | null;
  controllato_il: string;
  voci: VoceVariazionePos[];
}
export interface FonteAppPos {
  tipo: "dati_app_rilevati_durante_preparazione";
  commessa: Record<string, unknown>;
  contenuto_rilevato: unknown;
  contesto: Record<string, unknown>;
  riferimenti: Record<string, unknown>;
}
const oggetto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Old reconstructed copies cannot establish an immutable baseline of the application's sources. */
export function leggiFonteAppPos(v: unknown, companyId: string, orderId: string): FonteAppPos | null {
  const f = oggetto(v) && "fonti_app" in v ? v.fonti_app : v;
  if (!oggetto(f) || f.tipo !== "dati_app_rilevati_durante_preparazione" || !oggetto(f.commessa) ||
    f.commessa.id !== orderId || f.commessa.company_id !== companyId || !oggetto(f.contenuto_rilevato) ||
    f.contenuto_rilevato.versione_modello !== 1 || !oggetto(f.contesto) || !oggetto(f.riferimenti)) return null;
  return f as unknown as FonteAppPos;
}
/** Collections are sets for this comparison: database row order is not a source change. Duplicates remain visible. */
function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).sort().join(",")}]`;
  if (oggetto(v)) return `{${Object.entries(v).sort(([a],[b]) => a.localeCompare(b)).map(([k,x]) => `${JSON.stringify(k)}:${canonico(x)}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
const gruppi = [
  ["opera", "Dati e date del cantiere", ["Opera"], ["opera"]],
  ["impresa", "Anagrafica dell’impresa", ["Impresa"], ["impresa"]],
  ["figure", "Figure della sicurezza", ["Figure della sicurezza", "Emergenze"], ["dirigenti", "preposti", "rspp", "medico_competente", "rls", "emergenze.addetti"]],
  ["organico", "Lavoratori e assegnazioni", ["Lavoratori", "Formazione"], ["lavoratori"]],
  ["formazione", "Lavoratori e formazione", ["Formazione"], ["formazione"]],
] as const;
const leggi = (v: unknown, path: string): unknown => path.split(".").reduce<unknown>((a,k) => oggetto(a) ? a[k] : undefined, v);
const proietta = (v: unknown, campi: string[]) => Array.isArray(v) ? v.map(r => Object.fromEntries(campi.map(k => [k,leggi(r,k)]))) : v;
/** Compare sources with sources, never the manually adapted POS with an automatic prefill. */
export function confrontaFontiEmissionePos(prima: FonteAppPos, dopo: FonteAppPos): VoceVariazionePos[] {
  const a = normalizzaPos(prima.contenuto_rilevato), b = normalizzaPos(dopo.contenuto_rilevato);
  const voci: VoceVariazionePos[] = [];
  for (const [id,titolo,sezioni,campi] of gruppi) {
    if (campi.some(k => canonico(leggi(a,k)) !== canonico(leggi(b,k)))) voci.push({id,titolo,sezioni:[...sezioni]});
  }
  const extra = [
    ["mezzi", "Mezzi e attrezzature", ["Lavorazioni", "Mezzi"], prima.contesto.mezzi, dopo.contesto.mezzi],
    ["imprese", "Imprese e subappaltatori", ["Organizzazione", "Lavorazioni"], prima.contesto.subappaltatori, dopo.contesto.subappaltatori],
    ["fasi", "Fasi della commessa", ["Lavorazioni"], prima.contesto.fasi, dopo.contesto.fasi],
    ["assegnazioni", "Periodi di assegnazione", ["Lavoratori", "Organizzazione"], prima.contesto.organico, dopo.contesto.organico],
    ["attestati", "Attestati di formazione", ["Formazione"], prima.riferimenti.attestati, dopo.riferimenti.attestati],
    ["incarichi", "Incarichi e validità delle nomine", ["Figure della sicurezza", "Emergenze"],
      proietta(prima.riferimenti.incarichi,["id","ruolo","stato","dal","al","figura_id","subappaltatore_id"]),
      proietta(dopo.riferimenti.incarichi,["id","ruolo","stato","dal","al","figura_id","subappaltatore_id"])],
    ["validita_figure", "Validità delle figure della sicurezza", ["Figure della sicurezza", "Formazione"],
      proietta(prima.riferimenti.figure_candidati,["id","ruolo","scadenza"]),
      proietta(dopo.riferimenti.figure_candidati,["id","ruolo","scadenza"])],
  ] as const;
  for (const [id,titolo,sezioni,x,y] of extra) {
    if (canonico(x) !== canonico(y)) voci.push({id,titolo,sezioni:[...sezioni]});
  }
  return voci;
}
