import { describe, expect, it } from "vitest";
import previous from "../fixtures/authorization-current-snapshots.json";
import refreshed from "../fixtures/authorization-current-snapshots-20261205.json";
import { mapDbRowToPermissions } from "@/hooks/usePermissions";
import {
  baselinePermissions,
  baselineDetailedModeChanges,
  previewBaseline,
  patchBaseline,
} from "@/lib/authorization/baselineEditor";

/** Expected values come from the pinned pre-change mapper, evaluated against
 * a new anonymized read-only cohort. No customer writes or UI impersonation. */
describe.each([
  { day: "4 December", current: previous, rows: 247, shapes: 118 },
  { day: "5 December", current: refreshed, rows: 250, shapes: 120 },
])(
  "current permission compatibility, read-only cohort $day",
  ({ current, rows, shapes }) => {
    it("matches every existing capability for the fresh multi-company shapes", () => {
      expect(current.provenance.permissionRows).toBe(rows);
      expect(current.provenance.companies).toBe(39);
      expect(current.cases).toHaveLength(shapes);
      expect(current.cases.reduce((n, row) => n + row.accounts, 0)).toBe(rows);
      for (const sample of current.cases) {
        expect(Object.keys(sample.expected)).toHaveLength(115);
        expect(
          mapDbRowToPermissions(sample.permissions),
          `current shape ${sample.sample}`,
        ).toEqual(sample.expected);
        expect(
          mapDbRowToPermissions({
            ...sample.permissions,
            action_permissions: null,
            action_permissions_revision: 0,
          }),
        ).toEqual(sample.expected);
        expect(patchBaseline(sample.permissions, {}, {})).toEqual({});
      }
    });
    it("can distinguish view/edit without changing any effective existing capability", () => {
      for (const sample of current.cases) {
        const next = previewBaseline(
          sample.permissions,
          baselineDetailedModeChanges(
            baselinePermissions(sample.permissions),
            true,
          ),
        );
        expect(
          mapDbRowToPermissions({ ...next }),
          `detailed-mode shape ${sample.sample}`,
        ).toEqual(sample.expected);
      }
    });
    it("preserves all four Vulcano staff configurations, including the field-only account", () => {
      const vulcano = current.cases.filter((row) => row.vulcanoAccounts > 0);
      expect(vulcano.reduce((n, row) => n + row.vulcanoAccounts, 0)).toBe(4);
      for (const sample of vulcano)
        expect(mapDbRowToPermissions(sample.permissions)).toEqual(
          sample.expected,
        );
      expect(
        vulcano.filter(
          (row) => row.expected.canViewOrders && row.expected.canEditOrders,
        ),
      ).toHaveLength(3);
      expect(
        vulcano.some(
          (row) =>
            row.roles.includes("employee") &&
            !row.expected.canViewOrders &&
            !row.expected.canEditOrders,
        ),
      ).toBe(true);
    });
    it("preserves Federica viewing/editing and derived purchase costs without rewriting her raw cost permission", () => {
      const federica = current.cases.filter((row) => row.includesFederica);
      expect(federica).toHaveLength(1);
      const sample = federica[0],
        before = JSON.stringify(sample.permissions),
        mapped = mapDbRowToPermissions(sample.permissions);
      expect(mapped).toMatchObject({
        canViewOrders: true,
        canEditOrders: true,
        canViewBilling: true,
        canManagePayments: true,
        canViewMarketingEmail: true,
        canManagePurchasing: true,
        canViewCosts: true,
      });
      expect(sample.permissions.can_view_costs).toBe(false);
      expect(sample.permissions.can_manage_purchasing).toBe(true);
      expect(patchBaseline(sample.permissions, {}, {})).toEqual({});
      expect(JSON.stringify(sample.permissions)).toBe(before);
    });
  },
);
