import { documentiDb } from "@/lib/ddt/documentiPersistenti";

/**
 * Merce entrata in magazzino prima della bolla (lettore di codici, ricezione senza DDT) e poi collegata
 * alle sue righe: quanto per riga. È una somma sola per azienda e di solito è vuota.
 */
export async function leggiQuoteRicezioni(companyId: string): Promise<Map<string, number>> {
  const { data, error } = await documentiDb.rpc("ddt_quote_ricezioni_azienda", { p_company: companyId });
  if (error) throw error;
  return new Map(((data ?? []) as Array<{ ddt_riga_id: string; quantita: number | string }>).map((q) => [q.ddt_riga_id, Number(q.quantita)]));
}
