import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";

export const CRUSCOTTO_ACTIONS = { view: "can_view_cruscotto.1", filters: "can_view_cruscotto.2", detail: "can_view_cruscotto.3" } as const;

type Facts = Pick<Permissions, "canViewCruscotto" | "isAdmin" | "isLoading" | "actionPolicyInvalid">;
type Decide = (id: string, legacyAllowed: boolean) => AuthorizationResult;

/** Cruscotto economico: indicatori (.1), filtri del periodo (.2), approfondimenti che portano ad altre pagine (.3). */
export function cruscottoAuthorization(p: Facts, decide: Decide) {
  const legacy = p.canViewCruscotto || p.isAdmin;
  const ok = (id: string) => !p.isLoading && !p.actionPolicyInvalid && decide(id, legacy).allowed;
  const view = ok(CRUSCOTTO_ACTIONS.view);
  return { view, filters: view && ok(CRUSCOTTO_ACTIONS.filters), detail: view && ok(CRUSCOTTO_ACTIONS.detail) };
}
