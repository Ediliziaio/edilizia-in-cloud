/** Calcoli storici per le righe DDT collegate a una fattura.
 * La fattura non prova la consegna: la registrazione resta nella scheda DDT.
 */
import { unitaDdt } from "@/lib/ddt/caricoAlSalvataggio";

const SERVIZIO = /\b(pompaggio|autopompa|chiamata|trasport\w*|integrazione\s+viaggio|viaggio|sost[ae]|nol[oi]|noleggio|manodopera|servizio|diritto\s+fisso|spese?\s+di\s+consegna)\b/i;

export interface RigaPerConsegna {
  id: string;
  descrizione: string;
  quantita: number | null;
  unita_misura: string | null;
  order_item_id: string | null;
  purchase_order_item_id?: string | null;
}

export interface RigaDaConfermare {
  riga_id: string;
  quantita: number;
  residuo_atteso: number;
  destinazione: "cantiere";
  order_id: string;
  tipo: "ingresso" | "servizio";
  crea_articolo: boolean;
  order_item_id: string | null;
}

export function eServizio(descrizione: string): boolean {
  return SERVIZIO.test(descrizione);
}

/** Le righe di una bolla in cantiere che si possono confermare senza domande. */
export function righeDaConfermare(
  bolla: { destinazione: string; order_id: string | null; purchase_order_id: string | null },
  righe: RigaPerConsegna[],
  giaConfermato: ReadonlyMap<string, number>,
): RigaDaConfermare[] {
  if (bolla.destinazione !== "cantiere" || !bolla.order_id || bolla.purchase_order_id) return [];
  return righe.flatMap((r): RigaDaConfermare[] => {
    if (r.purchase_order_item_id || r.quantita == null || !(r.quantita > 0) || !unitaDdt(r.unita_misura)) return [];
    const aperta = Math.round((r.quantita - (giaConfermato.get(r.id) ?? 0)) * 1e6) / 1e6;
    if (!(aperta > 0)) return [];
    const servizio = eServizio(r.descrizione);
    return [{
      riga_id: r.id, quantita: aperta, residuo_atteso: aperta, destinazione: "cantiere", order_id: bolla.order_id!,
      tipo: servizio ? "servizio" : "ingresso",
      crea_articolo: !servizio && !r.order_item_id,
      order_item_id: servizio ? null : r.order_item_id,
    }];
  });
}

export interface EsitoConsegneFattura {
  confermate: number;
  righe: number;
  saltate: Array<{ numero: string; motivo: string }>;
}

/** La fattura non conferma l'arrivo: la ricezione va verificata sulla bolla.
 * Conserva la firma del chiamante storico, ma non scrive né invoca RPC. */
export async function confermaConsegneFattura(ddtIds: string[], _db?: unknown): Promise<EsitoConsegneFattura> {
  return {
    confermate: 0,
    righe: 0,
    saltate: [...new Set(ddtIds)].map(numero => ({ numero, motivo: "apri la bolla e verifica le righe prima di confermare la ricezione" })),
  };
}
