import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";

export type OperationsApprover = { id: string; name: string };
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Directory only: the server rechecks session, role and source scope on every decision. */
export function useOperationsApprovers(companyId: string, flowId: string | undefined, requested: boolean) {
  const auth = useAuth();
  const permissions = usePermissions();
  const enabled = requested && !!flowId && !!auth.user?.id && !auth.isLoading
    && auth.effectiveCompany?.id === companyId && permissions.canViewMarketingAutomations
    && !permissions.isLoading && !permissions.loadError && !permissions.solaLettura;
  const query = useQuery({
    queryKey: ["operations-approvers", companyId, flowId, auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, JSON.stringify(permissions)],
    enabled, staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always", refetchOnWindowFocus: "always",
    queryFn: async ({ signal }) => {
      signal.throwIfAborted();
      const { data, error } = await supabase.rpc("operations_approval_approvers" as never, { p_company: companyId, p_flow: flowId } as never)
        .setHeader("x-azienda-scheda", companyId).abortSignal(signal);
      signal.throwIfAborted();
      const result = data as unknown as { schema_version?: number; approvers?: OperationsApprover[] } | null;
      if (error || result?.schema_version !== 1 || !Array.isArray(result.approvers) || result.approvers.length > 200
        || result.approvers.some(row => !row || !uuid.test(row.id) || typeof row.name !== "string" || !row.name.trim())
        || new Set(result.approvers.map(row => row.id.toLowerCase())).size !== result.approvers.length) throw new Error("Approvatore non verificabile.");
      return result.approvers;
    },
  });
  const ready = enabled && query.isSuccess && !query.isFetching && !query.isError && !query.isPlaceholderData;
  return { ...query, ready, data: ready ? query.data : undefined };
}
