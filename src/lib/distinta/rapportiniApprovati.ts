import { supabase } from "@/integrations/supabase/client";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { STATI_DICHIARATI, type RapportinoConMateriali } from "./consumiMateriali";

function materialiAttivi(companyId: string, orderId: string) {
  return supabase.from("campo_rapportini").select("id, stato, materiali_usati")
    .eq("company_id", companyId).eq("order_id", orderId).is("annullato_at", null);
}

export function leggiRapportiniApprovati(companyId: string, orderId: string) {
  return readAllOrderRows<RapportinoConMateriali>((da, a) => materialiAttivi(companyId, orderId)
    .eq("stato", "approvato").order("id").range(da, a));
}

/** In campo si includono anche gli inviati, tranne il documento in modifica. */
export function leggiMaterialiDichiarati(companyId: string, orderId: string, escludi?: string | null) {
  return readAllOrderRows<RapportinoConMateriali>((da, a) => {
    let q = materialiAttivi(companyId, orderId).in("stato", [...STATI_DICHIARATI]);
    if (escludi) q = q.neq("id", escludi);
    return q.order("id").range(da, a);
  });
}
