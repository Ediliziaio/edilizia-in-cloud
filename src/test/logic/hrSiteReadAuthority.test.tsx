import { renderHook, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useHrSiteAuthorization } from "@/hooks/useHrSedi";
const state = vi.hoisted(() => ({
  home: "a",
  company: "a",
  admin: false,
  edit: false,
  view: false,
  readonly: false,
  rules: {} as Record<string, "allow" | "deny">,
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({
  useEffectiveCompanyId: () => state.company,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ profile: { company_id: state.home } }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    isLoading: false,
    isAdmin: state.admin,
    canEditPersone: state.edit,
    canViewPersone: state.view,
    solaLettura: state.readonly,
    actionPolicy: {
      actions: Object.fromEntries(
        Object.entries(state.rules).map(([id, decision]) => [
          id,
          { decision, scope: "company" },
        ]),
      ),
    },
  }),
}));
vi.mock("@/contexts/ActionPermissionsContext", () => ({
  useActionPermissions: () => ({
    decide: (id: string, legacy: boolean) => ({
      allowed:
        state.rules[id] === "allow" || (state.rules[id] !== "deny" && legacy),
    }),
  }),
}));
beforeEach(() =>
  Object.assign(state, {
    home: "a",
    company: "a",
    admin: false,
    edit: false,
    view: false,
    readonly: false,
    rules: {},
  }),
);
afterEach(cleanup);
it("keeps native primary-company references without an HR module grant", () => {
  expect(renderHook(useHrSiteAuthorization).result.current.view).toBe(true);
});
it("uses the independent write surface in a secondary company without native full consultation", () => {
  state.company = "b";
  state.rules = { "trasversale.2.2": "allow" };
  expect(renderHook(useHrSiteAuthorization).result.current).toMatchObject({
    view: false,
    gps: true,
  });
});
it("preserves secondary HR editor and readonly lookups", () => {
  state.company = "b";
  state.edit = true;
  expect(renderHook(useHrSiteAuthorization).result.current.view).toBe(true);
  state.edit = false;
  state.view = true;
  state.readonly = true;
  expect(renderHook(useHrSiteAuthorization).result.current).toMatchObject({
    view: true,
    edit: false,
  });
});
it("honors an explicit full read grant or denial independently of native consultation", () => {
  state.company = "b";
  state.rules = { "trasversale.2.1": "allow" };
  expect(renderHook(useHrSiteAuthorization).result.current.view).toBe(true);
  state.company = "a";
  state.rules = { "trasversale.2.1": "deny" };
  expect(renderHook(useHrSiteAuthorization).result.current.view).toBe(false);
});
