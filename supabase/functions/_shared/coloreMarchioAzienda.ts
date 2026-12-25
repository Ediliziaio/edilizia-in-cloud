/**
 * Il colore del marchio che l'azienda ha scelto in «Brand & Azienda» (`companies.brand_primary_color`), per l'accento
 * dei documenti HTML (SAL, giornale: stileDocumenti.ts). Il colore di fabbrica della colonna non conta (temaColori).
 * Dal 22/12/2026 anche il secondario, per le evidenze.
 * Non lancia mai: senza, il documento usa l'anagrafica o l'accento predefinito (10/11/2026).
 */
import { marchioScelto, normalizzaHex } from "./temaColori.ts";

const NESSUNO = { colore_marchio: null, colore_secondario: null };

// deno-lint-ignore no-explicit-any
export async function leggiColoriMarchio(db: any, companyId: string): Promise<{ colore_marchio: string | null; colore_secondario: string | null }> {
  try {
    const { data, error } = await db.from("companies").select("brand_primary_color, brand_secondary_color").eq("id", companyId).maybeSingle();
    if (error) return NESSUNO;
    const colore_secondario = normalizzaHex(data?.brand_secondary_color);
    // Chi ha scelto un secondario ha scelto una coppia: allora vale anche il blu di fabbrica.
    const colore_marchio = colore_secondario ? normalizzaHex(data?.brand_primary_color) : marchioScelto(data?.brand_primary_color);
    return { colore_marchio, colore_secondario };
  } catch {
    return NESSUNO;
  }
}
