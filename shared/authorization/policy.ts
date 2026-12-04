import { AUTHORIZATION_ACTION_BY_ID } from "./catalog";
import type {
  ActionPolicy,
  ActionRule,
  AuthorizationResource,
  AuthorizationResult,
  AuthorizationScope,
  AuthorizationSubject,
} from "./types";

const decisions = new Set(["inherit", "allow", "deny"]);
const scopes = new Set<AuthorizationScope>([
  "legacy",
  "company",
  "branch",
  "assigned",
  "own",
]);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

export function parseActionPolicy(value: unknown): ActionPolicy {
  if (value === null || value === undefined) return { version: 1, actions: {} };
  if (!isObject(value) || value.version !== 1 || !isObject(value.actions)) {
    throw new Error("Configurazione delle autorizzazioni non valida.");
  }
  if (
    Object.keys(value).some((key) => key !== "version" && key !== "actions")
  ) {
    throw new Error("La configurazione contiene campi non riconosciuti.");
  }
  const entries = Object.entries(value.actions);
  if (entries.length > AUTHORIZATION_ACTION_BY_ID.size) {
    throw new Error(
      "La configurazione supera il catalogo delle autorizzazioni.",
    );
  }
  const actions: Record<string, ActionRule> = {};
  for (const [id, rule] of entries) {
    if (
      !AUTHORIZATION_ACTION_BY_ID.has(id) ||
      !isObject(rule) ||
      typeof rule.decision !== "string" ||
      !decisions.has(rule.decision) ||
      typeof rule.scope !== "string" ||
      !scopes.has(rule.scope as AuthorizationScope) ||
      Object.keys(rule).some((key) => key !== "decision" && key !== "scope")
    ) {
      throw new Error(
        "La configurazione contiene un’attività o un ambito non valido.",
      );
    }
    // Missing and inherited rules are equivalent. Keep the payload sparse.
    if (rule.decision !== "inherit")
      actions[id] = {
        decision: rule.decision as ActionRule["decision"],
        scope: rule.scope as AuthorizationScope,
      };
  }
  return { version: 1, actions };
}

/** Additive catalog releases do not disable old clients' unrelated activities. */
export function parseStoredActionPolicy(value: unknown): ActionPolicy {
  if (value === null || value === undefined) return parseActionPolicy(value);
  if (!isObject(value) || value.version !== 1 || !isObject(value.actions))
    return parseActionPolicy(value);
  return parseActionPolicy({
    ...value,
    actions: Object.fromEntries(
      Object.entries(value.actions).filter(([id]) =>
        AUTHORIZATION_ACTION_BY_ID.has(id),
      ),
    ),
  });
}

/** Additional per-action decision. It does not replace a domain's security checks. */
export function decideAction(
  actionId: string,
  policy: ActionPolicy,
  subject: AuthorizationSubject,
  resource: AuthorizationResource,
): AuthorizationResult {
  const action = AUTHORIZATION_ACTION_BY_ID.get(actionId);
  if (!action) return { allowed: false, reason: "unknown-action" };
  if (subject.blocked) return { allowed: false, reason: "blocked" };
  if (!subject.companyId || subject.companyId !== resource.companyId) {
    return { allowed: false, reason: "outside-company" };
  }
  if (!resource.domainAllowed)
    return { allowed: false, reason: "domain-constraint" };
  const rule = policy.actions[actionId];
  if (rule?.decision === "deny")
    return { allowed: false, reason: "explicit-deny" };
  // An absent rule leaves all existing authorization and scope conditions intact.
  if (!rule || rule.decision === "inherit") {
    return {
      allowed: subject.legacyAllowed && resource.legacyScopeAllowed,
      reason: "legacy",
    };
  }
  if (action.readOnlyBlocked && subject.readOnly)
    return { allowed: false, reason: "read-only" };
  switch (rule.scope) {
    case "legacy":
      return {
        allowed: resource.legacyScopeAllowed,
        reason: resource.legacyScopeAllowed
          ? "explicit-allow"
          : "outside-scope",
      };
    case "company":
      return { allowed: true, reason: "explicit-allow" };
    case "own": {
      const allowed = resource.ownerUserId === subject.userId;
      return { allowed, reason: allowed ? "explicit-allow" : "not-owned" };
    }
    case "assigned": {
      const allowed =
        resource.assignedUserIds?.includes(subject.userId) === true;
      return { allowed, reason: allowed ? "explicit-allow" : "outside-scope" };
    }
    case "branch": {
      const allowed =
        resource.assignedUserIds?.some(
          (userId) =>
            userId === subject.userId ||
            resource.branchUserIds?.includes(userId),
        ) === true;
      return { allowed, reason: allowed ? "explicit-allow" : "outside-scope" };
    }
  }
}

/** Sparse edits preserve unrelated actions, including a deny from a later edit. */
export function patchActionPolicy(
  policy: ActionPolicy,
  changes: Record<string, ActionRule>,
): ActionPolicy {
  return parseActionPolicy({
    version: 1,
    actions: { ...policy.actions, ...changes },
  });
}
