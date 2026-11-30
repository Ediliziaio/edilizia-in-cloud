import { normalizzaNumeriFattura } from "../../../shared/documenti/fattura";
import type { DatiLetti } from "./importaFatture";

type Dati = Record<string, unknown>;
const obj = (v: unknown): Dati => v && typeof v === "object" && !Array.isArray(v) ? v as Dati : {};
const elenco = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
export const AVVISO_PDF_DA_VERIFICARE = "Campo modificato o da verificare manualmente";
type Esito = { pronta: true; dati: DatiLetti; campi: Dati } | { pronta: false; avvisi: string[] };

/** L'importazione massiva non è il modulo di revisione: le letture dubbie passano a quello. */
export function valutaPdfPerImportazione(risposta: unknown): Esito {
  const rispostaLetta = obj(risposta), originale = obj(rispostaLetta.extracted);
  const campi = normalizzaNumeriFattura(originale);
  const revisione = obj(campi.revisione), controlli = obj(rispostaLetta.controlli);
  const avvisi = [...new Set([...elenco(revisione.problemi).map(v => obj(v).messaggio),
    ...elenco(controlli.warnings).filter(v => ["warn", "error"].includes(String(obj(v).severity))).map(v => obj(v).message)]
    .filter((v): v is string => typeof v === "string" && !!v.trim()))];
  if (rispostaLetta.ok !== true || revisione.completa !== true || elenco(revisione.proposte).length || elenco(revisione.problemi).length
      || elenco(controlli.da_verificare).length || elenco(controlli.warnings).some(v => obj(v).severity === "error")) return { pronta: false, avvisi };
  const numero = typeof campi.numero_fattura === "string" ? campi.numero_fattura.trim() : typeof campi.numero_fattura === "number" ? String(campi.numero_fattura) : "";
  const data = typeof campi.data_fattura === "string" ? campi.data_fattura : "";
  const giorno = /^\d{4}-\d{2}-\d{2}$/.test(data) ? new Date(`${data}T00:00:00Z`) : null;
  const imponibile = campi.imponibile_totale, iva = campi.iva_totale, totale = campi.totale_documento;
  if (!numero || !giorno || Number.isNaN(giorno.getTime()) || giorno.toISOString().slice(0, 10) !== data
      || typeof imponibile !== "number" || typeof iva !== "number" || typeof totale !== "number") return { pronta: false, avvisi };
  return { pronta: true, campi, dati: { numero, data, soggetto: String(obj(campi.cedente).ragione_sociale ?? "—"),
    imponibile, iva, totale, direzione: "passiva" } };
}
