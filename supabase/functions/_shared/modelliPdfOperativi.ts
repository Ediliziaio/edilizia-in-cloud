import { normalizzaScalaLogo, normalizzaAllineamentoLogo, type AllineamentoLogo } from "./dimensioniLogo.ts";

/** Contratto condiviso da editor, generatori nel browser e rapportini server. */
export const TIPI_MODELLI_PDF = [
  "materiali",
  "richiesta",
  "servizi",
  "trasporti",
  "economia",
  "rapportino",
  "fine_lavori",
  // I rendiconti al committente (08/12/2026, lotto 2 del piano personalizzazione): prima riusavano
  // il modello «Lavori in economia» e il rendiconto d'appalto non passava affatto da qui.
  "rendiconto_giorno",
  "rendiconto_periodo",
  "rendiconto_appalto",
] as const;
export type TipoModelloPdf = (typeof TIPI_MODELLI_PDF)[number];
/**
 * Come si raggruppano le righe del rendiconto di periodo (M7): `giorno` è il comportamento di
 * sempre — un blocco per giornata, col numero del rendiconto —, `persona` mette insieme le righe
 * della stessa persona (le altre categorie restano sotto il loro titolo) e `voce` le righe con la
 * stessa descrizione. Senza il raggruppamento per giorno la data passa in testa alla nota della
 * riga: la tabella dell'economia non ha una colonna «Data».
 */
export const RAGGRUPPAMENTI_PERIODO = ["giorno", "persona", "voce"] as const;
export type RaggruppamentoPeriodo = (typeof RAGGRUPPAMENTI_PERIODO)[number];
/**
 * Una clausola standard del documento, come l'azienda l'ha scelta nei Modelli PDF:
 * `attiva: false` la toglie dal PDF e dall'email, `testo` la riscrive. Gli identificativi
 * sono quelli di `clausoleStandard` (src/lib/documentiOperativi/modello.ts).
 */
export interface SceltaClausola {
  attiva?: boolean;
  testo?: string;
}
export interface ModelloPdf {
  nome: string;
  titolo: string;
  colore: string;
  carattere: "helvetica" | "times" | "courier";
  mostraLogo: boolean;
  margine: number;
  dimensioneTesto: number;
  scalaLogo: number;
  allineamentoLogo: AllineamentoLogo;
  coloreRiquadri: string;
  righeAlternate: boolean;
  numerazione: boolean;
  notaPagina: string;
  introduzione: string;
  conclusione: string;
  condizioni: string;
  /** Scelte sulle clausole standard, per identificativo. Vuoto = tutte attive col testo standard. */
  clausole: Record<string, SceltaClausola>;
  /** Il riquadro «Da indicare nella vostra conferma / offerta» sui documenti senza prezzi. */
  mostraDaIndicare: boolean;
  mostraFirma: boolean;
  etichettaFirma: string;
  /** Solo `rendiconto_periodo`: come si raggruppano le righe. Gli altri tipi lo ignorano. */
  raggruppamentoPeriodo: RaggruppamentoPeriodo;
}
export const NOMI_MODELLI_PDF: Record<TipoModelloPdf, string> = {
  materiali: "Ordini d’acquisto",
  richiesta: "Richieste d’offerta",
  servizi: "Servizi e lavori",
  trasporti: "Rapporti trasporti",
  economia: "Lavori in economia",
  rapportino: "Rapportino giornaliero",
  fine_lavori: "Rapporto di fine lavori",
  rendiconto_giorno: "Rendiconto giornaliero",
  rendiconto_periodo: "Rendiconto di periodo",
  rendiconto_appalto: "Rendiconto d’appalto / SAL",
};
export function modelloPdfStandard(tipo: TipoModelloPdf): ModelloPdf {
  return {
    nome: NOMI_MODELLI_PDF[tipo],
    titolo: "",
    colore: "",
    carattere: "helvetica",
    mostraLogo: true,
    margine: 0,
    dimensioneTesto: 0,
    scalaLogo: 100,
    allineamentoLogo: "left",
    coloreRiquadri: "",
    righeAlternate: false,
    numerazione: true,
    notaPagina: "",
    introduzione: "",
    conclusione: "",
    condizioni: "",
    clausole: {},
    mostraDaIndicare: true,
    mostraFirma: true,
    etichettaFirma: "",
    raggruppamentoPeriodo: "giorno",
  };
}
/** Whitelist delle scelte sulle clausole: identificativi brevi, testi corti, niente altro. */
function normalizzaClausole(value: unknown): Record<string, SceltaClausola> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, SceltaClausola> = {};
  for (const [id, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(id) || Object.keys(out).length >= 12) continue;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const v = raw as Record<string, unknown>;
    const scelta: SceltaClausola = {};
    if (typeof v.attiva === "boolean") scelta.attiva = v.attiva;
    if (typeof v.testo === "string") {
      const testo = v.testo.trim().slice(0, 600);
      if (testo) scelta.testo = testo;
    }
    if (scelta.attiva !== undefined || scelta.testo !== undefined) out[id] = scelta;
  }
  return out;
}
/** Whitelist: dati non validi nel database non possono alterare il renderer. */
export function normalizzaModelloPdf(
  tipo: TipoModelloPdf,
  value: unknown,
): ModelloPdf {
  const d = modelloPdfStandard(tipo);
  const v =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const testo = (key: keyof ModelloPdf, max: number) =>
    typeof v[key] === "string"
      ? (v[key] as string).trim().slice(0, max)
      : String(d[key]);
  return {
    nome: testo("nome", 120) || d.nome,
    titolo: testo("titolo", 70),
    colore:
      typeof v.colore === "string" && /^#[0-9a-f]{6}$/i.test(v.colore)
        ? v.colore
        : "",
    carattere:
      v.carattere === "times" || v.carattere === "courier"
        ? v.carattere
        : "helvetica",
    mostraLogo: typeof v.mostraLogo === "boolean" ? v.mostraLogo : true,
    margine: [10, 14, 18].includes(v.margine as number)
      ? (v.margine as number)
      : 0,
    dimensioneTesto: [8, 9, 10].includes(v.dimensioneTesto as number)
      ? (v.dimensioneTesto as number)
      : 0,
    scalaLogo: normalizzaScalaLogo(v.scalaLogo),
    allineamentoLogo: normalizzaAllineamentoLogo(v.allineamentoLogo),
    coloreRiquadri:
      typeof v.coloreRiquadri === "string" &&
      /^#[0-9a-f]{6}$/i.test(v.coloreRiquadri)
        ? v.coloreRiquadri
        : "",
    righeAlternate: v.righeAlternate === true,
    numerazione: typeof v.numerazione === "boolean" ? v.numerazione : true,
    notaPagina: testo("notaPagina", 100),
    introduzione: testo("introduzione", 1200),
    conclusione: testo("conclusione", 1200),
    condizioni: testo("condizioni", 4000),
    clausole: normalizzaClausole(v.clausole),
    mostraDaIndicare:
      typeof v.mostraDaIndicare === "boolean" ? v.mostraDaIndicare : true,
    mostraFirma: typeof v.mostraFirma === "boolean" ? v.mostraFirma : true,
    etichettaFirma: testo("etichettaFirma", 90),
    raggruppamentoPeriodo: RAGGRUPPAMENTI_PERIODO.includes(
      v.raggruppamentoPeriodo as RaggruppamentoPeriodo,
    )
      ? (v.raggruppamentoPeriodo as RaggruppamentoPeriodo)
      : "giorno",
  };
}
/**
 * Il fondo della riga pari quando l'azienda chiede le righe alternate (22/12/2026): la tinta dei riquadri, se l'ha
 * scelta, altrimenti un grigio che si distingue anche in stampa (quello dei riquadri è quasi bianco).
 */
export const fondoRigaAlternata = (modello: Pick<ModelloPdf, "coloreRiquadri">): string =>
  modello.coloreRiquadri || "#F1F4F8";
export function rgbModello(colore: string): [number, number, number] {
  const n = parseInt(colore.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
