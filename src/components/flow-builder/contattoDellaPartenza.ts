/** Se la partenza porta con sé una persona, i passi che chiedono «quale contatto» la usano senza farla scrivere. */
import { getCatalogItem } from "@/lib/flow-node-catalog";
import { TRIGGER_CATEGORY_MAP } from "./categoriePartenze";

export const SEGNAPOSTO_CONTATTO = "{{contact.id}}";
const CAMPI_CONTATTO = new Set(["contact_id", "entity_id", "cliente_id"]);
const CON_CONTATTO = new Set(["contact", "opportunity", "appointment", "order", "invoice", "quote", "ticket", "task"]);

export const eCampoContatto = (campo: string) => CAMPI_CONTATTO.has(campo);
export const partenzaPortaContatto = (partenza: string | undefined) => CON_CONTATTO.has(TRIGGER_CATEGORY_MAP[partenza ?? ""] ?? "");
/** Quello che un passo nuovo può già sapere da chi ha fatto partire l'automazione. Si vede nel passo e si cambia. */
export function datiDellaPartenza(voce: string, partenza: string | undefined): Record<string, string> {
  if (!partenzaPortaContatto(partenza)) return {};
  const dati: Record<string, string> = {};
  for (const f of getCatalogItem(voce)?.configSchema ?? []) {
    if (eCampoContatto(f.id)) dati[f.id] = SEGNAPOSTO_CONTATTO;
    else if (f.id === "numero" && f.supportsVariables) dati.numero = "{{contatto.phone}}";
  }
  return dati;
}
