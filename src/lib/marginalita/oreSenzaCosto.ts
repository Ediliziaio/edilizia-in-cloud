/**
 * Le ore lavorate che valgono zero, commessa per commessa: chi non ha un costo orario lavora «gratis» e il margine
 * sembra più alto del vero. La scheda della commessa lo diceva già, l'elenco di Marginalità no (01/01/2027).
 *
 * Chi non può vedere i costi del personale non riceve nessuna riga: nessun avviso, non «tutto a posto».
 */
import { supabase } from "@/integrations/supabase/client";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";

interface RigaOre {
  id: string;
  order_id: string;
  hours_worked: number | string | null;
}

export function sommaOreSenzaCosto(righe: readonly RigaOre[]): Map<string, number> {
  const perCommessa = new Map<string, number>();
  for (const riga of righe) {
    const ore = Number(riga.hours_worked);
    if (!Number.isFinite(ore) || ore <= 0) continue;
    perCommessa.set(riga.order_id, Math.round(((perCommessa.get(riga.order_id) ?? 0) + ore) * 100) / 100);
  }
  return perCommessa;
}

export async function leggiOreSenzaCosto(companyId: string): Promise<Map<string, number>> {
  return sommaOreSenzaCosto(await leggiTutteLeRighe<RigaOre>((da, a, opzioniPagina) => supabase
    .from("order_employees")
    .select("id, order_id, hours_worked, order:orders!inner(company_id)", opzioniPagina)
    .eq("order.company_id", companyId)
    .gt("hours_worked", 0)
    .eq("total_cost", 0)
    .order("id").range(da, a)));
}
