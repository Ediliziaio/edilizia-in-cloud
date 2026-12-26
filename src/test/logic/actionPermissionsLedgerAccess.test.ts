import { describe, expect, it } from "vitest";
import current from "../fixtures/authorization-current-snapshots.json";
import currentDecember5 from "../fixtures/authorization-current-snapshots-20261205.json";
import { mapDbRowToPermissions } from "@/hooks/usePermissions";
import {
  canEnterLedger,
  ledgerAuthorization,
  LEDGER_ACTIONS,
} from "@/lib/authorization/ledgerAccess";
import type { AuthorizationResult } from "../../../shared/authorization/types";

const inherited = (_id: string, allowed: boolean): AuthorizationResult => ({
  allowed,
  reason: "legacy",
});
const base = () => ({
  ...mapDbRowToPermissions({ can_view_prima_nota: true }),
  isAdmin: false,
  isLoading: false,
});
describe("effective company ledger actions", () => {
  it("preserves every existing ledger capability in all 118 company configurations", () => {
    for (const sample of [...current.cases, ...currentDecember5.cases]) {
      const p = {
        ...mapDbRowToPermissions(sample.permissions),
        isAdmin: false,
        isLoading: false,
      };
      expect(
        ledgerAuthorization(p, inherited),
        `company shape ${sample.sample}`,
      ).toEqual({
        read: p.canViewPrimaNota,
        create: p.canViewPrimaNota && !p.solaLettura,
        edit: p.canViewPrimaNota && !p.solaLettura,
        reverse: false,
        remove: false,
      });
      expect(canEnterLedger(p)).toBe(p.canViewPrimaNota);
      if (sample.includesSampleAccount)
        expect(ledgerAuthorization(p, inherited)).toMatchObject({
          read: false,
          create: false,
          edit: false,
        });
    }
  });
  it("preserves administrator deletion, keeping read-only users out of mutations", () => {
    expect(
      ledgerAuthorization({ ...base(), isAdmin: true }, inherited),
    ).toMatchObject({ remove: true, reverse: true });
    expect(
      ledgerAuthorization(
        { ...base(), isAdmin: true, solaLettura: true },
        inherited,
      ),
    ).toEqual({
      read: true,
      create: false,
      edit: false,
      remove: false,
      reverse: false,
    });
  });
  it("distinguishes editing, deletion and reversal without changing other decisions", () => {
    const decide = (id: string, legacy: boolean): AuthorizationResult =>
      id === LEDGER_ACTIONS.edit
        ? { allowed: false, reason: "explicit-deny" }
        : id === LEDGER_ACTIONS.remove
          ? { allowed: true, reason: "explicit-allow" }
          : inherited(id, legacy);
    expect(ledgerAuthorization(base(), decide)).toEqual({
      read: true,
      create: true,
      edit: false,
      remove: true,
      reverse: false,
    });
  });
  it("requires consultation for operations on visible rows and verifies positive grants", () => {
    const p = {
      ...base(),
      canViewPrimaNota: false,
      actionPolicy: {
        version: 1 as const,
        actions: {
          [LEDGER_ACTIONS.read]: {
            decision: "allow" as const,
            scope: "company" as const,
          },
        },
      },
    };
    expect(canEnterLedger(p)).toBe(true);
    const allow = (): AuthorizationResult => ({
      allowed: true,
      reason: "explicit-allow",
    });
    expect(ledgerAuthorization(p, allow, true).read).toBe(false);
    expect(ledgerAuthorization(p, allow, false).read).toBe(true);
    expect(
      ledgerAuthorization({ ...p, actionPolicyInvalid: true }, allow).read,
    ).toBe(false);
    expect(
      ledgerAuthorization({ ...base(), isLoading: true }, inherited).read,
    ).toBe(false);
    const deny = (id: string, legacy: boolean): AuthorizationResult =>
      id === LEDGER_ACTIONS.read
        ? { allowed: false, reason: "explicit-deny" }
        : inherited(id, legacy);
    expect(ledgerAuthorization(base(), deny)).toEqual({
      read: false,
      create: false,
      edit: false,
      reverse: false,
      remove: false,
    });
  });
});
