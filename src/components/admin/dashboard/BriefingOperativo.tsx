import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { OperationalPriorities } from "@/components/admin/dashboard/OperationalPriorities";
import { AdminReadPanel } from "@/components/admin/AdminReadPanel";
import { adminBriefingSchema } from "@/lib/admin/dashboardPayloads";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";

import type { AdminCompany } from "@/lib/admin/dashboardPayloads";
import { usageMatches } from "@/lib/admin/productUsage";

/** `guastiGiaMostrati`: i lavori automatici in errore sono già nel riquadro della salute, qui sarebbero la stessa cosa detta due volte. */
export function BriefingOperativo({ rows, measuredAt: timestamp, guastiGiaMostrati }: { rows?: AdminCompany[]; measuredAt?: number; guastiGiaMostrati?: boolean }) {
  const [openedAt] = useState(Date.now);
  const measuredAt = timestamp ?? openedAt;
  const { user, isLoading: authLoading } = useAuth();
  const { permissions, isLoading: permissionsLoading } = useSuperAdminPermissions();
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["admin-briefing-operativo", user?.id],
    enabled: !!user?.id && !authLoading && !permissionsLoading && permissions.can_view_platform_stats,
    retry: retryAuthorizedRead,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("admin_briefing_operativo" as never).abortSignal(signal);
      if (error) throw error;
      return adminBriefingSchema.parse(data);
    },
    staleTime: 5 * 60 * 1000,
  });

  if (!user?.id || !permissions.can_view_platform_stats) return null;
  if (error || isLoading) return <AdminReadPanel title="Riepilogo operativo" error={error} fetching={isFetching} onRetry={() => void refetch()} skeletonClass="h-12" />;
  if (!data) return null;
  const items = data.voci.filter(item => (!rows || item.tipo !== "inattive") && !(guastiGiaMostrati && item.tipo === "guasto")).map(item => ({
    ...item, titolo: item.titolo.replace(/(\d+)\.(\d{2}) €/g, "$1,$2 €").replace("1 aziende verranno eliminate", "1 azienda verrà eliminata")
  }));
  const quiet = rows?.filter(row => usageMatches(row, "quiet", measuredAt));
  if (quiet?.length) items.push({
    tipo: "inattive", urgenza: 3, titolo: quiet.length + (quiet.length === 1 ? " azienda" : " aziende") + " senza accessi da 21 giorni",
    dettaglio: quiet.map(row => row.nome).join(", "), dove: "/admin?uso=quiet#utilizzo"
  });
  return <OperationalPriorities items={items} />;
}
