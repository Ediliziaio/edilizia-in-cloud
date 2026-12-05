import { expect, it } from "vitest";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
import {
  actionDestinationAccess,
  actionDestinationUrl,
  emailHomeUrl,
  actionDestinationTitle,
} from "@/lib/authorization/navigationAccess";
import current from "../fixtures/authorization-current-snapshots.json";
import today from "../fixtures/authorization-current-snapshots-20261205.json";

const base = (): Permissions => ({
  ...mapDbRowToPermissions({}),
  isAdmin: false,
  isLoading: false,
  canViewOrders: false,
  canManagePurchasing: false,
  canViewPrimaNota: false,
  canViewMarketingEmail: false,
});
const grant = (id: string): Permissions => ({
  ...base(),
  actionPolicy: {
    version: 1,
    actions: { [id]: { decision: "allow", scope: "company" } },
  },
});
it("keeps inherited navigation decisions and URLs for both independent current cohorts", () => {
  for (const cohort of [current, today])
    for (const sample of cohort.cases) {
      const p = {
        ...mapDbRowToPermissions(sample.permissions),
        isAdmin: false,
        isLoading: false,
      };
      expect(actionDestinationAccess("/azienda/ordini", p)).toBe(
        p.canViewOrders || p.canManagePurchasing,
      );
      expect(actionDestinationAccess("/azienda/prima-nota", p)).toBe(
        p.canViewPrimaNota,
      );
      expect(actionDestinationAccess("/azienda/email", p)).toBe(
        p.canViewMarketingEmail,
      );
      expect(actionDestinationAccess("/azienda/marketing/email", p)).toBe(
        p.canViewMarketingEmail,
      );
      for (const url of [
        "/azienda/ordini?vista=tabella",
        "/azienda/email?cartella=sent",
        "/azienda/prima-nota#movimenti",
        "/azienda/marketing/email?tab=modelli",
      ])
        expect(actionDestinationUrl(url, p)).toBe(url);
    }
});
it("keeps marketing results separate from the personal inbox and aggregate marketing flags", () => {
  const p = { ...grant("can_view_marketing_email.4"), canViewMarketing: true };
  expect(actionDestinationAccess("/azienda/marketing/email", p)).toBe(true);
  expect(actionDestinationUrl("/azienda/marketing/email", p)).toBe(
    "/azienda/marketing/email?tab=statistiche",
  );
  expect(emailHomeUrl(p)).toBeUndefined();
  expect(
    actionDestinationAccess("/azienda/marketing/email", {
      ...base(),
      canViewMarketing: true,
    }),
  ).toBe(false);
});
it.each(["can_view_orders.1", "can_view_prima_nota.1", "email_operativa.1"])(
  "reaches the specific new read grant %s without promoting coarse permissions",
  (id) => {
    const p = grant(id);
    const urls = {
      "can_view_orders.1": "/azienda/ordini",
      "can_view_prima_nota.1": "/azienda/prima-nota",
      "email_operativa.1": "/azienda/email",
    };
    expect(actionDestinationAccess(urls[id as keyof typeof urls], p)).toBe(
      true,
    );
    expect(
      p.canViewOrders || p.canViewPrimaNota || p.canViewMarketingEmail,
    ).toBe(false);
  },
);
it("routes confirmation/rules-only access to the actual authorized page and never the inbox", () => {
  expect(emailHomeUrl(grant("email_operativa.10"))).toBe(
    "/azienda/email/documenti",
  );
  expect(
    actionDestinationUrl("/azienda/email", grant("email_operativa.11")),
  ).toBe("/azienda/email/ai");
  expect(
    actionDestinationTitle(
      "/azienda/email",
      "Email",
      grant("email_operativa.10"),
    ),
  ).toBe("Documenti da confermare");
  expect(emailHomeUrl(base())).toBeUndefined();
  expect(emailHomeUrl(grant("email_operativa.8"))).toBe(
    "/azienda/email/bonifica",
  );
  expect(
    actionDestinationTitle(
      "/azienda/email",
      "Email",
      grant("email_operativa.8"),
    ),
  ).toBe("Bonifica");
  expect(
    emailHomeUrl({ ...grant("email_operativa.10"), actionPolicyInvalid: true }),
  ).toBeUndefined();
});
it("keeps creation-only order access and applies a confirmed ledger read denial", () => {
  const p = grant("can_view_orders.2");
  p.actionPolicy!.actions["can_view_orders.1"] = {
    decision: "deny",
    scope: "company",
  };
  expect(actionDestinationAccess("/azienda/ordini", p)).toBe(true);
  expect(
    actionDestinationAccess("/azienda/prima-nota", {
      ...base(),
      canViewPrimaNota: true,
      actionPolicy: {
        version: 1,
        actions: {
          "can_view_prima_nota.1": { decision: "deny", scope: "company" },
        },
      },
    }),
  ).toBe(false);
});
it("leaves unrelated destinations and their native permission gates untouched", () => {
  expect(
    actionDestinationAccess("/azienda/clienti", grant("email_operativa.10")),
  ).toBeUndefined();
  expect(
    actionDestinationUrl(
      "/azienda/clienti?ricerca=abc",
      grant("email_operativa.10"),
    ),
  ).toBe("/azienda/clienti?ricerca=abc");
});
