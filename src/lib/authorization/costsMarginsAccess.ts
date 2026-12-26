import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";

export const COSTS_ACTIONS = { aggregate: "can_view_costs.1", detail: "can_view_costs.2", personnel: "can_view_costs.3" } as const;
export const MARGINS_ACTIONS = { aggregate: "can_view_margins.1", perOrder: "can_view_margins.2", detail: "can_view_margins.3" } as const;

type Facts = Pick<Permissions, "canViewCosts" | "canViewMargins" | "isLoading" | "actionPolicyInvalid">;
type Decide = (id: string, legacyAllowed: boolean) => AuthorizationResult;

/**
 * Costi e margini seguono la regola «tutte le attività o niente» dei diritti economici del server:
 * costi = aggregati + dettaglio, personale = costi + costo del personale, margini = le tre attività.
 * Il «no» vale solo qui: il permesso vecchio (e quello degli acquisti) non cambia.
 */
export function costsMarginsAuthorization(p: Facts, decide: Decide, legacyPersonnel = p.canViewCosts) {
  const ok = (id: string, legacy: boolean) => !p.isLoading && !p.actionPolicyInvalid && decide(id, legacy).allowed;
  const costs = ok(COSTS_ACTIONS.aggregate, p.canViewCosts) && ok(COSTS_ACTIONS.detail, p.canViewCosts);
  return {
    costs,
    costsAggregate: ok(COSTS_ACTIONS.aggregate, p.canViewCosts),
    personnel: costs && ok(COSTS_ACTIONS.personnel, legacyPersonnel),
    margins: ok(MARGINS_ACTIONS.aggregate, p.canViewMargins) && ok(MARGINS_ACTIONS.perOrder, p.canViewMargins) && ok(MARGINS_ACTIONS.detail, p.canViewMargins),
  };
}
