/**
 * I documenti che ogni scheda persona deve avere (25/12/2026). Una visita medica scaduta si vedeva, una mai caricata no.
 * Li sceglie l'azienda insieme ai dati richiesti (`hr_scheda_regole.dati_richiesti`); finché non lo fa valgono i consigliati.
 */
import type { HrProfilo } from "@/types/hr";
import type { HrDocumentoCategoria } from "@/types/hrDocumenti";

export interface DocumentoRichiesto {
  chiave: string; etichetta: string;
  /** Ne basta uno di questi; il primo è quello proposto quando si carica. */
  categorie: HrDocumentoCategoria[];
  /** A chi si chiede. Senza: a tutti. */
  chi?: "cantiere" | "dipendenti" | "partita_iva";
  consigliato?: boolean;
}
export const DOCUMENTI_SCHEDA: DocumentoRichiesto[] = [
  { chiave: "doc:documento_identita", etichetta: "Documento d'identità", categorie: ["documento_identita", "patente"], consigliato: true },
  { chiave: "doc:visita_medica", etichetta: "Visita medica", categorie: ["visita_medica", "idoneita"], chi: "cantiere", consigliato: true },
  { chiave: "doc:corso_sicurezza", etichetta: "Corso sicurezza", categorie: ["corso_sicurezza"], chi: "cantiere", consigliato: true },
  { chiave: "doc:contratto", etichetta: "Contratto", categorie: ["contratto"], chi: "dipendenti" },
  { chiave: "doc:unilav", etichetta: "Unilav", categorie: ["unilav"], chi: "dipendenti" },
  { chiave: "doc:durc", etichetta: "DURC", categorie: ["durc"], chi: "partita_iva" },
];
export const A_CHI: Record<NonNullable<DocumentoRichiesto["chi"]>, string> = { cantiere: "chi lavora in cantiere", dipendenti: "solo dipendenti", partita_iva: "solo partite IVA" };

const CONSIGLIATI = DOCUMENTI_SCHEDA.filter((d) => d.consigliato).map((d) => d.chiave);
/** Segna che l'azienda ha scelto anche i documenti: prima la stessa lista conteneva solo i dati. */
export const DOCUMENTI_SCELTI = "documenti:scelti";
/** La lista salvata, completata con i documenti consigliati se nessuno li ha ancora scelti. */
export const conDocumenti = (scelti: readonly string[]): string[] => scelti.includes(DOCUMENTI_SCELTI) ? [...scelti] : [...scelti, ...CONSIGLIATI];

/** `presenti` = i tipi già caricati. Senza (elenco non ancora letto) non si dice che manca niente. */
export function documentiMancanti(p: Partial<HrProfilo>, presenti: ReadonlySet<string> | undefined, richiesti: readonly string[]): DocumentoRichiesto[] {
  if (p.attivo === false || !presenti) return [];
  const autonomo = p.tipo_contratto === "partita_iva";
  return DOCUMENTI_SCHEDA.filter((d) => richiesti.includes(d.chiave)
    && (d.chi !== "cantiere" || !!p.lavora_in_cantiere) && (d.chi !== "dipendenti" || !autonomo) && (d.chi !== "partita_iva" || autonomo)
    && !d.categorie.some((c) => presenti.has(c)));
}
