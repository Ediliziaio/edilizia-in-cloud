import type { documentiDb } from "./documentiPersistenti";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";

export type CodiceRicezione = {
  id: string;
  codice_articolo: string;
  stock_id: string;
};
export type CodiciRicezione = ReadonlyMap<string, CodiceRicezione>;

export async function leggiCodiciRicezione(db: Pick<typeof documentiDb, "from">, azienda: string, bolle: string[]) {
  if (!bolle.length) return [];
  return loadCatalogPages<CodiceRicezione>((da, a) => db.from("ddt_codici_fornitore")
    .select("id,codice_articolo,stock_id").eq("company_id", azienda)
    .in("ddt_ricezione_id", bolle).order("id").range(da, a));
}

// La vista risolve azienda e fornitore della singola bolla. Non riutilizzare
// un risultato se la riga è cambiata o se il deposito non contiene l'articolo.
export function daCodiceFornitore<T extends { id: string; internal_code?: string | null; barcode?: string | null }>(
  r: { id: string; codice_articolo: string | null }, articoli: readonly T[], codici?: CodiciRicezione,
): T | "verifica" | undefined {
  const match = codici?.get(r.id);
  if (!match) return undefined;
  const normalizza = (v?: string | null) => v?.trim().toLowerCase();
  const codice = normalizza(r.codice_articolo);
  if (!codice || codice !== normalizza(match.codice_articolo)) return "verifica";
  const articolo = articoli.find(a => a.id === match.stock_id);
  // Il codice può essere collegato alla scheda di un altro deposito. Se qui c'è un solo articolo
  // con quel codice interno o barcode valgono le regole ordinarie, come prima che si imparasse.
  if (!articolo && articoli.filter(a => normalizza(a.internal_code) === codice || normalizza(a.barcode) === codice).length === 1) return undefined;
  if (!articolo || articoli.some(a => a.id !== articolo.id &&
    (normalizza(a.internal_code) === codice || normalizza(a.barcode) === codice))) return "verifica";
  return articolo;
}
