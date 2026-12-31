import type { ArticoloDaScaricare, MagazzinoDellaBolla } from "@/hooks/warehouse/useMagazzinoBollaCommessa";
import { numeroScritto } from "@/lib/parseDecimalIT";

export type SceltaMagazzino = "scarica" | "collega" | "niente";

/** Cosa mandare al server; `errori` per riga di commessa, vuoto se è tutto a posto. */
export function componiMagazzino(scelta: SceltaMagazzino, articoli: ArticoloDaScaricare[], quantita: Record<string, string>, uscitaId: string) {
  const errori = new Map<string, "numero" | "intero" | "disponibile">();
  if (scelta === "collega") return { errori, invio: uscitaId ? { tipo: "collega", uscitaId } satisfies MagazzinoDellaBolla : null };
  if (scelta === "niente") return { errori, invio: null };
  const righe: { stock_item_id: string; order_item_id: string; quantity: number }[] = [];
  const presi = new Map<string, number>();
  for (const a of articoli) {
    if (a.aMatricola) continue;
    const q = numeroScritto(quantita[a.id] ?? a.proposta);
    if (q === null || q === 0) continue;
    const presi_ = (presi.get(a.stock_item_id) ?? 0) + q;
    if (Number.isNaN(q) || q < 0) errori.set(a.id, "numero");
    else if (a.aPezzi && !Number.isInteger(q)) errori.set(a.id, "intero");
    else if (presi_ > a.disponibile + 1e-9) errori.set(a.id, "disponibile");
    presi.set(a.stock_item_id, presi_);
    righe.push({ stock_item_id: a.stock_item_id, order_item_id: a.id, quantity: q });
  }
  return { errori, invio: righe.length && !errori.size ? { tipo: "scarica", righe } satisfies MagazzinoDellaBolla : null };
}
