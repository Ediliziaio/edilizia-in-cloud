/** Shared contract for UI, edge functions and generated database catalog. */
export type AuthorizationDecision = "inherit" | "allow" | "deny";
export type AuthorizationScope =
  | "legacy"
  | "company"
  | "branch"
  | "assigned"
  | "own";

export interface ActionRule {
  decision: AuthorizationDecision;
  scope: AuthorizationScope;
}

export interface ActionPolicy {
  version: 1;
  actions: Record<string, ActionRule>;
}

export interface AuthorizationSubject {
  companyId: string;
  userId: string;
  role: string;
  blocked: boolean;
  readOnly: boolean;
  /** Existing scope checks remain authoritative, including document state. */
  legacyAllowed: boolean;
}

export interface AuthorizationResource {
  companyId: string;
  /** Immutable domain checks: source visibility, participant privacy, document state. */
  domainAllowed: boolean;
  ownerUserId?: string | null;
  assignedUserIds?: readonly string[];
  branchUserIds?: readonly string[];
  /** Evaluated by the resource's existing server contract, never from a browser claim. */
  legacyScopeAllowed: boolean;
}

export interface ActionDefinition {
  id: string;
  resource: string;
  label: string;
  area: string;
  legacyView: string | null;
  legacyEdit: string | null;
  mutation: boolean;
  readOnlyBlocked: boolean;
  legacySource?: string | null;
  scopeRule?: string | null;
}

export interface AuthorizationResult {
  allowed: boolean;
  reason:
    | "legacy"
    | "explicit-deny"
    | "outside-company"
    | "blocked"
    | "read-only"
    | "outside-scope"
    | "not-owned"
    | "unknown-action"
    | "explicit-allow"
    | "domain-constraint"
    | "unavailable-action";
}

export interface ActionBinding {
  ready: boolean;
  read_only_blocked: boolean;
  scopes: AuthorizationScope[];
  delegable?: boolean;
}
export interface AuthorizationSnapshot {
  user_id: string | null;
  blocked: boolean;
  platform_admin?: boolean;
  companies: Record<
    string,
    { policy: ActionPolicy; read_only: boolean; branch_users: string[] }
  >;
  actions: Record<string, ActionBinding>;
}
