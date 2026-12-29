import { useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { normalizzaQuadro } from "@/lib/orders/quadroPagamenti";

/** Il prefisso resta condiviso con le invalidazioni di SAL e pagamenti.
 * Il risultato della RPC dipende anche da chi sta consultando la commessa. */
export function useQuadroPagamenti(orderId: string, attivo = true) {
  const { effectiveCompany, user, role, viewAsRole, viewAsUserId } = useAuth();
  const permessi = usePermissions();
  const leggibile = attivo && !permessi.isLoading && !permessi.loadError && !permessi.actionPolicyInvalid;
  return useQuery({
    queryKey: ["order-supplier-payments", "quadro", orderId, effectiveCompany?.id, user?.id, role, viewAsRole, viewAsUserId,
      leggibile, permessi.actionPermissionsRevision, permessi.canViewOrders, permessi.canViewOrderAmounts,
      permessi.canViewOrderPaymentStatus, permessi.canViewOrderPayables, permessi.canViewCosts, permessi.canManagePurchasing],
    enabled: leggibile && !!orderId && !!effectiveCompany?.id && !!user?.id,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("commessa_quadro_pagamenti", { p_order_id: orderId });
      if (error) throw error;
      return normalizzaQuadro(data);
    },
  });
}
