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
