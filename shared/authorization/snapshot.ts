import { AUTHORIZATION_ACTION_BY_ID } from "./catalog";
import {
  decideAction,
  parseActionPolicy,
  parseStoredActionPolicy,
} from "./policy";
import type {
  AuthorizationResource,
  AuthorizationResult,
  AuthorizationScope,
  AuthorizationSnapshot,
} from "./types";

const scopes = new Set(["legacy", "company", "branch", "assigned", "own"]);
export const isPlainRecord = (
  value: unknown,
): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);
export function parseAuthorizationSnapshot(
  value: unknown,
): AuthorizationSnapshot {
  if (
    !isPlainRecord(value) ||
    typeof value.blocked !== "boolean" ||
    (value.user_id !== null && typeof value.user_id !== "string") ||
    !isPlainRecord(value.companies) ||
    !isPlainRecord(value.actions)
  )
    throw new Error("Risposta delle autorizzazioni non valida.");
  const companies: AuthorizationSnapshot["companies"] = {};
  const actions: AuthorizationSnapshot["actions"] = {};
  for (const [companyId, company] of Object.entries(value.companies)) {
    if (
      !isPlainRecord(company) ||
      typeof company.read_only !== "boolean" ||
      !Array.isArray(company.branch_users) ||
      company.branch_users.some((user) => typeof user !== "string")
    )
      throw new Error("Ambito delle autorizzazioni non valido.");
    companies[companyId] = {
      policy: parseStoredActionPolicy(company.policy),
      read_only: company.read_only,
      branch_users: company.branch_users as string[],
    };
  }
  for (const [id, binding] of Object.entries(value.actions)) {
    if (!AUTHORIZATION_ACTION_BY_ID.has(id)) continue;
    if (
      !isPlainRecord(binding) ||
      typeof binding.ready !== "boolean" ||
      typeof binding.read_only_blocked !== "boolean" ||
      !Array.isArray(binding.scopes) ||
      binding.scopes.some(
        (scope) => typeof scope !== "string" || !scopes.has(scope),
      )
    )
      throw new Error("Contratto delle autorizzazioni non valido.");
    actions[id] = {
      ready: binding.ready,
      read_only_blocked: binding.read_only_blocked,
      scopes: binding.scopes as AuthorizationScope[],
      ...(binding.delegable === true ? { delegable: true } : {}),
    };
  }
  return {
    user_id: value.user_id as string | null,
    blocked: value.blocked,
    platform_admin: value.platform_admin === true,
    companies,
    actions,
  };
}

/** Server snapshot + trusted UI resource context; the database rechecks every operation. */
export function decideFromSnapshot(
  snapshot: AuthorizationSnapshot,
  id: string,
  resource: AuthorizationResource,
  legacyAllowed: boolean,
): AuthorizationResult {
  const binding = snapshot.actions[id];
  if (!binding) return { allowed: false, reason: "unknown-action" };
  if (snapshot.blocked || !snapshot.user_id)
    return { allowed: false, reason: "blocked" };
  const company =
    snapshot.companies[resource.companyId] ??
    (snapshot.platform_admin
      ? { policy: parseActionPolicy(null), read_only: false, branch_users: [] }
      : undefined);
  if (!company) return { allowed: false, reason: "outside-company" };
  if (!resource.domainAllowed)
    return { allowed: false, reason: "domain-constraint" };
  const rule = company.policy.actions[id];
  if (rule?.decision === "allow") {
    if (!binding.ready) return { allowed: false, reason: "unavailable-action" };
    if (binding.read_only_blocked && company.read_only)
      return { allowed: false, reason: "read-only" };
    if (!binding.scopes.includes(rule.scope))
      return { allowed: false, reason: "outside-scope" };
  }
  return decideAction(
    id,
    company.policy,
    {
      companyId: resource.companyId,
      userId: snapshot.user_id,
      role: "server-context",
      blocked: false,
      readOnly: company.read_only,
      legacyAllowed,
    },
    { ...resource, branchUserIds: company.branch_users },
  );
}
