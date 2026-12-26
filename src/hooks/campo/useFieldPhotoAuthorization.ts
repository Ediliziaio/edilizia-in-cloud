import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { fetchFieldPhotoPermissions } from "@/lib/authorization/fieldPhotoAccess";

export function useFieldPhotoAuthorization(phaseIds: readonly string[]) {
  const { user, profile, effectiveCompany } = useAuth();
  const permissions = usePermissions();
  const company = effectiveCompany?.id ?? profile?.company_id;
  const rule = permissions.actionPolicy?.actions["trasversale.5.6"];
  const explicit = !permissions.isAdmin && !!rule && rule.decision !== "inherit";
  const ids = [...new Set(phaseIds)].sort();
  const check = useQuery({
    queryKey: ["field-photo-authorization", user?.id, company, permissions.actionPermissionsRevision, permissions.actionPolicy, ids],
    enabled: explicit && rule?.decision === "allow" && !permissions.actionPolicyInvalid && !!user?.id && !!company && ids.length > 0,
    queryFn: ({ signal }) => fetchFieldPhotoPermissions(company!, user!.id, ids, signal),
    staleTime: 30_000, refetchOnWindowFocus: false, retry: false,
  });
  return {
    allowed: (id: string) => !permissions.actionPolicyInvalid && (!explicit || (rule?.decision === "allow" && !check.isError && check.data?.[id] === true)),
    checking: explicit && rule?.decision === "allow" && check.isPending,
    unavailable: explicit && rule?.decision === "allow" && check.isError,
    retry: check.refetch,
  };
}
