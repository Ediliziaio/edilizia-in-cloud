import type { ChatDocument } from "./quoteChatDocument";
import { prezzoIndicativo } from "./riepilogoVociSilvio";

/** Quello che la chat ricorda dopo aver preparato le voci delle tavole. I numeri no: si contano sul preventivo di adesso. */
export type SchedaPrezziTavole = { /** Il prezzario usato; nullo se i prezzi non sono stati cercati. */ fonte: string | null; voci: string[]; edizioneDiversa: boolean; nonCompresi: string[]; nota?: string };
export type TipoGruppoPrezzi = "progetto" | "tuoi" | "confermare" | "senza-prezzo" | "senza-quantita";
export type GruppoPrezziTavole = { tipo: TipoGruppoPrezzi; ids: string[] };

/** Le voci divise per quello che resta da fare. «Senza quantità» si somma agli altri: è un dato diverso dal prezzo. */
export function gruppiPrezziTavole(document: ChatDocument, scheda: SchedaPrezziTavole): { totale: number; gruppi: GruppoPrezziTavole[] } {
  const ids = new Set(scheda.voci), righe = document.lines.filter(line => ids.has(line.id) && !line.supersededBy?.length);
  const gruppi: Record<TipoGruppoPrezzi, string[]> = { progetto: [], tuoi: [], confermare: [], "senza-prezzo": [], "senza-quantita": [] };
  for (const line of righe) {
    gruppi[line.price === null ? "senza-prezzo" : prezzoIndicativo(line) ? "confermare" : line.reference && line.price === line.reference.price ? "progetto" : "tuoi"].push(line.id);
    if (line.quantity === null) gruppi["senza-quantita"].push(line.id);
  }
  return { totale: righe.length, gruppi: (Object.keys(gruppi) as TipoGruppoPrezzi[]).filter(tipo => gruppi[tipo].length).map(tipo => ({ tipo, ids: gruppi[tipo] })) };
}
