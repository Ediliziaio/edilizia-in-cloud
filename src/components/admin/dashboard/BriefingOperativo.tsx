import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { OperationalPriorities } from "@/components/admin/dashboard/OperationalPriorities";
import { AdminReadPanel } from "@/components/admin/AdminReadPanel";
import { adminBriefingSchema } from "@/lib/admin/dashboardPayloads";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";

export function BriefingOperativo() {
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
  return <OperationalPriorities items={data.voci} />;
}
