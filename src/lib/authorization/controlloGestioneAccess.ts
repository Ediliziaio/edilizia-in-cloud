import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";

export const CG_ACTIONS = {
  incomeStatement: "can_view_controllo_gestione.1",
  kpi: "can_view_controllo_gestione.2",
  detail: "can_view_controllo_gestione.3",
} as const;

export type CgTab =
  | "dash" | "ce" | "sp" | "cashflow" | "pfn" | "commesse" | "prodotti"
  | "budget" | "indici" | "health" | "piano" | "rating" | "pdf" | "config";

/** Quale attività serve a ogni scheda (stessa mappa delle funzioni cg_* sul server).
 * Il «no» vale solo qui dentro: le tabelle condivise con costi e tesoreria non cambiano. */
const TAB_ACTIONS: Record<CgTab, readonly (keyof typeof CG_ACTIONS)[] | "any"> = {
  dash: "any",
  ce: ["incomeStatement"],
  sp: ["incomeStatement"],
  cashflow: ["kpi"],
  pfn: ["kpi"],
  budget: ["kpi"],
  indici: ["kpi"],
  health: ["kpi"],
  piano: ["kpi"],
  rating: ["kpi"],
  commesse: ["detail"],
  pdf: ["incomeStatement", "kpi", "detail"],
  prodotti: "any",
  config: "any",
};

export function controlloGestioneAuthorization(
  p: Pick<Permissions, "canViewControlloGestione" | "isLoading" | "actionPolicyInvalid">,
  decide: (id: string, legacyAllowed: boolean) => AuthorizationResult,
) {
  const allowed = (id: string) =>
    !p.isLoading && !p.actionPolicyInvalid && decide(id, p.canViewControlloGestione).allowed;
  const rights = {
    incomeStatement: allowed(CG_ACTIONS.incomeStatement),
    kpi: allowed(CG_ACTIONS.kpi),
    detail: allowed(CG_ACTIONS.detail),
  };
  const any = rights.incomeStatement || rights.kpi || rights.detail;
  const tab = (name: CgTab): boolean => {
    const need = TAB_ACTIONS[name];
    return need === "any" ? any : need.every((k) => rights[k]);
  };
  return { ...rights, any, tab };
}
