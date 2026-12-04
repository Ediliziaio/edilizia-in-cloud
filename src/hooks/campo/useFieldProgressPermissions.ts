import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { fetchAuthorizationFieldProgressPermissions } from "@/lib/authorization/api";

/** One scope explanation per batch, never a request per rendered control.
 * It affects progress controls only; the form and its local draft stay mounted. */
export function useFieldProgressPermissions(
  orderId: string | undefined,
  phaseIds: readonly string[],
) {
  const { user, profile, effectiveCompany } = useAuth();
  const permissions = usePermissions();
  const companyId = effectiveCompany?.id ?? profile?.company_id ?? null;
  const rule = permissions.actionPolicy?.actions["trasversale.5.5"];
  const hasRule =
    !permissions.isAdmin && rule !== undefined && rule.decision !== "inherit";
  const ids = [...new Set(phaseIds)].sort();
  const query = useQuery({
    queryKey: [
      "field-progress-permissions",
      user?.id,
      companyId,
      orderId,
      permissions.actionPermissionsRevision ?? 0,
      permissions.actionPolicy,
      ids,
    ],
    enabled:
      hasRule &&
      !!user?.id &&
      !!companyId &&
      !!orderId &&
      !permissions.actionPolicyInvalid,
    queryFn: ({ signal }) =>
      fetchAuthorizationFieldProgressPermissions(
        companyId!,
        orderId!,
        user!.id,
        ids,
        signal,
      ),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const receipt = query.isError ? undefined : query.data;
  const guardRequired =
    permissions.actionPolicyInvalid === true ||
    (hasRule && receipt?.mode !== "inherit");
  const phaseAllowed = (id: string, legacyAllowed: boolean) =>
    guardRequired ? receipt?.phases[id] === true : legacyAllowed;
  const orderAllowed = (legacyAllowed: boolean) =>
    guardRequired ? receipt?.orderProgress === true : legacyAllowed;
  return {
    guardRequired,
    phaseAllowed,
    orderAllowed,
    defaultPercentage: (id: string, current: number) =>
      guardRequired && !phaseAllowed(id, false) ? 0 : current,
    unavailable: guardRequired && !receipt,
    checking: hasRule && query.isPending,
    retry: query.refetch,
  };
}
