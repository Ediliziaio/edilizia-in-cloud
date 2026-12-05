import { expect, it } from "vitest";
import {
  canEnterConversations,
  canEnterLocale,
  landingURL,
} from "@/lib/authorization/whatsappNavigation";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
import current from "../fixtures/authorization-current-snapshots.json";
import today from "../fixtures/authorization-current-snapshots-20261205.json";

const base = (): Permissions => ({
  ...mapDbRowToPermissions({ permessi_dettagliati: true }),
  isAdmin: false,
  isLoading: false,
  canViewMarketingWhatsapp: false,
});
function grant(n: number, readonly = false) {
  const p = base();
  p.solaLettura = readonly;
  p.actionPolicy = {
    version: 1,
    actions: {
      [`can_view_marketing_whatsapp.${n}`]: {
        decision: "allow",
        scope: "company",
      },
    },
  };
  return p;
}

it("retains coarse frames and original landing for both independent native cohorts", () => {
  for (const cohort of [current, today]) {
    for (const sample of cohort.cases) {
      const p = {
        ...mapDbRowToPermissions(sample.permissions),
        isAdmin: false,
        isLoading: false,
      };
      const native = sample.expected.canViewMarketingWhatsapp;
      expect(p.canViewMarketingWhatsapp).toBe(native);
      expect(canEnterConversations(p)).toBe(native);
      expect(canEnterLocale(p)).toBe(native);
      expect(landingURL(p)).toBe(native ? "/azienda/whatsapp" : undefined);
    }
  }
});

it.each([false, true])(
  "2-only has its finite Meta/Locale composer, readonly=%s",
  (readonly) => {
    const p = grant(2, readonly);
    expect(canEnterConversations(p)).toBe(true);
    expect(canEnterLocale(p)).toBe(false);
    expect(landingURL(p)).toBe("/azienda/whatsapp/conversazioni");
  },
);

it.each([false, true])(
  "read1 enters only the actual conversation sources, readonly=%s",
  (readonly) => {
    const p = grant(1, readonly);
    expect(canEnterConversations(p)).toBe(true);
    expect(canEnterLocale(p)).toBe(true);
    expect(landingURL(p)).toBe("/azienda/whatsapp/conversazioni");
  },
);

it.each(
  [
    [3, "/azienda/whatsapp-locale?tab=invii"],
    [4, "/azienda/whatsapp-locale?tab=numeri"],
  ] as const,
)(
  "%i-only lands on its Locale source without a conversation grant",
  (n, url) => {
    for (const readonly of [false, true]) {
      const p = grant(n, readonly);
      expect(canEnterConversations(p)).toBe(false);
      expect(canEnterLocale(p)).toBe(true);
      expect(landingURL(p)).toBe(url);
    }
  },
);

it("temporary refresh/loading metadata cannot revoke a valid stored source entry", () => {
  const p = { ...grant(3, true), isLoading: true, loadError: "temporary503" };
  expect(canEnterLocale(p)).toBe(true);
  expect(landingURL(p)).toBe("/azienda/whatsapp-locale?tab=invii");
});

it("does not promote generic CRM, marketing aggregates or integration permissions", () => {
  const p = {
    ...base(),
    canViewMarketing: true,
    canViewMarketingContacts: true,
    canViewMarketingOpportunities: true,
    canViewCompanyWhatsappInbox: true,
    canSendCompanyWhatsapp: true,
    canEditSettingsIntegrations: true,
  };
  expect(canEnterConversations(p)).toBe(false);
  expect(canEnterLocale(p)).toBe(false);
  expect(landingURL(p)).toBeUndefined();
});

it("denying one leaf cannot remove another leaf's source", () => {
  const p = grant(3);
  p.actionPolicy!.actions["can_view_marketing_whatsapp.1"] = {
    decision: "deny",
    scope: "company",
  };
  p.actionPolicy!.actions["can_view_marketing_whatsapp.2"] = {
    decision: "deny",
    scope: "company",
  };
  expect(canEnterConversations(p)).toBe(false);
  expect(canEnterLocale(p)).toBe(true);
  expect(landingURL(p)).toBe("/azienda/whatsapp-locale?tab=invii");
});

it("native coarse destination survives mutation denials", () => {
  const p = base();
  p.canViewMarketingWhatsapp = true;
  p.actionPolicy = {
    version: 1,
    actions: Object.fromEntries([1, 2, 3, 4].map((n) => [
      "can_view_marketing_whatsapp." + n,
      { decision: "deny" as const, scope: "company" as const },
    ])),
  };
  expect(canEnterConversations(p)).toBe(true);
  expect(canEnterLocale(p)).toBe(true);
  expect(landingURL(p)).toBe("/azienda/whatsapp");
});

it("ignores saved operational grants for administrators lacking native coarse access", () => {
  const p = { ...grant(4), isAdmin: true };
  expect(canEnterLocale(p)).toBe(false);
  expect(landingURL(p)).toBeUndefined();
});

it("invalid stored policies and unsupported grant scopes provide no entry hint", () => {
  const p = grant(2);
  p.actionPolicyInvalid = true;
  expect(canEnterConversations(p)).toBe(false);
  expect(landingURL(p)).toBeUndefined();
  p.actionPolicyInvalid = false;
  p.actionPolicy!.actions["can_view_marketing_whatsapp.2"].scope = "assigned";
  expect(canEnterConversations(p)).toBe(false);
  expect(landingURL(p)).toBeUndefined();
  p.actionPolicy = {
    version: 99,
    actions: {},
  } as unknown as Permissions["actionPolicy"];
  expect(canEnterLocale(p)).toBe(false);
  expect(landingURL(p)).toBeUndefined();
});
