import { AUTHORIZATION_ACTION_BY_ID } from "./catalog";
import { parseActionPolicy, patchActionPolicy } from "./policy";
import type {
  ActionBinding,
  ActionPolicy,
  ActionRule,
  AuthorizationDecision,
} from "./types";

const inherited: ActionRule = { decision: "inherit", scope: "legacy" };
export const sameRule = (
  a: ActionRule | undefined,
  b: ActionRule | undefined,
) => {
  const first = a?.decision === "inherit" || !a ? inherited : a;
  const second = b?.decision === "inherit" || !b ? inherited : b;
  return first.decision === second.decision && first.scope === second.scope;
};
export function diffActionPolicies(
  before: ActionPolicy,
  after: ActionPolicy,
): Record<string, ActionRule> {
  const changes: Record<string, ActionRule> = {};
  for (const id of new Set([
    ...Object.keys(before.actions),
    ...Object.keys(after.actions),
  ])) {
    if (!sameRule(before.actions[id], after.actions[id]))
      changes[id] = after.actions[id] ?? inherited;
  }
  return changes;
}
/** Batch commands are atomic in the draft and preserve unrelated denials. */
export function editActions(
  policy: ActionPolicy,
  ids: readonly string[],
  decision: AuthorizationDecision,
  bindings: Record<string, ActionBinding>,
  scope?: ActionRule["scope"],
): ActionPolicy {
  const changes: Record<string, ActionRule> = {};
  for (const id of new Set(ids)) {
    const binding = bindings[id];
    if (!AUTHORIZATION_ACTION_BY_ID.has(id) || !binding?.ready)
      throw new Error("La selezione contiene un’attività non disponibile.");
    const selectedScope =
      decision === "inherit"
        ? "legacy"
        : (scope ?? policy.actions[id]?.scope ?? binding.scopes[0]);
    if (
      !selectedScope ||
      (decision !== "inherit" && !binding.scopes.includes(selectedScope))
    )
      throw new Error(
        "L’ambito selezionato non è disponibile per tutte le attività.",
      );
    changes[id] = { decision, scope: selectedScope };
  }
  return patchActionPolicy(policy, changes);
}
export function actionDraftFromStored(value: unknown) {
  return parseActionPolicy(value);
}

/** These commands operate from the order detail. Creation has its own form.
 * This validates deliberate changes only; opening a legacy configuration is
 * never a request to normalize or backfill its permissions. */
export const ORDER_CONSULTATION_DEPENDENTS = new Set([
  "can_view_orders.3",
  "can_view_orders.4",
  "can_view_orders.5",
  "can_view_orders.6",
  "can_delete_orders.1",
  "can_view_order_payment_status.1",
  "can_approve_variations.1",
  "can_approve_variations.2",
  "can_view_order_amounts.1",
  "can_view_order_amounts.2",
  "can_view_order_amounts.3",
]);
/** Assigned work may inherit native source access. Only an explicit denial
 * makes a new dependent grant unusable; unrelated/no-op saves stay intact. */
export function fieldDependencyIssues(
  before: ActionPolicy,
  after: ActionPolicy,
) {
  const dependencies = [
    ["trasversale.5.2", [3, 4, 5, 6, 7, 8]],
    ["trasversale.5.4", [7]],
  ] as const;
  return dependencies.flatMap(([requiredId, dependents]) =>
    consultationDependencyIssues(
      before,
      after,
      requiredId,
      dependents.map((n) => `trasversale.5.${n}`),
      undefined,
      false,
    ).map((actionId) => ({ actionId, requiredId })),
  );
}
export function variationEditIssues(
  before: ActionPolicy,
  after: ActionPolicy,
  nativeEdit: boolean | undefined,
  nativeEditChanged = false,
): string[] {
  if (nativeEdit !== false) return [];
  const readChanged = !sameRule(
    before.actions["can_view_orders.1"],
    after.actions["can_view_orders.1"],
  );
  return ["can_approve_variations.1", "can_approve_variations.2"].filter(
    (id) =>
      after.actions[id]?.decision === "allow" &&
      (nativeEditChanged ||
        readChanged ||
        !sameRule(before.actions[id], after.actions[id])),
  );
}
export function orderConsultationIssues(
  before: ActionPolicy,
  after: ActionPolicy,
  legacyRead: boolean | undefined,
  legacyReadChanged = false,
): string[] {
  return consultationDependencyIssues(
    before,
    after,
    "can_view_orders.1",
    ORDER_CONSULTATION_DEPENDENTS,
    legacyRead,
    legacyReadChanged,
  );
}
export function ledgerConsultationIssues(
  before: ActionPolicy,
  after: ActionPolicy,
  legacyRead: boolean | undefined,
  legacyReadChanged = false,
): string[] {
  return consultationDependencyIssues(
    before,
    after,
    "can_view_prima_nota.1",
    [2, 3, 4, 5].map((n) => `can_view_prima_nota.${n}`),
    legacyRead,
    legacyReadChanged,
  );
}
export function billingConsultationIssues(
  before: ActionPolicy,
  after: ActionPolicy,
  legacyRead: boolean | undefined,
  legacyReadChanged = false,
): string[] {
  return consultationDependencyIssues(
    before,
    after,
    "can_view_billing.1",
    [2, 3, 4, 5, 6, 7, 8].map((n) => `can_view_billing.${n}`),
    legacyRead,
    legacyReadChanged,
  );
}
export function marketingEmailConsultationIssues(
  before: ActionPolicy,
  after: ActionPolicy,
): string[] {
  return consultationDependencyIssues(
    before,
    after,
    "can_view_marketing_email.1",
    ["can_view_marketing_email.2", "can_view_marketing_email.3"],
    undefined,
    false,
  );
}
/** Approval and rejection concern someone else's report. Native cancellation
 * and office correction can also concern one's own report and stay independent. */
export function reportDecisionDependencyIssues(
  before: ActionPolicy,
  after: ActionPolicy,
): string[] {
  return consultationDependencyIssues(
    before,
    after,
    "can_view_giornale_lavori.5",
    ["can_view_giornale_lavori.6", "can_view_giornale_lavori.7"],
    undefined,
    false,
  );
}
function consultationDependencyIssues(
  before: ActionPolicy,
  after: ActionPolicy,
  readId: string,
  dependents: Iterable<string>,
  legacyRead: boolean | undefined,
  legacyReadChanged: boolean,
): string[] {
  const read = after.actions[readId];
  if (
    read?.decision === "allow" ||
    ((!read || read.decision === "inherit") && legacyRead !== false)
  )
    return [];
  const readChanged =
    !sameRule(before.actions[readId], read) || legacyReadChanged;
  return [...dependents].filter(
    (id) =>
      after.actions[id]?.decision === "allow" &&
      (readChanged || !sameRule(before.actions[id], after.actions[id])),
  );
}
