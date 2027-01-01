import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { type Riga, type Quota, type Consegna } from "@/lib/orders/consumoAcquisto";
import { readAllOrderRows } from "@/lib/orders/listScope";

async function leggi(company: string, order: string, signal: AbortSignal) {
  const [saldi, righe, consegne] = await Promise.all([
    readAllOrderRows((a,b) => supabase.rpc("saldi_materiali_cantiere", { p_order_id: order }).order("riga").range(a,b).abortSignal(signal)),
    readAllOrderRows<Riga>((a,b) => db.from("purchase_order_items")
      .select("id,purchase_order_id,quantity,order_item_id,unit_of_measure,line_total,purchase_orders!inner(order_id,status)")
      .eq("company_id",company).eq("purchase_orders.order_id",order).in("purchase_orders.status",["inviato","confermato","parziale","ricevuto"])
      .order("id").range(a,b).abortSignal(signal)),
    readAllOrderRows<Consegna>((a,b) => db.from("ddt_consegne")
      .select("id,consegna_origine_id,riga_id,purchase_order_item_id,order_item_id,quantita,unita_misura,tipo")
      .eq("company_id",company).eq("order_id",order).eq("destinazione","cantiere").order("id").range(a,b).abortSignal(signal)),
  ]);
  const ids = [...new Set(consegne.map(c => c.riga_id).filter(Boolean))];
  const quote: Quota[] = [];
  for (let i=0; i<ids.length; i+=80) {
    quote.push(...await readAllOrderRows<Quota>((a,b) => db.from("fattura_ddt_quantita")
      .select("id,ddt_riga,quantita_ddt,rettifica_di,fattura_id,unita_ddt,fattura:fatture_ricevute(stato,company_cost_id)")
      .eq("company_id",company).in("ddt_riga",ids.slice(i,i+80)).order("id").range(a,b).abortSignal(signal)));
  }
  return { saldi, righe, consegne, quote };
}

export function useConsumiOrdine(orderId: string, richiesto: boolean) {
  const { effectiveCompany, user, role, viewAsRole, viewAsUserId } = useAuth();
  const p = usePermissions();
  const company = effectiveCompany?.id;
  const attivo = richiesto && !!company && !!user && !p.isLoading && !p.loadError && !p.actionPolicyInvalid &&
    p.canViewWarehouse && p.canViewCosts && p.canManagePurchasing && p.canViewBilling;
  const lettura = useQuery({
    queryKey: ["commessa-consumi-acquisti",company,orderId,user?.id,role,viewAsRole,viewAsUserId,p.actionPermissionsRevision],
    enabled: attivo, staleTime: 60_000, retry: 1,
    queryFn: ({signal}) => leggi(company!,orderId,signal),
  });
  return { attivo, lettura };
}
