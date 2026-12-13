import { describe, expect, it } from "vitest";
import current from "../fixtures/authorization-current-snapshots.json";
import currentDecember5 from "../fixtures/authorization-current-snapshots-20261205.json";
import { mapDbRowToPermissions } from "@/hooks/usePermissions";
import {
  ORDER_ACTIONS,
  orderAuthorization,
  canEnterOrderCreation,
  canEnterOrderEditing,
  canEnterOrderConsultation,
  canEnterOrderList,
  orderStatusAction,
} from "@/lib/authorization/orderAccess";
import type { AuthorizationResult } from "../../../shared/authorization/types";

const inherited = (_id: string, allowed: boolean): AuthorizationResult => ({
  allowed,
  reason: "legacy",
});
const permissions = () => ({
  ...mapDbRowToPermissions({
    can_view_orders: true,
    can_edit_orders: true,
    can_delete_orders: true,
  }),
  isLoading: false,
});
describe("effective company order actions", () => {
  it("blocks inherited header commands under an explicit consultation denial while creation remains independent", () => {
    const p = { ...permissions(), actionPolicy: { version: 1 as const, actions: {
      [ORDER_ACTIONS.read]: { decision: "deny" as const, scope: "company" as const },
    } } };
    expect(orderAuthorization(p, (id, legacy) => ({ allowed: id !== ORDER_ACTIONS.read && legacy, reason: "legacy" }))).toEqual({
      read: false, create: true, edit: false, archive: false, customer: false, assign: false, trash: false,
    });
    expect(canEnterOrderEditing(p)).toBe(false);
    expect(canEnterOrderCreation(p)).toBe(true);
  });
  it.each([current, currentDecember5])("finds no current edit/delete grant without independent consultation in either live cohort", (cohort) => {
    expect(cohort.cases.filter(sample => sample.expected.canEditOrders && !sample.expected.canViewOrders)).toEqual([]);
    expect(cohort.cases.filter(sample => sample.expected.canDeleteOrders && !sample.expected.canViewOrders)).toEqual([]);
  });
  it("keeps creation independent while positive header commands need consultation", () => {
    const p = {
      ...permissions(), canViewOrders: false, canEditOrders: false,
      actionPolicy: { version: 1 as const, actions: {
        [ORDER_ACTIONS.read]: { decision: "deny" as const, scope: "company" as const },
        ...Object.fromEntries([ORDER_ACTIONS.create, ORDER_ACTIONS.edit, ORDER_ACTIONS.archive, ORDER_ACTIONS.customer, ORDER_ACTIONS.assign, ORDER_ACTIONS.trash]
          .map(id => [id, { decision: "allow" as const, scope: "company" as const }])),
      } },
    };
    const decide = (id: string): AuthorizationResult => ({ allowed: id !== ORDER_ACTIONS.read, reason: "explicit-allow" });
    expect(orderAuthorization(p, decide)).toMatchObject({ read: false, create: true, edit: false, archive: false, customer: false, assign: false, trash: false });
    expect(canEnterOrderCreation(p)).toBe(true);
    expect(canEnterOrderEditing(p)).toBe(false);
    const withRead = { ...p, actionPolicy: { ...p.actionPolicy, actions: { ...p.actionPolicy.actions,
      [ORDER_ACTIONS.read]: { decision: "allow" as const, scope: "company" as const },
    } } };
    expect(orderAuthorization(withRead, () => ({ allowed: true, reason: "explicit-allow" }))).toMatchObject({ read: true, edit: true, archive: true, customer: true, assign: true, trash: true });
  });
  it("classifies closure, reopening, assistance and tied configured final positions", () => {
    const statuses = [
      { id: "open", position: 0 },
      { id: "middle", position: 1 },
      { id: "final", position: 2 },
      { id: "tied", position: 2 },
      { id: "support", position: 3, is_support_phase: true },
    ];
    expect(
      orderStatusAction(statuses, { current_status_id: "open" }, "middle"),
    ).toBe("edit");
    expect(
      orderStatusAction(statuses, { current_status_id: "middle" }, "final"),
    ).toBe("archive");
    expect(
      orderStatusAction(statuses, { current_status_id: "final" }, "open"),
    ).toBe("archive");
    expect(
      orderStatusAction(statuses, { current_status_id: "middle" }, "tied"),
    ).toBe("archive");
    expect(
      orderStatusAction(statuses, { current_status_id: "middle" }, "support"),
    ).toBe("edit");
    expect(
      orderStatusAction(statuses, { current_status_id: "support" }, "middle"),
    ).toBe("edit");
    expect(orderStatusAction(statuses, { status: "completato" }, "open")).toBe(
      "archive",
    );
    expect(
      orderStatusAction(
        statuses,
        { status: "annullato", fulfillment_status: "completed" },
        "open",
      ),
    ).toBe("edit");
  });
  it.each([current, currentDecember5])("preserves inherited order access against both independent current cohorts", (cohort) => {
    for (const sample of cohort.cases) {
      const p = {
        ...mapDbRowToPermissions(sample.permissions),
        isLoading: false,
      };
      const expected = sample.expected;
      expect(orderAuthorization(p, inherited), String(sample.sample)).toEqual({
        read: expected.canViewOrders,
        create: expected.canEditOrders && !expected.solaLettura,
        edit: expected.canEditOrders && !expected.solaLettura,
        archive: expected.canEditOrders && !expected.solaLettura,
        customer: expected.canEditOrders && !expected.solaLettura,
        assign: expected.canEditOrders && !expected.solaLettura,
        trash: expected.canDeleteOrders && !expected.solaLettura,
      });
      expect(canEnterOrderCreation(p), String(sample.sample)).toBe(
        expected.canEditOrders,
      );
      expect(canEnterOrderEditing(p), String(sample.sample)).toBe(
        expected.canEditOrders,
      );
      expect(canEnterOrderConsultation(p), String(sample.sample)).toBe(
        expected.canViewOrders,
      );
      expect(canEnterOrderList(p), String(sample.sample)).toBe(
        expected.canViewOrders || expected.canManagePurchasing,
      );
    }
  });
  it.each([current, currentDecember5])("retains view/edit/assignment for SampleAccount and all four SampleTenant accounts in both cohorts", (cohort) => {
    const cases = cohort.cases.filter((s) => s.sampleTenantAccounts > 0);
    expect(cases.reduce((n, s) => n + s.sampleTenantAccounts, 0)).toBe(4);
    for (const sample of cases) {
      const p = {
        ...mapDbRowToPermissions(sample.permissions),
        isLoading: false,
      };
      expect(orderAuthorization(p, inherited)).toMatchObject({
        read: sample.expected.canViewOrders,
        edit: sample.expected.canEditOrders,
      });
      if (sample.includesSampleAccount)
        expect(orderAuthorization(p, inherited)).toMatchObject({
          read: true,
          create: true,
          edit: true,
          customer: true,
          assign: true,
        });
    }
  });
  it("makes specific operations inherit the effective general edit denial", () => {
    const decide = (id: string, legacy: boolean): AuthorizationResult =>
      id === ORDER_ACTIONS.edit
        ? { allowed: false, reason: "explicit-deny" }
        : inherited(id, legacy);
    expect(orderAuthorization(permissions(), decide)).toMatchObject({
      edit: false,
      customer: false,
      assign: false,
      create: true,
    });
  });
  it("opens a creation-only route without promoting edit navigation", () => {
    const p = {
      ...permissions(),
      canViewOrders: false,
      canEditOrders: false,
      actionPolicy: {
        version: 1 as const,
        actions: {
          [ORDER_ACTIONS.create]: {
            decision: "allow" as const,
            scope: "company" as const,
          },
        },
      },
    };
    expect(canEnterOrderCreation(p)).toBe(true);
    expect(canEnterOrderEditing(p)).toBe(false);
    expect(canEnterOrderList(p)).toBe(true);
    expect(canEnterOrderConsultation(p)).toBe(false);
    expect(canEnterOrderCreation({ ...p, solaLettura: true })).toBe(false);
    expect(canEnterOrderCreation({ ...p, actionPolicyInvalid: true })).toBe(
      false,
    );
  });
  it("opens consultation without granting editing and keeps purchasing independent of an order denial", () => {
    const p = {
      ...permissions(),
      canViewOrders: false,
      canEditOrders: false,
      actionPolicy: {
        version: 1 as const,
        actions: {
          [ORDER_ACTIONS.read]: {
            decision: "allow" as const,
            scope: "company" as const,
          },
        },
      },
    };
    expect(canEnterOrderList(p)).toBe(true);
    expect(canEnterOrderConsultation(p)).toBe(true);
    expect(canEnterOrderEditing(p)).toBe(false);
    const denied = {
      ...p,
      actionPolicy: {
        version: 1 as const,
        actions: {
          [ORDER_ACTIONS.read]: {
            decision: "deny" as const,
            scope: "company" as const,
          },
        },
      },
    };
    expect(canEnterOrderList(denied)).toBe(false);
    expect(canEnterOrderConsultation(denied)).toBe(false);
    expect(canEnterOrderList({ ...denied, canManagePurchasing: true })).toBe(
      true,
    );
  });
  it("allows an independently verified assignment without allowing header changes", () => {
    const decide = (id: string, legacy: boolean): AuthorizationResult =>
      id === ORDER_ACTIONS.assign
        ? { allowed: true, reason: "explicit-allow" }
        : id === ORDER_ACTIONS.edit
          ? { allowed: false, reason: "explicit-deny" }
          : inherited(id, legacy);
    expect(orderAuthorization(permissions(), decide)).toMatchObject({
      edit: false,
      assign: true,
      customer: false,
    });
  });
  it("does not borrow administrator privileges from a role in another company", () => {
    const p = {
      ...permissions(),
      canViewOrders: false,
      canEditOrders: false,
      canDeleteOrders: false,
      isAdmin: false,
    };
    expect(Object.values(orderAuthorization(p, inherited))).not.toContain(true);
  });
  it("keeps readonly, malformed policies and initial grants closed", () => {
    const granted = (): AuthorizationResult => ({
      allowed: true,
      reason: "explicit-allow",
    });
    expect(
      orderAuthorization({ ...permissions(), solaLettura: true }, granted),
    ).toEqual({
      read: true,
      create: false,
      edit: false,
      archive: false,
      customer: false,
      assign: false,
      trash: false,
    });
    expect(
      Object.values(
        orderAuthorization(
          { ...permissions(), actionPolicyInvalid: true },
          granted,
        ),
      ),
    ).not.toContain(true);
    expect(
      orderAuthorization(
        {
          ...permissions(),
          actionPolicy: {
            version: 1,
            actions: {
              [ORDER_ACTIONS.edit]: { decision: "allow", scope: "company" },
            },
          },
        },
        granted,
        true,
      ).edit,
    ).toBe(false);
  });
});
