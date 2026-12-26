import { describe, expect, it } from "vitest";
import { AUTHORIZATION_ACTIONS } from "../../../shared/authorization/catalog";
import {
  decideAction,
  parseActionPolicy,
  patchActionPolicy,
} from "../../../shared/authorization/policy";
import type {
  AuthorizationResource,
  AuthorizationSubject,
} from "../../../shared/authorization/types";

const subject: AuthorizationSubject = {
  companyId: "company-a",
  userId: "user-a",
  role: "company_staff",
  blocked: false,
  readOnly: false,
  legacyAllowed: true,
};
const resource: AuthorizationResource = {
  companyId: "company-a",
  domainAllowed: true,
  legacyScopeAllowed: true,
};
const read = "can_view_orders.1",
  edit = "can_view_orders.3";

describe("per-action authorization preserves existing work", () => {
  it("keeps every existing allow and deny when the policy is absent", () => {
    for (const action of AUTHORIZATION_ACTIONS)
      for (const allowed of [false, true])
        for (const scope of [false, true])
          for (const readOnly of [false, true]) {
            expect(
              decideAction(
                action.id,
                parseActionPolicy(null),
                { ...subject, legacyAllowed: allowed, readOnly },
                { ...resource, legacyScopeAllowed: scope },
              ).allowed,
            ).toBe(allowed && scope);
          }
  });
  it("does not grant another company, including for a global admin role", () => {
    expect(
      decideAction(
        read,
        parseActionPolicy({
          version: 1,
          actions: { [read]: { decision: "allow", scope: "company" } },
        }),
        { ...subject, role: "company_admin" },
        { ...resource, companyId: "company-b" },
      ).allowed,
    ).toBe(false);
  });
  it("keeps blocked accounts and read-only mutations blocked", () => {
    const policy = parseActionPolicy({
      version: 1,
      actions: { [edit]: { decision: "allow", scope: "company" } },
    });
    expect(
      decideAction(edit, policy, { ...subject, blocked: true }, resource)
        .allowed,
    ).toBe(false);
    expect(
      decideAction(edit, policy, { ...subject, readOnly: true }, resource)
        .allowed,
    ).toBe(false);
  });
  it("allows reads without enabling edits", () => {
    const policy = parseActionPolicy({
      version: 1,
      actions: {
        [read]: { decision: "allow", scope: "company" },
        [edit]: { decision: "deny", scope: "company" },
      },
    });
    expect(decideAction(read, policy, subject, resource).allowed).toBe(true);
    expect(decideAction(edit, policy, subject, resource).allowed).toBe(false);
  });
  it("never overrides document state or private-source constraints", () => {
    const policy = parseActionPolicy({
      version: 1,
      actions: { [edit]: { decision: "allow", scope: "company" } },
    });
    expect(
      decideAction(edit, policy, subject, {
        ...resource,
        domainAllowed: false,
      }),
    ).toEqual({ allowed: false, reason: "domain-constraint" });
  });
  it("keeps personal communication and training independent from business read-only mode", () => {
    for (const id of ["chat_team.3", "silvio_interno.2", "email_caselle.2",'email_operativa.4','email_operativa.5','email_operativa.6','email_operativa.7','email_operativa.8','email_operativa.9','email_operativa.11']) {
      const policy = parseActionPolicy({
        version: 1,
        actions: { [id]: { decision: "allow", scope: "own" } },
      });
      expect(
        decideAction(
          id,
          policy,
          { ...subject, readOnly: true },
          { ...resource, ownerUserId: subject.userId },
        ).allowed,
      ).toBe(true);
    }
  });
  it("limits assigned, own and branch resources independently", () => {
    for (const scope of ["own", "assigned", "branch"]) {
      const policy = parseActionPolicy({
        version: 1,
        actions: { [read]: { decision: "allow", scope } },
      });
      expect(decideAction(read, policy, subject, resource).allowed).toBe(false);
      expect(
        decideAction(read, policy, subject, {
          ...resource,
          ownerUserId: subject.userId,
          assignedUserIds: [subject.userId],
        }).allowed,
      ).toBe(true);
    }
    const policy = parseActionPolicy({
      version: 1,
      actions: { [read]: { decision: "allow", scope: "branch" } },
    });
    expect(
      decideAction(read, policy, subject, {
        ...resource,
        assignedUserIds: ["colleague"],
        branchUserIds: ["colleague"],
      }).allowed,
    ).toBe(true);
  });
  it("rejects unknown actions, forged fields and invalid scopes", () => {
    const invalidValues: unknown[] = [
      false,
      [],
      { version: 2, actions: {} },
      {
        version: 1,
        actions: { unknown: { decision: "allow", scope: "company" } },
      },
      {
        version: 1,
        actions: { [read]: { decision: "allow", scope: "all-companies" } },
      },
    ];
    for (const value of invalidValues)
      expect(() => parseActionPolicy(value)).toThrow();
    expect(
      decideAction("unknown", parseActionPolicy(null), subject, resource)
        .allowed,
    ).toBe(false);
  });
  it("restores inheritance without removing unrelated explicit denials", () => {
    const policy = parseActionPolicy({
      version: 1,
      actions: {
        [read]: { decision: "deny", scope: "company" },
        [edit]: { decision: "deny", scope: "company" },
      },
    });
    const next = patchActionPolicy(policy, {
      [read]: { decision: "inherit", scope: "legacy" },
    });
    expect(next.actions[read]).toBeUndefined();
    expect(next.actions[edit].decision).toBe("deny");
  });
});
