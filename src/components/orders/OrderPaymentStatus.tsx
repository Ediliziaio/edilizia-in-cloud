import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { ORDER_RELATED_ACTIONS, orderRelatedAllowed } from "@/lib/authorization/orderRelatedAccess";
const labels: Record<string, string> = { senza_piano: "Nessun piano rate registrato", rate_incassate: "Tutte le rate registrate risultano incassate", da_incassare: "Rate registrate da incassare", parziale: "Una parte delle rate registrate è stata incassata" };
export function OrderPaymentStatus({ orderId }: { orderId: string }) {
  const t = useT();
  const { user, effectiveCompany } = useAuth();
  const permissions = usePermissions();
  const { decide, loading } = useActionPermissions();
  const orderAccess = useOrderAuthorization();
  const allowed = !permissions.canViewOrderAmounts && orderRelatedAllowed(permissions, decide,
    ORDER_RELATED_ACTIONS.paymentStatus, permissions.canViewOrderPaymentStatus, orderAccess.read, loading);
  const query = useQuery({ queryKey: ["order-payment-status", orderId, effectiveCompany?.id, user?.id], enabled: allowed,
    queryFn: async () => {
      const client = supabase as unknown as { rpc(name: string, args: object): PromiseLike<{ data: { status: string } | null; error: Error | null }> };
      const { data, error } = await client.rpc("commessa_stato_incassi", { p_order_id: orderId });
      if (error) throw error;
      if (!data || !labels[data.status]) throw new Error("Stato non disponibile");
      return data;
    },
  });
  if (!allowed) return null;
  return <section aria-label={t("Stato incassi senza importi")} className="rounded-lg border bg-white p-4"><h3 className="font-medium">{t("Stato degli incassi")}</h3>{query.isPending ? <p role="status">{t("Verifica in corso…")}</p> : query.isError ? <p role="alert">{t("Stato non disponibile.")}</p> : <p>{t(labels[query.data!.status])}</p>}<p className="mt-1 text-xs text-muted-foreground">{t("Riferito alle rate registrate, senza importi o fatture.")}</p></section>;
}
