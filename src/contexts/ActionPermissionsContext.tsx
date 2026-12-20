import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Permissions } from "@/hooks/usePermissions";
import {
  fetchAuthorizationSnapshot,
  fetchAuthorizationPreview,
} from "@/lib/authorization/api";
import { AUTHORIZATION_ACTION_BY_ID } from "../../shared/authorization/catalog";
import { decideFromSnapshot } from "../../shared/authorization/snapshot";
import { isTemporarySnapshotError } from "@/lib/authorization/snapshotError";
import type {
  AuthorizationResource,
  AuthorizationResult,
} from "../../shared/authorization/types";

export type ActionContextResource = Partial<
  Omit<AuthorizationResource, "companyId">
>;
interface ActionPermissionContextValue {
  /** Initial positive-grant verification only; focus revalidation keeps UI. */
  loading?: boolean;
  decide: (
    id: string,
    legacyAllowed: boolean,
    resource?: ActionContextResource,
  ) => AuthorizationResult;
}
const legacyDecision = (
  id: string,
  allowed: boolean,
  resource: ActionContextResource = {},
): AuthorizationResult => ({
  allowed:
    AUTHORIZATION_ACTION_BY_ID.has(id) &&
    allowed &&
    resource.domainAllowed !== false &&
    resource.legacyScopeAllowed !== false,
  reason: AUTHORIZATION_ACTION_BY_ID.has(id) ? "legacy" : "unknown-action",
});
const Context = createContext<ActionPermissionContextValue>({
  loading: false,
  decide: legacyDecision,
});

/** One cache consumer per company layout. Unchanged users make no new request. */
export function ActionPermissionsProvider({
  children,
  permissions,
  companyId,
  userId,
  previewUserId,
}: {
  children: ReactNode;
  permissions: Pick<
    Permissions,
    "actionPolicy" | "actionPolicyInvalid" | "actionPermissionsRevision"
  > &
    Partial<Pick<Permissions, "isAdmin">>;
  companyId: string | null;
  userId: string | null;
  previewUserId?: string | null;
}) {
  const hasRules =
    !permissions.isAdmin &&
    permissions.actionPolicy !== undefined &&
    Object.values(permissions.actionPolicy.actions).some(
      (rule) => rule.decision === "allow",
    );
  const query = useQuery({
    queryKey: [
      "authorization-snapshot",
      userId,
      companyId,
      previewUserId ?? null,
      permissions.actionPermissionsRevision ?? 0,
    ],
    enabled:
      hasRules && !!companyId && !!userId && !permissions.actionPolicyInvalid,
    queryFn: ({ signal }) =>
      previewUserId
        ? fetchAuthorizationPreview(companyId!, previewUserId, signal)
        : fetchAuthorizationSnapshot(signal),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    gcTime: 5 * 60_000,
    retry: (count, error) => count < 1 && isTemporarySnapshotError(error),
  });
  const value = useMemo<ActionPermissionContextValue>(
    () => ({
      loading:
        hasRules &&
        !!companyId &&
        !!userId &&
        !permissions.actionPolicyInvalid &&
        query.isPending,
      decide: (id, legacyAllowed, resource = {}) => {
        if (resource.domainAllowed === false)
          return { allowed: false, reason: "domain-constraint" };
        if (permissions.isAdmin)
          return legacyDecision(id, legacyAllowed, resource);
        if (permissions.actionPolicyInvalid)
          return { allowed: false, reason: "unavailable-action" };
        const rule = permissions.actionPolicy?.actions[id];
        if (!rule || rule.decision === "inherit")
          return legacyDecision(id, legacyAllowed, resource);
        if (rule.decision === "deny")
          return { allowed: false, reason: "explicit-deny" };
        // Una concessione positiva vale solo per la persona verificata, anche in anteprima.
        if (!companyId || !userId || !query.data || query.data.user_id !== (previewUserId ?? userId))
          return { allowed: false, reason: "unavailable-action" };
        // A temporary background failure must not unmount an authorized page
        // and erase its draft. Keep only the already verified read; writes
        // pause and the server independently verifies each subsequent request.
        if (
          query.isError &&
          (AUTHORIZATION_ACTION_BY_ID.get(id)?.mutation !== false ||
            !isTemporarySnapshotError(query.error))
        )
          return { allowed: false, reason: "unavailable-action" };
        return decideFromSnapshot(
          query.data,
          id,
          {
            companyId,
            domainAllowed: true,
            legacyScopeAllowed: true,
            ...resource,
          },
          legacyAllowed,
        );
      },
    }),
    [
      permissions.actionPolicy,
      permissions.isAdmin,
      permissions.actionPolicyInvalid,
      companyId,
      query.data,
      query.isError,
      query.error,
      query.isPending,
      hasRules,
      userId,
      previewUserId,
    ],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useActionPermissions = () => useContext(Context);
