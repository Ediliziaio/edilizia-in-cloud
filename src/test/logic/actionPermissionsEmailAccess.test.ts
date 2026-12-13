import { describe, expect, it } from "vitest";
import current from "../fixtures/authorization-current-snapshots.json";
import { mapDbRowToPermissions } from "@/hooks/usePermissions";
import {
  canEnterEmail,
  canEnterEmailConfirmations,
  EMAIL_ACTIONS,
  emailAuthorization,
} from "@/lib/authorization/emailAccess";
import type { AuthorizationResult } from "../../../shared/authorization/types";
const inherited = (_id: string, allowed: boolean): AuthorizationResult => ({
  allowed,
  reason: "legacy",
});
const base = () => ({
  ...mapDbRowToPermissions({ can_view_marketing_email: true }),
  isLoading: false,
  isAdmin: false,
});
describe("effective company mailbox actions", () => {
  it("retains every inherited email capability in all 118 current company configurations", () => {
    for (const sample of current.cases) {
      const p = {
        ...mapDbRowToPermissions(sample.permissions),
        isLoading: false,
        isAdmin: false,
      };
      const access = emailAuthorization(p, inherited);
      for (const name of Object.keys(EMAIL_ACTIONS) as Array<
        keyof typeof EMAIL_ACTIONS
      >)
        expect(access[name], `${sample.sample}: ${name}`).toBe(
          p.canViewMarketingEmail &&
            (name !== "confirmDocument" || !p.solaLettura),
        );
      expect(canEnterEmail(p)).toBe(p.canViewMarketingEmail);
      if (sample.includesSampleAccount)
        expect(access).toMatchObject({
          read: true,
          messages: true,
          draft: true,
          send: true,
          reply: true,
        });
    }
  });
  it("keeps personal mail writable when company financial actions are read-only", () => {
    expect(
      emailAuthorization({ ...base(), solaLettura: true }, inherited),
    ).toMatchObject({
      read: true,
      messages: true,
      draft: true,
      send: true,
      reply: true,
      sync: true,
      confirmDocument: false,
    });
  });
  it("keeps the existing proposal reader reachable when confirmation writes are denied", () => {
    const policy = {
      version: 1 as const,
      actions: {
        [EMAIL_ACTIONS.confirmDocument]: {
          decision: "deny" as const,
          scope: "company" as const,
        },
      },
    };
    expect(
      canEnterEmailConfirmations({ ...base(), actionPolicy: policy }),
    ).toBe(true);
    expect(
      canEnterEmailConfirmations({
        ...base(),
        canViewMarketingEmail: false,
        actionPolicy: policy,
      }),
    ).toBe(false);
    expect(
      canEnterEmailConfirmations({
        ...base(),
        actionPolicy: policy,
        actionPolicyInvalid: true,
      }),
    ).toBe(false);
  });
  it("keeps draft, delivery, flags and archive decisions independent", () => {
    const decide = (id: string, legacy: boolean): AuthorizationResult =>
      [EMAIL_ACTIONS.send, EMAIL_ACTIONS.archive].includes(
        id as typeof EMAIL_ACTIONS.send,
      )
        ? { allowed: false, reason: "explicit-deny" }
        : inherited(id, legacy);
    expect(emailAuthorization(base(), decide)).toMatchObject({
      read: true,
      draft: true,
      send: false,
      file: true,
      archive: false,
    });
  });
  it("verifies a positive grant before opening an otherwise unavailable workspace", () => {
    const p = {
      ...base(),
      canViewMarketingEmail: false,
      actionPolicy: {
        version: 1 as const,
        actions: {
          [EMAIL_ACTIONS.read]: {
            decision: "allow" as const,
            scope: "own" as const,
          },
        },
      },
    };
    expect(canEnterEmail(p)).toBe(true);
    const positive = (): AuthorizationResult => ({
      allowed: true,
      reason: "explicit-allow",
    });
    expect(emailAuthorization(p, positive, true).read).toBe(false);
    expect(emailAuthorization(p, positive, false).read).toBe(true);
    expect(
      emailAuthorization({ ...p, actionPolicyInvalid: true }, positive, false)
        .read,
    ).toBe(false);
  });
});
